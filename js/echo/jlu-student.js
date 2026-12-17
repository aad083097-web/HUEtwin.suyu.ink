// JLU Campus 学生 NPC：模型直接用原游戏导出的 assets/jlu/npc/jlu-student.glb
// （Godot 4.7.2 从 game/actor/student.res 导出，21 根骨骼、36,811 顶点、70,936 三角面（运行时使用顶点聚类减面版：14,625 顶点、34,064 三角面）），
// 姿态算法移植自 game/actor/student.gd 的 pose()（GPL-3.0-only，见 assets/jlu/CREDITS.md）。
// 支持：walk / run（由速度驱动）、scan（手机扫码）、sit（坐下）、ride / mount（上下车）。
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';

const UP = new THREE.Vector3(0, 1, 0);
const RIGHT = new THREE.Vector3(1, 0, 0);
const BACK = new THREE.Vector3(0, 0, 1);
const DOWN = new THREE.Vector3(0, -1, 0);
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const fposmod = (x, m) => ((x % m) + m) % m;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const qAxis = (axis, angle) => new THREE.Quaternion().setFromAxisAngle(axis, angle);
const qUp = a => qAxis(UP, a);
const qRight = a => qAxis(RIGHT, a);
const qBack = a => qAxis(BACK, a);
const qMul = (a, b) => a.clone().multiply(b);
const qRot = (q, v) => v.clone().applyQuaternion(q);
const qSlerp = (a, b, t) => a.clone().slerp(b, t);
const qAlign = dir => new THREE.Quaternion().setFromUnitVectors(DOWN, dir.clone().normalize());
const alignScale = (q, y) => ({ q, s: V(1, y, 1) });

function joint(a, b, L, H, pole) {
  const reach = b.clone().sub(a);
  const r = Math.max(reach.length(), .025);
  const v = reach.clone().divideScalar(r);
  const d = clamp((L * L - H * H + r * r) / (2 * r), 0, L);
  const offset = Math.sqrt(Math.max(0, L * L - d * d));
  const e = pole.clone().addScaledVector(v, -pole.dot(v));
  if (e.lengthSq() < 1e-10) e.set(0, 1, 0);
  e.normalize();
  return a.clone().addScaledVector(v, d).addScaledVector(e, offset);
}

function slerpDir(a, b, t) {
  const start = a.clone().normalize();
  const end = b.clone().normalize();
  if (t <= 0) return start;
  if (t >= 1) return end;
  const q = new THREE.Quaternion().setFromUnitVectors(start, end);
  const part = new THREE.Quaternion().slerpQuaternions(new THREE.Quaternion(), q, t);
  return start.applyQuaternion(part);
}

// ── JLU 导出的骨骼名与索引（顺序与 student.gd 的 NAMES 完全一致）────────────────
export const BONE_NAMES = ['Hips', 'Chest', 'Head', 'ThighL', 'CalfL', 'ShoeL', 'SleeveL', 'ForearmL', 'FingersL', 'GraspL',
  'ThighR', 'CalfR', 'ShoeR', 'SleeveR', 'ForearmR', 'FingersR', 'GraspR', 'Mobile', 'CurlL', 'CurlR', 'Daypack'];

const PALETTE = [
  [0x638d9a, 0x3d484f, 0x4b6046], [0xb66450, 0x445565, 0x403936], [0x4c7469, 0x686258, 0xb7863d],
  [0x8671a8, 0x3c505f, 0x4c6e71], [0xdd9a68, 0x445565, 0x403936], [0x638d9a, 0x5b6775, 0x806854],
  [0xd6b98a, 0x4f5d66, 0x4b6046], [0xc2788d, 0x595b60, 0x365752], [0x89a0a8, 0x474b55, 0x6b4d40],
];

let templatePromise = null;
function loadTemplate(url) {
  if (!templatePromise) {
    templatePromise = new GLTFLoader().loadAsync(url).then(gltf => {
      const root = gltf.scene;
      root.updateMatrixWorld(true);
      const mesh = root.getObjectByProperty('isSkinnedMesh', true);
      if (!mesh) throw new Error('JLU 学生模型缺少骨骼网格');
      // 给所有克隆共用一份服装材质；顶点色来自原模型烘焙（含条纹/水壶/手机自发光等）。
      const mat = new THREE.MeshStandardMaterial({
        name: 'JLU Student · 顶点色布料', vertexColors: true, roughness: .78, metalness: 0, side: THREE.FrontSide,
      });
      root.traverse(node => {
        if (node.isMesh) {
          node.material = mat;
          node.frustumCulled = true;
          node.castShadow = true;
          node.receiveShadow = false;
        }
      });
      return { root, mat };
    });
  }
  return templatePromise;
}

export async function loadJluStudentTemplate(url) {
  return loadTemplate(url);
}

/** 一个可独立摆姿的 JLU 学生实例。root 朝向 -Z（与模型正面一致）。 */
export class JluStudent {
  constructor(template, options = {}) {
    this.template = template;
    this.root = new THREE.Group();
    this.root.name = options.name || 'JLU 学生';
    this.figure = clone(template.root);
    this.mesh = this.figure.getObjectByProperty('isSkinnedMesh', true);
    // 可选换色：给材质乘一层轻微色调；克隆材质避免互相影响
    const idx = options.look ?? 0;
    const cloth = template.mat.clone();
    // 服装三色（上衣/裤/包）取 JLU ambience.gd 的 CLOTH 调色盘；顶点色是线性的，这里只做轻染色
    const pal = PALETTE[((idx % PALETTE.length) + PALETTE.length) % PALETTE.length];
    const tint = new THREE.Color(pal[0]).lerp(new THREE.Color(0xffffff), .72);
    cloth.color.copy(tint);
    this.mesh.material = cloth;
    this.mesh.frustumCulled = true;
    if (!this.mesh.geometry.boundingSphere) this.mesh.geometry.computeBoundingSphere();
    if (this.mesh.boundingSphere == null) {
      this.mesh.boundingSphere = this.mesh.geometry.boundingSphere.clone();
      this.mesh.boundingSphere.radius += .55;
    }
    this.mesh.skeleton.pose();
    this.root.add(this.figure);
    this.figure.scale.setScalar(options.scale ?? .95);
    this.bones = BONE_NAMES.map(name => this.figure.getObjectByName(name));
    if (this.bones.some(b => !b)) console.warn('[JLU 学生] 骨骼缺失', this.bones.map((b, i) => b ? null : BONE_NAMES[i]).filter(Boolean));
    this.mode = 'idle';
    this.pose('idle', 0, 0, 0, 0, 0, 0);
  }

  setPart(i, p, q = null, s = null) {
    const bone = this.bones[i];
    if (!bone) return;
    bone.position.copy(p);
    if (q) bone.quaternion.copy(q);
    else bone.quaternion.identity();
    if (s) bone.scale.copy(s);
    else bone.scale.set(1, 1, 1);
  }
  hidePart(i, p) {
    const bone = this.bones[i];
    if (!bone) return;
    bone.position.copy(p);
    bone.quaternion.identity();
    bone.scale.set(.0001, .0001, .0001);
  }
  leg(i, side, hip, ankle, rotQ, spread) {
    const edge = hip.distanceTo(ankle) - .854;
    const extra = .25 * (edge + Math.sqrt(edge * edge + .000064));
    const knee = joint(hip, ankle, .442 + extra, .415 + extra, V(side * spread, 0, -1));
    const thighAxis = knee.clone().sub(hip);
    const calfAxis = ankle.clone().sub(knee);
    this.setPart(i, hip, qAlign(thighAxis), V(1, thighAxis.length() / .442, 1));
    this.setPart(i + 1, knee, qAlign(calfAxis), V(1, calfAxis.length() / .415, 1));
    this.setPart(i + 2, ankle, rotQ);
  }
  fingers(i, s, wrist, rotation, curl = 0) {
    this.setPart(i + 5, wrist, rotation);
    this.setPart(s < 0 ? 18 : 19, wrist.clone().add(qRot(rotation, V(0, -.083, 0))), qMul(rotation, qBack(-s * curl)));
  }
  arm(i, s, shoulder, wrist, bend, handToGrip, grip, bar, isPhone, sit) {
    const elbow = joint(shoulder, wrist, .293, .261, V(s * lerp(.21, .61, bend), -.32, 1));
    const humerus = elbow.clone().sub(shoulder);
    const forearm = wrist.clone().sub(elbow);
    const forearmBasis = qAlign(forearm);
    this.setPart(i + 3, shoulder, qAlign(humerus), V(1, humerus.length() / .293, 1));
    this.setPart(i + 4, elbow, forearmBasis, V(1, forearm.length() / .261, 1));
    if (handToGrip > .51 || isPhone) {
      this.hidePart(i + 5, wrist);
      this.hidePart(s < 0 ? 18 : 19, wrist);
    } else {
      const palm = qMul(qRight(1.357), qUp(s * 1.444));
      this.fingers(i, s, wrist, qSlerp(forearmBasis, palm, sit));
    }
    if (handToGrip > .51) {
      const fwd = forearm.clone().normalize();
      const pos = wrist.clone().addScaledVector(fwd, .048).add(V(0, -.018, 0)).lerp(grip, smooth(.51, 1, handToGrip));
      this.setPart(i + 6, pos, bar);
    } else {
      this.hidePart(i + 6, wrist);
    }
  }

  /** 与 student.gd 同名的姿态入口：mode 支持 idle/walk/scan/sit/ride/mount */
  pose(mode = 'idle', phase = 0, gait = 0, speed = 0, steer = 0, lean = 0, clock = 0) {
    this.mode = mode;
    if (!Number.isFinite(clock)) clock = 0;
    if (!Number.isFinite(gait)) gait = 0;
    if (!Number.isFinite(phase)) phase = 0;
    if (!Number.isFinite(speed)) speed = 0;
    if (!Number.isFinite(steer)) steer = 0;
    if (!Number.isFinite(lean)) lean = 0;
    phase = clamp(phase, 0, 1);
    const walk = mode === 'walk' || mode === 'idle';
    const run = walk ? smooth(2.25, 4.35, speed) : 0;
    const pace = walk ? smooth(.027, 1.01, speed) : 0;
    const cycle = mode === 'ride' || mode === 'mount';
    const mount = mode === 'mount' ? phase : (cycle ? 1 : 0);
    const bike = smooth(.13, .96, mount);
    const transfer = smooth(0, 1, mount);
    const seated = mode === 'sit';
    const sit = seated ? smooth(.08, .94, phase) : 0;
    const squat = Math.sin(sit * Math.PI);
    const approach = seated ? smooth(0, .39, phase) : 0;
    const scan = mode === 'scan';
    const reach = scan ? smooth(.125, .398, phase) * (1 - smooth(.69, .91, phase)) : 0;
    const take = scan ? smooth(.013, .15, phase) * (1 - smooth(.89, .983, phase)) : 0;
    const breathing = .74 * Math.sin(clock * 1.91 + .23 * Math.sin(clock * .34)) + .26 * Math.sin(clock * 2.46);
    const idle = walk ? (1 - pace) : 0;
    const pause = idle * (.68 * Math.sin(clock * .854) + .32 * Math.sin(clock * 1.553 + .47));
    const seatRest = smooth(.8, 1, sit) * Math.sin(clock * .74 + .32);
    const cadence = smooth(.4, 2.95, speed) * bike;
    const glanceTime = fposmod(clock + 1.6, 11.3);
    const attention = (smooth(2.1, 2.8, glanceTime) - smooth(4.2, 5.06, glanceTime))
      - .58 * (smooth(7.8, 8.55, glanceTime) - smooth(9, 9.65, glanceTime));
    const rolling = pace * Math.sin(gait - .26);
    const sway = pace * Math.cos(gait - .26);
    const crank = Math.sin(gait) * smooth(.28, 2.2, speed) * bike;
    const wobble = cycle ? Math.sin(mount * Math.PI) : 0;
    const hip = V(.003 * Math.sin(clock * 1.7) + .029 * rolling + .022 * pause,
      .932 + .0027 * breathing - .003 * Math.abs(pause), .006 * pause);
    hip.y += pace * (-.046 - .023 * Math.cos(2 * gait - .23) + .004 * Math.sin(4 * gait - .19)
      + run * (-.012 - .028 * Math.cos(2 * gait - .62)));
    hip.z += pace * .018;
    if (seated) {
      const stepBeat = Math.sin(approach * TAU);
      hip.set(.005 * seatRest + .032 * stepBeat,
        lerp(.932, .562, sit) - .017 * Math.abs(stepBeat) - .007 * Math.sin(sit * Math.PI * 1.12),
        lerp(-.415, -.064, sit) + .045 * squat);
    } else if (cycle) {
      hip.set(-.069 * wobble + .011 * crank,
        .932 + .034 * bike - .032 * wobble + .003 * cadence * Math.cos(2 * gait - .75), .189 * bike);
    }
    const hipsQ = qMul(qUp(.113 * sway + .033 * crank + .025 * pause), qBack(-.034 * rolling + .017 * crank - .025 * pause));
    const yaw = -.109 * sway + .29 * steer * bike + .205 * reach + .052 * pause + .047 * seatRest + .028 * cadence * Math.sin(gait - .8);
    const pitch = -.027 - .022 * pace - .22 * run - .412 * bike - .181 * sit - .59 * squat - .102 * reach
      + .013 * breathing + .014 * seatRest - .022 * cadence + .012 * Math.sin(gait * 2 + .4) * pace;
    const roll = -.022 * rolling - .015 * crank + .012 * Math.sin(clock * 1.7) + .032 * wobble + .022 * pause + .017 * seatRest;
    const thorax = qMul(qMul(qUp(yaw), qBack(roll)), qRight(pitch));
    const upper = hip.clone().add(qRot(thorax, V(0, .05 + .003 * breathing, 0)));
    const neck = upper.clone().add(qRot(thorax, V(0, .51, -.023)));
    const glance = (.085 * Math.sin(clock * .71) * Math.cos(clock * .31) + .296 * attention * (idle + sit)) * (1 - pace) * (1 - reach);
    const look = qMul(qMul(qUp(glance - .285 * reach + .65 * steer * bike + .035 * sway),
      qRight(pitch * .31 - .37 * reach - .072 + .016 * Math.sin(clock * 1.79) + .043 * attention * idle + .023 * seatRest + .014 * pace * Math.sin(2 * gait - .21))),
      qBack(.023 * pause - .38 * lean * bike));
    this.setPart(0, hip, hipsQ);
    this.setPart(1, upper, thorax);
    this.setPart(2, neck, look);
    const motion = pace * (1 + .5 * run);
    const shift = V(0, .405 + .006 * Math.cos(gait * 2 - .85) * motion, .11);
    const pack = qMul(qBack(.028 * pace * Math.sin(gait - .77) + crank * .019), qRight(-.019 * motion * (1 + Math.sin(2 * gait - .16))));
    this.setPart(20, upper.clone().add(qRot(thorax, shift)), qMul(thorax, pack));
    const phoneOn = scan && phase > .118 && phase < .917;
    const mobile = V(.221, 1.008, -.034).lerp(V(.143, 1.304, -.391), reach)
      .addScaledVector(V(.087, -.046, -.112), Math.sin(Math.PI * reach));
    mobile.y += .004 * Math.sin(clock * 3.5);
    const screen = qMul(qUp(-.527 * reach), qRight(.15 - .58 * reach));
    if (phoneOn) this.setPart(17, mobile, screen);
    else this.hidePart(17, hip);

    for (let i = 0; i < 2; i++) {
      const s = i * 2 - 1;
      const b = 3 + 7 * i;
      const hipSide = hip.clone().add(qRot(hipsQ, V(.093 * s, 0, 0)));
      const shoulder = upper.clone().add(qRot(thorax, V(.195 * s, .443 + s * (.007 * rolling + .005 * pause), 0)));
      let ankle = V(.133 * s, .083, -.047 * s);
      let shoeAngle = 0, kneePole = .08, footTurn = 0;
      if (walk && pace > 0) {
        // 与原版 student.gd 一致：i=0（左腿）滞后半周期，与右臂同相，避免顺拐
        const t = fposmod(gait / TAU + (i === 0 ? .5 : 0), 1);
        const splay = lerp(.133, .077, pace);
        const stride = lerp(1.40, 2.7, run);
        const legGap = lerp(.374, .419, run);
        const stance = 2 * legGap / stride;
        const swing = clamp((t - stance) / (1 - stance), 0, 1);
        const airborne = Math.sin(Math.PI * swing);
        let z;
        if (t < stance) z = lerp(-legGap, legGap, t / stance);
        else z = legGap * Math.cos(Math.PI * swing);
        z += stride * (1 - stance) * swing * (1 - swing) * (1 - 2 * swing) * Math.exp(-22 * swing * (1 - swing));
        const lift = airborne * (.106 + run * .188) * (.995 + .426 * Math.cos(Math.PI * swing));
        const heel = .203 - .069 * run;
        const toe = -.308 - .197 * run;
        const support = clamp(t / stance, 0, 1);
        shoeAngle = heel * (1 - smooth(0, .267, support)) + toe * smooth(.64, 1, support);
        if (t >= stance) shoeAngle = lerp(toe, heel, smooth(.24, .98, swing)) - (.315 + .49 * run) * airborne * (1 - swing);
        shoeAngle *= pace;
        const rock = Math.max(-Math.sin(shoeAngle) * .187 - .011, Math.sin(shoeAngle) * .055 - .005);
        ankle.set(s * (splay + .012 * airborne), .081 + Math.max(rock, pace * lift), lerp(ankle.z, z, pace));
        const edge = V(0, -.079, shoeAngle > 0 ? .054 : -.165);
        const rocker = edge.clone().sub(qRot(qRight(shoeAngle), edge));
        ankle.z += rocker.z * clamp(1 - airborne * 1.65, 0, 1);
        footTurn = .21 * airborne - .064 * support;
        kneePole += .024 * airborne;
      } else if (cycle) {
        const pedal = V(s * .133, .306 + s * .167 * Math.cos(gait), .062 - s * .167 * Math.sin(gait));
        shoeAngle = -.064 - .146 * s * Math.sin(gait);
        const shoe = pedal.clone().add(qRot(qRight(shoeAngle), V(0, .08, .119)));
        const xfer = s < 0 ? smooth(.54, .986, mount) : smooth(.151, .797, mount);
        const travel = V(.64, 0, -.1).multiplyScalar(transfer);
        if (s > 0) {
          ankle.addScaledVector(travel, -(1 - smooth(.151, .469, mount)));
          ankle = ankle.lerp(shoe, xfer).addScaledVector(V(.169, .531, -.158), Math.sin(xfer * Math.PI));
          kneePole = .14 + .44 * Math.sin(Math.PI * xfer);
        } else {
          const shiftFoot = smooth(.002, .159, mount);
          ankle.add(V(.097 * shiftFoot, .042 * Math.sin(Math.PI * shiftFoot), .04 * shiftFoot)).sub(travel);
          ankle = ankle.lerp(shoe, xfer).addScaledVector(V(0, .114, -.061), Math.sin(Math.PI * xfer));
          kneePole = .19;
        }
        shoeAngle *= xfer;
      } else if (seated) {
        const planted = s < 0 ? smooth(0, .222, phase) : smooth(.178, .389, phase);
        ankle.set(.137 * s, .083 + .066 * Math.sin(Math.PI * planted), -.42 - .035 * s + .275 * (planted - approach));
        kneePole = .124;
      }
      const rot = qMul(qUp(footTurn - s * .084 * (1 - bike)), qRight(shoeAngle));
      this.leg(b, s, hipSide, ankle, rot, kneePole);
      let wrist = V(s * (.255 + .006 * Math.sin(clock * 1.7)) + .02 * pause, .918 + .006 * pause * s,
        -.039 - .009 * breathing - .012 * s * pause);
      if (walk) {
        const angle = -s * Math.cos(gait - .17) * (.39 + .345 * run) - .117 - .137 * run + .035 * s * Math.sin(2 * gait - .5);
        const liftArm = qRot(qMul(qBack(s * (.149 + .11 * run)), qRight(angle)), DOWN);
        const swingArm = qRot(qMul(qBack(-s * .018), qRight(angle + .406 + .886 * run + .086 * s * Math.sin(gait + .31))), DOWN);
        let lift = liftArm, swing = swingArm;
        if (pace < 1) {
          const resting = joint(shoulder, wrist, .293, .261, V(s * .21, -.32, 1));
          // 原版 shoulder.direction_to(resting).slerp(lift_arm, pace)：从“肩→静止手位”方向平滑过渡到摆臂方向；
          // 之前误在 slerp 后取反，导致手臂朝上且左右同相（顺拐）。
          lift = slerpDir(resting.clone().sub(shoulder), liftArm, pace);
          swing = slerpDir(wrist.clone().sub(resting), swingArm, pace);
        }
        const elbow = shoulder.clone().addScaledVector(lift, .293);
        wrist = elbow.clone().addScaledVector(swing, .261);
        const foreBasis = qAlign(wrist.clone().sub(elbow));
        this.setPart(b + 3, shoulder, qAlign(elbow.clone().sub(shoulder)));
        this.setPart(b + 4, elbow, foreBasis);
        this.fingers(b, s, wrist, qMul(foreBasis, qRight(-.085 * pace + .049 * Math.sin(gait + .46) * pace)),
          .092 * pace + .84 * run + .054 * idle);
        this.hidePart(b + 6, wrist);
        continue;
      }
      const bar = qUp(steer);
      let grip = V(0, 1.087, -.416).add(qRot(bar, V(s * .267, 0, .084)));
      let grasp = 0;
      if (cycle) {
        grasp = s < 0 ? smooth(.05, .71, mount) : smooth(.245, .86, mount);
        grip.addScaledVector(V(.64, 0, -.1), 1 - transfer);
        const aim = grip.clone().add(V(s * .008, .057, .044));
        wrist = wrist.lerp(aim, grasp).addScaledVector(V(.03 * s, .083, 0), Math.sin(Math.PI * grasp));
      } else if (seated) {
        wrist.z -= .415 * (1 - sit);
        const armTime = smooth(.075, .94, phase);
        wrist = wrist.lerp(V(s * .113, .639, -.314 + .009 * seatRest * s), armTime)
          .addScaledVector(V(.036 * s, .106, -.289), squat);
      } else if (scan && i === 1) {
        const handAnchor = mobile.clone().add(qRot(screen, V(.046, -.064, -.017)));
        wrist = wrist.lerp(handAnchor, take);
      }
      this.arm(b, s, shoulder, wrist, Math.max(run, Math.max(grasp, sit)), grasp, grip, bar, phoneOn && i === 1, smooth(.6, .95, sit));
    }
    this.mesh.skeleton?.update();
  }
}

/** 批量加载模板并返回工厂 */
export async function createJluStudentFactory(url) {
  const template = await loadTemplate(url);
  return {
    create(options) { return new JluStudent(template, options); },
  };
}
