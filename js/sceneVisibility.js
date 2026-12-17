import * as T from 'three';

const COLS = 48, ROWS = 27;
const WALL_AREA = 18;
const MAX_OCCLUDERS = 72;
const WALL = /外墙|墙体|立面墙|主体|墙面|围墙|承重墙|砖墙|石材|wall|facade/i;
const NON_SOLID = /玻璃|窗|幕墙|栏杆|格栅|栅栏|glass|window|fence|grille|水|water/i;
const FACADE_DETAIL = /窗框|窗棂|细格栅|铝合金线脚|暖白铝板与线脚|幕墙竖梃|^金属 1$|深灰氧化铝|冷灰金属|窗台 · 浅灰石|遮阳格栅|深铜百叶/;
export function isFacadeDetail(mesh) {
  const matName = Array.isArray(mesh.material) ? '' : (mesh.material?.name || '');
  return FACADE_DETAIL.test(mesh.userData.name || mesh.name) || FACADE_DETAIL.test(matName);
}

// Use real opaque faces. Filling a whole depth cell requires all four corners to
// lie inside the same face. Comparing farthest wall depth with nearest object
// depth keeps gaps, wall edges and doors visible.
export function createSceneVisibility(scene, {mobile, shadow}) {
  const depth = new Float32Array(COLS * ROWS);
  const clip = new T.Matrix4(), lastClip = new T.Matrix4();
  const point = new T.Vector4();
  const projected = Array.from({length: 3}, () => new T.Vector4());
  const frustum = new T.Frustum(), eye = new T.Vector3();
  const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3();
  const normal = new T.Vector3(), edge = new T.Vector3(), size = new T.Vector3();
  const walls = [], entries = [], instanceUpdates = [], hidden = [];
  const worldBounds = new WeakMap();
  let allowSmall = true, invalidated = true, spatialDirty = false;
  let rangeScale = 1;   // 射程系数：流畅 0.5 / 均衡 0.7 / 高画质 1.0 / 电影 1.2
  let spatialRoot, wallRoot;
  const nearby = [];
  function partition(items) {
    const box = new T.Box3();
    for (const entry of items) box.union(entry.box);
    if (items.length <= 16) return {box, items};
    const axis = box.max.x - box.min.x >= box.max.z - box.min.z ? 'x' : 'z';
    items.sort((a, b) => (a.box.min[axis] + a.box.max[axis]) - (b.box.min[axis] + b.box.max[axis]));
    const middle = items.length >> 1;
    return {box, left:partition(items.slice(0, middle)), right:partition(items.slice(middle))};
  }
  const stats = {walls: 0, occluded: 0, tooSmall: 0, outOfView: 0};
  const view = {frustum, eye, occluded, hide, version: 0};

  function attach(root, {extractWalls = false, maxDistance = Infinity, includeHidden = false, includeInstances = false} = {}) {
    root.updateWorldMatrix(true, true);
    root[includeHidden ? 'traverse' : 'traverseVisible'](mesh => {
      if (!mesh.isMesh || (mesh.isInstancedMesh && !includeInstances) || mesh.isSkinnedMesh || mesh.children.length) return;
      const g = mesh.geometry;
      const spatial = mesh.isInstancedMesh ? mesh : g;
      if (!spatial.boundingBox) spatial.computeBoundingBox();
      const box = (mesh.userData.lodBounds ?? spatial.boundingBox).clone().applyMatrix4(mesh.matrixWorld);
      if (box.isEmpty()) return;
      box.getSize(size);
      const width = Math.max(size.x, size.z);
      const {material: m} = mesh;
      const names = (mesh.userData.name || mesh.name) + ' ' + (m.name || '');
      const detail = extractWalls && isFacadeDetail(mesh);
      // Keep silhouettes, drop fine facade trim at distance.
      const range = mesh.userData.viewRange ?? (detail ? (mobile?115:235) : maxDistance);
      // Wide roads, terrain sheets and building shells keep their original footprint.
      if ((width < 150 || Number.isFinite(range)) && size.y < 80 && !mesh.userData.dynamicGeometry) {
        entries.push({mesh, box, range, detail, minRange:mesh.userData.minViewRange ?? 0});
        worldBounds.set(mesh, box);
      }
      if (!extractWalls || mesh.userData.streamBuildingPart || mesh.isInstancedMesh || width < 5 || size.y < 2 || Array.isArray(m) ||
          !WALL.test(names) || NON_SOLID.test(names) || detail ||
          !m.depthWrite || !m.depthTest || m.transparent || m.opacity !== 1 ||
          m.alphaTest || m.alphaHash || m.clippingPlanes?.length) return;
      const pos = g.attributes.position, index = g.index;
      const end = Math.min(index?.count ?? pos.count, g.drawRange.start + g.drawRange.count);
      for (let i = g.drawRange.start; i + 2 < end; i += 3) {
        a.fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld);
        b.fromBufferAttribute(pos, index ? index.getX(i + 1) : i + 1).applyMatrix4(mesh.matrixWorld);
        c.fromBufferAttribute(pos, index ? index.getX(i + 2) : i + 2).applyMatrix4(mesh.matrixWorld);
        normal.subVectors(b, a).cross(edge.subVectors(c, a));
        const area = normal.length() / 2;
        if (area < WALL_AREA || Math.abs(normal.y) > area * .4) continue;
        const bounds = new T.Box3().setFromPoints([a, b, c]);
        walls.push({side: m.side, area, box: bounds, score: 0, vertices: [a.clone(), b.clone(), c.clone()]});
      }
    });
    invalidated = spatialDirty = true;
  }

  function project(v, target) {
    target.set(v.x, v.y, v.z, 1).applyMatrix4(clip);
    if (target.w <= .001 || target.z <= -target.w) return false;
    const inverseW = 1 / target.w;
    target.x = (target.x * inverseW + 1) * .5 * COLS;
    target.y = (target.y * inverseW + 1) * .5 * ROWS;
    return true;
  }

  function edgeValue(a, b, x, y) {
    return (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
  }

  function rasterize(wall) {
    const [u, v, w] = projected;
    for (let i = 0; i < 3; i++) if (!project(wall.vertices[i], projected[i])) return false;
    const signed = edgeValue(u, v, w.x, w.y);
    if (Math.abs(signed) < 1 || (wall.side === T.FrontSide && signed < 0) ||
        (wall.side === T.BackSide && signed > 0)) return false;
    const sign = Math.sign(signed);
    const minX = Math.max(0, Math.ceil(Math.min(u.x, v.x, w.x)));
    const minY = Math.max(0, Math.ceil(Math.min(u.y, v.y, w.y)));
    const maxX = Math.min(COLS, Math.floor(Math.max(u.x, v.x, w.x)));
    const maxY = Math.min(ROWS, Math.floor(Math.max(u.y, v.y, w.y)));
    const farthest = Math.max(u.w, v.w, w.w) + .35;
    for (let y = minY; y < maxY; y++) {
      for (let x = minX; x < maxX; x++) {
        // For a linear edge function, its minimum over a cell is at this corner.
        if (!coversCell(u, v, x, y, sign) || !coversCell(v, w, x, y, sign) ||
            !coversCell(w, u, x, y, sign)) continue;
        const i = y * COLS + x;
        if (farthest < depth[i]) depth[i] = farthest;
      }
    }
    return true;
  }

  function coversCell(a, b, x, y, sign) {
    return sign * edgeValue(a, b, x + Number(sign * (b.y - a.y) > 0),
      y + Number(sign * (b.x - a.x) < 0)) > .002;
  }

  let left, right, bottom, top, nearest;
  function projectBox(box) {
    left = bottom = nearest = Infinity;
    right = top = -Infinity;
    for (let corner = 0; corner < 8; corner++) {
      a.set(corner & 1 ? box.max.x : box.min.x, corner & 2 ? box.max.y : box.min.y,
        corner & 4 ? box.max.z : box.min.z);
      if (!project(a, point)) return false;
      left = Math.min(left, point.x);
      right = Math.max(right, point.x);
      bottom = Math.min(bottom, point.y);
      top = Math.max(top, point.y);
      nearest = Math.min(nearest, point.w);
    }
    return true;
  }

  function coveredBox() {
    if (!stats.walls || nearest < 3) return false;
    const x0 = Math.max(0, Math.floor(left - .04)), x1 = Math.min(COLS - 1, Math.floor(right + .04));
    const y0 = Math.max(0, Math.floor(bottom - .04)), y1 = Math.min(ROWS - 1, Math.floor(top + .04));
    if (x0 > x1 || y0 > y1) return false;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) if (depth[y * COLS + x] >= nearest) return false;
    }
    return true;
  }

  function occluded(box) {
    return stats.walls > 0 && projectBox(box) && coveredBox();
  }

  const rejected = [];
  let viewportWidth = 0, viewportHeight = 0;
  function collectWalls(branch) {
    if (!frustum.intersectsBox(branch.box) || branch.box.distanceToPoint(eye) >= 155 * rangeScale) return;
    if (!branch.items) {
      collectWalls(branch.left);
      collectWalls(branch.right);
      return;
    }
    for (const wall of branch.items) {
      if (!frustum.intersectsBox(wall.box)) continue;
      const distance = wall.box.distanceToPoint(eye);
      if (distance >= 155 * rangeScale) continue;
      wall.score = wall.area / Math.max(3, distance) ** 2;
      nearby.push(wall);
    }
  }

  function prepare(camera, width, height) {
    clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (!invalidated && clip.equals(lastClip) && width === viewportWidth && height === viewportHeight) return;
    invalidated = false;
    viewportWidth = width;
    viewportHeight = height;
    lastClip.copy(clip);
    view.version++;
    eye.setFromMatrixPosition(camera.matrixWorld);
    frustum.setFromProjectionMatrix(clip);
    stats.walls = stats.occluded = stats.tooSmall = stats.outOfView = 0;
    rejected.length = 0;
    depth.fill(Infinity);
    if (walls.length && camera.isPerspectiveCamera) {
      if (!wallRoot || wallRoot.count !== walls.length) {
        wallRoot = partition(walls.slice());
        wallRoot.count = walls.length;
      }
      nearby.length = 0;
      collectWalls(wallRoot);
      nearby.sort((a, b) => b.score - a.score);
      for (let i = 0; i < Math.min(MAX_OCCLUDERS, nearby.length); i++) {
        if (rasterize(nearby[i])) stats.walls++;
      }
    }
    if (spatialDirty) {
      spatialRoot = entries.length ? partition(entries.slice()) : undefined;
      spatialDirty = false;
    }
    if (spatialRoot) checkBranch(spatialRoot, camera.isPerspectiveCamera, width, height);
  }

  function rejectBranch(branch, metric) {
    if (branch.items) {
      for (const {mesh} of branch.items) {
        if (!mesh.visible) continue;
        rejected.push(mesh);
        stats[metric]++;
      }
      return;
    }
    rejectBranch(branch.left, metric);
    rejectBranch(branch.right, metric);
  }

  function checkBranch(branch, perspective, width, height) {
    if (!frustum.intersectsBox(branch.box)) {
      rejectBranch(branch, 'outOfView');
      return;
    }
    if (perspective && occluded(branch.box)) {
      rejectBranch(branch, 'occluded');
      return;
    }
    if (!branch.items) {
      checkBranch(branch.left, perspective, width, height);
      checkBranch(branch.right, perspective, width, height);
      return;
    }
    const minPixels = mobile ? 13 : 8;
    for (const {mesh, box, range, detail, minRange} of branch.items) {
      if (!mesh.visible) continue;
      if (!frustum.intersectsBox(box)) {
        rejected.push(mesh);
        stats.outOfView++;
        continue;
      }
      if (!perspective) continue;
      const distance = box.distanceToPoint(eye);
      if ((distance > range * rangeScale && (allowSmall || !detail)) || distance < minRange) {
        rejected.push(mesh);
        stats.outOfView++;
        continue;
      }
      if (!projectBox(box)) continue;
      if (coveredBox()) {
        rejected.push(mesh);
        stats.occluded++;
      } else if (!detail && allowSmall && nearest > 22 &&
          (right - left) * width / COLS < minPixels && (top - bottom) * height / ROWS < minPixels) {
        rejected.push(mesh);
        stats.tooSmall++;
      }
    }
  }

  function hide(mesh) {
    if (!mesh.visible) return;
    mesh.visible = false;
    hidden.push(mesh);
  }

  scene.onBeforeRender = (renderer, _, camera, target) => {
    // 上一帧如果有一趟渲染（阴影/倒影之类的嵌套渲染）没走到 onAfterRender，
    // 被隐藏的网格会一直 invisible：表现就是墙面、铺装突然整块不见。这里兜底恢复一次。
    if (hidden.length) {
      for (const mesh of hidden) mesh.visible = true;
      hidden.length = 0;
    }
    prepare(camera, target?.width ?? renderer.domElement.width, target?.height ?? renderer.domElement.height);
    const shadowPass = renderer.shadowMap.enabled && shadow.castShadow &&
      (shadow.shadow.autoUpdate || shadow.shadow.needsUpdate);
    let shadowFrustum;
    if (shadowPass && shadow.isDirectionalLight) {
      shadow.target.updateWorldMatrix(true, false);
      shadow.shadow.updateMatrices(shadow);
      shadowFrustum = shadow.shadow.getFrustum();
    }
    for (const mesh of rejected) {
      if (shadowPass && mesh.castShadow &&
          (!shadowFrustum || shadowFrustum.intersectsBox(worldBounds.get(mesh)))) continue;
      hide(mesh);
    }
    for (const update of instanceUpdates) update(view);
  };
  scene.onAfterRender = () => {
    for (const mesh of hidden) mesh.visible = true;
    hidden.length = 0;
  };

  return {
    stats,
    attach,
    invalidate() { invalidated = true; },
    setDetail(enabled) {
      if (allowSmall === enabled) return;
      allowSmall = enabled;
      invalidated = true;
    },
    setRangeScale(scale) {
      const next = Number.isFinite(scale) && scale > 0 ? scale : 1;
      if (rangeScale === next) return;
      rangeScale = next;
      invalidated = true;
    },
    addInstances(update) { instanceUpdates.push(update); },
  };
}
