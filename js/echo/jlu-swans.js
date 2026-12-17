// JLU Campus 北清湖黑天鹅（GPL-3.0-only 源码移植 + CC BY 4.0 美术/网格构造，见 assets/jlu/CREDITS.md）
// 直接移植 game/world/swans.gd、swans_mesh.gd、swans.gdshader 的放样网格、游水姿态、
// 上岸巡行、抬头喝水与回应招呼；路径改为按当前校园湖面实时探测的椭圆 + 岸线。

import * as THREE from 'three';

const TAU = Math.PI * 2;
const DOWN = new THREE.Color(.64, .685, .758);
const IVORY = new THREE.Color(.807, .816, .839);
const INK = new THREE.Color(.004, .005, .008);
const BILL = new THREE.Color(.9, .201, .034);
const UPRIGHT = new THREE.Vector3(0, .592, -.024);
const DRINK = new THREE.Vector3(0, .034, -.474);
const PERIOD = 100;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const fposmod = (x, m) => ((x % m) + m) % m;
const lerp = (a, b, t) => a + (b - a) * t;

/** JLU _loft：按断面四元组 (z, height, halfWidth, halfDepth) 放样出带顶点色的曲面 */
class LoftBuilder {
  constructor() {
    this.positions = [];
    this.colors = [];
    this.indices = [];
  }
  loft(rows, tint, x = 0, count = 16) {
    let list = rows;
    if (rows.length >= 5) {
      const smoothRows = [];
      for (let j = 0; j < rows.length - 1; j++) {
        const a = rows[Math.max(0, j - 1)], b = rows[j], c = rows[j + 1], d = rows[Math.min(j + 2, rows.length - 1)];
        smoothRows.push(b);
        smoothRows.push([
          (9 * (b[0] + c[0]) - a[0] - d[0]) / 16,
          (9 * (b[1] + c[1]) - a[1] - d[1]) / 16,
          (9 * (b[2] + c[2]) - a[2] - d[2]) / 16,
          (9 * (b[3] + c[3]) - a[3] - d[3]) / 16,
        ]);
      }
      smoothRows.push(rows[rows.length - 1]);
      list = smoothRows;
    }
    const base = this.positions.length / 3;
    for (let k = 0; k < list.length; k++) {
      const r = list[k];
      const prev = list[Math.max(k - 1, 0)], next = list[Math.min(k + 1, list.length - 1)];
      const dx = next[0] - prev[0], dy = next[1] - prev[1];
      const len = Math.hypot(dx, dy) || 1;
      const up = [0, dx / len, -dy / len];
      for (let j = 0; j < count; j++) {
        const a = TAU * j / count;
        const px = x + r[2] * Math.cos(a);
        const py = r[1];
        const pz = r[0];
        const vx = px + up[0] * (r[3] * Math.sin(a));
        const vy = py + up[1] * (r[3] * Math.sin(a));
        const vz = pz + up[2] * (r[3] * Math.sin(a));
        const light = .77 + .23 * smooth(-.11, .12, py);
        this.positions.push(vx, vy, vz);
        this.colors.push(tint.r * light, tint.g * light, tint.b * light);
        if (k === 0) continue;
        const u = base + (k - 1) * count + j;
        const v = base + (k - 1) * count + (j + 1) % count;
        this.indices.push(u, u + count, v, v, u + count, v + count);
      }
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    g.setIndex(this.indices);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

const mul = (c, s) => new THREE.Color(c.r * s, c.g * s, c.b * s);
const mixColor = (a, b, t) => new THREE.Color(lerp(a.r, b.r, t), lerp(a.g, b.g, t), lerp(a.b, b.b, t));

function bodyGeometry() {
  const b = new LoftBuilder();
  b.loft([
    [-.432, .101, .001, .001], [-.412, .096, .073, .095],
    [-.35, .086, .123, .157], [-.24, .073, .153, .176], [-.075, .069, .186, .192],
    [.088, .076, .196, .199], [.26, .086, .154, .163], [.405, .108, .107, .109],
    [.56, .151, .067, .046], [.654, .209, .001, .001],
  ], DOWN, 0, 32);
  for (let j = -2; j <= 2; j++) {
    const h = .203 - .015 * Math.abs(j);
    b.loft([
      [.284, .119, .002, .002], [.43, .131, .039, .049],
      [.55, h - .032, .031, .033], [.642, h + .016, .014, .013],
      [.692 - .021 * Math.abs(j), h + .04, .001, .001],
    ], mixColor(DOWN, IVORY, .66), .027 * j, 12);
  }
  return b.geometry();
}

function wingGeometry(side) {
  const b = new LoftBuilder();
  b.loft([
    [-.147, .004, .001, .001], [-.064, .021, .067, .09],
    [.074, .048, .095, .125], [.265, .076, .088, .116],
    [.425, .091, .05, .072], [.585, .119, .001, .001],
  ], IVORY);
  for (let j = 0; j < 7; j++) {
    const h = .018 + .019 * j;
    const length = .424 + .031 * j + .015 * Math.sin(j * 2.8);
    b.loft([
      [.007, h - .031, .001, .001], [.17, h - .013, .041, .053],
      [.296, h, .038, .047], [length - .082, h + .012, .024, .034],
      [length - .027, h + .027, .01, .013], [length, h + .041, .001, .001],
    ], mixColor(DOWN, IVORY, .24 + .12 * j), side * (.053 - .0065 * j), 12);
  }
  for (let j = 0; j < 5; j++) {
    const h = .021 + .023 * j;
    const length = .28 + .039 * j + .012 * Math.sin(j * 2);
    b.loft([
      [-.084, h - .059, .001, .001], [.019, h - .044, .046, .057],
      [.138, h - .008, .047, .053], [length - .071, h + .019, .026, .033],
      [length, h + .041, .001, .001],
    ], mixColor(DOWN, IVORY, .63 + .08 * j), side * (.054 - .004 * j), 12);
  }
  return b.geometry();
}

const NECK_REST = [
  [.011, -.05, .106, .099], [-.026, .056, .083, .091], [-.041, .123, .066, .074],
  [-.035, .196, .052, .058], [-.008, .29, .047, .049], [.034, .395, .042, .046],
  [.06, .48, .042, .046], [.069, .53, .043, .047], [.056, .579, .045, .046],
  [.024, .605, .047, .048], [-.015, .606, .045, .044], [-.024, .592, .012, .011],
];
const NECK_DRINK = [
  [.011, -.05, .106, .099], [-.044, .056, .083, .091], [-.08, .12, .066, .074],
  [-.12, .186, .052, .058], [-.179, .225, .047, .049], [-.254, .238, .042, .046],
  [-.335, .228, .042, .046], [-.402, .192, .043, .047], [-.448, .141, .045, .047],
  [-.465, .09, .049, .051], [-.472, .047, .045, .044], [-.474, .034, .012, .011],
];
function neckGeometry() {
  const rest = new LoftBuilder();
  rest.loft(NECK_REST, IVORY, 0, 20);
  const drink = new LoftBuilder();
  drink.loft(NECK_DRINK, IVORY, 0, 20);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(rest.positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(rest.colors, 3));
  g.setIndex(rest.indices);
  g.computeVertexNormals();
  g.morphAttributes.position = [new THREE.Float32BufferAttribute(drink.positions, 3)];
  g.morphTargetsRelative = false;
  g.computeBoundingSphere();
  return g;
}

function headGeometry() {
  const b = new LoftBuilder();
  b.loft([
    [.074, .012, .001, .001], [.041, .012, .047, .053], [.005, .006, .055, .062],
    [-.035, 0, .052, .054], [-.067, -.009, .041, .042], [-.087, -.013, .019, .019],
  ], IVORY, 0, 24);
  b.loft([[ -.039, .002, .027, .023], [-.065, -.003, .043, .038], [-.082, -.018, .037, .037], [-.11, -.025, .026, .023]], INK);
  b.loft([[-.058, .014, .001, .001], [-.078, .011, .026, .019], [-.094, .004, .021, .016], [-.102, -.002, .001, .001]], INK);
  b.loft([[-.078, -.018, .029, .024], [-.102, -.024, .028, .021], [-.138, -.042, .022, .012], [-.163, -.048, .019, .008], [-.175, -.05, .012, .005]], BILL);
  b.loft([[-.16, -.048, .017, .008], [-.176, -.05, .013, .006], [-.181, -.051, .001, .001]], INK);
  b.loft([[-.071, -.034, .029, .008], [-.102, -.042, .028, .003], [-.158, -.055, .019, .004], [-.174, -.054, .008, .003]], INK);
  for (const side of [-1, 1]) {
    b.loft([[-.079, -.002, .001, .001], [-.047, .006, .012, .011], [-.032, .012, .012, .01], [-.02, .015, .001, .001]], INK, .044 * side, 12);
    b.loft([[-.047, .012, .001, .001], [-.036, .012, .011, .01], [-.027, .012, .001, .001]], new THREE.Color(.027, .019, .016), .051 * side, 16);
    b.loft([[-.042, .015, .001, .001], [-.039, .015, .0025, .0025], [-.037, .015, .001, .001]], IVORY, .062 * side, 10);
    b.loft([[-.125, -.022, .001, .001], [-.118, -.02, .003, .003], [-.11, -.019, .001, .001]], INK, .018 * side, 10);
  }
  return b.geometry();
}

function jawGeometry() {
  const b = new LoftBuilder();
  b.loft([[.001, -.003, .023, .008], [-.035, -.012, .022, .006], [-.081, -.021, .016, .004], [-.092, -.019, .001, .001]], mul(BILL, .69));
  return b.geometry();
}

function footGeometry() {
  const b = new LoftBuilder();
  const slate = new THREE.Color(.041, .035, .033);
  b.loft([[0, .01, .026, .018], [.012, .042, .019, .016], [.042, .098, .022, .02], [.025, .166, .035, .034], [-.015, .219, .044, .051]], slate, 0, 12);
  b.loft([[.026, .015, .002, .002], [.003, .016, .026, .014], [-.069, .011, .046, .008], [-.121, .009, .057, .006], [-.146, .01, .001, .001]], slate, 0, 12);
  for (const side of [-1, 0, 1]) {
    b.loft([[-.056, .011, .005, .005], [-.11, .016, .01, .008], [-.16 + .018 * Math.abs(side), .009, .003, .003]], mul(slate, 1.034), side * .04, 8);
  }
  return b.geometry();
}

const WAKE_VERT = /* glsl */ `
uniform float uTime;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec3 p = position;
  p.y += .024 + .012 * sin(dot(p.xz, vec2(2.17, 3.58)) + uTime * 2.2)
             + .009 * sin(dot(p.xz, vec2(1.18, -2.49)) + uTime * 1.93);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const WAKE_FRAG = /* glsl */ `
uniform float uTime, uFoam;
uniform vec3 uBeak;
varying vec2 vUv;
void main() {
  vec2 p = (vUv - .5) * vec2(2.62, 3.8) + vec2(0., .56);
  float dark = exp(-dot(p * vec2(3.48, 2.34), p * vec2(3.48, 2.34)));
  float track = length(vec2(p.x, .53 * min(p.y, 0.0))) - .213 - .31 * max(p.y, 0.0);
  float current = track + .012 * sin(p.y * 17.0 - uTime * 2.0 + p.x * 4.0);
  float crest = exp(-2600.0 * current * current) + .43 * exp(-4200.0 * pow(abs(current - .083), 2.0));
  crest *= 1.0 - smoothstep(.12, 1.57, p.y);
  crest *= .71 + .29 * sin(14.0 * p.y - 3.0 * uTime);
  vec3 col = mix(vec3(.012, .047, .056), vec3(.79, .87, .94), crest);
  float shimmer = sin(p.x * 91.0 + uTime * 2.0) * .023 + sin(p.y * 73.0 - uTime * 3.0) * .015;
  float reflect = .27 * exp(-dot(p * vec2(3.45, 2.18), p * vec2(3.45, 2.18))) * (1.0 + shimmer * 2.7);
  reflect *= 1.0 - smoothstep(.61, .82, length(p));
  col = mix(col, vec3(.54, .62, .73), smoothstep(.02, .14, reflect));
  float r = length(p - uBeak.xz);
  float drink = (1.0 - smoothstep(.01, .08, uBeak.y)) * (1.0 - smoothstep(.08, .32, r));
  float ripple = drink * pow(abs(cos(r * 32.0 - uTime * 5.0)), 5.0);
  col = mix(col, vec3(.69, .79, .91), ripple);
  float alpha = min(.8, dark * .64 + crest * .26 + reflect + .29 * ripple) * uFoam * smoothstep(-.2, .9, p.y + 1.2);
  if (alpha < .004) discard;
  gl_FragColor = vec4(col, alpha);
}`;

export function createJluSwans({ scene, model, walk, requestRender, camera, audioUrl }) {
  const group = new THREE.Group();
  group.name = 'JLU · 精工湖黑天鹅';
  group.position.copy(model.position);
  group.scale.copy(model.scale);
  scene.add(group);

  const bodyGeo = bodyGeometry();
  const neckGeo = neckGeometry();
  const headGeo = headGeometry();
  const jawGeo = jawGeometry();
  const wingGeo = [wingGeometry(-1), wingGeometry(1)];
  const footGeo = footGeometry();
  const wakeGeo = new THREE.PlaneGeometry(2.62, 3.8, 12, 18);
  wakeGeo.rotateX(-Math.PI / 2);

  const sharedMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .68, metalness: 0 });
  const wakeMats = [];

  // ---- 在湖面内找一块足够大的水域 + 一根能上岸的岸线 ----
  const lake = (() => {
    let found = null;
    model.traverse(mesh => {
      if (found || !mesh.isMesh) return;
      const name = mesh.userData.name || mesh.name;
      if (/lake__校园湖水|QGIS 水面 · 精工湖|^校园水面/.test(name)) found = mesh;
    });
    return found;
  })();

  function findWaterLayout() {
    // 兜底：精工湖坐标（若模型没有湖面网格时使用）
    const fallback = {
      center: new THREE.Vector3(-37, 0, -26), waterY: 0, rx: 11, rz: 9,
      bankDir: new THREE.Vector2(.25, .97), bankEdge: 12.5, dryLift: .05,
    };
    if (!lake) return fallback;
    const box = new THREE.Box3().setFromObject(lake);
    const worldCenter = box.getCenter(new THREE.Vector3());
    const localCenter = model.worldToLocal(worldCenter.clone());
    const waterWorldY = box.max.y;
    const localWaterY = model.worldToLocal(new THREE.Vector3(worldCenter.x, waterWorldY, worldCenter.z)).y;
    const halfW = (box.max.x - box.min.x) * .5 / Math.abs(model.scale.x);
    const halfD = (box.max.z - box.min.z) * .5 / Math.abs(model.scale.z);
    const toWorld = (lx, lz) => new THREE.Vector3(lx, localWaterY, lz).applyMatrix4(model.matrixWorld);
    const waterAt = (lx, lz) => {
      const w = toWorld(lx, lz);
      if (!walk?.physics?.water) return true;
      const top = w.y + 6 * Math.abs(model.scale.y);
      const level = walk.physics.water(w.x, w.z, top, 12 * Math.abs(model.scale.y));
      return level !== undefined;
    };
    const dryLiftAt = (lx, lz) => {
      try {
        const w = toWorld(lx, lz);
        const top = w.y + 2.2 * Math.abs(model.scale.y);
        const support = walk.physics.support?.(w.x, w.z, top, 3 * Math.abs(model.scale.y));
        if (support !== undefined) return clamp((support - w.y) / Math.max(.2, Math.abs(model.scale.y)), -.04, .4);
      } catch {}
      return .05;
    };
    // 选一段方便观赏的南岸：在湖面中心附近沿南、西南、东南找离岸 10~30m 的水域，
    // 这样天鹅游水、上岸都在玩家看的这一侧，而不是缩在湖心。
    const candidates = [];
    for (const dz of [.0, .12, .24, .36, .46, .56, .66, .74, .82, .9])
      for (const dx of [0, -.12, .12, -.24, .24, -.36, .36])
        candidates.push([localCenter.x + dx * halfW, localCenter.z + dz * halfD]);
    let chosen = null, bestScore = Infinity;
    for (const [cx, cz] of candidates) {
      if (!waterAt(cx, cz)) continue;
      // 南岸方向 →(+z)；按南/西南/东南尝试一根能靠岸的岸线
      for (const [dx, dz] of [[0, 1], [-.35, .94], [.35, .94], [-.6, .8], [.6, .8], [.85, .53], [-.85, .53], [1, 0], [-1, 0]]) {
        const len = Math.hypot(dx, dz), ux = dx / len, uz = dz / len;
        let shore = 0;
        while (shore < 46 && waterAt(cx + ux * (shore + .4), cz + uz * (shore + .4))) shore += .4;
        if (shore < 8 || shore > 28) continue;
        // 找能在水里完整转一圈的游泳半径（12 → 5.5m）；离岸 10~17m 最好看，也方便游上岸
        let picked = null;
        for (const r of [11, 10, 9, 8, 7, 6.2, 5.5]) {
          if (r > shore - 3.5) continue;
          let ok = true;
          for (let q = 0; q < 16; q++) {
            const a = q / 16 * TAU;
            if (!waterAt(cx + Math.sin(a) * r, cz + Math.cos(a) * r)) { ok = false; break; }
          }
          if (ok) { picked = r; break; }
        }
        if (!picked) continue;
        // 越接近 15m 离岸、游泳圈越大越好
        const score = Math.abs(shore - 15) + (11 - picked) * 1.5;
        if (score < bestScore) {
          bestScore = score;
          chosen = { cx, cz, r: picked, ux, uz, shore };
        }
      }
      if (chosen && bestScore <= 2.5) break;
    }
    if (!chosen) return { center: localCenter.clone().setY(localWaterY), waterY: localWaterY, rx: 9, rz: 8, bankDir: new THREE.Vector2(.16, .987), bankEdge: 11, dryLift: .05 };
    const dryLift = dryLiftAt(chosen.cx + chosen.ux * (chosen.shore + 1.3), chosen.cz + chosen.uz * (chosen.shore + 1.3));
    return {
      center: new THREE.Vector3(chosen.cx, localWaterY, chosen.cz),
      waterY: localWaterY,
      rx: chosen.r, rz: chosen.r * .86,
      bankDir: new THREE.Vector2(chosen.ux, chosen.uz),
      bankEdge: chosen.shore, dryLift,
    };
  }

  const layout = findWaterLayout();
  // 上岸点与椭圆连接角：让椭圆在该方向正好途经近岸点
  const a0 = Math.atan2(layout.bankDir.x * layout.rx, layout.bankDir.y * layout.rz);
  const ellipsePoint = (angle, i = 0) => {
    const k = i === 1 ? .88 : 1;
    return new THREE.Vector3(
      layout.center.x + Math.sin(angle) * layout.rx * k,
      layout.waterY,
      layout.center.z + Math.cos(angle) * layout.rz * k,
    );
  };
  const edgePoint = new THREE.Vector3(
    layout.center.x + layout.bankDir.x * Math.max(1, layout.bankEdge - .35),
    layout.waterY,
    layout.center.z + layout.bankDir.y * Math.max(1, layout.bankEdge - .35),
  );
  const dryPoint = new THREE.Vector3(
    layout.center.x + layout.bankDir.x * (layout.bankEdge + 1.15),
    layout.waterY + layout.dryLift + .015,
    layout.center.z + layout.bankDir.y * (layout.bankEdge + 1.15),
  );
  const bankTangent = new THREE.Vector3(-layout.bankDir.y, 0, layout.bankDir.x);
  const startPoint = ellipsePoint(a0);

  function pathAt(t, i) {
    const offset = i === 1 ? 43 : 0;
    const cycle = fposmod(t + offset, PERIOD);
    const dryI = dryPoint.clone().addScaledVector(bankTangent, i === 1 ? .62 : 0);
    let pos, land = 0, moving = 1, turning = 0, mode = 'swim';
    if (cycle < 68) {
      const angle = a0 + TAU * (cycle / 68);
      pos = ellipsePoint(angle, i);
      const ahead = ellipsePoint(angle + .04, i);
      const v = ahead.sub(pos);
      turning = -Math.atan2(-v.x, -v.z);
      pos = pos.clone();
      mode = 'swim';
    } else if (cycle < 74) {
      const u = smooth(0, 1, (cycle - 68) / 6);
      pos = startPoint.clone().lerp(edgePoint, u);
      mode = 'approach';
    } else if (cycle < 78) {
      const u = smooth(0, 1, (cycle - 74) / 4);
      pos = edgePoint.clone().lerp(dryI, u);
      land = smooth(.25, .92, u);
      mode = 'land';
    } else if (cycle < 86) {
      const u = (cycle - 78) / 8;
      const wander = Math.sin(u * TAU) * .38;
      pos = dryI.clone().addScaledVector(bankTangent, wander * (i === 1 ? -1 : 1));
      land = 1;
      mode = 'shore';
    } else if (cycle < 90) {
      const u = smooth(0, 1, (cycle - 86) / 4);
      pos = dryI.clone().lerp(edgePoint, u);
      land = 1 - smooth(.1, .82, u);
      mode = 'enter';
    } else {
      const u = smooth(0, 1, (cycle - 90) / 10);
      pos = edgePoint.clone().lerp(startPoint, u);
      mode = 'join';
    }
    return { pos, land, mode, cycle };
  }

  const birds = [];
  function buildBird(index) {
    const root = new THREE.Group();
    root.name = index === 0 ? '天鹅 · 大' : '天鹅 · 小';
    const holder = new THREE.Group();
    holder.scale.setScalar(index === 1 ? .93 : 1);
    root.add(holder);
    const body = new THREE.Mesh(bodyGeo, sharedMat);
    holder.add(body);
    const neck = new THREE.Mesh(neckGeo, sharedMat);
    neck.position.set(0, .117, -.281);
    neck.morphTargetInfluences = [0];
    body.add(neck);
    const head = new THREE.Mesh(headGeo, sharedMat);
    head.position.copy(UPRIGHT);
    neck.add(head);
    const jaw = new THREE.Mesh(jawGeo, sharedMat);
    jaw.position.set(0, -.036, -.077);
    head.add(jaw);
    const wings = [];
    for (let j = 0; j < 2; j++) {
      const wing = new THREE.Mesh(wingGeo[j], sharedMat);
      wing.position.set((2 * j - 1) * .111, .114, -.108);
      body.add(wing);
      wings.push(wing);
    }
    const feet = [];
    for (let j = 0; j < 2; j++) {
      const foot = new THREE.Mesh(footGeo, sharedMat);
      foot.position.set((2 * j - 1) * .081, -.24, .047);
      body.add(foot);
      feet.push(foot);
    }
    const wakeMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uFoam: { value: 0 }, uBeak: { value: new THREE.Vector3(0, 1, 0) } },
      vertexShader: WAKE_VERT, fragmentShader: WAKE_FRAG,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    wakeMats.push(wakeMat);
    const wake = new THREE.Mesh(wakeGeo, wakeMat);
    wake.position.set(0, 0, .56);
    wake.renderOrder = 3;
    body.add(wake);
    for (const m of [body, neck, head, jaw, ...wings, ...feet]) m.frustumCulled = true;
    // 名牌 / 招呼提示
    root.userData.swan = { body, neck, head, jaw, wings, feet, wake, wakeMat, holder };
    root.position.copy(startPoint);
    group.add(root);
    return root;
  }

  const state = {
    elapsed: 0,
    greeted: -1,
    attention: 0,
    gaze: 0,
    listener: new THREE.Vector3(),
    heading: [0, 0],
    yaw: [0, 0],
    callAudio: typeof Audio !== 'undefined' && audioUrl ? new Audio(audioUrl) : null,
    greeting: false,
  };
  if (state.callAudio) {
    state.callAudio.preload = 'auto';
    state.callAudio.volume = .5;
  }
  birds.push(buildBird(0), buildBird(1));

  // 所有比较都在校园模型局部坐标里（PLACES / walk.pose() 的米制坐标），
  // group 与校园模型同位置同缩放，所以先把场景世界坐标转进 group 局部。
  function localOf(obj) {
    obj.updateWorldMatrix(true, false);
    const p = new THREE.Vector3().setFromMatrixPosition(obj.matrixWorld);
    return group.worldToLocal(p);
  }
  function localOffset(root, target) {
    const d = target.clone().sub(root.position);
    d.applyAxisAngle(new THREE.Vector3(0, 1, 0), -root.rotation.y);
    return d;
  }

  function seek(t) {
    state.elapsed = t;
    group.updateMatrixWorld(true);
    for (let i = 0; i < birds.length; i++) {
      const root = birds[i], u = root.userData.swan;
      const path = pathAt(t, i);
      const pos = path.pos;
      root.position.copy(pos);
      // 朝向：游水沿切线；岸上沿活动方向，抬头张望；回岸时朝岸内
      let targetYaw;
      const ahead = pathAt(t + .35, i).pos;
      const dx = ahead.x - pos.x, dz = ahead.z - pos.z;
      const speed = Math.hypot(dx, dz);
      if (speed > .004) targetYaw = Math.atan2(-dx, -dz);
      else targetYaw = state.yaw[i];
      if (path.mode === 'shore' || path.mode === 'land' || path.mode === 'enter') {
        // 岸上时身体朝水面内侧微偏，像在整理羽毛
        const towardWater = Math.atan2(layout.bankDir.x, layout.bankDir.y);
        if (path.mode === 'shore') targetYaw = lerp(targetYaw, towardWater + .5, .55);
      }
      // 平滑转向，避免相位跳变
      let delta = targetYaw - state.yaw[i];
      while (delta > Math.PI) delta -= TAU;
      while (delta < -Math.PI) delta += TAU;
      state.yaw[i] += delta * .09;
      root.rotation.y = state.yaw[i];

      const land = path.land;
      const moving = clamp(speed * 2.4, 0, 1);
      const walk = land * moving;
      const phase = t * 6.76;
      const bodyBob = lerp(.008 * Math.sin(t * 1.29 + 2 * i), .195, land) + .011 * walk * Math.abs(Math.sin(phase));
      u.body.position.y = bodyBob;
      u.body.rotation.x = .017 * Math.sin(.98 * t + i) - .075 * land;
      u.body.rotation.z = .058 * walk * Math.sin(phase);

      const foam = (1 - land) * (path.mode === 'swim' || path.mode === 'approach' || path.mode === 'join' ? 1 : .5);
      u.wakeMat.uniforms.uTime.value = t;
      u.wakeMat.uniforms.uFoam.value = foam;

      const reply = 6 - state.attention;
      const isGreeted = state.greeted === i;
      const alert = isGreeted ? smooth(0, .55, reply) * (1 - smooth(2.8, 4.5, reply)) : 0;
      for (let side = 0; side < 2; side++) {
        const foot = u.feet[side], wing = u.wings[side];
        const leg = phase + Math.PI * side;
        foot.position.y = -.24 + .046 * walk * Math.max(0, Math.sin(leg));
        foot.position.z = .047 + lerp(.14 + .037 * Math.sin(leg * .5), .064 * moving * Math.cos(leg), land);
        foot.rotation.x = lerp(-.37, .075, land);
        const shake = Math.pow(Math.max(0, Math.cos(t * .43 + 2 * i)), 20) + alert * .32;
        wing.rotation.x = -.04 - .024 * Math.sin(t * 1.88 + i) - .21 * shake;
        wing.rotation.y = (2 * side - 1) * (.02 + .14 * shake);
      }
      const neck = u.neck, head = u.head, jaw = u.jaw;
      let yaw = .28 * Math.sin(t * .47 + 3.2 * i) + .14 * Math.sin(t * .89);
      if (alert > 0) yaw = lerp(yaw, state.gaze, alert);
      const nod = Math.pow(Math.max(0, Math.sin(reply * 2.7 - 1.18)), 4) * alert;
      const drink = Math.pow(Math.max(0, Math.sin(t * .23 + 1.17 * i - .66)), 8) * (1 - land) * (1 - alert);
      const bend = clamp(drink + .29 * nod + .055 * (1 + Math.sin(.75 * t + i)), 0, 1);
      neck.rotation.y = yaw;
      if (neck.morphTargetInfluences) neck.morphTargetInfluences[0] = bend;
      head.position.copy(UPRIGHT).lerp(DRINK, bend);
      head.rotation.x = -.09 + .08 * Math.sin(t * .52 + i) - .62 * bend - .23 * nod;
      head.rotation.y = .13 * Math.sin(t * .83 + i) + .36 * alert * yaw;
      let call = 0;
      if (isGreeted) {
        for (const [at, len] of [[.13, .36], [.58, .26]]) call += Math.sin(Math.PI * clamp((reply - at) / len, 0, 1));
      }
      jaw.rotation.x = -.17 * call - .066 * drink;
      const bill = head.localToWorld(new THREE.Vector3(-0.0, -.05, -.181));
      u.body.worldToLocal(bill);
      u.wakeMat.uniforms.uBeak.value.copy(bill);
      if (isGreeted && state.callAudio && !state.callAudio.paused) {
        // 位置声音量用距离近似
        const p = localOf(head), dist = p.distanceTo(state.listener);
        state.callAudio.volume = clamp(1 - dist / 30, .08, .65);
      }
    }
  }

  function candidate(pose, viewCamera) {
    if (!pose || state.attention > 0) return -1;
    const player = new THREE.Vector3(pose.x, pose.y, pose.z);
    if (player.distanceTo(new THREE.Vector3(layout.center.x, layout.waterY, layout.center.z)) > 58) return -1;
    let best = -1, bestScore = .78;
    for (let i = 0; i < birds.length; i++) {
      const wpos = localOf(birds[i].userData.swan.head);
      const target = new THREE.Vector3(pose.x, pose.y + 1.15, pose.z);
      const gap = wpos.distanceTo(target);
      if (gap > 24) continue;
      let facing = 1;
      if (viewCamera?.isPerspectiveCamera) {
        // 相机看校园局部坐标：用 pose 到天鹅的局部方向近似屏幕朝向
        const dir = new THREE.Vector3(Math.sin(pose.bearing * Math.PI / 180), 0, -Math.cos(pose.bearing * Math.PI / 180));
        const to = new THREE.Vector3(wpos.x - pose.x, 0, wpos.z - pose.z).normalize();
        facing = .5 + .5 * dir.dot(to);
        if (dir.dot(to) < -.1) continue;
      }
      const score = facing;
      if (score > bestScore) { bestScore = score; best = i; }
    }
    return best;
  }

  function canGreet(pose, viewCamera) { return candidate(pose, viewCamera) >= 0; }

  function greet(pose, viewCamera) {
    const index = candidate(pose, viewCamera);
    if (index < 0) return false;
    state.greeted = index;
    state.attention = 6.2;
    state.listener.set(pose.x, pose.y + 1.15, pose.z);
    // 计算笔记本地坐标里的视线偏航
    const root = birds[index];
    const local = localOffset(root, state.listener);
    state.gaze = clamp(Math.atan2(-local.x, -local.z), -1.31, 1.31);
    if (state.callAudio) {
      try {
        state.callAudio.pause();
        state.callAudio.currentTime = 0;
        state.callAudio.playbackRate = 1 - .09 * index;
        const p = localOf(root.userData.swan.head);
        state.callAudio.volume = clamp(1 - p.distanceTo(state.listener) / 30, .1, .7);
        state.callAudio.play().catch(() => {});
      } catch {}
    }
    requestRender?.();
    return true;
  }

  let cullAt = 0, cullVisible = true;
  function tick(now, dt) {
    if (now >= cullAt) {
      cullAt = now + 160;
      const pose = walk?.pose?.();
      cullVisible = !pose || !Number.isFinite(pose.x) || Math.hypot(pose.x - layout.center.x, pose.z - layout.center.z) < 125;
      group.visible = cullVisible;
    }
    if (!cullVisible) return;
    const t = now * .001;
    state.attention = Math.max(0, state.attention - dt);
    if (state.attention > 0) {
      const root = birds[state.greeted];
      const local = localOffset(root, state.listener);
      const want = clamp(Math.atan2(-local.x, -local.z), -1.31, 1.31);
      state.gaze += clamp(want - state.gaze, -dt, dt);
    } else if (state.greeted >= 0) {
      state.greeted = -1;
      if (state.callAudio) try { state.callAudio.pause(); } catch {}
    }
    seek(t);
  }

  // 初始摆位（首帧就有天鹅）
  seek(0);

  return {
    group, birds, layout, tick, canGreet, greet,
    get attention() { return state.attention; },
    get greeted() { return state.greeted; },
    /** 供交互排序使用的天鹅世界坐标（离玩家最近） */
    nearestPose(pose) {
      let best = null, bd = Infinity;
      for (const bird of birds) {
        const p = localOf(bird.userData.swan.head);
        const d = Math.hypot(p.x - pose.x, p.z - pose.z);
        if (d < bd) { bd = d; best = { x: bird.position.x, y: bird.position.y, z: bird.position.z, distance: d }; }
      }
      return best;
    },
    debug() { return { center: layout.center.toArray(), rx: layout.rx, rz: layout.rz, waterY: layout.waterY, bankEdge: layout.bankEdge, edge: edgePoint.toArray(), dry: dryPoint.toArray() }; },
  };
}
