import * as THREE from 'three';
import RAPIER from '../libs/rapier/rapier.mjs';

const WATER = /湖水$|湿地水$|景观池塘灰绿水$/;
const SURFACE = /墙|幕墙|玻璃|屋[面顶盖]|地[面砖形毯]|铺装|台阶|踏步|楼梯|基座|侧石|栏杆|道路|路网|步道|草[坪地坡面]|栈道|桥|停车|球场|硬化|石材|护岸|岸坡|围栏|石台|立柱|柱身|构件|门扇|车库|landscape|site_base|road|paving|boardwalk/i;
const DECAL = /车位标线|车道黄|斑马线|接缝|压缝|窗框|窗扇|窗台板|百叶|盲道凸|过街标线|球场线|雪|灯泡|草叶|[国旗]|校名字符|标牌文字/;
const CENTER = .88, EYE = 1.68, SKIN = .025;
const IDENTITY = {x: 0, y: 0, z: 0, w: 1};

export async function createCampusPhysics(campus, treeRows = [], groundAt) {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const model = campus.model;
  const picked = new Set(campus.pick.meshes);
  const origin = model.position.clone();
  const scale = campus.scale;
  const inv = model.matrixWorld.clone().invert();
  const matrix = new THREE.Matrix4(), point = new THREE.Vector3();
  const floors = new Set(), water = new Set();
  let colliders = 0, triangles = 0;
  function addMesh(mesh, isWater) {
    const a = mesh.geometry.attributes.position, idx = mesh.geometry.index;
    if (a.count < 3) return;
    matrix.multiplyMatrices(inv, mesh.matrixWorld);
    const vertices = new Float32Array(a.count * 3);
    for (let i = 0; i < a.count; i++) point.fromBufferAttribute(a, i).applyMatrix4(matrix).toArray(vertices, i * 3);
    const indices = Uint32Array.from({ length: idx?.count ?? a.count }, (_, i) => idx ? idx.getX(i) : i);
    if (indices.length < 3 || indices.length % 3) return;
    const desc = RAPIER.ColliderDesc.trimesh(vertices, indices, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES_TWO_SIDED);
    if (isWater) desc.setSensor(true);
    const collider = world.createCollider(desc);
    if (isWater) water.add(collider.handle);
    if (/^(landscape__|site_base|学院湖畔连体草坡__)/.test(mesh.userData.name || mesh.name)) floors.add(collider.handle);
    triangles += indices.length / 3;
    colliders++;
  }
  model.traverse(mesh => {
    if (!mesh.isMesh || !mesh.visible) return;
    const name = mesh.userData.name || mesh.name;
    if (WATER.test(name)) { addMesh(mesh, true); return; }
    if (DECAL.test(name) || /模型底座|仅渲染用/.test(name)) return;
    if (picked.has(mesh) || SURFACE.test(name)) addMesh(mesh, false);
  });
  let trunks = 0;
  for (const [x, z, y, width, height, , reference = 1.8] of treeRows) {
    const ground = groundAt?.(x, z);
    const h = y + height - reference;
    if (ground === undefined || h < 3) continue;
    const radius = THREE.MathUtils.clamp(width * .038, .13, .36);
    const trunk = Math.min(2.3, h * .40);
    world.createCollider(RAPIER.ColliderDesc.cylinder(trunk * .5, radius).setTranslation(x, ground + trunk * .5, z));
    trunks++;
  }
  const player = world.createCollider(RAPIER.ColliderDesc.capsule(.55, .33).setTranslation(0, 200, 0));
  const controller = world.createCharacterController(SKIN);
  const cameraBall = new RAPIER.Ball(.23);
  const shoeShapes = new Map();
  controller.setMaxSlopeClimbAngle(Math.PI * .255);
  controller.setMinSlopeSlideAngle(Math.PI * .30);
  world.step();
  let airborne;
  const toX = x => (x - origin.x) / scale;
  const toY = y => (y - origin.y) / scale;
  const toZ = z => (z - origin.z) / scale;
  const solid = c => !water.has(c.handle);
  const isWater = c => water.has(c.handle);

  function rayY(x, z, y, depth, filter) {
    if (depth <= 0) return;
    const ray = new RAPIER.Ray({x: toX(x), y: toY(y), z: toZ(z)}, {x: 0, y: -1, z: 0});
    const hit = world.castRayAndGetNormal(ray, depth / scale, false, undefined, undefined, player, undefined, filter);
    if (hit) return y - hit.timeOfImpact * scale;
  }

  return {
    stats: { colliders, triangles, trunks },
    terrain(x, z, top) { return rayY(x, z, top, top - origin.y + 60 * scale, c => floors.has(c.handle)); },
    support(x, z, top, depth = 240 * scale) { return rayY(x, z, top, depth, solid); },
    water(x, z, top, depth) { return rayY(x, z, top, depth, isWater); },
    clearAt(x, floor, z) {
      const center = {x: toX(x), y: toY(floor) + CENTER + SKIN * 2, z: toZ(z)};
      return !world.intersectionWithShape(center, IDENTITY, player.shape, undefined, undefined, player, undefined, solid);
    },
    move(eyePosition, eyeHeight, dx, dy, dz, inFlight) {
      if (airborne !== inFlight) {
        airborne = inFlight;
        if (inFlight) {
          controller.disableAutostep();
          controller.disableSnapToGround();
        } else {
          controller.enableAutostep(.32, .18, false);
          controller.enableSnapToGround(.19);
        }
      }
      const eye = eyeHeight ?? EYE;
      player.setTranslation({x: toX(eyePosition.x), y: toY(eyePosition.y) - eye + CENTER, z: toZ(eyePosition.z)});
      controller.computeColliderMovement(player, {x: dx / scale, y: dy / scale, z: dz / scale},
        RAPIER.QueryFilterFlags.EXCLUDE_SENSORS);
      const result = controller.computedMovement();
      let ceiling = false;
      if (dy > 0) {
        for (let i = 0; i < controller.numComputedCollisions(); i++) {
          if (controller.computedCollision(i).normal1.y < -.45) { ceiling = true; break; }
        }
      }
      return { x: result.x * scale, y: result.y * scale, z: result.z * scale, grounded: controller.computedGrounded(), ceiling };
    },
    soleCorrection(center, rotation, worldScale) {
      const stature = Math.round(worldScale / scale * 1000) / 1000;
      if (!shoeShapes.has(stature)) {
        shoeShapes.set(stature, new RAPIER.Cuboid(.061 * stature, .006 * stature, .136 * stature));
      }
      const start = {x: toX(center.x), y: toY(center.y) + .34, z: toZ(center.z)};
      const hit = world.castShape(start, rotation, {x: 0, y: -1, z: 0}, shoeShapes.get(stature),
        .005, .60, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, player);
      if (hit) return (.34 - hit.time_of_impact) * scale;
    },
    clipCamera(from, desired) {
      const start = {x: toX(from.x), y: toY(from.y), z: toZ(from.z)};
      const motion = {x: (desired.x - from.x) / scale, y: (desired.y - from.y) / scale, z: (desired.z - from.z) / scale};
      const hit = world.castShape(start, IDENTITY, motion, cameraBall, .05, 1, true,
        RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, player);
      if (hit) desired.lerp(from, 1 - Math.max(0, hit.time_of_impact - .02));
      return desired;
    },
  };
}
