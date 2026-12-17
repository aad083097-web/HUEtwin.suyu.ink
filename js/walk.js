// 校园角色移动、骑行、飞行与鼠标视角。
import * as THREE from 'three';
import { BICYCLE_RIG, SCOOTER_RIG } from './ride-tuning.mjs';
import { swimBlend, SWIM_START_DEPTH, SWIM_STAND_DEPTH, WADE_SPEED, WADE_JUMP_SPEED, SWIM_SPEED, SWIM_SPRINT_SPEED } from './swim-tuning.mjs';

const KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyC', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'Space']);
const CTRL_MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'ControlLeft', 'ControlRight', 'Space']);

const SLOW_WALK_SPEED = 1.45, WALK_SPEED = 4.7, RUN_SPEED = 9.2 * .8;
const BIKE_SPEED = 9.5, SCOOTER_SPEED = 11.5, SCOOTER_BOOST_SPEED = 22;
const BIKE_COAST_DECEL = BIKE_SPEED ** 2 / (2 * 25);
const BIKE_BRAKE_DECEL = 11.5;
const BIKE_REVERSE_SPEED = 1.45;
// 只有速度超过 40 km/h 撞上才会自动下车：40 km/h 及以下碰撞不甩车，而是自动向旁边挤开
const BIKE_CRASH_SPEED = 40 / 3.6;
const towards=(value,target,maxDelta)=>value+THREE.MathUtils.clamp(target-value,-maxDelta,maxDelta);
const FLY_SPEED = 16, FLY_BOOST = 35;                   // 米/秒
const FLY_CEILING = 160;                                // 飞行高度上限（米，相对校园地面）
const EYE_HEIGHT = 1.68;
const TOUCH_LOOK_KEY='echo-touch-look-v3';
const PREV_TOUCH_LOOK_KEY='echo-touch-look-v2';
const OLD_TOUCH_LOOK_KEY='echo-touch-look';
const TOUCH_LOOK_BASE=.0056;
// 默认灵敏度整体抬到原来的 2 倍（玩家反馈默认偏慢），滑块范围 0.3×～3×。
const TOUCH_LOOK_DEFAULT=2;
const clampTouchLook=value=>THREE.MathUtils.clamp(Math.round(value*10)/10,.3,3);

function readTouchLook(){
  try {
    const saved=Number(localStorage.getItem(TOUCH_LOOK_KEY));
    if(Number.isFinite(saved)&&saved>0) return clampTouchLook(saved);
    // 旧档位按等比例迁移：v2 的 1.0 就是现在的 2.0
    const prev=Number(localStorage.getItem(PREV_TOUCH_LOOK_KEY));
    if(Number.isFinite(prev)&&prev>0) return clampTouchLook(prev*2);
    const old=Number(localStorage.getItem(OLD_TOUCH_LOOK_KEY));
    if(Number.isFinite(old)&&old>0) return clampTouchLook(old);
  } catch { /* Storage can be unavailable. */ }
  return TOUCH_LOOK_DEFAULT;
}

const GRAVITY = 9.81, FALL_LIMIT = 53, BIKE_EYE = 1.82;

export class Walk extends THREE.EventDispatcher {
  constructor(camera, canvas, campus, interaction, physics, onChange) {
    super();
    Object.assign(this, { camera, canvas, interaction, physics, onChange, scale: campus.scale, box: campus.box, model: campus.model });
    this.baseY = campus.model.position.y;               // 校园地面（模型坐标 y = 0）对应的世界高度
    this.coarse = matchMedia('(pointer: coarse)').matches;
    this.keys = new Set();
    this.touchAxes={f:0,r:0,sprint:false};
    this.touchLook=readTouchLook();
    this.rotation = new THREE.Euler(0, 0, 0, 'YXZ');
    // 视角缓动：输入先攒进 pending，再按时间常数逐步吃掉，转视角会有「跟上」的手感
    this.lookPendingX = 0;
    this.lookPendingY = 0;
    this.lookSettle = .10;
    this.lastLookAt = 0;          // 骑行时用来判断「多久没动视角」，2 秒后自动回到跟车视角
    this.flying = false;
    this.grounded = false;
    this.crouching = false;      // 按一下 C 蹲下，再按起身（骑车/游泳/飞行/拍照时自动站起）
    this.spawn = campus.model.localToWorld(new THREE.Vector3(0, 0, 576));   // 南门内侧
    this.bind();
  }

  bind() {
    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === this.canvas;
      this.lockPending = false;
      if (this.cameraMode) return;
      if (locked && (!this.active || (this.inputPaused&&!this.actorFishing) || document.querySelector('dialog[open]:not([data-keep-mouse])'))) { document.exitPointerLock(); return; }
      if (locked === this.locked) return;
      this.locked = locked;
      if (locked) this.drag = null;
      if (!locked) this.keys.clear();                   // 释放鼠标时松开所有按键，避免卡住
      this.dispatchEvent({ type: 'lock', locked });
    });
    this.pointerFallback = () => {
      if (!this.lockPending) return;
      this.lockPending = false;
      if (this.active && !this.locked) this.dispatchEvent({ type: 'lockfailed' });
    };
    document.addEventListener('pointerlockerror', this.pointerFallback);

    document.addEventListener('keydown', e => {
      if (!this.active || this.inputPaused || (this.cameraMode && this.photoYaw===undefined) || e.metaKey || e.altKey) return;
      if (e.ctrlKey && !CTRL_MOVE_KEYS.has(e.code)) return;
      if (document.querySelector('dialog:modal, .wx-gate, .appearance-gate')) return;
      if (this.passenger && !['KeyA','KeyD','ArrowLeft','ArrowRight'].includes(e.code)) return;
      if (e.code === 'KeyF' && !e.ctrlKey) {
        if (!this.flightDisabled && !this.riding) {
          e.preventDefault();
          if (!e.repeat) this.toggleFlight();
        }
        return;
      }
      // C：飞行时是下降键；地面上一按一放切换「蹲下」。骑车上/游泳时忽略。
      if (e.code === 'KeyC' && !e.ctrlKey && !this.flying && !this.riding && !this.swimming && !this.cameraMode) {
        e.preventDefault();
        if (!e.repeat) { this.crouching = !this.crouching; this.onChange?.(); }
        return;
      }
      if (!KEYS.has(e.code) || (e.code==='KeyC' && !this.flying)) return;
      if (this.photoYaw!==undefined && e.code==='Space' && e.target.closest?.('button')) return;
      if (e.target.closest?.('input, textarea, select, [contenteditable]')) return;
      e.preventDefault();
      if (e.code === 'Space' && !e.repeat && !this.flying && !this.riding) this.jump();
      this.keys.add(e.code);
      if (e.ctrlKey) this.keys.add('ControlLeft');
    });
    document.addEventListener('keyup', e => {
      this.keys.delete(e.code);
      if (!e.ctrlKey) { this.keys.delete('ControlLeft'); this.keys.delete('ControlRight'); }
    });
    document.addEventListener('focusin', e => {
      if(e.target.closest?.('input, textarea, select, [contenteditable]')) this.keys.clear();
    });
    window.addEventListener('blur', () => { this.keys.clear(); this.drag = null; });
    document.addEventListener('mousemove', e => {
      if (this.active && !this.cameraMode && this.photoYaw===undefined && (!this.inputPaused||this.actorFishing) && this.locked) this.look(e.movementX, e.movementY);
    });
    this.canvas.addEventListener('contextmenu', e => {
      if (this.active && !this.cameraMode) e.preventDefault();
    });
    // 右键在场景中切换锁定，左键拖动可在未锁定时转向。
    this.canvas.addEventListener('pointerdown', e => {
      if (!this.active || (this.inputPaused&&!this.actorFishing) || this.cameraMode) return;
      if (e.button === 2 && e.pointerType === 'mouse') {
        e.preventDefault();
        if(document.querySelector('dialog[open]:not([data-keep-mouse])')) return;
        if (this.actorFishing) {
          if (!this.locked) this.requestLock();
          return;
        }
        if (document.pointerLockElement === this.canvas) this.releaseLock();
        else this.requestLock();
        return;
      }
      if (e.button !== 0 || this.locked || this.drag || (this.mapMovement && !this.riding && !this.flying && !this.actorFishing)) return;
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
      this.canvas.setPointerCapture(e.pointerId);
    });
    this.canvas.addEventListener('pointermove', e => {
      if (this.drag?.id !== e.pointerId) return;
      this.look(e.clientX - this.drag.x, e.clientY - this.drag.y, e.pointerType === 'touch' ? TOUCH_LOOK_BASE * this.touchLook : undefined);
      this.drag.x = e.clientX;
      this.drag.y = e.clientY;
    });
    const releaseDrag = e => { if (this.drag?.id === e.pointerId) this.drag = null; };
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) this.canvas.addEventListener(event, releaseDrag);

  }

  requestLock() {
    if (this.lockPending) return;
    this.canvas.tabIndex=-1;
    this.canvas.focus({preventScroll:true});
    this.lockPending = true;
    try {
      if (!this.canvas.requestPointerLock) { this.pointerFallback(); return; }
      this.canvas.requestPointerLock()?.catch?.(this.pointerFallback);
    } catch {
      this.pointerFallback();
    }
  }

  releaseLock() {
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
  }

  /** 直接站到指定位置：模型坐标（米）、朝向（正北 0，顺时针）、离校园地面高度（米）、俯仰角（度，向上为正）。给 ?pose= 参数和截图对照用 */
  setPose({ x, z, height = EYE_HEIGHT, bearing = 0, pitch = 0 }) {
    this.swimming = false;
    this.crouching = false;
    this.waterMotion=null;
    this.jumping=this.wadeJump=this.onLakeIce=false;
    this.fallStartFoot=undefined;
    const m = this.model, s = this.scale;
    this.eyeHeight = EYE_HEIGHT;
    this.rotation.set(THREE.MathUtils.degToRad(pitch), -THREE.MathUtils.degToRad(bearing), 0, 'YXZ');
    this.lookPendingX = this.lookPendingY = 0;
    this.lastLookAt = 0;
    this.camera.rotation.copy(this.rotation);
    const p = this.camera.position;
    p.set(m.position.x + x * s, this.baseY + height * s, m.position.z + z * s);
    if (height <= EYE_HEIGHT + 1.5) {
      this.placeOnGround(p.x, p.z);
      return;
    }
    this.floor = this.physics.support(p.x, p.z, p.y) ?? this.baseY;
    this.eye = p.y;
    this.lift = 0;
    this.velocity = 0;
    this.setFlight(true);
    this.onChange();
  }

  setFlight(flying) {
    this.flying = flying;
    this.grounded = false;
    this.fallStartFoot=undefined;
    document.body.classList.toggle('flying', flying);
    this.dispatchEvent({ type: 'flight', flying });
  }

  /**
   * 坐下：直接摆到座位点上，眼睛高度降到坐姿。
   * 参数都是模型本地米（x/z 是地图坐标，height 是离校园地面多高）。
   */
  sitAt({ x, z, height, floorY, seatHeight, bearing = 0, pitch = 0 }) {
    this.sitting = true;
    this.swimming = false;
    this.jumping = this.wadeJump = this.onLakeIce = false;
    this.fallStartFoot = undefined;
    this.waterMotion = null;
    this.rotation.set(THREE.MathUtils.degToRad(pitch), -THREE.MathUtils.degToRad(bearing), 0, 'YXZ');
    this.seatYaw = -THREE.MathUtils.degToRad(bearing);
    this.camera.rotation.copy(this.rotation);
    const m = this.model, s = this.scale;
    const px = m.position.x + x * s;
    const pz = m.position.z + z * s;
    this.camera.position.set(px, this.baseY + height * s, pz);
    this.eyeHeight = EYE_HEIGHT;
    this.eye = this.camera.position.y;
    // 优先使用座椅真实地面标高，避免 physics.support 射到桌椅碰撞盒顶面导致人物悬浮
    this.floor = Number.isFinite(floorY)
      ? (this.baseY + floorY * s)
      : (this.physics.support(px, pz, this.camera.position.y) ?? this.baseY);
    this.benchSeatHeight = Number.isFinite(seatHeight) ? seatHeight : 0.44;
    this.lift = 0;
    this.velocity = 0;
    this.grounded = true;
    this.onChange();
    this.dispatchEvent({ type: 'sit', sitting: true });
  }

  /** 站起来：往身后退半步再落地，免得卡在桌子里 */
  standUp({ back = 0.75 } = {}) {
    if (!this.sitting) return false;
    this.sitting = false;
    this.benchSeatHeight = undefined;
    const s = this.scale, p = this.camera.position;
    const a = this.rotation.y;
    const nx = p.x + Math.sin(a) * back * s;
    const nz = p.z + Math.cos(a) * back * s;
    this.eyeHeight = EYE_HEIGHT;
    this.placeOnGround(nx, nz);
    this.dispatchEvent({ type: 'sit', sitting: false });
    this.onChange();
    return true;
  }

  landAt(pose) {
    this.setPose({ ...pose, height: EYE_HEIGHT });
  }

  jumpSurfaceAt({x,z}) {
    if(!Number.isFinite(x)||!Number.isFinite(z)) return;
    const m=this.model,s=this.scale;
    const wx=m.position.x+x*s,wz=m.position.z+z*s;
    if(this.outside(wx,wz,.34*s,false)) return;
    const top=this.box.max.y+2*s, depth=top-this.box.min.y+3*s;
    const solid=this.physics.topSolid(wx,wz,top,depth);
    const water=this.physics.water(wx,wz,top,depth);
    if(water!==undefined&&(solid===undefined||water-solid>.045*s)) return {x:wx,z:wz,y:water,water:true};
    const support=this.physics.support(wx,wz,top,depth);
    if(support!==undefined&&(solid===undefined||solid-support<.055*s)&&this.physics.clearAt(wx,support,wz)) {
      return {x:wx,z:wz,y:support,water:false};
    }
  }

  clearJumpCamera(point) {
    const s=this.scale, top=this.box.max.y+2*s;
    if(point.y>=this.box.max.y+.42*s) return;
    const solid=this.physics.topSolid(point.x,point.z,top,top-this.box.min.y+3*s);
    if(solid!==undefined) point.y=Math.max(point.y,solid+.42*s);
  }

  landFromJump(pose) {
    const surface=this.jumpSurfaceAt(pose);
    if(!surface) return false;
    const {x,y,z,water}=surface;
    this.rotation.set(THREE.MathUtils.degToRad(pose.pitch||0),-THREE.MathUtils.degToRad(pose.bearing||0),0,'YXZ');
    this.camera.rotation.copy(this.rotation);
    this.standAt(x,z,y);
    if(water) {
      this.camera.position.y=y+.60*this.scale;
      this.swimStep(0,0,1);
    }
    this.onChange();
    return true;
  }

  standAt(x,z,support) {
    this.setFlight(false);
    this.swimming=false;this.waterMotion=null;this.eyeHeight=EYE_HEIGHT;
    this.grounded=true;
    this.floor=support;
    this.jumping=this.wadeJump=false;
    this.onLakeIce=this.physics.lakeIce?.footing(x,z,support)||false;
    this.lift=this.velocity=0;
    this.eye=support+(EYE_HEIGHT+.055)*this.scale;
    this.camera.position.set(x,this.eye,z);
  }

  placeOnGround(x, z, allowGate = true) {
    const s = this.scale;
    const offsets = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2],
      [3, 3], [-3, 3], [3, -3], [-3, -3], [5, 0], [0, 5], [-5, 0], [0, -5]];
    for (const [dx, dz] of offsets) {
      const tx = x + dx * s, tz = z + dz * s;
      const support = this.walkableGround(tx, tz);
      if (support === undefined) continue;
      this.standAt(tx,tz,support);
      this.onChange();
      return true;
    }
    return allowGate && this.placeOnGround(this.spawn.x, this.spawn.z, false);
  }

  walkableGround(x, z) {
    const terrain = this.heightAt(x, z);
    if (terrain === undefined) return;
    const s = this.scale;
    const ground = this.physics.support(x, z, terrain + 2.6 * s, 3.4 * s);
    if (ground === undefined || this.waterAt(x, z, ground) || !this.physics.clearAt(x, ground, z)) return;
    return ground;
  }

  canLandAt({ x, z }) {
    const m = this.model, s = this.scale;
    return this.walkableGround(m.position.x + x * s, m.position.z + z * s) !== undefined;
  }

  /** 在当前脚下高度附近找可站立地面（避免从高空向下打射线直接把人传到楼顶） */
  groundNear({ x, z }, refFloor = this.floor) {
    const m = this.model, s = this.scale;
    const wx = m.position.x + x * s, wz = m.position.z + z * s;
    if (this.outside(wx, wz, .34 * s, false)) return null;
    const base = Number.isFinite(refFloor) ? refFloor : this.floor;
    const top = base + 1.45 * s;
    const ground = this.physics.support(wx, wz, top, 3.2 * s);
    if (ground === undefined || Math.abs(ground - base) > 1.45 * s) return null;
    if (this.waterAt(wx, wz, ground) || !this.physics.clearAt(wx, ground, wz)) return null;
    return { wx, wz, ground };
  }

  /** 回到南门内侧，朝北，落在地面上 */
  placeAtGate() {
    this.rotation.set(0, 0, 0);
    this.camera.rotation.copy(this.rotation);
    this.placeOnGround(this.spawn.x, this.spawn.z);
  }

  start({ lock = true } = {}) {
    if (this.active) return;
    const controls = this.interaction.controls;
    this.saved = { position: this.camera.position.clone(), target: controls.target.clone() };
    this.interaction.tween = null;
    this.interaction.select(null);
    controls.enabled = false;
    this.active = true;
    this.locked = false;
    this.placeAtGate();
    document.body.classList.add('walking');
    if (!this.coarse && lock) this.requestLock();
    this.dispatchEvent({ type: 'start' });
    this.onChange();
  }

  stop() {
    if (!this.active) return;
    this.active = this.locked = this.flying = false;
    this.keys.clear();
    this.drag = null;
    this.releaseLock();
    const controls = this.interaction.controls;
    this.camera.position.copy(this.saved.position);
    controls.target.copy(this.saved.target);
    controls.enabled = true;
    controls.update();
    document.body.classList.remove('walking', 'flying');
    this.dispatchEvent({ type: 'stop' });
    this.onChange();
  }

  /** 触屏（右手拖动）转视角灵敏度，倍数 0.5~2.0，写入本地后下次沿用 */
  setTouchLook(scale) {
    const v=clampTouchLook(Number(scale)||TOUCH_LOOK_DEFAULT);
    this.touchLook=v;
    try{ localStorage.setItem(TOUCH_LOOK_KEY,String(v)); }catch{}
    return v;
  }

  look(dx, dy, sensitivity = .0023) {
    if(this.incapacitated) return;
    this.lastLookAt = performance.now();
    // 不直接改朝向，先攒着，由 settleLook 按缓动过渡吃掉（转向不再是「一跳到位」）
    const limit = .9;
    this.lookPendingY = THREE.MathUtils.clamp(this.lookPendingY - dx * sensitivity, -limit, limit);
    this.lookPendingX = THREE.MathUtils.clamp(this.lookPendingX - dy * sensitivity, -limit, limit);
  }

  /**
   * 骑行跟车视角：默认朝车辆前进方向。
   * 玩家用手动转视角后先让他看 2 秒，超过 2 秒没有再动视角，就缓动回车辆朝向（同时把俯仰回正）。
   * 返回是否真的转了，供按需渲染判断。
   */
  followRideView(dt) {
    if (!this.riding) return false;
    if (this.lastLookAt && performance.now() - this.lastLookAt < 2000) return false;
    if (!(dt > 0)) return false;
    const targetYaw = Number.isFinite(this.bikeYaw) ? this.bikeYaw : this.rotation.y;
    const dy = Math.atan2(Math.sin(targetYaw - this.rotation.y), Math.cos(targetYaw - this.rotation.y));
    const turning = Math.abs(dy) > .0015;
    const leveling = Math.abs(this.rotation.x) > .0015;
    if (!turning && !leveling) return false;
    const k = 1 - Math.exp(-dt / .28);
    this.rotation.y += dy * k;
    this.rotation.x -= this.rotation.x * k;
    this.camera.rotation.copy(this.rotation);
    this.onChange();
    return true;
  }

  /** 每帧把攒下的视角输入缓动吃进朝向；返回是否真的转了（供按需渲染判断）*/
  settleLook(dt) {
    if (!this.lookPendingX && !this.lookPendingY) return false;
    if (!(dt > 0)) dt = 1 / 60;
    const k = 1 - Math.exp(-dt / Math.max(.02, this.lookSettle));
    const stepX = this.lookPendingX * k, stepY = this.lookPendingY * k;
    this.lookPendingX -= stepX;
    this.lookPendingY -= stepY;
    if (Math.abs(this.lookPendingX) < 1e-4) this.lookPendingX = 0;
    if (Math.abs(this.lookPendingY) < 1e-4) this.lookPendingY = 0;
    this.rotation.y += stepY;
    this.rotation.x = THREE.MathUtils.clamp(this.rotation.x + stepX, -1.54, 1.54);
    this.camera.rotation.copy(this.rotation);
    this.onChange();
    return true;
  }

  jump() {
    if (this.boating||this.incapacitated) return;
    if (this.riding || this.swimming || !this.grounded) return;
    const wading = this.waterMotion?.depth > .04;
    if (wading && this.waterMotion.depth >= SWIM_START_DEPTH) return;
    // 蹲着跳不自然：起跳前先站起来，用站立的跳跃动作
    if (this.crouching) { this.crouching = false; this.onChange?.(); }
    this.adjustEyeHeight(EYE_HEIGHT);
    this.playMovement('jump',.74);
    this.fallStartFoot=this.camera.position.y-EYE_HEIGHT*this.scale;
    this.waterMotion = null;
    this.jumping = true;
    this.wadeJump = Boolean(wading);
    this.velocity = (wading ? WADE_JUMP_SPEED : 4.5) * (Number.isFinite(this.jumpBoost) && this.jumpBoost > 0 ? this.jumpBoost : 1);
    this.grounded = false;
  }

  /** 当前位置：模型坐标（米，+x 东，-z 北）、朝向（正北为 0，顺时针）、离校园地面的高度 */
  pose() {
    const p = this.camera.position, m = this.model, s = this.scale;
    return {
      x: (p.x - m.position.x) / s,
      z: (p.z - m.position.z) / s,
      pitch: this.rotation.x * 180 / Math.PI,
      bearing: ((-this.rotation.y * 180 / Math.PI) % 360 + 360) % 360,
      height: (p.y - this.baseY) / s,
      flying: this.flying,
    };
  }

  // ---------- 飞行 ----------
  toggleFlight() {
    if (this.riding || this.boating || this.flightDisabled) return;
    if (!this.active) return;
    if (this.flying) { this.land(); return; }
    this.setFlight(true);
    this.lift = this.velocity = 0;
    this.onChange();
  }

  /** 退出飞行后交给重力，地面和屋顶均由胶囊碰撞支持。 */
  land() {
    const p = this.camera.position, s = this.scale;
    const support = this.physics.support(p.x, p.z, p.y - .30 * s);
    if (support === undefined || this.waterAt(p.x, p.z, support, p.y)) {
      this.dispatchEvent({ type: 'notice', text: '下方是水面或没有落脚处，请移到陆地或屋顶上方' });
      return;
    }
    this.setFlight(false);
    this.floor = support;
    this.velocity = 0;
    this.lift = Math.max(0, (p.y - support) / s - EYE_HEIGHT);
    this.onChange();
  }

  heightAt(x, z) { return this.physics.terrain(x, z, this.box.max.y + this.scale); }

  surfaceAt(x, z) {
    const terrain = this.heightAt(x, z);
    if (terrain === undefined) return;
    return this.physics.support(x, z, terrain + .95 * this.scale, 1.3 * this.scale) ?? terrain;
  }

  get rideFloor() {
    return (this.camera.position.y - this.baseY) / this.scale - (this.eyeHeight ?? EYE_HEIGHT) - .025;
  }

  waterAt(x, z, floor, top = floor + 8 * this.scale) {
    return this.physics.water(x, z, top, top - floor + .08 * this.scale) !== undefined;
  }

  bicycleWater() {
    const p=this.camera.position,s=this.scale;
    const water=this.physics.water(p.x,p.z,p.y+s,8*s);
    if(water===undefined) return;
    const wheels=p.y-(this.eyeHeight??BIKE_EYE)*s;
    if(wheels>water+.10*s) return;
    const bed=this.physics.support(p.x,p.z,p.y,14*s,water);
    if(bed===undefined || water-bed>.08*s) return water;
  }

  enterWater() {
    this.adjustEyeHeight(EYE_HEIGHT);
    this.swimStep(0,0,0);
  }

  swimStep(dx,dz,dt) {
    const p=this.camera.position,s=this.scale;
    const x=p.x+dx,z=p.z+dz;
    if(this.outside(x,z,.34*s)) return false;
    const previous=this.waterMotion;
    const top=p.y+.8*s;
    const surface=this.physics.water(x,z,top,13*s);
    if(surface===undefined&&!previous) return false;
    let ground=this.physics.support(x,z,top,14*s,surface);
    if(surface===undefined) ground=this.walkableGround(x,z)??ground;
    const depth=surface===undefined?0:ground===undefined?2:Math.max(0,(surface-ground)/s);
    const currentFoot=p.y-(this.eyeHeight??EYE_HEIGHT)*s;
    if(!previous&&(depth<=.04||currentFoot>surface+.10*s)) return false;
    // A knee-deep jump keeps its ballistic arc; only deeper water can catch a
    // descending swimmer before the capsule reaches the bed.
    if(this.jumping&&(this.velocity>0||depth<SWIM_START_DEPTH)) return false;
    if(previous&&(dx||dz)&&surface===undefined&&ground!==undefined&&
      this.physics.lakeIce?.footing(x,z,ground)&&this.physics.clearAt(x,ground,z)) {
      // The lip can be higher than stepping distance from the lake bed. Allow
      // a deliberate move onto the rim so players can climb out of their hole.
      p.set(x,ground+(EYE_HEIGHT+.025)*s,z);
      this.floor=ground;this.eye=p.y;this.eyeHeight=EYE_HEIGHT;
      this.swimming=false;this.waterMotion=null;this.onLakeIce=this.grounded=true;
      this.velocity=this.lift=0;
      return true;
    }
    if(depth<.96&&(ground===undefined||((dx||dz)&&
      (ground>currentFoot+.33*s||!this.physics.clearAt(x,ground+.045*s,z,surface))))) return false;
    const swimming=depth>=(this.swimming?SWIM_STAND_DEPTH:SWIM_START_DEPTH);
    const blend=swimBlend(depth,swimming);
    const standingEye=(ground??surface)+EYE_HEIGHT*s;
    const floatEye=(surface??ground)+.61*s;
    const desiredEye=THREE.MathUtils.lerp(standingEye,floatEye,blend);
    const desiredFoot=THREE.MathUtils.lerp(ground??surface,(surface??ground)-.25*s,blend);
    const eye=THREE.MathUtils.damp(p.y,desiredEye,10,dt);
    const foot=THREE.MathUtils.damp(currentFoot,desiredFoot,10,dt);
    const dry=depth<=.04&&Math.abs(eye-desiredEye)<.055*s;
    const changed=Boolean(dx||dz)||Math.abs(eye-p.y)>.001*s||this.swimming!==swimming;
    this.swimming=swimming;
    this.fallStartFoot=undefined;
    this.waterMotion=dry?null:{surface:depth>.04?surface:undefined,depth,blend};
    p.set(x,dry?desiredEye:eye,z);
    this.eyeHeight=dry?EYE_HEIGHT:(eye-foot)/s;
    this.floor=dry?ground:foot;this.eye=p.y;this.velocity=this.lift=0;this.grounded=!swimming;
    this.jumping=this.wadeJump=false;
    this.onLakeIce=Boolean(dry&&this.physics.lakeIce?.footing(x,z,this.floor));
    return changed;
  }

  clipCamera(from, to) { return this.physics.clipCamera(from, to); }

  /** 空气墙：校园围墙以外不能去，只能远望。碰到时提示一次（3 秒内不重复） */
  outside(x, z, margin, notify=true) {
    const out = x < this.box.min.x + margin || x > this.box.max.x - margin || z < this.box.min.z + margin || z > this.box.max.z - margin;
    if (out&&notify) {
      const now = performance.now();
      if (now - (this.wallNoticeAt || 0) > 3000) {
        this.wallNoticeAt = now;
        this.dispatchEvent({ type: 'notice', text: '前面是校外，只能远远看看' });
      }
    }
    return out;
  }

  moveBody(dx, dy, dz, eyeHeight, flight = false) {
    const p = this.camera.position, s = this.scale;
    if ((dx || dz) && this.outside(p.x + dx, p.z + dz, .34 * s)) dx = dz = 0;
    if (!flight && this.riding && this.vehicleSpeed && (dx || dz)) {
      const water = this.physics.water(p.x + dx, p.z + dz, p.y, 241 * s);
      if (water !== undefined) {
        const support = this.physics.support(p.x + dx, p.z + dz, p.y - .20 * s);
        if (support !== undefined && water >= support - .08 * s) dx = dz = 0;
      }
    }
    const mode=flight?'flight':this.vehicleSpeed?'cart':this.riding?'ride':'walk';
    const result=this.physics.move(p,eyeHeight,dx,dy,dz,mode,this.grounded);
    if (result.wallImpact) this.bikeWallImpact=true;
    p.x += result.x;
    p.y += result.y;
    p.z += result.z;
    if (!flight) {
      this.grounded = result.grounded;
      if (!this.grounded && dy < 0 && Math.abs(result.y) < .002 * s) {
        const foot = p.y - eyeHeight * s;
        const support = this.physics.support(p.x, p.z, foot + .045 * s, .085 * s);
        this.grounded = support !== undefined;
      }
      if (this.grounded) {
        this.floor = p.y - eyeHeight * s;
        if (this.velocity < 0) this.velocity = 0;
      } else {
        const support = this.physics.support(p.x, p.z, p.y - .35 * s);
        if (support !== undefined) this.floor = support;
        if (result.ceiling && this.velocity > 0) this.velocity = 0;
      }
      this.onLakeIce=this.grounded&&Boolean(this.physics.lakeIce?.footing(p.x,p.z,this.floor));
      this.eye = p.y;
      this.lift = Math.max(0, (p.y - this.floor) / s - eyeHeight);
    }
    return Math.abs(result.x) + Math.abs(result.y) + Math.abs(result.z) > .0001;
  }

  settleLakeIce() {
    const ice=this.physics.lakeIce;
    if (!ice?.active && !this.onLakeIce) return false;
    const p=this.camera.position, s=this.scale;
    const eyeHeight=this.riding?BIKE_EYE:EYE_HEIGHT;
    const foot=p.y-(this.eyeHeight??eyeHeight)*s;
    const surface=ice.surface(p.x,p.z);
    if (this.onLakeIce && surface===undefined) this.onLakeIce=this.grounded=false;
    // Ice can form above feet already in the lake. Move onto its top before
    // idle, swimming and bicycle updates use the old support height.
    if (surface===undefined || foot>=surface || surface-foot>3*s ||
        !this.physics.clearAt(p.x,surface,p.z)) return false;
    this.floor=surface;
    this.eyeHeight=eyeHeight;
    this.eye=p.y=surface+(eyeHeight+.025)*s;
    this.lift=this.velocity=0;
    this.waterMotion=null;
    this.swimming=this.jumping=this.wadeJump=false;
    this.onLakeIce=this.grounded=true;
    return true;
  }

  playMovement(kind,strength) {
    const {x,z}=this.camera.position;
    const surface=this.onLakeIce?'ice':this.waterMotion?'water':this.physics?.stepSurface?.(x,z,this.floor);
    this.dispatchEvent({type:'movement-sound',kind,surface:surface||'paving',strength});
  }

  update(dt) {
    if ((this.cameraMode && this.photoYaw===undefined) || this.passenger || this.boating) return false;
    if(this.actorFishing) return false;
    if(this.sitting) return false;   // 坐着的时候只转视角不动地方，要起身交给 standUp()
    const settled=!this.flying&&this.settleLakeIce();
    if (this.incapacitated) return settled;
    if (this.inputPaused) {
      if(this.waterMotion) return this.swimStep(0,0,dt)||settled;
      if (dt<=0 || this.flying || this.grounded) return settled;
      return this.gravityStep(dt,0,0,this.eyeHeight)||settled;
    }
    if (this.riding) {
      // 注意：不能写成 updateBike(dt)||followRideView(dt)，短路会让跟车视角永远不执行
      const biked = this.updateBike(dt);
      const followed = this.followRideView(dt);
      return biked || followed || settled;
    }
    if (this.flying) return this.updateFlight(dt);
    const p=this.camera.position, x=p.x, z=p.z, onGround=this.grounded;
    const changed=this.updateWalk(dt)||settled;
    const meters=Math.hypot(p.x-x,p.z-z)/this.scale;
    if(onGround&&this.grounded&&!this.swimming&&dt>0&&meters>.002&&meters<1.5) {
      const speed=meters/dt, running=speed>5.45, strolling=speed<2.2;
      this.stepDistance=(this.stepDistance??0)+meters;
      const stride=running?2.22:strolling?1.25:1.75;
      if(this.stepDistance>=stride) {
        this.stepDistance%=stride;
        this.playMovement('step',running?.93:strolling?.42:.68);
      }
    } else if(!this.grounded||this.swimming) this.stepDistance=0;
    return changed;
  }

  axes() {
    const pressed = (...codes) => codes.some(code => this.keys.has(code));
    return {
      pressed,
      f: THREE.MathUtils.clamp(Number(pressed('KeyW', 'ArrowUp')) - Number(pressed('KeyS', 'ArrowDown'))+this.touchAxes.f,-1,1),
      r: THREE.MathUtils.clamp(Number(pressed('KeyD', 'ArrowRight')) - Number(pressed('KeyA', 'ArrowLeft'))+this.touchAxes.r,-1,1),
      sprint: this.touchAxes.sprint || pressed('ShiftLeft', 'ShiftRight'),
      slow: pressed('ControlLeft', 'ControlRight'),
    };
  }

  updateFlight(dt) {
    const { pressed, f, r, sprint, slow } = this.axes();
    const climb = Number(pressed('Space')) - Number(pressed('KeyC'));
    if (!(f || r || climb) || dt <= 0) return false;
    const s = this.scale, p = this.camera.position;
    const a = Math.sin(this.rotation.y), b = Math.cos(this.rotation.y);
    const factor = (slow ? 4.5 : sprint ? FLY_BOOST : FLY_SPEED) * s * dt / Math.max(1, Math.hypot(f, r, climb));
    const dy = Math.min(climb * factor, this.baseY + FLY_CEILING * s - p.y);
    return this.moveBody((r * b - f * a) * factor, dy, (-r * a - f * b) * factor, EYE_HEIGHT, true);
  }

  gravityStep(dt, vx, vz, eye) {
    let changed = false;
    const s = this.scale, p = this.camera.position;
    const steps = Math.max(1, Math.ceil(dt * 60));
    const step = dt / steps;
    for (let i = 0; i < steps; i++) {
      const before = this.velocity, hadSupport=this.grounded, footBefore=p.y-eye*s;
      this.velocity = this.grounded && before <= 0 ? -.60 : Math.max(-FALL_LIMIT, before - GRAVITY * step);
      changed = this.moveBody(vx * step * s, (before + this.velocity) * .5 * step * s,
        vz * step * s, eye) || changed;
      if (this.jumping && this.grounded && before <= 0) {
        this.jumping=this.wadeJump=false;
        const p=this.camera.position;
        if (this.onLakeIce && this.physics.lakeIce.land(p.x,p.z,this.floor)) {
          this.onLakeIce=this.grounded=false;
          this.swimStep(0,0,step);
          return true;
        }
      }
      if (!this.grounded) {
        this.fallStartFoot??=footBefore;
      } else {
        const fall=this.fallStartFoot;
        this.fallStartFoot=undefined;
        if(!hadSupport&&before<-1.7) {
          if(!this.riding) this.playMovement('land',Math.min(1,.62-before*.055));
          const metres=((fall??footBefore)-(p.y-eye*s))/s;
          const water=this.physics.water(p.x,p.z,p.y,.9*s+eye*s);
          if (metres>=2.7&&(water===undefined||water-(p.y-eye*s)<SWIM_START_DEPTH)) {
            this.dispatchEvent({type:'landing-impact',metres});
            if(this.incapacitated) return true;
          }
        }
      }
    }
    if (this.camera.position.y < this.baseY - 45 * s) this.placeAtGate();
    else this.rescueUnderground(eye);
    return changed;
  }

  /** 若人物/骑行意外穿到校内上层地表下方（非湖岸/湖水区域），自动无缝传回正上方地面 */
  rescueUnderground(eye = EYE_HEIGHT) {
    if (this.flying || this.swimming || this.waterMotion || this.boating) return false;
    const s = this.scale, p = this.camera.position;
    const footY = p.y - eye * s;
    const localFoot = (footY - this.baseY) / s;
    if (localFoot >= -0.65) return false;
    // 在湖水里或湖岸自然缓坡（精工湖/西湿地/东池塘 12m 内）下水游泳时，绝不误触发传回岸上
    if (this.physics.water(p.x, p.z, this.baseY + 4 * s, 12 * s) !== undefined) return false;
    if (localFoot > -3.2) {
      for (const rad of [6, 12]) {
        for (let i = 0; i < 8; i++) {
          const a = i * Math.PI / 4;
          if (this.physics.water(p.x + Math.cos(a) * rad * s, p.z + Math.sin(a) * rad * s, this.baseY + 4 * s, 12 * s) !== undefined) {
            return false;
          }
        }
      }
    }
    // 只有头顶确实被上层硬地面盖住（穿模掉进建筑/地表下）或跌破 -2.4m 深坑时才传回上方
    const topAtSelf = this.walkableGround(p.x, p.z);
    const trappedUnderSurface = topAtSelf !== undefined && topAtSelf > footY + 0.85 * s;
    if (!trappedUnderSurface && localFoot >= -2.4) return false;
    const liftTo = (wx, wz) => {
      const top = this.walkableGround(wx, wz);
      if (top === undefined || (top - this.baseY) / s < -0.5) return false;
      if (!this.physics.clearAt(wx, top + 0.05 * s, wz)) return false;
      p.set(wx, top + eye * s, wz);
      this.floor = top;
      this.eye = p.y;
      this.velocity = 0;
      this.grounded = true;
      this.fallStartFoot = undefined;
      return true;
    };
    if (liftTo(p.x, p.z)) return true;
    for (const r of [1.8, 3.6, 6.0, 9.5, 14.0]) {
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4;
        if (liftTo(p.x + Math.cos(a) * r * s, p.z + Math.sin(a) * r * s)) return true;
      }
    }
    return false;
  }

  get bicycleBearing() {
    const yaw=this.bikeYaw??this.rotation.y;
    return ((-yaw*180/Math.PI)%360+360)%360;
  }

  updateBike(dt) {
    if (dt <= 0) return false;
    const { f:input,r,sprint,pressed }=this.axes();
    const scooter=this.electricBike;
    const rig=scooter?SCOOTER_RIG:BICYCLE_RIG;
    const wheelbase=rig.rear-rig.front;
    const f=!this.vehicleSpeed&&pressed('KeyS','ArrowDown')?-1:input;
    const prior=this.driveSpeed||0;
    const braking=this.keys.has('Space');
    this.bikeBrakeSpeed=!this.vehicleSpeed&&(braking||f<0&&prior>0)
      ? Math.min(Math.abs(prior),this.bikeSpeed||0) : 0;
    let next;
    if (this.vehicleSpeed) {
      const driving=f>0&&!braking;
      const limit=this.vehicleSpeed*(sprint?1.5:1);
      next=THREE.MathUtils.damp(prior,driving?limit:0,braking||f<0?13:driving?2.2:1.9,dt);
      if(next<.10&&!driving) next=0;
    } else if (braking) {
      next=towards(prior,0,BIKE_BRAKE_DECEL*dt);
    } else if (f>0) {
      const boost=sprint&&!this.bikeBoostDisabled;
      const limit=scooter?(boost?SCOOTER_BOOST_SPEED:SCOOTER_SPEED):BIKE_SPEED*(boost?2:1);
      const launch=prior>=0&&prior<3;
      const acceleration=prior<0?3.8:(scooter?(boost?5.4:3.8):(boost?4.6:3.1))*(launch?2:1);
      next=towards(prior,limit,acceleration*dt);
    } else if (f<0) {
      next=prior>0?towards(prior,0,BIKE_BRAKE_DECEL*dt):towards(prior,-BIKE_REVERSE_SPEED,2.1*dt);
    } else {
      next=towards(prior,0,(prior<0?2.2:BIKE_COAST_DECEL)*dt);
    }
    this.driveSpeed=next;
    this.bikeReversing=!this.vehicleSpeed&&!braking&&(next<-.025 || f<0&&next===0);
    this.bikeBoosting=!this.vehicleSpeed&&!braking&&f>0&&sprint&&!this.bikeBoostDisabled&&next>.25;
    const priorYaw=this.bikeYaw??this.rotation.y;
    const movement=(prior+next)*.5;
    let yawDelta, dx, dz;
    if (this.vehicleSpeed) {
      yawDelta=-r*(.70+Math.min(this.bikeSpeed||0,10)*.07)*dt;
      const yaw=priorYaw+yawDelta;
      dx=-Math.sin(yaw)*movement*dt;
      dz=-Math.cos(yaw)*movement*dt;
    } else {
      const maxSteer=THREE.MathUtils.lerp(.53,.19,THREE.MathUtils.smoothstep(Math.abs(movement),1.8,10.5));
      const previousSteer=this.bikeSteer||0;
      this.bikeSteer=THREE.MathUtils.damp(previousSteer,-r*maxSteer,12,dt);
      const averageSteer=(previousSteer+this.bikeSteer)*.5;
      yawDelta=movement*Math.tan(averageSteer)/wheelbase*dt;
      // 满舵时允许的转角是条曲线：转弯半径随速度线性变大（1.2 m → 16 m），
      // 角速度 = v / R 所以低速灵活、高速变钝但始终转得动；接近上限才压，
      // 不是硬砍，手感上不会突然"打滑"。
      const speedAbs=Math.abs(movement);
      const maxYawRate=speedAbs/(1.2+.70*speedAbs);
      const natural=Math.abs(yawDelta)/Math.max(dt,1e-6);
      const blend=THREE.MathUtils.smoothstep(natural,maxYawRate*.55,maxYawRate*1.4);
      const rate=THREE.MathUtils.lerp(natural,Math.min(natural,maxYawRate),blend);
      yawDelta=Math.sign(yawDelta)*rate*dt;
      const middle=priorYaw+yawDelta*.5, yaw=priorYaw+yawDelta;
      // Integrate the rear contact patch, then recover the frame center.
      dx=-Math.sin(middle)*movement*dt+rig.rear*(Math.sin(priorYaw)-Math.sin(yaw));
      dz=-Math.cos(middle)*movement*dt+rig.rear*(Math.cos(priorYaw)-Math.cos(yaw));
      const lean=THREE.MathUtils.clamp(movement*movement*Math.tan(averageSteer)/(wheelbase*9.81),-.23,.23);
      this.bikeLean=THREE.MathUtils.damp(this.bikeLean||0,lean,8,dt);
    }
    this.bikeYaw=priorYaw+yawDelta;
    if (!movement&&!this.bikeSpeed&&this.grounded&&this.eyeHeight===BIKE_EYE) return Boolean(r);
    const p=this.camera.position,x=p.x,z=p.z;
    this.adjustEyeHeight(BIKE_EYE);
    this.bikeWallImpact=false;
    const reach=Math.abs(movement<0?rig.rear:rig.front)+rig.radius-.13;
    const noseHit=!this.vehicleSpeed&&this.grounded&&Math.abs(movement)>.12&&
      this.physics.bikeObstacle(p,BIKE_EYE,dx*this.scale,dz*this.scale,reach);
    const moved=this.gravityStep(dt,noseHit?0:dx/dt,noseHit?0:dz/dt,BIKE_EYE);
    if(this.incapacitated) return true;
    const speed=Math.min(Math.abs(movement),Math.hypot(p.x-x,p.z-z)/(this.scale*dt));
    const impact=Math.max(Math.abs(prior),this.bikeSpeed||0);
    if (!this.vehicleSpeed&&(noseHit||this.bikeWallImpact)&&impact>BIKE_CRASH_SPEED&&impact-speed>1.65) {
      this.bikeCrash={side:r<0?1:-1};
      this.driveSpeed=this.bikeSpeed=0;
      return true;
    }
    if (!this.vehicleSpeed&&(noseHit||this.bikeWallImpact)) {
      // 40 km/h 及以下碰撞不下车，自动检测左右空隙向旁边平滑挤开
      const rx = Math.cos(this.bikeYaw), rz = -Math.sin(this.bikeYaw);
      const foot = p.y - BIKE_EYE * this.scale;
      const rightClear = this.physics.clearAt(p.x + rx * .65 * this.scale, foot + .12 * this.scale, p.z + rz * .65 * this.scale);
      const leftClear  = this.physics.clearAt(p.x - rx * .65 * this.scale, foot + .12 * this.scale, p.z - rz * .65 * this.scale);
      const pushSide = r ? Math.sign(r) : (rightClear && !leftClear ? 1 : leftClear && !rightClear ? -1 : 1);
      const nudge = Math.min(.55, Math.max(.22, impact * dt * 1.4)) * this.scale;
      this.moveBody(rx * pushSide * nudge, 0, rz * pushSide * nudge, BIKE_EYE);
      this.bikeYaw -= pushSide * Math.min(.16, dt * 3.8);
      if (noseHit) this.driveSpeed = Math.sign(this.driveSpeed || 1) * Math.min(Math.abs(this.driveSpeed || 0), 2.8);
    }
    if (!this.vehicleSpeed&&Math.abs(movement)>.6&&speed<.10) {
      this.bikeBlockedFor=(this.bikeBlockedFor||0)+dt;
      if (this.bikeBlockedFor>.24) this.driveSpeed=0;
    } else this.bikeBlockedFor=0;
    this.bikeSpeed=THREE.MathUtils.damp(this.bikeSpeed||0,speed,15,dt);
    if (this.bikeSpeed<.08) this.bikeSpeed=0;
    return moved || Boolean(r);
  }

  adjustEyeHeight(next) {
    const old = this.eyeHeight ?? EYE_HEIGHT;
    if (next === old) return;
    this.camera.position.y += (next - old) * this.scale;
    this.eyeHeight = next;
  }

  updateWalk(dt) {
    const { f, r, sprint, slow } = this.axes();
    const boost=sprint&&!slow&&!this.storySprintDisabled;
    const diagonal=Math.max(1,Math.hypot(f,r));
    const a = Math.sin(this.photoYaw??this.rotation.y), b = Math.cos(this.photoYaw??this.rotation.y);
    const mapMovement=this.mapMovement&&this.photoYaw===undefined;
    if (mapMovement && (f || r)) {
      this.rotation.y = -Math.atan2(r, f);
      this.camera.rotation.copy(this.rotation);
    }
    const vx=mapMovement?r:r*b-f*a, vz=mapMovement?-f:-r*a-f*b;
    if(this.waterMotion) {
      const {depth,blend}=this.waterMotion;
      const shallow=THREE.MathUtils.smoothstep(depth,.10,SWIM_START_DEPTH);
      const landBase=slow?SLOW_WALK_SPEED:boost?RUN_SPEED:WALK_SPEED;
      const wading=THREE.MathUtils.lerp(landBase,slow?Math.min(SLOW_WALK_SPEED,WADE_SPEED):WADE_SPEED,shallow);
      const swimTarget=slow?SLOW_WALK_SPEED:boost?SWIM_SPRINT_SPEED:SWIM_SPEED;
      const stroke=THREE.MathUtils.lerp(wading,swimTarget,blend)/diagonal;
      return this.swimStep(vx*stroke*dt*this.scale,vz*stroke*dt*this.scale,dt)||this.swimStep(0,0,dt);
    }
    const changedEye=(this.eyeHeight??EYE_HEIGHT)!==EYE_HEIGHT;
    this.adjustEyeHeight(EYE_HEIGHT);
    if(!(f||r||changedEye)&&this.grounded&&this.velocity===0) return false;
    const baseSpeed=slow?SLOW_WALK_SPEED:this.wadeJump?WADE_SPEED:boost?RUN_SPEED:WALK_SPEED;
    const speed=baseSpeed*(slow?1:(Number.isFinite(this.speedBoost)&&this.speedBoost>0?this.speedBoost:1))/diagonal;
    const walked=this.gravityStep(dt,vx*speed,vz*speed,EYE_HEIGHT);
    return this.swimStep(0,0,dt)||walked||changedEye;
  }
}
