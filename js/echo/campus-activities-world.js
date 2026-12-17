// 河工大活力校园活动 3D 轻量建模模块
// 采用低多边形 + 多巴胺青春配色 + 柔和自发光 + 流畅动态动画，总面数极低、零加载卡顿。
import * as THREE from 'three';
import {coatGlass} from '../rain-finish.js';
import {
  CHECKIN_STAMPS, CONCERT_STAGES, PLAYGROUND_SPOTS, THIEF_WAYPOINTS,
} from './campus-activities-data.mjs';
import { nameTag } from './scene.js?v=20261217-jlu16';
import { makePackCharacter } from './packCharacter.js';
import { makeElectricScooter } from './electric-scooter.js';
import { SCOOTER_RIG } from '../ride-tuning.mjs';
import { registerExtraLight } from '../quality-lights.js?v=20261217-jlu16';
import { SHUTTLE_MAIN } from './shuttle-loop.mjs';
import { buildAnimateOptions, AVATAR_MODES } from './avatar-pose.mjs';
import { mergeStaticGroup, mergeBakedStatic } from '../static-merge.js?v=20261217-jlu16';

const scratchObject = new THREE.Object3D();

const PALETTE = {
  coral: 0xff6b6b,
  mint: 0x38d9a9,
  lemon: 0xffd43b,
  sky: 0x4dabf7,
  pink: 0xf783ac,
  violet: 0xb197fc,
  orange: 0xff922b,
  white: 0xf8fafc,
  ink: 0x1e293b,
  wood: 0xd8a47f,
  gold: 0xffc93c,
};

function mat(color, { roughness = 0.48, metalness = 0.08, emissive = 0x000000, emissiveIntensity = 0, transparent = false, opacity = 1, side = THREE.FrontSide } = {}) {
  return new THREE.MeshStandardMaterial({
    color, roughness, metalness, emissive, emissiveIntensity, transparent, opacity, side,
  });
}

function addBox(parent, material, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), material);
  m.position.set(x, y, z);
  if (rx || ry || rz) m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}

function addCyl(parent, material, x, y, z, rt, rb, h, seg = 12, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), material);
  m.position.set(x, y, z);
  if (rx || ry || rz) m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}

// 1. 青春地标打卡柱（Check-in Totem）
function buildCheckinTotem(stamp) {
  const g = new THREE.Group();
  const accentHex = parseInt(stamp.color.replace('#', ''), 16);
  const whiteMat = mat(PALETTE.white, { roughness: 0.35 });
  const accentMat = mat(accentHex, { roughness: 0.35, emissive: accentHex, emissiveIntensity: 0.25 });
  const goldMat = mat(PALETTE.gold, { roughness: 0.28, metalness: 0.35, emissive: 0xffb703, emissiveIntensity: 0.5 });

  // 双层圆润底座
  addCyl(g, whiteMat, 0, 0.1, 0, 0.68, 0.78, 0.2, 16);
  addCyl(g, accentMat, 0, 0.24, 0, 0.52, 0.58, 0.1, 16);
  // 主立柱 + 白色装饰环
  addCyl(g, whiteMat, 0, 1.15, 0, 0.16, 0.2, 1.75, 12);
  addCyl(g, accentMat, 0, 1.55, 0, 0.21, 0.21, 0.18, 12);
  // 顶部浮标（宝石/星环）与地面呼吸光圈由 10 个打卡柱共用 InstancedMesh，见 createActivitiesWorld

  const tag = nameTag(stamp.short, { compact: true, color: stamp.color, sub: '地标打卡' });
  tag.position.y = 3.15;
  g.add(tag);

  g.userData = { stamp, accentHex, goldHex: PALETTE.gold, accentMat, goldMat, stamped: false, gold: false };
  return g;
}

// 2. 操场彩虹青春起跑拱门 + 彩色三角拉旗
function buildRunArch() {
  const g = new THREE.Group();
  const whiteMat = mat(PALETTE.white, { roughness: 0.35 });
  const coralMat = mat(PALETTE.coral, { roughness: 0.35, emissive: PALETTE.coral, emissiveIntensity: 0.22 });
  const mintMat = mat(PALETTE.mint, { roughness: 0.35, emissive: PALETTE.mint, emissiveIntensity: 0.22 });
  const lemonMat = mat(PALETTE.lemon, { roughness: 0.35, emissive: PALETTE.lemon, emissiveIntensity: 0.25 });
  const skyMat = mat(PALETTE.sky, { roughness: 0.35, emissive: PALETTE.sky, emissiveIntensity: 0.22 });

  // 左右立柱与配重底座
  for (const sx of [-2.4, 2.4]) {
    addBox(g, whiteMat, sx, 0.22, 0, 0.9, 0.44, 0.9);
    addCyl(g, sx < 0 ? coralMat : skyMat, sx, 1.85, 0, 0.22, 0.26, 3.0, 12);
    addCyl(g, whiteMat, sx, 2.6, 0, 0.26, 0.26, 0.22, 12);
  }
  // 顶部彩虹弧形拱顶（三段多彩圆环弧）
  const archColors = [coralMat, lemonMat, mintMat];
  archColors.forEach((m, i) => {
    const torus = new THREE.Mesh(new THREE.TorusGeometry(2.4 + i * 0.16, 0.11, 8, 24, Math.PI), m);
    torus.position.y = 3.25;
    g.add(torus);
  });
  // 横幅灯箱
  addBox(g, whiteMat, 0, 3.55, 0, 3.8, 0.56, 0.22);
  addBox(g, lemonMat, 0, 3.55, 0.12, 3.5, 0.36, 0.04);

  // 飘动三角彩旗：9 面旗共用一份几何与 InstancedMesh，每帧只更新实例矩阵
  const flags = [];
  const flagPalette = [PALETTE.coral, PALETTE.lemon, PALETTE.mint, PALETTE.sky, PALETTE.pink];
  const flagMesh = new THREE.InstancedMesh(
    new THREE.ConeGeometry(0.16, 0.36, 3),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.08 }),
    9
  );
  flagMesh.name = '彩旗';
  flagMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < 9; i++) {
    const t = -2.0 + i * 0.5;
    const base = new THREE.Vector3(t, 3.12 - Math.abs(t) * 0.06, 0);
    flagMesh.setColorAt(i, new THREE.Color(flagPalette[i % flagPalette.length]));
    scratchObject.position.copy(base);
    scratchObject.rotation.set(Math.PI, 0, 0);
    scratchObject.scale.set(1, 1, 1);
    scratchObject.updateMatrix();
    flagMesh.setMatrixAt(i, scratchObject.matrix);
    flags.push({ index: i, position: base });
  }
  flagMesh.instanceColor.needsUpdate = true;
  flagMesh.instanceMatrix.needsUpdate = true;
  flagMesh.computeBoundingSphere();
  g.add(flagMesh);

  const tag = nameTag('青春校园跑', { compact: true, color: '#ff6b6b', sub: '限时冲刺打卡' });
  tag.position.y = 4.6;
  g.add(tag);

  g.userData = { flags, flagMesh };
  return g;
}

// 3. 操场迷你点球大战球门 + 可飞行的 3D 足球
function buildPenaltyArena() {
  const g = new THREE.Group();
  const frameMat = mat(PALETTE.white, { roughness: 0.3, metalness: 0.2 });
  const netMat = mat(PALETTE.mint, { roughness: 0.6, transparent: true, opacity: 0.32, side: THREE.DoubleSide });
  const flagMat = mat(PALETTE.orange, { emissive: PALETTE.orange, emissiveIntensity: 0.3 });
  const spotMat = mat(PALETTE.white, { emissive: PALETTE.white, emissiveIntensity: 0.25 });

  // 球门框架（宽 4.2m 高 2.1m 深 1.2m）
  addCyl(g, frameMat, -2.1, 1.05, 0, 0.06, 0.06, 2.1, 8);
  addCyl(g, frameMat, 2.1, 1.05, 0, 0.06, 0.06, 2.1, 8);
  addCyl(g, frameMat, 0, 2.1, 0, 0.06, 0.06, 4.28, 8, 0, 0, Math.PI / 2);
  // 后支架
  addCyl(g, frameMat, -2.1, 1.05, -1.1, 0.045, 0.045, 2.1, 8);
  addCyl(g, frameMat, 2.1, 1.05, -1.1, 0.045, 0.045, 2.1, 8);
  addCyl(g, frameMat, 0, 2.1, -1.1, 0.045, 0.045, 4.2, 8, 0, 0, Math.PI / 2);
  // 半透明青春绿球网
  addBox(g, netMat, 0, 1.05, -1.1, 4.18, 2.08, 0.04);
  addBox(g, netMat, -2.1, 1.05, -0.55, 0.04, 2.08, 1.1);
  addBox(g, netMat, 2.1, 1.05, -0.55, 0.04, 2.08, 1.1);
  addBox(g, netMat, 0, 2.1, -0.55, 4.18, 0.04, 1.1);
  // 球门内发光靶环
  const targetRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.45, 0.05, 8, 20),
    mat(PALETTE.lemon, { emissive: PALETTE.lemon, emissiveIntensity: 0.7 })
  );
  targetRing.position.set(0, 1.1, -0.1);
  g.add(targetRing);

  // 两侧橙色角旗
  for (const sx of [-2.8, 2.8]) {
    addCyl(g, frameMat, sx, 0.75, 0.4, 0.03, 0.03, 1.5, 6);
    addBox(g, flagMat, sx + 0.22, 1.32, 0.4, 0.42, 0.26, 0.03);
  }
  // 点球点 + 低多边形足球
  addCyl(g, spotMat, 0, 0.02, 4.6, 0.22, 0.22, 0.03, 12);
  const ball = new THREE.Group();
  const ballCore = new THREE.Mesh(new THREE.IcosahedronGeometry(0.24, 1), mat(PALETTE.white, { roughness: 0.4 }));
  const ballStripe = new THREE.Mesh(new THREE.IcosahedronGeometry(0.245, 0), mat(PALETTE.ink, { wireframe: true }));
  ball.add(ballCore, ballStripe);
  ball.position.set(0, 0.25, 4.6);
  g.add(ball);

  const tag = nameTag('操场点球大战', { compact: true, color: '#38d9a9', sub: '蓄力射门挑战' });
  tag.position.y = 2.9;
  g.add(tag);

  g.userData = { targetRing, ball, kickAnim: null };
  return g;
}

// 4. 街头活力篮球架（定点投篮）
function buildBasketballHoop() {
  const g = new THREE.Group();
  const poleMat = mat(PALETTE.sky, { roughness: 0.35, metalness: 0.25 });
  const baseMat = mat(PALETTE.ink, { roughness: 0.6 });
  const boardMat = mat(PALETTE.white, { roughness: 0.25, transparent: true, opacity: 0.82 });
  const rimMat = mat(PALETTE.coral, { roughness: 0.3, emissive: PALETTE.coral, emissiveIntensity: 0.35 });
  const netMat = mat(PALETTE.white, { roughness: 0.6, wireframe: true });

  addBox(g, baseMat, 0, 0.24, -0.7, 1.1, 0.48, 1.2);
  addCyl(g, poleMat, 0, 1.75, -0.55, 0.1, 0.13, 3.1, 10);
  addBox(g, poleMat, 0, 3.1, -0.22, 0.14, 0.14, 0.78);
  // 篮板 + 发光橙色内框
  addBox(g, boardMat, 0, 3.25, 0.15, 1.85, 1.15, 0.06);
  addBox(g, rimMat, 0, 3.1, 0.19, 0.62, 0.46, 0.02);
  // 篮筐 + 网兜
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.032, 8, 20), rimMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.set(0, 2.92, 0.46);
  g.add(rim);
  const net = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.16, 0.45, 10, 1, true), netMat);
  net.position.set(0, 2.68, 0.46);
  g.add(net);
  // 地面弹跳篮球
  const bball = new THREE.Mesh(
    new THREE.SphereGeometry(0.2, 12, 10),
    mat(PALETTE.orange, { roughness: 0.55, emissive: 0x7c2d12, emissiveIntensity: 0.18 })
  );
  bball.position.set(0.65, 0.2, 1.6);
  g.add(bball);

  const tag = nameTag('街头定点投篮', { compact: true, color: '#ff922b', sub: '节奏连击投篮' });
  tag.position.y = 4.25;
  g.add(tag);

  g.userData = { bball, shotAnim: null };
  return g;
}

// 5. 草坪青春音乐小舞台 + 霓虹音箱 + 夜间暖色串灯 + 放飞气球群
function buildMusicStage() {
  const g = new THREE.Group();
  const woodMat = mat(PALETTE.wood, { roughness: 0.72 });
  const neonPink = mat(PALETTE.pink, { emissive: PALETTE.pink, emissiveIntensity: 0.65 });
  const neonSky = mat(PALETTE.sky, { emissive: PALETTE.sky, emissiveIntensity: 0.6 });
  const inkMat = mat(PALETTE.ink, { roughness: 0.55 });
  const bulbMat = mat(PALETTE.lemon, { emissive: PALETTE.lemon, emissiveIntensity: 0.7 });

  // 舞台地台 + 发光灯带包边
  addBox(g, woodMat, 0, 0.22, 0, 5.2, 0.44, 3.4);
  addBox(g, neonPink, 0, 0.42, 1.72, 5.24, 0.08, 0.06);
  addBox(g, neonSky, 0, 0.42, -1.72, 5.24, 0.08, 0.06);
  // 后方龙门架
  for (const sx of [-2.4, 2.4]) {
    addCyl(g, inkMat, sx, 1.85, -1.5, 0.07, 0.08, 3.2, 8);
  }
  addCyl(g, inkMat, 0, 3.4, -1.5, 0.06, 0.06, 4.9, 8, 0, 0, Math.PI / 2);
  // 串灯灯泡
  const bulbs = [];
  for (let i = 0; i < 9; i++) {
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 8), bulbMat);
    bulb.position.set(-2.0 + i * 0.5, 3.22 - Math.sin((i / 8) * Math.PI) * 0.25, -1.48);
    g.add(bulb);
    bulbs.push(bulb);
  }
  // 两侧律动双音箱
  const speakers = [];
  for (const sx of [-1.85, 1.85]) {
    const sp = new THREE.Group();
    addBox(sp, inkMat, 0, 0.55, 0, 0.72, 1.1, 0.58);
    addCyl(sp, neonSky, 0, 0.35, 0.3, 0.22, 0.22, 0.04, 14, Math.PI / 2);
    addCyl(sp, neonPink, 0, 0.82, 0.3, 0.14, 0.14, 0.04, 14, Math.PI / 2);
    sp.position.set(sx, 0.44, -0.8);
    g.add(sp);
    speakers.push(sp);
  }
  // 中央麦架 + 发光音符徽标
  addCyl(g, inkMat, 0, 1.05, 0.2, 0.025, 0.03, 1.25, 6);
  const noteBadge = new THREE.Mesh(new THREE.OctahedronGeometry(0.38, 0), neonPink);
  noteBadge.position.set(0, 2.35, -1.45);
  g.add(noteBadge);

  // 舞台飘升多巴胺气球群（派对激活时飘起）
  const balloons = [];
  const bColors = [PALETTE.coral, PALETTE.lemon, PALETTE.mint, PALETTE.sky, PALETTE.pink, PALETTE.violet];
  for (let i = 0; i < 12; i++) {
    const b = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 10, 8),
      mat(bColors[i % bColors.length], { roughness: 0.28, emissive: bColors[i % bColors.length], emissiveIntensity: 0.25 })
    );
    b.scale.set(1, 1.18, 1);
    b.visible = false;
    g.add(b);
    balloons.push({ mesh: b, phase: i * 0.55, vx: (Math.random() - 0.5) * 0.4, speed: 1.1 + Math.random() * 0.7 });
  }

  const tag = nameTag('草坪青春音乐会', { compact: true, color: '#f783ac', sub: '开启派对 / 放飞气球' });
  tag.position.y = 4.1;
  g.add(tag);

  g.userData = { speakers, noteBadge, bulbMat, balloons, partyUntil: 0 };
  return g;
}

// 5B. 东操场 / 西操场「青春灯光舞美大舞台」（双层大台 + 桁架龙门 + 动态 EQ 屏 + 6 盏摇头体积光束灯 + 实时染色点光源）
function buildFestivalStage(cfg) {
  const g = new THREE.Group();
  const c1 = parseInt(cfg.primary.replace('#', ''), 16);
  const c2 = parseInt(cfg.secondary.replace('#', ''), 16);
  const c3 = parseInt(cfg.accent.replace('#', ''), 16);

  const deckMat = mat(0x1f2937, { roughness: 0.62, metalness: 0.15 });
  const stageTopMat = mat(0x2d3748, { roughness: 0.45, metalness: 0.18 });
  const trussMat = mat(0xcbd5e1, { roughness: 0.35, metalness: 0.6 });
  const neon1 = mat(c1, { emissive: c1, emissiveIntensity: 0.8 });
  const neon2 = mat(c2, { emissive: c2, emissiveIntensity: 0.8 });
  const neon3 = mat(c3, { emissive: c3, emissiveIntensity: 0.85 });
  const inkMat = mat(PALETTE.ink, { roughness: 0.55 });
  const bulbMat = mat(PALETTE.lemon, { emissive: PALETTE.lemon, emissiveIntensity: 0.8 });

  // 双层宽阔舞台主台 (12m x 6.5m) + 前沿双层发光霓虹灯带
  addBox(g, deckMat, 0, 0.35, 0, 12.4, 0.7, 6.6);
  addBox(g, stageTopMat, 0, 0.78, -0.3, 11.6, 0.18, 5.8);
  addBox(g, neon1, 0, 0.72, 3.32, 12.45, 0.1, 0.08);
  addBox(g, neon2, 0, 0.32, 3.32, 12.45, 0.08, 0.08);
  addBox(g, neon3, -6.22, 0.72, 0, 0.08, 0.1, 6.6);
  addBox(g, neon3, 6.22, 0.72, 0, 0.08, 0.1, 6.6);

  // 左右两侧登台台阶
  for (const sx of [-4.4, 4.4]) {
    addBox(g, deckMat, sx, 0.18, 3.65, 1.8, 0.36, 0.7);
    addBox(g, deckMat, sx, 0.42, 3.35, 1.8, 0.24, 0.55);
  }

  // 金属桁架龙门架（4 根立柱 + 顶部双横梁）
  for (const sx of [-5.6, 5.6]) {
    for (const sz of [-2.8, 2.2]) {
      addCyl(g, trussMat, sx, 3.6, sz, 0.14, 0.16, 5.8, 8);
    }
    // 顶部侧梁
    addBox(g, trussMat, sx, 6.45, -0.3, 0.26, 0.28, 5.2);
  }
  addBox(g, trussMat, 0, 6.45, 2.2, 11.5, 0.3, 0.28);
  addBox(g, trussMat, 0, 6.45, -2.8, 11.5, 0.3, 0.28);
  addBox(g, neon1, 0, 6.65, 2.34, 10.6, 0.14, 0.08);

  // 巨型发光 LED 背景大屏 + 9 根动态 3D 音频频谱柱
  addBox(g, inkMat, 0, 3.55, -2.75, 8.6, 4.4, 0.24);
  addBox(g, mat(c2, { emissive: c2, emissiveIntensity: 0.28, roughness: 0.3 }), 0, 3.55, -2.6, 8.1, 3.9, 0.06);
  const eqBars = [];
  const eqColors = [c1, c2, c3, PALETTE.lemon, PALETTE.mint, PALETTE.sky, PALETTE.pink, c3, c1];
  const eqMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.56, 1.0, 0.14),
    new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
    9
  );
  eqMesh.name = 'LED频谱柱';
  eqMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < 9; i++) {
    eqMesh.setColorAt(i, new THREE.Color(eqColors[i % eqColors.length]));
    scratchObject.position.set(-3.2 + i * 0.8, 2.1, -2.5);
    scratchObject.rotation.set(0, 0, 0);
    scratchObject.scale.set(1, 1, 1);
    scratchObject.updateMatrix();
    eqMesh.setMatrixAt(i, scratchObject.matrix);
    eqBars.push({ index: i, phase: i * 0.72, x: -3.2 + i * 0.8 });
  }
  eqMesh.instanceColor.needsUpdate = true;
  eqMesh.instanceMatrix.needsUpdate = true;
  eqMesh.computeBoundingSphere();
  g.add(eqMesh);

  // 两侧堆叠演出线阵音箱
  const speakers = [];
  for (const sx of [-4.75, 4.75]) {
    const sp = new THREE.Group();
    addBox(sp, inkMat, 0, 1.1, 0, 1.35, 2.2, 1.05);
    addCyl(sp, neon1, 0, 0.6, 0.54, 0.42, 0.42, 0.06, 14, Math.PI / 2);
    addCyl(sp, neon2, 0, 1.58, 0.54, 0.3, 0.3, 0.06, 14, Math.PI / 2);
    sp.position.set(sx, 0.86, -1.3);
    g.add(sp);
    speakers.push(sp);
  }

  // 前横梁暖色串灯
  for (let i = 0; i < 11; i++) {
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), bulbMat);
    bulb.position.set(-5.0 + i * 1.0, 6.22 - Math.sin((i / 10) * Math.PI) * 0.26, 2.24);
    g.add(bulb);
  }

  // 6 盏顶部摇头光束灯 + 半透明体积光束锥：灯头外壳并入静态合并，6 条光束用 1 个 InstancedMesh
  const beamGroup = new THREE.Group();
  const beams = [];
  const beamColors = [c1, c2, c3, PALETTE.lemon, c2, c1];
  const coneGeo = new THREE.ConeGeometry(2.1, 10.5, 16, 1, true);
  coneGeo.translate(0, -5.25, 0);
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.22,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const beamMesh = new THREE.InstancedMesh(coneGeo, beamMat, 6);
  beamMesh.name = '舞台光束';
  beamMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  beamMesh.frustumCulled = false;
  for (let i = 0; i < 6; i++) {
    const head = new THREE.Object3D();
    head.position.set(-4.5 + i * 1.8, 6.28, 2.1);
    head.rotation.set(0.28, 0, 0);
    head.updateMatrix();
    addCyl(g, inkMat, -4.5 + i * 1.8, 6.28, 2.1, 0.16, 0.18, 0.26, 10);
    beamMesh.setColorAt(i, new THREE.Color(beamColors[i]));
    beamMesh.setMatrixAt(i, head.matrix);
    beams.push({ head, idx: i });
  }
  beamMesh.instanceColor.needsUpdate = true;
  beamMesh.instanceMatrix.needsUpdate = true;
  beamGroup.add(beamMesh);
  g.add(beamGroup);

  // 舞台前沿地面律动波纹环：3 圈共用 1 个 InstancedMesh，按圈缩放
  const floorRings = [];
  const ringMesh = new THREE.InstancedMesh(
    new THREE.RingGeometry(1.1, 1.28, 28),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, side: THREE.DoubleSide, toneMapped: false }),
    3
  );
  ringMesh.name = '舞台地环';
  ringMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < 3; i++) {
    const ratio = (1.1 + i * 0.9) / 1.1;
    ringMesh.setColorAt(i, new THREE.Color(i === 1 ? c2 : c1));
    scratchObject.position.set(0, 0.06, 5.4);
    scratchObject.rotation.set(-Math.PI / 2, 0, 0);
    scratchObject.scale.set(ratio, ratio, 1);
    scratchObject.updateMatrix();
    ringMesh.setMatrixAt(i, scratchObject.matrix);
    floorRings.push({ index: i, ratio });
  }
  ringMesh.instanceColor.needsUpdate = true;
  ringMesh.instanceMatrix.needsUpdate = true;
  ringMesh.computeBoundingSphere();
  g.add(ringMesh);

  // 2 盏轻量实时舞台染色点光源（仅在玩家靠近且演出激活时点亮）
  const lightL = new THREE.PointLight(c1, 0, 32, 1.5);
  lightL.position.set(-3.4, 5.2, 1.8);
  const lightR = new THREE.PointLight(c2, 0, 32, 1.5);
  lightR.position.set(3.4, 5.2, 1.8);
  g.add(lightL, lightR);
  // 舞台染色灯属于氛围灯：只随电影档点亮，其余档位靠自发光灯条/光晕贴片
  registerExtraLight(lightL);
  registerExtraLight(lightR);

  // 演出期间缓缓升空的五彩多巴胺气球群
  const balloons = [];
  const bColors = [PALETTE.coral, PALETTE.lemon, PALETTE.mint, PALETTE.sky, PALETTE.pink, PALETTE.violet];
  for (let i = 0; i < 14; i++) {
    const b = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 10, 8),
      mat(bColors[i % bColors.length], { roughness: 0.25, emissive: bColors[i % bColors.length], emissiveIntensity: 0.35 })
    );
    b.scale.set(1, 1.2, 1);
    b.visible = false;
    g.add(b);
    balloons.push({ mesh: b, phase: i * 0.6, speed: 1.2 + (i % 4) * 0.35 });
  }

  const tag = nameTag(cfg.name, { compact: true, color: cfg.primary, sub: '每晚 18:30 舞美演出' });
  tag.position.y = 7.6;
  g.add(tag);

  g.userData = {
    cfg, eqBars, eqMesh, speakers, beams, beamMesh, beamMat, beamGroup, floorRings, ringMesh,
    lightL, lightR, bulbMat, balloons, manualUntil: 0,
  };
  return g;
}

// 6. 多巴胺「河工大能量小吃车」
function buildSnackCart(label) {
  const g = new THREE.Group();
  const bodyMat = mat(PALETTE.mint, { roughness: 0.4 });
  const counterMat = mat(PALETTE.white, { roughness: 0.35 });
  const coralMat = mat(PALETTE.coral, { roughness: 0.4 });
  const lemonMat = mat(PALETTE.lemon, { emissive: PALETTE.lemon, emissiveIntensity: 0.45 });
  const wheelMat = mat(PALETTE.ink, { roughness: 0.7 });

  // 车厢 + 台面
  addBox(g, bodyMat, 0, 0.68, 0, 2.2, 0.96, 1.15);
  addBox(g, counterMat, 0, 1.2, 0, 2.32, 0.1, 1.26);
  // 四个小轮子
  for (const sx of [-0.78, 0.78]) {
    for (const sz of [-0.56, 0.56]) {
      addCyl(g, wheelMat, sx, 0.2, sz, 0.2, 0.2, 0.12, 12, Math.PI / 2);
    }
  }
  // 遮阳篷四根立柱 + 红白条纹篷顶
  for (const sx of [-1.02, 1.02]) {
    for (const sz of [-0.5, 0.5]) {
      addCyl(g, counterMat, sx, 1.75, sz, 0.035, 0.035, 1.1, 8);
    }
  }
  for (let i = 0; i < 7; i++) {
    addBox(g, i % 2 === 0 ? coralMat : counterMat, -0.99 + i * 0.33, 2.38, 0, 0.33, 0.16, 1.48);
  }
  // 暖黄招牌灯箱
  addBox(g, lemonMat, 0, 2.66, 0.62, 1.5, 0.34, 0.08);
  // 袅袅蒸汽小球：4 颗共用 1 个透明 InstancedMesh
  const steams = [];
  const steamMat = mat(PALETTE.white, { transparent: true, opacity: 0.55 });
  const steamMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.11, 8, 6), steamMat, 4);
  steamMesh.name = '小吃车蒸汽';
  steamMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  steamMesh.renderOrder = 1;
  for (let i = 0; i < 4; i++) {
    const s = new THREE.Object3D();
    s.position.set(-0.4 + i * 0.26, 1.4 + i * 0.18, 0);
    s.updateMatrix();
    steamMesh.setMatrixAt(i, s.matrix);
    steams.push(s);
  }
  steamMesh.instanceMatrix.needsUpdate = true;
  steamMesh.computeBoundingSphere();
  g.add(steamMesh);

  const tag = nameTag(label, { compact: true, color: '#ffd43b', sub: '冰美式 / 手抓饼 / 烤冷面' });
  tag.position.y = 3.25;
  g.add(tag);

  g.userData = { steams, steamMesh };
  return g;
}

// 6b. 图书馆南侧「校园跳蚤集市」双联创意摊位（仅游戏内物品交易）
function buildFleaMarketStall() {
  const g = new THREE.Group();
  const woodMat = mat(0xc08552, { roughness: 0.72 });
  const darkWoodMat = mat(0x7f4f24, { roughness: 0.78 });
  const deckMat = mat(0xe6ccb2, { roughness: 0.85 });
  const whiteMat = mat(PALETTE.white, { roughness: 0.35 });
  const coralMat = mat(PALETTE.coral, { roughness: 0.42 });
  const skyMat = mat(PALETTE.sky, { roughness: 0.42 });
  const lemonMat = mat(PALETTE.lemon, { emissive: PALETTE.lemon, emissiveIntensity: 0.55 });
  const mintMat = mat(PALETTE.mint, { roughness: 0.38 });
  const pinkMat = mat(PALETTE.pink, { roughness: 0.4 });
  const violetMat = mat(PALETTE.violet, { roughness: 0.4 });

  // 集市木质地台
  addBox(g, deckMat, 0, 0.06, 0, 7.6, 0.12, 3.2);

  // 左右两个双联摊位
  const stalls = [
    { cx: -1.95, stripeMat: coralMat },
    { cx: 1.95, stripeMat: skyMat },
  ];
  for (const st of stalls) {
    // 摊位木柜 + 展台台面
    addBox(g, woodMat, st.cx, 0.56, -0.25, 3.0, 0.88, 1.15);
    addBox(g, whiteMat, st.cx, 1.04, -0.25, 3.16, 0.09, 1.28);
    // 前挡板装饰条
    addBox(g, st.stripeMat, st.cx, 0.56, 0.34, 2.7, 0.44, 0.04);
    // 四根遮阳篷木立柱
    for (const dx of [-1.42, 1.42]) {
      for (const dz of [-0.76, 0.26]) {
        addCyl(g, darkWoodMat, st.cx + dx, 1.65, dz, 0.045, 0.045, 2.1, 8);
      }
    }
    // 条纹帆布遮阳篷（微倾向前）
    const awning = new THREE.Group();
    awning.position.set(st.cx, 2.68, -0.22);
    awning.rotation.x = 0.14;
    for (let i = 0; i < 8; i++) {
      addBox(awning, i % 2 === 0 ? st.stripeMat : whiteMat, -1.4 + i * 0.4, 0, 0, 0.4, 0.1, 1.68);
    }
    g.add(awning);
  }

  // 台面陈列的轻量游戏小物（礼盒、漂流瓶、美食托盘、荧光棒箱）
  addBox(g, pinkMat, -2.75, 1.22, -0.22, 0.34, 0.28, 0.34);
  addBox(g, lemonMat, -2.75, 1.37, -0.22, 0.36, 0.05, 0.1);
  addBox(g, mintMat, -2.15, 1.2, -0.18, 0.38, 0.24, 0.3);
  addCyl(g, skyMat, -1.45, 1.24, -0.2, 0.1, 0.12, 0.32, 10);
  addCyl(g, violetMat, -1.15, 1.22, -0.32, 0.09, 0.11, 0.28, 10);
  addBox(g, coralMat, 1.15, 1.2, -0.2, 0.42, 0.22, 0.34);
  addBox(g, lemonMat, 1.8, 1.24, -0.22, 0.36, 0.3, 0.32);
  addBox(g, mintMat, 2.48, 1.2, -0.18, 0.44, 0.22, 0.34);
  // 地面收纳木箱
  addBox(g, darkWoodMat, -3.55, 0.32, 0.25, 0.56, 0.44, 0.52);
  addBox(g, woodMat, 3.55, 0.32, 0.25, 0.56, 0.44, 0.52);

  // 中央连接牌坊横梁 + 暖黄灯串 + 彩旗
  addBox(g, darkWoodMat, 0, 2.95, 0.26, 7.1, 0.1, 0.1);
  addBox(g, lemonMat, 0, 3.24, 0.26, 2.5, 0.42, 0.1);
  const flagColors = [coralMat, lemonMat, mintMat, skyMat, pinkMat, violetMat];
  for (let i = 0; i < 12; i++) {
    const fx = -3.1 + i * 0.56;
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 6), lemonMat);
    bulb.position.set(fx, 2.86, 0.32);
    g.add(bulb);
    addBox(g, flagColors[i % flagColors.length], fx + 0.14, 2.75, 0.32, 0.18, 0.22, 0.02);
  }

  const tag = nameTag('跳蚤集市 · 图书馆南', { compact: true, color: '#ff922b', sub: '游戏物品交易' });
  tag.position.y = 4.05;
  g.add(tag);

  return g;
}

// 7. 精工湖青春漂流瓶邮筒 + 湖面漂浮玻璃瓶群
function buildBottleStation() {
  const g = new THREE.Group();
  const skyMat = mat(PALETTE.sky, { roughness: 0.35, emissive: PALETTE.sky, emissiveIntensity: 0.18 });
  const whiteMat = mat(PALETTE.white, { roughness: 0.35 });
  const glassMat = coatGlass(mat(0x99e9f2, { roughness: 0.18, transparent: true, opacity: 0.72, emissive: 0x3bc9db, emissiveIntensity: 0.38 }));
  const corkMat = mat(PALETTE.wood, { roughness: 0.8 });

  addCyl(g, whiteMat, 0, 0.12, 0, 0.5, 0.56, 0.24, 14);
  addCyl(g, skyMat, 0, 0.88, 0, 0.32, 0.34, 1.32, 14);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.32, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), skyMat);
  dome.position.y = 1.54;
  g.add(dome);
  // 顶部悬浮大玻璃漂流瓶雕塑
  const iconBottle = new THREE.Group();
  addCyl(iconBottle, glassMat, 0, 0, 0, 0.16, 0.18, 0.44, 10);
  addCyl(iconBottle, glassMat, 0, 0.28, 0, 0.06, 0.1, 0.18, 10);
  addCyl(iconBottle, corkMat, 0, 0.39, 0, 0.065, 0.055, 0.08, 8);
  iconBottle.position.y = 2.22;
  iconBottle.rotation.z = 0.28;
  g.add(iconBottle);

  const tag = nameTag('精工湖漂流瓶', { compact: true, color: '#4dabf7', sub: '投递 / 捞取青春留言' });
  tag.position.y = 2.95;
  g.add(tag);

  g.userData = { iconBottle };
  return g;
}

// 7B. 南门青春校园公告板（双立柱木质+薄荷绿边框 + 多彩便签公告 + 顶棚暖光灯带）
function buildNoticeBoard() {
  const g = new THREE.Group();
  const woodMat = mat(PALETTE.wood, { roughness: 0.72 });
  const mintMat = mat(PALETTE.mint, { roughness: 0.38, emissive: PALETTE.mint, emissiveIntensity: 0.18 });
  const boardMat = mat(0xfef9ef, { roughness: 0.8 });
  const roofMat = mat(PALETTE.coral, { roughness: 0.45 });
  const lightMat = mat(PALETTE.lemon, { emissive: PALETTE.lemon, emissiveIntensity: 0.85 });

  // 双底座 + 双立柱
  for (const sx of [-1.45, 1.45]) {
    addBox(g, mintMat, sx, 0.14, 0, 0.42, 0.28, 0.42);
    addCyl(g, woodMat, sx, 1.48, 0, 0.09, 0.1, 2.65, 10);
  }
  // 公告板主框与板面
  addBox(g, mintMat, 0, 1.65, 0, 2.86, 1.68, 0.14);
  addBox(g, boardMat, 0, 1.65, 0.08, 2.62, 1.46, 0.04);
  addBox(g, boardMat, 0, 1.65, -0.08, 2.62, 1.46, 0.04);
  // 贴在板面上的 4 张青春彩色公告纸 + 图钉
  const notes = [
    [-0.78, 1.92, PALETTE.coral, 0.72, 0.48, 0.04],
    [0.05, 1.96, PALETTE.lemon, 0.74, 0.46, -0.03],
    [0.82, 1.88, PALETTE.sky, 0.66, 0.52, 0.05],
    [-0.25, 1.32, PALETTE.pink, 1.35, 0.44, -0.02],
  ];
  for (const [nx, ny, col, w, h, rot] of notes) {
    addBox(g, mat(col, { roughness: 0.5, emissive: col, emissiveIntensity: 0.18 }), nx, ny, 0.11, w, h, 0.02, 0, 0, rot);
  }
  // 顶部小雨棚 + 暖光灯带
  addBox(g, roofMat, 0, 2.74, 0.04, 3.24, 0.16, 0.74, 0.14);
  addBox(g, lightMat, 0, 2.54, 0.2, 2.5, 0.06, 0.06);

  const tag = nameTag('校园公告板', { compact: true, color: '#ffd43b', sub: '每日签到 +10 币 / 公告 / 跳蚤市场' });
  tag.position.y = 3.45;
  g.add(tag);

  return g;
}

// 8. 定向越野 / 校园跑动态目标光环
function buildTargetBeacon() {
  const g = new THREE.Group();
  const ringMat = mat(PALETTE.lemon, { emissive: PALETTE.lemon, emissiveIntensity: 0.85, transparent: true, opacity: 0.8, side: THREE.DoubleSide });
  const beamMat = mat(PALETTE.mint, { emissive: PALETTE.mint, emissiveIntensity: 0.7, transparent: true, opacity: 0.26, depthWrite: false, side: THREE.DoubleSide });
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.5, 2.0, 28), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.08;
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 1.25, 14, 14, 1, true), beamMat);
  beam.position.y = 7;
  const diamond = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), mat(PALETTE.coral, { emissive: PALETTE.coral, emissiveIntensity: 0.75 }));
  diamond.position.y = 3.2;
  g.add(ring, beam, diamond);
  g.visible = false;
  g.userData = { ring, beam, diamond };
  return g;
}

// 9. 「外卖大盗」GTA 风格反派 NPC（真实人物模型 + 亮黄外卖箱 + 可骑行校园电车 + 躲藏/急转 AI）
function buildTakeoutThief(requestRender) {
  const g = new THREE.Group();
  const boxMat = mat(0xffc300, { roughness: 0.35, emissive: 0xffaa00, emissiveIntensity: 0.32 });
  const alertMat = mat(PALETTE.coral, { emissive: PALETTE.coral, emissiveIntensity: 0.9 });

  const avatar = makePackCharacter('man-casual', {
    colors: { color: 0x262b34, skin: 0xdca683, hair: 0x1d1f24 },
    style: 1,
    backpack: false,
  }, requestRender);
  avatar.root.name = 'takeout-thief-avatar';
  avatar.root.traverse(n => { if (n.isMesh) n.castShadow = false; });
  g.add(avatar.root);

  // 标志性亮黄色外卖箱（背在身后，角色朝向 -Z，所以背在 +Z 侧）
  const takeoutBox = addBox(avatar.root, boxMat, 0, 1.12, 0.28, 0.42, 0.42, 0.32);

  // 真实校园电单车模型（逃窜触发骑车时显示）
  const scooter = makeElectricScooter({ parked: false });
  scooter.visible = false;
  g.add(scooter);

  // 躲藏用的路边灌木丛（当大盗藏进灌木丛时在他周围展开）
  const bush = new THREE.Group();
  const leafMat1 = mat(0x2d6a4f, { roughness: 0.88 });
  const leafMat2 = mat(0x40916c, { roughness: 0.85 });
  const bushOffsets = [
    [0, 0.65, 0, 1.05], [-0.85, 0.52, 0.35, 0.78], [0.82, 0.55, -0.28, 0.82],
    [0.25, 0.48, 0.82, 0.72], [-0.35, 0.5, -0.78, 0.76],
  ];
  bushOffsets.forEach(([bx, by, bz, r], i) => {
    const m = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), i % 2 === 0 ? leafMat1 : leafMat2);
    m.position.set(bx, by, bz);
    m.scale.set(1.15, 0.82, 1.15);
    bush.add(m);
  });
  bush.visible = false;
  g.add(bush);

  // 头顶紧凑警报标（躲藏时隐藏）
  const alert = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), alertMat);
  alert.position.y = 2.32;
  g.add(alert);

  const tag = nameTag('外卖大盗', { compact: true, color: '#ff6b6b' });
  tag.position.y = 2.75;
  g.add(tag);

  g.visible = false;
  g.userData = {
    avatar, takeoutBox, scooter, bush, alert, tag,
    active: false,
    x: 0, z: 0, yaw: 0,
    roadIdx: 0, roadProg: 0, dir: 1, laneOffset: 0, laneTarget: 0,
    animPhase: 0,
    mode: 'scooter',      // 'sprint' | 'scooter' | 'hide'
    modeUntil: 0,
    reverseCooldown: 0,
    burstUntil: 0,
    scooterCooldown: 0,
    hideCooldown: 0,
    hideAnchor: null,
    spotted: true,
    lastNotice: '',
  };
  return g;
}

// 10. 多巴胺庆祝彩纸粒子爆发
function buildConfettiSystem(parent) {
  const pool = [];
  const colors = [PALETTE.coral, PALETTE.lemon, PALETTE.mint, PALETTE.sky, PALETTE.pink, PALETTE.violet];
  const geo = new THREE.BoxGeometry(0.14, 0.14, 0.04);
  const mats = colors.map(c => mat(c, { emissive: c, emissiveIntensity: 0.4 }));
  for (let i = 0; i < 36; i++) {
    const m = new THREE.Mesh(geo, mats[i % mats.length]);
    m.visible = false;
    parent.add(m);
    pool.push({ mesh: m, vx: 0, vy: 0, vz: 0, life: 0 });
  }
  return {
    burst(x, y, z) {
      for (const p of pool) {
        p.mesh.position.set(x, y + 1.1, z);
        const a = Math.random() * Math.PI * 2;
        const sp = 2.2 + Math.random() * 4.0;
        p.vx = Math.cos(a) * sp;
        p.vy = 4.5 + Math.random() * 4.5;
        p.vz = Math.sin(a) * sp;
        p.life = 1.3 + Math.random() * 0.7;
        p.mesh.visible = true;
      }
    },
    tick(dt) {
      let active = false;
      for (const p of pool) {
        if (p.life <= 0) continue;
        active = true;
        p.life -= dt;
        p.vy -= 9.5 * dt;
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.y += p.vy * dt;
        p.mesh.position.z += p.vz * dt;
        p.mesh.rotation.x += 7 * dt;
        p.mesh.rotation.y += 5 * dt;
        if (p.life <= 0) p.mesh.visible = false;
      }
      return active;
    },
  };
}

export function createActivitiesWorld({ scene, walk, obstacles, requestRender }) {
  const group = new THREE.Group();
  group.name = 'campus-activities-world';
  group.position.copy(walk.model.position);
  group.scale.copy(walk.model.scale);
  scene.add(group);

  const groundY = (x, z) => {
    const wx = group.position.x + x * walk.scale;
    const wz = group.position.z + z * walk.scale;
    const floor = walk.surfaceAt(wx, wz);
    return floor === undefined ? 0.24 : (floor - group.position.y) / walk.scale;
  };

  const placeAt = (obj, x, z, yaw = 0) => {
    obj.position.set(x, groundY(x, z), z);
    obj.rotation.y = yaw;
    obj.userData.campusX = x;
    obj.userData.campusZ = z;
    group.add(obj);
    return obj;
  };

  // 构建所有轻量 3D 青春物料
  const totems = CHECKIN_STAMPS.map(stamp => placeAt(buildCheckinTotem(stamp), stamp.x, stamp.z));
  // 所有打卡柱的动态宝石、星环、地面呼吸圈各用 1 个 InstancedMesh，每帧只更新实例矩阵
  const totemFx = new THREE.Group();
  totemFx.name = '打卡柱光效';
  group.add(totemFx);
  const totemGemMesh = new THREE.InstancedMesh(
    new THREE.OctahedronGeometry(0.32, 0),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.32, metalness: 0.08, emissive: 0x222222, emissiveIntensity: 0.16 }),
    totems.length
  );
  totemGemMesh.name = '打卡柱宝石';
  totemGemMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  totemGemMesh.frustumCulled = false;
  const totemRingMesh = new THREE.InstancedMesh(
    new THREE.TorusGeometry(0.52, 0.045, 8, 24),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.32, metalness: 0.08, emissive: 0x222222, emissiveIntensity: 0.16 }),
    totems.length
  );
  totemRingMesh.name = '打卡柱星环';
  totemRingMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  totemRingMesh.frustumCulled = false;
  const totemGroundMesh = new THREE.InstancedMesh(
    new THREE.RingGeometry(0.9, 1.15, 24),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, side: THREE.DoubleSide }),
    totems.length
  );
  totemGroundMesh.name = '打卡柱地面圈';
  totemGroundMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  totemGroundMesh.frustumCulled = false;
  totems.forEach((totem, index) => {
    const color = new THREE.Color(totem.userData.accentHex);
    totemGemMesh.setColorAt(index, color);
    totemRingMesh.setColorAt(index, color);
    totemGroundMesh.setColorAt(index, color);
  });
  totemGemMesh.instanceColor.needsUpdate = true;
  totemRingMesh.instanceColor.needsUpdate = true;
  totemGroundMesh.instanceColor.needsUpdate = true;
  totemFx.add(totemGemMesh, totemRingMesh, totemGroundMesh);
  const totemDummyQ = new THREE.Quaternion(), totemDummyE = new THREE.Euler();
  const totemDummyP = new THREE.Vector3(), totemDummyS = new THREE.Vector3();
  const totemBaseM = new THREE.Matrix4(), totemLocalM = new THREE.Matrix4(), totemOutM = new THREE.Matrix4();
  function updateTotems(t) {
    for (let i = 0; i < totems.length; i++) {
      const totem = totems[i];
      totem.updateMatrix();
      totemBaseM.copy(totem.matrix);
      // 悬浮旋转宝石
      totemDummyP.set(0, 2.42 + Math.sin(t * 2.2 + i) * 0.1, 0);
      totemDummyE.set(0, t * 1.4 + i, 0);
      totemDummyQ.setFromEuler(totemDummyE);
      totemDummyS.set(1, 1, 1);
      totemLocalM.compose(totemDummyP, totemDummyQ, totemDummyS);
      totemOutM.multiplyMatrices(totemBaseM, totemLocalM);
      totemGemMesh.setMatrixAt(i, totemOutM);
      // 倾斜星环
      totemDummyP.set(0, 2.42, 0);
      totemDummyE.set(Math.PI * 0.38, 0, t * 1.1 + i, 'XYZ');
      totemDummyQ.setFromEuler(totemDummyE);
      totemLocalM.compose(totemDummyP, totemDummyQ, totemDummyS);
      totemOutM.multiplyMatrices(totemBaseM, totemLocalM);
      totemRingMesh.setMatrixAt(i, totemOutM);
      // 地面呼吸光圈
      const pulse = 1 + Math.sin(t * 2.5 + i) * 0.08;
      totemDummyP.set(0, 0.04, 0);
      totemDummyE.set(-Math.PI / 2, 0, 0);
      totemDummyQ.setFromEuler(totemDummyE);
      totemDummyS.set(pulse, pulse, 1);
      totemLocalM.compose(totemDummyP, totemDummyQ, totemDummyS);
      totemOutM.multiplyMatrices(totemBaseM, totemLocalM);
      totemGroundMesh.setMatrixAt(i, totemOutM);
    }
    totemGemMesh.instanceMatrix.needsUpdate = true;
    totemRingMesh.instanceMatrix.needsUpdate = true;
    totemGroundMesh.instanceMatrix.needsUpdate = true;
  }
  updateTotems(0);
  const runArch = placeAt(buildRunArch(), PLAYGROUND_SPOTS.runStart.x, PLAYGROUND_SPOTS.runStart.z, PLAYGROUND_SPOTS.runStart.yaw);
  const penaltyArena = placeAt(buildPenaltyArena(), PLAYGROUND_SPOTS.penalty.x, PLAYGROUND_SPOTS.penalty.z, PLAYGROUND_SPOTS.penalty.yaw);
  const hoop = placeAt(buildBasketballHoop(), PLAYGROUND_SPOTS.hoop.x, PLAYGROUND_SPOTS.hoop.z, PLAYGROUND_SPOTS.hoop.yaw);
  const stage = placeAt(buildMusicStage(), PLAYGROUND_SPOTS.stage.x, PLAYGROUND_SPOTS.stage.z, PLAYGROUND_SPOTS.stage.yaw);
  const pgSnack = placeAt(buildSnackCart('操场能量小吃车'), PLAYGROUND_SPOTS.snackCart.x, PLAYGROUND_SPOTS.snackCart.z, PLAYGROUND_SPOTS.snackCart.yaw);
  const gateSnack = placeAt(buildSnackCart('南门元气小吃车'), PLAYGROUND_SPOTS.gateSnack.x, PLAYGROUND_SPOTS.gateSnack.z, PLAYGROUND_SPOTS.gateSnack.yaw);
  const noticeBoard = placeAt(buildNoticeBoard(), PLAYGROUND_SPOTS.noticeBoard.x, PLAYGROUND_SPOTS.noticeBoard.z, PLAYGROUND_SPOTS.noticeBoard.yaw);
  const fleaMarket = placeAt(buildFleaMarketStall(), PLAYGROUND_SPOTS.fleaMarket.x, PLAYGROUND_SPOTS.fleaMarket.z, PLAYGROUND_SPOTS.fleaMarket.yaw);
  const bottleBox = placeAt(buildBottleStation(), PLAYGROUND_SPOTS.bottleBox.x, PLAYGROUND_SPOTS.bottleBox.z, PLAYGROUND_SPOTS.bottleBox.yaw);
  const festivalStages = CONCERT_STAGES.map(cfg => placeAt(buildFestivalStage(cfg), cfg.x, cfg.z, cfg.yaw));
  const beacon = buildTargetBeacon();
  group.add(beacon);
  const thief = buildTakeoutThief(requestRender);
  group.add(thief);
  const confetti = buildConfettiSystem(group);

  const staticProps = [...totems, runArch, penaltyArena, hoop, stage, pgSnack, gateSnack, noticeBoard, fleaMarket, bottleBox, ...festivalStages];
  // 每个活动道具内部：先把不透明无贴图静态件烘焙成顶点色合并网格（普通/发光各一次绘制），
  // 再把剩余同材质透明/贴图小件合并；动画节点（气球/灯球/彩旗/屏幕等）保持独立
  for (const prop of staticProps) {
    mergeBakedStatic(prop, { ignoreKeys: ['speakers'] });
    mergeStaticGroup(prop);
  }
  // 建立 propId -> 3D 对象与运行时坐标引用映射，支持后台 GLB 模型库实时调整位置、顶部介绍与名称颜色
  const propRegistry = new Map([
    ['flea-market', { obj: fleaMarket, spot: PLAYGROUND_SPOTS.fleaMarket, tagY: 4.05, box: [3.85, 1.55, 1.65] }],
    ['gate-snack',  { obj: gateSnack,  spot: PLAYGROUND_SPOTS.gateSnack,  tagY: 3.25, box: [1.22, 1.35, 0.72] }],
    ['pg-snack',    { obj: pgSnack,    spot: PLAYGROUND_SPOTS.snackCart,  tagY: 3.25, box: [1.22, 1.35, 0.72] }],
    ['notice-board',{ obj: noticeBoard,spot: PLAYGROUND_SPOTS.noticeBoard,tagY: 3.55, box: [1.68, 1.45, 0.45] }],
    ['pg-run',      { obj: runArch,    spot: PLAYGROUND_SPOTS.runStart,   tagY: 4.35 }],
    ['pg-penalty',  { obj: penaltyArena,spot: PLAYGROUND_SPOTS.penalty,   tagY: 3.1 }],
    ['pg-hoop',     { obj: hoop,       spot: PLAYGROUND_SPOTS.hoop,       tagY: 4.1,  box: [0.55, 1.8, 0.55] }],
    ['pg-stage',    { obj: stage,      spot: PLAYGROUND_SPOTS.stage,      tagY: 3.6,  box: [3.2, 0.45, 2.2] }],
    ['lake-bottle', { obj: bottleBox,  spot: PLAYGROUND_SPOTS.bottleBox,  tagY: 3.1,  box: [0.55, 1.2, 0.55] }],
  ]);
  festivalStages.forEach((st, idx) => {
    propRegistry.set(CONCERT_STAGES[idx].id, { obj: st, spot: CONCERT_STAGES[idx], tagY: 7.6, box: [6.2, 0.85, 3.2] });
  });
  totems.forEach((totem, idx) => {
    propRegistry.set(`stamp-${CHECKIN_STAMPS[idx].id}`, { obj: totem, spot: CHECKIN_STAMPS[idx], tagY: 3.55, box: [0.55, 1.6, 0.55] });
  });

  // 「活动道具」开关覆盖全部活动与打卡物料（地标打卡柱、漂流瓶、小吃车、公告板、集市、操场活动与舞台）
  let propsVisible = true;

  function pushCollider(id, entry) {
    if (!obstacles || !entry?.box) return;
    const { obj, box } = entry;
    const [bx, by, bz] = box;
    const c = Math.abs(Math.cos(obj.rotation.y || 0));
    const s = Math.abs(Math.sin(obj.rotation.y || 0));
    obstacles.box(`act:${id}`, {
      x: obj.position.x,
      y: obj.position.y + by,
      z: obj.position.z,
      hx: bx * c + bz * s,
      hy: by,
      hz: bx * s + bz * c,
    });
  }

  function syncPropColliders() {
    if (!obstacles) return;
    for (const [id, entry] of propRegistry) {
      if (!propsVisible) continue;
      pushCollider(id, entry);
    }
  }
  syncPropColliders();

  function setPropsVisible(visible) {
    const next = visible !== false;
    propsVisible = next;
    for (const [id, entry] of propRegistry) {
      entry.obj.visible = next;
      if (!obstacles) continue;
      if (next) pushCollider(id, entry);
      else obstacles.remove(`act:${id}`);
    }
    totemFx.visible = next;
    if (!next) beacon.visible = false;
    requestRender?.();
  }

  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem('campus-echo-activity-props') === '0') setPropsVisible(false);
  } catch { /* 无痕模式读不到存储就当默认开着 */ }

  function applyPropOverrides(overrides) {
    if (!overrides || typeof overrides !== 'object') return;
    let changed = false;
    for (const [id, cfg] of Object.entries(overrides)) {
      const entry = propRegistry.get(id);
      if (!entry || !cfg) continue;
      const { obj, spot, tagY } = entry;
      if (Number.isFinite(cfg.x)) { obj.userData.campusX = cfg.x; if (spot) spot.x = cfg.x; changed = true; }
      if (Number.isFinite(cfg.z)) { obj.userData.campusZ = cfg.z; if (spot) spot.z = cfg.z; changed = true; }
      if (Number.isFinite(cfg.yaw)) { obj.rotation.y = cfg.yaw; if (spot) spot.yaw = cfg.yaw; changed = true; }
      if (cfg.x !== undefined || cfg.z !== undefined) {
        obj.position.set(obj.userData.campusX, groundY(obj.userData.campusX, obj.userData.campusZ), obj.userData.campusZ);
      }
      if (cfg.name || cfg.sub || cfg.color) {
        if (cfg.name && spot) spot.name = cfg.name;
        const oldTag = obj.children.find(ch => ch.isSprite);
        const yPos = oldTag ? oldTag.position.y : tagY;
        if (oldTag) obj.remove(oldTag);
        const newTag = nameTag(cfg.name || spot?.name || id, {
          compact: true,
          color: cfg.color || '#ffd43b',
          sub: cfg.sub || '',
        });
        newTag.position.y = yPos;
        obj.add(newTag);
        changed = true;
      }
    }
    if (changed) {
      syncPropColliders();
      requestRender?.();
    }
  }

  if (typeof fetch === 'function') {
    fetch(new URL('echo-api/content/activity-props', location.href), { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(data => { if (data?.props) applyPropOverrides(data.props); })
      .catch(() => {});
  }
  let regroundTicks = 0;

  function reground() {
    for (const obj of staticProps) {
      if (obj.userData.campusX === undefined) continue;
      obj.position.y = groundY(obj.userData.campusX, obj.userData.campusZ);
    }
    syncPropColliders();
  }

  function syncStamps(stampsMap) {
    let gemChanged = false;
    for (let i = 0; i < totems.length; i++) {
      const totem = totems[i];
      const rec = stampsMap?.[totem.userData.stamp.id];
      const stamped = Boolean(rec?.firstAt);
      const gold = Boolean(rec?.goldAt);
      if (totem.userData.stamped !== stamped || totem.userData.gold !== gold) {
        totem.userData.stamped = stamped;
        totem.userData.gold = gold;
        const color = new THREE.Color(gold ? totem.userData.goldHex : totem.userData.accentHex);
        totemGemMesh.setColorAt(i, color);
        totemRingMesh.setColorAt(i, color);
        gemChanged = true;
      }
    }
    if (gemChanged) {
      totemGemMesh.instanceColor.needsUpdate = true;
      totemRingMesh.instanceColor.needsUpdate = true;
      requestRender?.();
    }
  }

  function setBeacon(point) {
    if (!point) {
      beacon.visible = false;
      return;
    }
    beacon.visible = true;
    beacon.position.set(point.x, groundY(point.x, point.z), point.z);
    requestRender();
  }

  function nearestRoadIndex(px, pz) {
    let best = 0, bestD = Infinity;
    for (let i = 0; i < SHUTTLE_MAIN.length; i++) {
      const d = Math.hypot(SHUTTLE_MAIN[i][0] - px, SHUTTLE_MAIN[i][1] - pz);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  function startThief(playerPos) {
    const u = thief.userData;
    const now = performance.now();
    const refX = playerPos?.x ?? 0;
    const refZ = playerPos?.z ?? 440;
    const baseIdx = nearestRoadIndex(refX, refZ);
    const startIdx = (baseIdx + 18) % SHUTTLE_MAIN.length; // 领先玩家约 30 米的大路上
    const [sx, sz] = SHUTTLE_MAIN[startIdx];
    thief.visible = true;
    u.active = true;
    u.roadIdx = startIdx;
    u.roadProg = 0;
    u.dir = 1;
    u.laneOffset = 0;
    u.laneTarget = 0;
    u.animPhase = 0;
    u.x = sx;
    u.z = sz;
    u.yaw = 0;
    u.mode = 'scooter'; // 默认沿大路骑电车逃窜，更具挑战
    u.modeUntil = now + 13000;
    u.reverseCooldown = now + 3500;
    u.burstUntil = 0;
    u.scooterCooldown = now + 18000;
    u.hideCooldown = now + 11000;
    u.hideAnchor = null;
    u.spotted = true;
    u.lastNotice = '';
    u.scooter.visible = true;
    u.bush.visible = false;
    u.avatar.root.position.set(0, 0, 0);
    const initPose = buildAnimateOptions({ mode: AVATAR_MODES.SCOOTER, speed: 0, bike: u.scooter, scooterRig: SCOOTER_RIG, bikeGrounded: true });
    u.avatar.animate(0, initPose.moveSpeed, 0, initPose.options);
    thief.position.set(sx, groundY(sx, sz), sz);
    requestRender();
  }

  function stopThief(celebrate = false) {
    if (celebrate && thief.visible) {
      confetti.burst(thief.position.x, thief.position.y, thief.position.z);
    }
    thief.visible = false;
    thief.userData.active = false;
    thief.userData.scooter.visible = false;
    thief.userData.bush.visible = false;
    requestRender();
  }

  function thiefPosition() {
    return thief.userData.active ? { x: thief.userData.x, z: thief.userData.z } : null;
  }

  function thiefState() {
    const u = thief.userData;
    if (!u.active) return null;
    const notice = u.lastNotice;
    u.lastNotice = '';
    return { active: true, x: u.x, z: u.z, mode: u.mode, spotted: u.spotted, notice };
  }

  function triggerParty(durationSec = 45) {
    stage.userData.partyUntil = performance.now() + durationSec * 1000;
    for (const b of stage.userData.balloons) {
      b.mesh.visible = true;
      b.mesh.position.set((Math.random() - 0.5) * 4.2, 0.7 + Math.random() * 1.4, (Math.random() - 0.5) * 2.4);
    }
    confetti.burst(stage.position.x, stage.position.y + 1, stage.position.z);
    requestRender();
  }

  function triggerFestivalStage(stageId, durationSec = 180) {
    const target = festivalStages.find(s => s.userData.cfg.id === stageId);
    if (!target) return;
    target.userData.manualUntil = performance.now() + durationSec * 1000;
    for (const b of target.userData.balloons) {
      b.mesh.visible = true;
      b.mesh.position.set((Math.random() - 0.5) * 10.5, 1.0 + Math.random() * 2.5, (Math.random() - 0.5) * 4.8);
    }
    confetti.burst(target.position.x, target.position.y + 1.8, target.position.z + 2.2);
    requestRender();
  }

  function isFestivalStageManual(stageId, now = performance.now()) {
    const target = festivalStages.find(s => s.userData.cfg.id === stageId);
    return Boolean(target && now < target.userData.manualUntil);
  }

  function triggerKick(scored) {
    penaltyArena.userData.kickAnim = { t: 0, scored };
    if (scored) confetti.burst(penaltyArena.position.x, penaltyArena.position.y + 1.2, penaltyArena.position.z);
    requestRender();
  }

  function celebrateAt(x, z) {
    confetti.burst(x, groundY(x, z), z);
    requestRender();
  }

  let acc = 0, propCullAt = 0;
  function tick(now, dt, hours = 12, { realEvening = false, playerPos = null } = {}) {
    acc += dt;
    // 活动道具分散在操场/宿舍/图书馆，离玩家太远的整组连网格带标签一起隐藏，省下几十次绘制调用
    if (now >= propCullAt) {
      propCullAt = now + 180;
      let px, pz;
      if (playerPos && Number.isFinite(playerPos.x)) { px = playerPos.x; pz = playerPos.z; }
      else {
        try {
          const localPos = twin.walk.model.worldToLocal(twin.walk.camera.position.clone());
          px = localPos.x; pz = localPos.z;
        } catch {}
      }
      const limit = twin?.touchMode ? 115 : 170;
      for (const [, entry] of propRegistry) {
        const obj = entry.obj;
        if (!obj) continue;
        const near = !Number.isFinite(px) || Math.hypot(obj.position.x - px, obj.position.z - pz) < limit;
        obj.visible = propsVisible && near;
      }
    }
    // 前 12 秒内随分块地形流式加载自动校正一次高度
    if (regroundTicks < 6 && acc > regroundTicks * 2.2) {
      regroundTicks++;
      reground();
    }

    const t = now * 0.001;
    // 打卡柱悬浮旋转（三个实例网格批量更新）
    updateTotems(t);

    // 校园跑拱门三角旗轻晃
    const archFlags = runArch.userData.flags;
    for (let i = 0; i < archFlags.length; i++) {
      const flag = archFlags[i];
      scratchObject.position.copy(flag.position);
      scratchObject.rotation.set(Math.PI, 0, Math.sin(t * 3.8 + i * 0.6) * 0.22);
      scratchObject.scale.set(1, 1, 1);
      scratchObject.updateMatrix();
      runArch.userData.flagMesh.setMatrixAt(i, scratchObject.matrix);
    }
    runArch.userData.flagMesh.instanceMatrix.needsUpdate = true;

    // 点球靶心左右移动 + 射门球飞行动画
    penaltyArena.userData.targetRing.position.x = Math.sin(t * 1.9) * 1.3;
    const ka = penaltyArena.userData.kickAnim;
    if (ka) {
      ka.t += dt * 1.8;
      const ball = penaltyArena.userData.ball;
      if (ka.t < 1) {
        const s = ka.t;
        ball.position.z = 4.6 * (1 - s) - 0.5 * s;
        ball.position.y = 0.25 + Math.sin(s * Math.PI) * 1.7;
        ball.position.x = ka.scored ? Math.sin(s * Math.PI) * 0.3 : s * 2.6;
        ball.rotation.x -= dt * 12;
      } else {
        ball.position.set(0, 0.25, 4.6);
        penaltyArena.userData.kickAnim = null;
      }
    }

    // 篮球轻跳
    hoop.userData.bball.position.y = 0.2 + Math.abs(Math.sin(t * 3.1)) * 0.45;

    // 音乐舞台律动 + 夜晚灯光增强 + 气球升空
    const isNight = hours >= 18.5 || hours <= 5.5;
    const partying = now < stage.userData.partyUntil;
    stage.userData.bulbMat.emissiveIntensity = partying ? 1.35 : isNight ? 1.0 : 0.45;
    stage.userData.noteBadge.rotation.y = t * (partying ? 3.2 : 1.0);
    const beat = partying ? 1 + Math.abs(Math.sin(t * 8.5)) * 0.14 : 1;
    for (const sp of stage.userData.speakers) sp.scale.set(beat, beat, beat);
    if (partying) {
      for (const b of stage.userData.balloons) {
        b.mesh.position.y += b.speed * dt;
        b.mesh.position.x += Math.sin(t * 2 + b.phase) * 0.4 * dt;
        if (b.mesh.position.y > 14) b.mesh.position.y = 0.8;
      }
    } else if (stage.userData.balloons[0]?.mesh.visible) {
      for (const b of stage.userData.balloons) b.mesh.visible = false;
    }

    // 东操场 & 西操场灯光舞美大舞台动态驱动（现实晚间 18:30-23:00 或手动开启时全功率舞美！）
    for (const fs of festivalStages) {
      const u = fs.userData;
      const showLive = realEvening || now < u.manualUntil;
      const near = playerPos ? Math.hypot(playerPos.x - u.cfg.x, playerPos.z - u.cfg.z) < 130 : false;
      u.beamGroup.visible = showLive;
      u.bulbMat.emissiveIntensity = showLive ? 1.4 : isNight ? 0.95 : 0.45;
      u.lightL.intensity = showLive && near ? 26 + Math.sin(t * 5.2) * 8 : 0;
      u.lightR.intensity = showLive && near ? 26 + Math.cos(t * 5.2) * 8 : 0;
      const spBeat = showLive ? 1 + Math.abs(Math.sin(t * 8.0)) * 0.14 : 1;
      for (const sp of u.speakers) sp.scale.set(spBeat, spBeat, spBeat);

      // LED 动态频谱条（单实例网格批量更新）
      for (const bar of u.eqBars) {
        const h = showLive
          ? 0.65 + Math.abs(Math.sin(t * 6.5 + bar.phase) * Math.cos(t * 2.7 + bar.phase * 0.5)) * 2.7
          : 0.45 + Math.abs(Math.sin(t * 1.4 + bar.phase)) * 0.5;
        scratchObject.position.set(bar.x, 1.65 + h * 0.5, -2.5);
        scratchObject.rotation.set(0, 0, 0);
        scratchObject.scale.set(1, h, 1);
        scratchObject.updateMatrix();
        u.eqMesh.setMatrixAt(bar.index, scratchObject.matrix);
      }
      u.eqMesh.instanceMatrix.needsUpdate = true;

      // 6 盏顶部摇头光束灯交叉扫射（共用一份材质与一个实例网格）
      if (showLive) {
        for (const bm of u.beams) {
          bm.head.rotation.z = Math.sin(t * 1.45 + bm.idx * 0.85) * 0.58;
          bm.head.rotation.x = 0.28 + Math.cos(t * 1.15 + bm.idx * 0.7) * 0.25;
          bm.head.updateMatrix();
          u.beamMesh.setMatrixAt(bm.idx, bm.head.matrix);
        }
        u.beamMat.opacity = (isNight || realEvening ? 0.24 : 0.14) + Math.sin(t * 4) * 0.04;
        u.beamMesh.instanceMatrix.needsUpdate = true;
        // 气球缓缓升空
        for (const b of u.balloons) {
          if (!b.mesh.visible) {
            b.mesh.visible = true;
            b.mesh.position.set((Math.random() - 0.5) * 10.5, 1.0 + Math.random() * 8, (Math.random() - 0.5) * 4.8);
          }
          b.mesh.position.y += b.speed * dt;
          b.mesh.position.x += Math.sin(t * 1.8 + b.phase) * 0.45 * dt;
          if (b.mesh.position.y > 18) b.mesh.position.y = 1.0;
        }
      } else if (u.balloons[0]?.mesh.visible) {
        for (const b of u.balloons) b.mesh.visible = false;
      }

      // 地面律动波纹环
      for (let i = 0; i < u.floorRings.length; i++) {
        const ring = u.floorRings[i];
        const sc = showLive ? 1 + Math.sin(t * 4.2 - i * 0.9) * 0.14 : 1;
        scratchObject.position.set(0, 0.06, 5.4);
        scratchObject.rotation.set(-Math.PI / 2, 0, 0);
        scratchObject.scale.set(ring.ratio * sc, ring.ratio * sc, 1);
        scratchObject.updateMatrix();
        u.ringMesh.setMatrixAt(ring.index, scratchObject.matrix);
      }
      u.ringMesh.instanceMatrix.needsUpdate = true;
    }

    // 小吃车蒸汽
    for (const cart of [pgSnack, gateSnack]) {
      const steamMesh = cart.userData.steamMesh;
      cart.userData.steams.forEach((s, idx) => {
        const p = (t * 0.8 + idx * 0.25) % 1;
        s.position.y = 1.35 + p * 0.9;
        const sc = 0.6 + p * 0.7;
        s.scale.set(sc, sc, sc);
        s.updateMatrix();
        steamMesh.setMatrixAt(idx, s.matrix);
      });
      steamMesh.instanceMatrix.needsUpdate = true;
    }

    // 精工湖漂流瓶雕塑轻摇
    bottleBox.userData.iconBottle.position.y = 2.22 + Math.sin(t * 2.0) * 0.08;
    bottleBox.userData.iconBottle.rotation.y = t * 0.9;

    // 目标光柱呼吸
    if (beacon.visible) {
      beacon.userData.diamond.rotation.y = t * 2.4;
      beacon.userData.diamond.position.y = 3.2 + Math.sin(t * 3.5) * 0.35;
      const sc = 1 + Math.sin(t * 4) * 0.14;
      beacon.userData.ring.scale.set(sc, sc, 1);
    }

    // GTA 风格「外卖大盗」AI：严格沿校内主干大路骑电车/疾跑（零穿模），遇拦截掉头变道，甩开后躲进路边灌木丛
    if (thief.userData.active) {
      const u = thief.userData;
      const stepDt = Math.min(dt, 0.08);
      const distToPlayer = playerPos ? Math.hypot(u.x - playerPos.x, u.z - playerPos.z) : 999;
      const N = SHUTTLE_MAIN.length;

      // 1. 状态切换决策
      if (u.mode === 'hide') {
        if (distToPlayer < 20 || now > u.modeUntil) {
          // 离开灌木丛回到主干道
          const [rx, rz] = SHUTTLE_MAIN[u.roadIdx];
          u.x = rx; u.z = rz;
          u.mode = now >= u.scooterCooldown ? 'scooter' : 'sprint';
          u.modeUntil = now + (u.mode === 'scooter' ? 12000 : 8500);
          if (u.mode === 'scooter') {
            u.scooterCooldown = now + 18000;
            u.lastNotice = '外卖大盗从灌木丛蹿出，骑上小电驴加速了！';
          } else {
            u.lastNotice = '在灌木丛里发现了外卖大盗，他拔腿就跑！';
          }
          u.hideCooldown = now + 16000;
          u.spotted = true;
          u.bush.visible = false;
        }
      } else if (u.mode === 'scooter') {
        if (now > u.modeUntil) {
          if (distToPlayer > 34 && now >= u.hideCooldown) {
            u.mode = 'hide';
            u.modeUntil = now + 10000;
            u.hideCooldown = now + 20000;
            u.spotted = false;
            u.hideAnchor = null;
            u.lastNotice = '外卖大盗钻进路边灌木丛藏起来了！';
          } else {
            u.mode = 'sprint';
            u.modeUntil = now + 7500;
            u.lastNotice = '外卖大盗弃车步行，趁现在追上去！';
          }
        }
      } else {
        if (distToPlayer < 24 && now >= u.scooterCooldown) {
          u.mode = 'scooter';
          u.modeUntil = now + 12500;
          u.scooterCooldown = now + 20000;
          u.lastNotice = '外卖大盗骑上了小电驴沿大路狂飙！';
        } else if (distToPlayer > 36 && now >= u.hideCooldown) {
          u.mode = 'hide';
          u.modeUntil = now + 10000;
          u.hideCooldown = now + 20000;
          u.spotted = false;
          u.hideAnchor = null;
          u.lastNotice = '外卖大盗躲进路边灌木丛了，靠近搜寻！';
        }
      }

      // 2. 沿主干道移动（严格贴合 SHUTTLE_MAIN 车行道，绝不穿进建筑）
      let moveSpeed = 0;
      if (u.mode === 'hide') {
        if (!u.hideAnchor) {
          // 偏移到主干道外侧路肩 3.8 米处并展开灌木丛
          const cur = SHUTTLE_MAIN[u.roadIdx];
          const nxt = SHUTTLE_MAIN[(u.roadIdx + 1) % N];
          const tx = nxt[0] - cur[0], tz = nxt[1] - cur[1];
          const tl = Math.hypot(tx, tz) || 1;
          const nx = -tz / tl, nz = tx / tl;
          u.hideAnchor = { x: cur[0] + nx * 3.8, z: cur[1] + nz * 3.8 };
        }
        u.x = u.hideAnchor.x;
        u.z = u.hideAnchor.z;
        u.bush.visible = true;
      } else {
        u.bush.visible = false;
        const baseSpeed = u.mode === 'scooter' ? 11.4 : 7.2;
        moveSpeed = now < u.burstUntil ? baseSpeed * 1.25 : baseSpeed;

        // 180° 急转弯：一旦玩家追近到 9.5m 内（无论从后方追上还是迎面堵路），果断 180° 掉头 + 1.6s 冲刺甩人！
        if (playerPos && now >= u.reverseCooldown) {
          const aheadIdx = (u.roadIdx + u.dir * 6 + N) % N;
          const behindIdx = (u.roadIdx - u.dir * 6 + N) % N;
          const dAhead = Math.hypot(SHUTTLE_MAIN[aheadIdx][0] - playerPos.x, SHUTTLE_MAIN[aheadIdx][1] - playerPos.z);
          const dBehind = Math.hypot(SHUTTLE_MAIN[behindIdx][0] - playerPos.x, SHUTTLE_MAIN[behindIdx][1] - playerPos.z);
          const caughtUp = distToPlayer < 9.5;
          const headOnBlock = distToPlayer < 20 && dAhead + 3 < dBehind;
          if (caughtUp || headOnBlock) {
            const curNext = (u.roadIdx + u.dir + N) % N;
            const curSeg = Math.hypot(SHUTTLE_MAIN[curNext][0] - SHUTTLE_MAIN[u.roadIdx][0], SHUTTLE_MAIN[curNext][1] - SHUTTLE_MAIN[u.roadIdx][1]) || 1.75;
            u.roadIdx = curNext;
            u.dir *= -1;
            u.roadProg = Math.max(0, curSeg - u.roadProg);
            u.reverseCooldown = now + 5500;
            u.burstUntil = now + 1600;
            u.laneTarget = u.laneTarget >= 0 ? -2.2 : 2.2;
            u.lastNotice = caughtUp ? '外卖大盗被追上，突然 180° 急转弯甩人！' : '外卖大盗看你迎面堵来，急转掉头溜了！';
          }
        }

        // 在大路宽度内小幅蛇形变道闪避（±2.2m，始终在路面内）
        if (distToPlayer < 14 && Math.abs(u.laneTarget - u.laneOffset) < 0.3) {
          u.laneTarget = (Math.random() < 0.5 ? -1 : 1) * 2.2;
        }
        u.laneOffset += (u.laneTarget - u.laneOffset) * Math.min(1, stepDt * 3.5);

        // 连续累计段内进度 u.roadProg，彻底消除帧率导致的原地踏步
        u.roadProg += moveSpeed * stepDt;
        let guard = 0;
        while (guard++ < 24) {
          const nextIdx = (u.roadIdx + u.dir + N) % N;
          const pA = SHUTTLE_MAIN[u.roadIdx];
          const pB = SHUTTLE_MAIN[nextIdx];
          const seg = Math.hypot(pB[0] - pA[0], pB[1] - pA[1]) || 1.75;
          if (u.roadProg >= seg) {
            u.roadProg -= seg;
            u.roadIdx = nextIdx;
          } else {
            break;
          }
        }
        const pCur = SHUTTLE_MAIN[u.roadIdx];
        const pNxt = SHUTTLE_MAIN[(u.roadIdx + u.dir + N) % N];
        const vx = pNxt[0] - pCur[0];
        const vz = pNxt[1] - pCur[1];
        const segLen = Math.hypot(vx, vz) || 1.75;
        const frac = Math.max(0, Math.min(1, u.roadProg / segLen));
        const cx = pCur[0] + vx * frac;
        const cz = pCur[1] + vz * frac;
        const px = -vz / segLen, pz = vx / segLen;
        u.x = cx + px * u.laneOffset;
        u.z = cz + pz * u.laneOffset;

        // 角色与电车均朝向 -Z，因此前向旋转角为 atan2(-vx, -vz)
        const targetYaw = Math.atan2(-vx, -vz);
        let diff = targetYaw - u.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        u.yaw += diff * Math.min(1, stepDt * 10);
      }

      // 3. 落地 + 统一使用 buildAnimateOptions 驱动真实骑电车/蹲伏/疾跑骨骼，彻底消除站车上跑步
      const gy = groundY(u.x, u.z);
      thief.position.set(u.x, gy, u.z);
      thief.rotation.y = u.yaw;

      const riding = u.mode === 'scooter';
      u.scooter.visible = riding;
      if (riding) {
        u.avatar.root.position.set(0, 0, 0);
        const anim = buildAnimateOptions({
          mode: AVATAR_MODES.SCOOTER,
          speed: moveSpeed,
          bike: u.scooter,
          scooterRig: SCOOTER_RIG,
          bikeSpeed: moveSpeed,
          bikeGrounded: true,
        });
        u.avatar.animate(0, anim.moveSpeed, stepDt, anim.options);
      } else if (u.mode === 'hide') {
        u.avatar.root.position.set(0, -0.32, 0);
        const anim = buildAnimateOptions({ mode: AVATAR_MODES.SIT, speed: 0 });
        u.avatar.animate(0, 0, stepDt, anim.options);
      } else {
        u.animPhase += stepDt * (moveSpeed * 1.25);
        u.avatar.root.position.set(0, 0, 0);
        const anim = buildAnimateOptions({ mode: AVATAR_MODES.WALK, speed: moveSpeed });
        u.avatar.animate(u.animPhase, anim.moveSpeed, stepDt, anim.options);
      }

      const stealth = u.mode === 'hide' && distToPlayer > 20;
      u.alert.visible = !stealth;
      u.tag.visible = !stealth;
      u.alert.rotation.y = t * 4.5;
      u.alert.position.y = (riding ? 2.55 : 2.28) + Math.sin(t * 7) * 0.12;
      u.tag.position.y = riding ? 2.98 : 2.7;
    }

    confetti.tick(dt);
  }

  return {
    group,
    reground,
    applyPropOverrides,
    setPropsVisible,
    isPropsVisible: () => propsVisible,
    syncStamps,
    setBeacon,
    startThief,
    stopThief,
    thiefPosition,
    thiefState,
    triggerParty,
    triggerFestivalStage,
    isFestivalStageManual,
    triggerKick,
    celebrateAt,
    tick,
  };
}
