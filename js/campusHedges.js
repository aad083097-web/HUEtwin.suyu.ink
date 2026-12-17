import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HEDGE_ROWS } from './data/hedge-rows.mjs';
import { patchMaterial } from './materialFx.js?v=20261217-jlu17';

const HEDGE_MESH = /^(?:garden_hedges__绿篱|j02_photo_hedges__基础二院内低绿篱)$/;
const LEAVES = '绿化带灌木叶纹';
const REPEAT_METERS = .72;

export function isHedgePlaceholder(mesh) {
  return HEDGE_MESH.test(mesh.userData.name || mesh.name);
}

// Rounded ends with regularly spaced samples let the base follow the planting bed.
function outline(halfWidth, halfLength) {
  const corner = Math.min(.20, halfWidth * .5, halfLength * .5);
  const corners = [];
  for (let quadrant = 0; quadrant < 4; quadrant++) {
    const start = quadrant * Math.PI / 2;
    const x = Math.sign(Math.cos(start + Math.PI / 4)) * (halfWidth - corner);
    const z = Math.sign(Math.sin(start + Math.PI / 4)) * (halfLength - corner);
    for (let i = 0; i <= 4; i++) {
      const angle = start + i * Math.PI / 8;
      corners.push([x + Math.cos(angle) * corner, z + Math.sin(angle) * corner]);
    }
  }
  const ring = [];
  for (const [index, point] of corners.entries()) {
    const next = corners[(index + 1) % corners.length];
    const count = Math.max(1, Math.ceil(Math.hypot(next[0] - point[0], next[1] - point[1]) / .70));
    for (let i = 0; i < count; i++) {
      ring.push([THREE.MathUtils.lerp(point[0], next[0], i / count), THREE.MathUtils.lerp(point[1], next[1], i / count)]);
    }
  }
  return [...ring, ring[0]];
}

function fallbackLeafTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#335723';
  ctx.fillRect(0, 0, size, size);
  let seed = 1337;
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const greens = ['#2b4c1d', '#3a6526', '#4a7a30', '#5a8e3a', '#699b44', '#264219'];
  for (let i = 0; i < 900; i++) {
    ctx.save();
    const x = rand() * size, y = rand() * size;
    ctx.translate(x, y);
    ctx.rotate(rand() * Math.PI * 2);
    ctx.fillStyle = greens[Math.floor(rand() * greens.length)];
    ctx.beginPath();
    ctx.ellipse(0, 0, 5 + rand() * 7, 2.5 + rand() * 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Fit the old planting intent against the current model's planting surface and road cutouts.
function fitRows(plantingAt) {
  if (!plantingAt) return HEDGE_ROWS;
  const fitted = [];
  for (const [x,z,tx,tz,w,l,base,height] of HEDGE_ROWS) {
    const roadside = height === .8;
    const [ax,az,length,width] = w < l ? [-tz,tx,l,w] : [tx,tz,w,l];
    const steps = Math.ceil(2 * length / .32);
    const step = 2 * length / steps;
    const offsets = roadside ? [0,.15,-.15,.3,-.3,.45,-.45,.6,-.6,.8,-.8,1,-1,1.25,-1.25,1.5,-1.5,1.75,-1.75,2,-2] : [0];
    const widths = roadside ? [.72,.62,.52,.44,.35,.24] : [Math.min(width,.58)];
    let run;
    function finish(end) {
      if (!run || (end-run.start)*step < .64) return;
      const along = -length + (end+run.start)*step/2;
      fitted.push([x+ax*along-az*run.offset,z+az*along+ax*run.offset,
        ax,az,(end-run.start)*step/2-.025,run.width,base,height,roadside]);
    }
    function fits(i, offset, halfWidth) {
      for (const u of [0,.5,1]) for (const edge of [-1,0,1]) {
        const t = -length + (i+u)*step, v = offset + edge*(halfWidth+.012);
        if (plantingAt(x+ax*t-az*v,z+az*t+ax*v,roadside) === undefined) return false;
      }
      return true;
    }
    for (let i=0;i<steps;i++) {
      if (run && fits(i,run.offset,run.width)) continue;
      finish(i);
      run = undefined;
      for (const size of widths) {
        const offset = offsets.find(v=>fits(i,v,size));
        if (offset !== undefined) { run = {start:i,offset,width:size}; break; }
      }
    }
    finish(steps);
  }
  return fitted;
}

export function addCampusHedges(model, groundAt, {distanceLOD=false, plantingAt}={}) {
  const placeholders = [];
  let leaves;
  model.traverse(mesh => {
    if (!mesh.isMesh) return;
    if (isHedgePlaceholder(mesh)) placeholders.push(mesh);
    leaves ??= [mesh.material].flat().find(material => material.name === LEAVES)?.map;
  });
  if (!HEDGE_ROWS.length) return;
  leaves ??= fallbackLeafTexture();

  const rows = fitRows(plantingAt);
  const cells = new Map();
  const coarseBoxes = [];
  for (const [x, z, tx, tz, halfWidth, halfLength, base, height, roadside] of rows) {
    const key = `${Math.floor(x/70)}:${Math.floor(z/70)}`;
    if (!cells.has(key)) cells.set(key, {positions:[],uvs:[],faces:[]});
    const cell=cells.get(key);
    const {positions,uvs,faces}=cell;
    const ring = outline(halfWidth, halfLength);
    const count = ring.length;
    const along = [0];
    for (let i = 1; i < count; i++) {
      along.push(along[i - 1] + Math.hypot(ring[i][0] - ring[i - 1][0], ring[i][1] - ring[i - 1][1]));
    }
    const start = positions.length / 3;
    for (const [level, inset] of [[-.06, .075], [.12, .025], [height - .12, .014], [height, .10]]) {
      for (let i = 0; i < count; i++) {
        const [u, v] = ring[i];
        const wobble = i === count - 1 ? 0 : Math.sin(i * 1.79) * .018;
        const ru = u * (1 - inset / halfWidth) + wobble;
        const rv = v * (1 - inset / halfLength);
        const px = x + ru * tx - rv * tz, pz = z + ru * tz + rv * tx;
        const ground = (plantingAt ? plantingAt(px, pz, roadside) : groundAt(px, pz, base)) ?? base;
        const py = ground + level + (level > .12 ? wobble : 0);
        positions.push(px, py, pz);
        uvs.push((along[i] + x) / REPEAT_METERS, py / REPEAT_METERS);
      }
    }
    for (let layer = 0; layer < 3; layer++) {
      for (let i = 0; i < count - 1; i++) {
        const a = start + layer * count + i, b = a + count;
        faces.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    const rim = start + count * 3;
    const lid = positions.length / 3;
    let lidHeight = 0;
    for (let i = 0; i < count - 1; i++) {
      const offset = (rim + i) * 3;
      const [px, py, pz] = positions.slice(offset, offset + 3);
      lidHeight += py;
      positions.push(px, py, pz);
      uvs.push(px / REPEAT_METERS, pz / REPEAT_METERS);
    }
    const topHeight=lidHeight/(count-1);
    const center = positions.length / 3;
    if (distanceLOD) {
      coarseBoxes.push({ x, z, y: topHeight - height * .5,
        sx: halfWidth * 1.84, sy: height, sz: halfLength * 1.84,
        yaw: Math.atan2(-tz, tx), range: 64 });
    }
    positions.push(x, topHeight + .015, z);
    uvs.push(x / REPEAT_METERS, z / REPEAT_METERS);
    for (let i = 0; i < count - 1; i++) faces.push(center, lid + (i + 1) % (count - 1), lid + i);
  }

  const material = new THREE.MeshStandardMaterial({
    name: '修剪绿篱 · 小叶', map: leaves, bumpMap: leaves, bumpScale: .026,
    color: '#eef8dd', roughness: .96, envMapIntensity: 0,
  });
  patchMaterial(material, 'hedge');
  const group = new THREE.Group();
  group.name = '校园绿篱';
  group.userData.hedgeCount = rows.length;
  group.userData.roadsideHedgeCount = rows.filter(row => row[8]).length;
  for (const {positions,uvs,faces} of cells.values()) {
    const geometry = new THREE.BufferGeometry();
    geometry.setIndex(faces);
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = '绿篱细模';
    mesh.userData.viewRange = 64;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  // 远景简模统一用一份单位方块 InstancedMesh：每帧按距离（<64m 隐藏）更新实例，
  // 把原来每个 70m 分块一次绘制的几十次调用压成一次。
  if (coarseBoxes.length) {
    const unit = new THREE.BoxGeometry(1, 1, 1);
    const proxy = new THREE.InstancedMesh(unit, material, coarseBoxes.length);
    proxy.name = '绿篱简模';
    proxy.frustumCulled = false;
    const pose = new THREE.Object3D(), eye = new THREE.Vector3();
    for (const box of coarseBoxes) {
      box.cos = Math.cos(box.yaw); box.sin = Math.sin(box.yaw);
      box.distX = box.sx * .5; box.distZ = box.sz * .5; box.distY = box.sy * .5;
    }
    proxy.onBeforeRender = (renderer, scene, camera) => {
      eye.copy(camera.position);
      proxy.parent?.worldToLocal(eye);
      for (let i = 0; i < coarseBoxes.length; i++) {
        const box = coarseBoxes[i];
        // 相机到盒子的最近距离；小于 viewRange 时交给近景细模
        const dx = Math.max(Math.abs(eye.x - box.x) - box.distX, 0);
        const dy = Math.max(Math.abs(eye.y - box.y) - box.distY, 0);
        const dz = Math.max(Math.abs(eye.z - box.z) - box.distZ, 0);
        const hidden = Math.hypot(dx, dy, dz) < box.range;
        if (hidden) {
          pose.scale.setScalar(0);
          pose.position.set(box.x, box.y, box.z);
          pose.rotation.set(0, 0, 0);
        } else {
          pose.position.set(box.x, box.y, box.z);
          pose.rotation.set(0, box.yaw, 0);
          pose.scale.set(box.sx, box.sy, box.sz);
        }
        pose.updateMatrix();
        proxy.setMatrixAt(i, pose.matrix);
      }
      proxy.instanceMatrix.needsUpdate = true;
    };
    proxy.computeBoundingSphere();
    group.add(proxy);
  }
  for (const old of placeholders) old.visible = false;
  model.add(group);
  return rows.filter(row => row[8]);
}
