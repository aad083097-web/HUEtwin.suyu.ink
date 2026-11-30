// 第一人称漫游 + 飞行。操作方式照 Unity 校园漫游：
//   WASD / 方向键移动，Shift 加速，鼠标转向（点击画面锁定鼠标，Esc 只是释放鼠标，不退出漫游），
//   空格跳跃，F 切换飞行；飞行时空格上升、C 下降、Shift 加速。
// 触屏：滑动转向，屏幕按钮移动。
// 事件（addEventListener）：start / stop / lock（locked）/ lockfailed / flight（flying）/ notice（text）
import * as THREE from 'three';

const KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyC', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'Space']);

const WALK_SPEED = 4.7, RUN_SPEED = 9.2;
const BIKE_SPEED = 9.5;                // 米/秒
const FLY_SPEED = 16, FLY_BOOST = 35;                   // 米/秒
const FLY_CEILING = 160;                                // 飞行高度上限（米，相对校园地面）
const EYE_HEIGHT = 1.68;
const GRAVITY = 9.81, FALL_LIMIT = 53, BIKE_EYE = 1.82;

export class Walk extends THREE.EventDispatcher {
  constructor(camera, canvas, campus, interaction, physics, onChange) {
    super();
    Object.assign(this, { camera, canvas, interaction, physics, onChange, scale: campus.scale, box: campus.box, model: campus.model });
    this.baseY = campus.model.position.y;               // 校园地面（模型坐标 y = 0）对应的世界高度
    this.hud = document.getElementById('walk-hud');
    this.enter = document.getElementById('walk-enter');
    this.coarse = matchMedia('(pointer: coarse)').matches;
    this.keys = new Set();
    this.rotation = new THREE.Euler(0, 0, 0, 'YXZ');
    this.flying = false;
    this.grounded = false;
    this.spawn = campus.model.localToWorld(new THREE.Vector3(0, 0, 576));   // 南门内侧
    this.bind();
    this.enter.disabled = false;
  }

  bind() {
    this.enter.addEventListener('click', () => this.start());
    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === this.canvas;
      if (locked && !this.active) { document.exitPointerLock(); return; }
      if (locked === this.locked) return;
      this.locked = locked;
      if (!locked) this.keys.clear();                   // 释放鼠标时松开所有按键，避免卡住
      this.dispatchEvent({ type: 'lock', locked });
    });
    this.pointerFallback = () => { if (this.active && !this.locked) this.dispatchEvent({ type: 'lockfailed' }); };
    document.addEventListener('pointerlockerror', this.pointerFallback);

    document.addEventListener('keydown', e => {
      if (!this.active || this.inputPaused || e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('dialog[open]')) return;   // 地图打开时不响应移动键
      if (e.code === 'KeyF') {
        e.preventDefault();
        if (!e.repeat) this.toggleFlight();
        return;
      }
      if (!KEYS.has(e.code)) return;
      if (e.target instanceof HTMLInputElement && e.code.startsWith('Arrow')) return;   // 时间滑块有焦点时方向键留给滑块
      e.preventDefault();
      if (e.code === 'Space' && !e.repeat && !this.flying) this.jump();
      this.keys.add(e.code);
    });
    document.addEventListener('keyup', e => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.drag = null; });
    document.addEventListener('mousemove', e => {
      if (this.active && this.locked) this.look(e.movementX, e.movementY);
    });
    // 画面没有锁定鼠标时：点击会尝试重新锁定；同时允许按住拖动转向（锁不上、触屏时靠它）
    this.canvas.addEventListener('pointerdown', e => {
      if (!this.active || this.locked || this.drag || (this.mapMovement && !this.riding && !this.flying)) return;
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
      this.canvas.setPointerCapture(e.pointerId);
      if (!this.coarse && e.pointerType === 'mouse') this.requestLock();
    });
    this.canvas.addEventListener('pointermove', e => {
      if (this.drag?.id !== e.pointerId) return;
      this.look(e.clientX - this.drag.x, e.clientY - this.drag.y);
      this.drag.x = e.clientX;
      this.drag.y = e.clientY;
    });
    const releaseDrag = e => { if (this.drag?.id === e.pointerId) this.drag = null; };
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) this.canvas.addEventListener(event, releaseDrag);

    for (const button of this.hud.querySelectorAll('[data-move]')) {
      const key = button.dataset.move;
      button.addEventListener('pointerdown', e => {
        e.preventDefault();
        button.setPointerCapture(e.pointerId);
        if (key === 'Space' && !this.flying) this.jump(); else this.keys.add(key);
      });
      for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        button.addEventListener(event, () => this.keys.delete(key));
      }
    }
  }

  requestLock() {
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
    const m = this.model, s = this.scale;
    this.eyeHeight = EYE_HEIGHT;
    this.rotation.set(THREE.MathUtils.degToRad(pitch), -THREE.MathUtils.degToRad(bearing), 0, 'YXZ');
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
    document.body.classList.toggle('flying', flying);
    this.dispatchEvent({ type: 'flight', flying });
  }

  landAt(pose) {
    this.setPose({ ...pose, height: EYE_HEIGHT });
  }

  placeOnGround(x, z, allowGate = true) {
    const s = this.scale;
    const offsets = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2],
      [3, 3], [-3, 3], [3, -3], [-3, -3], [5, 0], [0, 5], [-5, 0], [0, -5]];
    for (const [dx, dz] of offsets) {
      const tx = x + dx * s, tz = z + dz * s;
      const terrain = this.heightAt(tx, tz);
      if (terrain === undefined) continue;
      const support = this.physics.support(tx, tz, terrain + 2.6 * s, 3.4 * s);
      if (support === undefined || this.waterAt(tx, tz, support) || !this.physics.clearAt(tx, support, tz)) continue;
      this.setFlight(false);
      this.grounded = true;
      this.floor = support;
      this.lift = this.velocity = 0;
      this.eye = support + (EYE_HEIGHT + .055) * s;
      this.camera.position.set(tx, this.eye, tz);
      this.onChange();
      return true;
    }
    return allowGate && this.placeOnGround(this.spawn.x, this.spawn.z, false);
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
    this.enter.blur();
    this.active = true;
    this.locked = false;
    this.placeAtGate();
    document.body.classList.add('walking');
    this.hud.hidden = false;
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
    this.hud.hidden = true;
    document.body.classList.remove('walking', 'flying');
    this.enter.focus({ preventScroll: true });
    this.dispatchEvent({ type: 'stop' });
    this.onChange();
  }

  look(dx, dy) {
    this.rotation.y -= dx * .0023;
    this.rotation.x = THREE.MathUtils.clamp(this.rotation.x - dy * .0023, -1.54, 1.54);
    this.camera.rotation.copy(this.rotation);
    this.onChange();
  }

  jump() {
    if (this.riding) return;
    if (this.grounded) { this.velocity = 4.5; this.grounded = false; }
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
    if (this.riding || this.flightDisabled) return;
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

  waterAt(x, z, floor, top = floor + 1.5 * this.scale) {
    return this.physics.water(x, z, top, top - floor + .08 * this.scale) !== undefined;
  }

  wallBelow(x, z, y, distance) {
    return this.physics.support(x, z, y, distance) !== undefined;
  }

  clipCamera(from, to) { return this.physics.clipCamera(from, to); }

  /** 空气墙：校园围墙以外不能去，只能远望。碰到时提示一次（3 秒内不重复） */
  outside(x, z, margin) {
    const out = x < this.box.min.x + margin || x > this.box.max.x - margin || z < this.box.min.z + margin || z > this.box.max.z - margin;
    if (out) {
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
    if (!flight && (dx || dz)) {
      const support = this.physics.support(p.x + dx, p.z + dz, p.y - .20 * s);
      if (support !== undefined && this.waterAt(p.x + dx, p.z + dz, support, p.y)) dx = dz = 0;
    }
    const result = this.physics.move(p, eyeHeight, dx, dy, dz, flight);
    p.x += result.x;
    p.y += result.y;
    p.z += result.z;
    if (!flight) {
      this.grounded = result.grounded;
      if (this.grounded) {
        this.floor = p.y - eyeHeight * s;
        if (this.velocity < 0) this.velocity = 0;
      } else {
        const support = this.physics.support(p.x, p.z, p.y - .35 * s);
        if (support !== undefined) this.floor = support;
        if (result.ceiling && this.velocity > 0) this.velocity = 0;
      }
      this.eye = p.y;
      this.lift = Math.max(0, (p.y - this.floor) / s - eyeHeight);
    }
    return Math.abs(result.x) + Math.abs(result.y) + Math.abs(result.z) > .0001;
  }

  update(dt) {
    if (this.inputPaused) return false;
    if (this.riding) return this.updateBike(dt);
    return this.flying ? this.updateFlight(dt) : this.updateWalk(dt);
  }

  axes() {
    const pressed = (...codes) => codes.some(code => this.keys.has(code));
    return {
      pressed,
      f: Number(pressed('KeyW', 'ArrowUp')) - Number(pressed('KeyS', 'ArrowDown')),
      r: Number(pressed('KeyD', 'ArrowRight')) - Number(pressed('KeyA', 'ArrowLeft')),
      sprint: pressed('ShiftLeft', 'ShiftRight'),
    };
  }

  updateFlight(dt) {
    const { pressed, f, r, sprint } = this.axes();
    const climb = Number(pressed('Space')) - Number(pressed('KeyC'));
    if (!(f || r || climb) || dt <= 0) return false;
    const s = this.scale, p = this.camera.position;
    const a = Math.sin(this.rotation.y), b = Math.cos(this.rotation.y);
    const factor = (sprint ? FLY_BOOST : FLY_SPEED) * s * dt / Math.max(1, Math.hypot(f, r, climb));
    const dy = Math.min(climb * factor, this.baseY + FLY_CEILING * s - p.y);
    return this.moveBody((r * b - f * a) * factor, dy, (-r * a - f * b) * factor, EYE_HEIGHT, true);
  }

  gravityStep(dt, vx, vz, eye) {
    let changed = false;
    const s = this.scale;
    const steps = Math.max(1, Math.ceil(dt * 60));
    const step = dt / steps;
    for (let i = 0; i < steps; i++) {
      const before = this.velocity;
      this.velocity = this.grounded && before <= 0 ? -.60 : Math.max(-FALL_LIMIT, before - GRAVITY * step);
      changed = this.moveBody(vx * step * s, (before + this.velocity) * .5 * step * s,
        vz * step * s, eye) || changed;
    }
    if (this.camera.position.y < this.baseY - 45 * s) this.placeAtGate();
    return changed;
  }

  updateBike(dt) {
    const { f, r, sprint } = this.axes();
    const wanted = f > 0 ? BIKE_SPEED * (sprint ? 1.25 : 1) : 0;
    this.bikeSpeed = THREE.MathUtils.damp(this.bikeSpeed || 0, wanted, f < 0 ? 13 : f ? 2.2 : 1.9, dt);
    if (this.bikeSpeed < .10 && !f) this.bikeSpeed = 0;
    const steer = r * (.70 + Math.min(this.bikeSpeed, 10) * .07) * dt;
    this.rotation.y -= steer;
    if (steer) this.camera.rotation.copy(this.rotation);
    if (!this.bikeSpeed && this.grounded && (this.eyeHeight ?? EYE_HEIGHT) === BIKE_EYE) return Boolean(steer);
    this.adjustEyeHeight(BIKE_EYE);
    const moved = this.gravityStep(dt, -Math.sin(this.rotation.y) * this.bikeSpeed,
      -Math.cos(this.rotation.y) * this.bikeSpeed, BIKE_EYE);
    if (!moved && this.grounded) this.bikeSpeed = 0;
    return moved || Boolean(steer);
  }

  adjustEyeHeight(next) {
    const old = this.eyeHeight ?? EYE_HEIGHT;
    if (next === old) return;
    this.camera.position.y += (next - old) * this.scale;
    this.eyeHeight = next;
  }

  updateWalk(dt) {
    const { f, r, sprint } = this.axes();
    const changedEye = (this.eyeHeight ?? EYE_HEIGHT) !== EYE_HEIGHT;
    this.adjustEyeHeight(EYE_HEIGHT);
    if (!(f || r || changedEye) && this.grounded && this.velocity === 0) return false;
    const speed = (sprint ? RUN_SPEED : WALK_SPEED) / Math.max(1, Math.hypot(f, r));
    const a = Math.sin(this.rotation.y), b = Math.cos(this.rotation.y);
    if (this.mapMovement && (f || r)) {
      this.rotation.y = -Math.atan2(r, f);
      this.camera.rotation.copy(this.rotation);
    }
    return this.gravityStep(dt, (this.mapMovement ? r : r * b - f * a) * speed,
      (this.mapMovement ? -f : -r * a - f * b) * speed, EYE_HEIGHT) || changedEye;
  }
}
