import * as THREE from 'three';

const KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'Space']);

export class Walk {
  constructor(camera, canvas, campus, interaction, onChange) {
    Object.assign(this, { camera, canvas, interaction, onChange, scale: campus.scale, box: campus.box });
    this.hud = document.getElementById('walk-hud');
    this.hint = document.getElementById('walk-hint');
    this.enter = document.getElementById('walk-enter');
    this.coarse = matchMedia('(pointer: coarse)').matches;
    this.keys = new Set();
    this.rotation = new THREE.Euler(0, 0, 0, 'YXZ');
    this.ray = new THREE.Raycaster();
    this.origin = new THREE.Vector3();
    this.direction = new THREE.Vector3();
    this.down = new THREE.Vector3(0, -1, 0);
    this.hits = [];
    this.ground = [];
    this.water = [];
    this.walls = [];
    const pickable = new Set(campus.pick.meshes);
    campus.model.traverse(o => {
      if (!o.isMesh) return;
      const name = o.userData.name || o.name;
      if (/^(landscape__|学院湖畔连体草坡__)/.test(name)) {
        this.ground.push(o);
      } else if (/湖水|湿地水/.test(name)) {
        this.water.push(o);
      } else if (pickable.has(o) && !/铺装|侧石|草地|水面|球场线|车位|花坛泥土/.test(name)) {
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        const bounds = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld);
        if (bounds.max.y - bounds.min.y > .6 * this.scale) this.walls.push({ o, bounds });
      }
    });
    this.spawn = campus.model.localToWorld(new THREE.Vector3(0, 0, 576));
    this.bind();
    this.enter.disabled = false;
  }

  bind() {
    this.enter.addEventListener('click', () => this.start());
    document.getElementById('walk-exit').addEventListener('click', () => this.stop());
    document.addEventListener('pointerlockchange', () => {
      if (document.pointerLockElement === this.canvas) {
        if (!this.active) { document.exitPointerLock(); return; }
        this.locked = true;
      } else if (this.locked) {
        this.stop();
      }
    });
    const fallback = () => {
      if (this.active && !this.locked) this.hint.textContent = '按住画面拖动视角 · WASD 移动 · 空格跳跃 · Esc 退出';
    };
    document.addEventListener('pointerlockerror', fallback);
    this.pointerFallback = fallback;
    document.addEventListener('keydown', e => {
      if (!this.active) return;
      if (e.code === 'Escape') { this.stop(); return; }
      if (!KEYS.has(e.code)) return;
      e.preventDefault();
      if (e.code === 'Space' && !e.repeat) this.jump();
      this.keys.add(e.code);
    });
    document.addEventListener('keyup', e => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.drag = null; });
    document.addEventListener('mousemove', e => {
      if (this.active && this.locked) this.look(e.movementX, e.movementY);
    });
    this.canvas.addEventListener('pointerdown', e => {
      if (!this.active || this.locked || this.drag) return;
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
      this.canvas.setPointerCapture(e.pointerId);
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
        if (key === 'Space') this.jump(); else this.keys.add(key);
      });
      for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        button.addEventListener(event, () => this.keys.delete(key));
      }
    }
  }

  start() {
    if (this.active) return;
    const controls = this.interaction.controls;
    this.saved = { position: this.camera.position.clone(), target: controls.target.clone() };
    this.interaction.tween = null;
    this.interaction.select(null);
    controls.enabled = false;
    this.enter.blur();
    this.active = true;
    this.locked = false;
    this.rotation.set(0, 0, 0);
    this.camera.position.copy(this.spawn);
    this.floor = this.heightAt(this.spawn.x, this.spawn.z) ?? this.spawn.y;
    this.lift = this.velocity = 0;
    this.eye = this.floor + 1.68 * this.scale;
    this.camera.position.y = this.eye;
    this.camera.rotation.copy(this.rotation);
    document.body.classList.add('walking');
    this.hud.hidden = false;
    if (!this.coarse) {
      this.hint.textContent = 'WASD 移动 · Shift 奔跑 · 空格跳跃 · Esc 退出';
      try {
        if (this.canvas.requestPointerLock) {
          this.canvas.requestPointerLock()?.catch(this.pointerFallback);
        } else {
          this.pointerFallback();
        }
      } catch {
        this.pointerFallback();
      }
    }
    this.onChange();
  }

  stop() {
    if (!this.active) return;
    this.active = this.locked = false;
    this.keys.clear();
    this.drag = null;
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    const controls = this.interaction.controls;
    this.camera.position.copy(this.saved.position);
    controls.target.copy(this.saved.target);
    controls.enabled = true;
    controls.update();
    this.hud.hidden = true;
    document.body.classList.remove('walking');
    this.enter.focus({ preventScroll: true });
    this.onChange();
  }

  look(dx, dy) {
    this.rotation.y -= dx * .0023;
    this.rotation.x = THREE.MathUtils.clamp(this.rotation.x - dy * .0023, -1.54, 1.54);
    this.camera.rotation.copy(this.rotation);
    this.onChange();
  }

  jump() {
    if (this.lift === 0 && this.velocity === 0) this.velocity = 4.5;
  }

  heightAt(x, z) {
    this.ray.set(this.origin.set(x, this.box.max.y + 1, z), this.down);
    this.ray.far = Infinity;
    this.hits.length = 0;
    this.ray.intersectObjects(this.ground, false, this.hits);
    return this.hits[0]?.point.y;
  }

  tryMove(dx, dz) {
    const p = this.camera.position;
    const x = p.x + dx, z = p.z + dz, margin = .34 * this.scale;
    if (x < this.box.min.x + margin || x > this.box.max.x - margin ||
        z < this.box.min.z + margin || z > this.box.max.z - margin) return false;
    const floor = this.heightAt(x, z);
    if (floor === undefined || floor - this.floor > .48 * this.scale) return false;
    this.origin.set(x, this.box.max.y + 1, z);
    this.ray.set(this.origin, this.down);
    this.ray.far = this.origin.y - floor + .08 * this.scale;
    this.hits.length = 0;
    if (this.ray.intersectObjects(this.water, false, this.hits).length) return false;

    const distance = Math.hypot(dx, dz);
    this.direction.set(dx / distance, 0, dz / distance);
    for (const { o, bounds: b } of this.walls) {
      if (b.min.x > x + margin || b.max.x < x - margin || b.min.z > z + margin || b.max.z < z - margin) continue;
      for (const h of [.35, 1.25]) {
        const y = Math.max(floor, this.floor) + (h + this.lift) * this.scale;
        if (y < b.min.y || y > b.max.y) continue;
        this.ray.set(this.origin.set(p.x, y, p.z), this.direction);
        this.ray.far = distance + margin;
        this.hits.length = 0;
        if (this.ray.intersectObject(o, false, this.hits).length) return false;
      }
    }
    p.x = x;
    p.z = z;
    this.floor = floor;
    return true;
  }

  update(dt) {
    const pressed = (...codes) => codes.some(code => this.keys.has(code));
    const f = Number(pressed('KeyW', 'ArrowUp')) - Number(pressed('KeyS', 'ArrowDown'));
    const r = Number(pressed('KeyD', 'ArrowRight')) - Number(pressed('KeyA', 'ArrowLeft'));
    let moved = false;
    if ((f || r) && dt > 0) {
      const speed = (pressed('ShiftLeft', 'ShiftRight') ? 9.2 : 4.7) * this.scale;
      const steps = Math.ceil(dt * speed / (.22 * this.scale));
      const s = speed * dt / (steps * Math.hypot(f, r));
      const a = Math.sin(this.rotation.y), b = Math.cos(this.rotation.y);
      const dx = (r * b - f * a) * s, dz = (-r * a - f * b) * s;
      for (let i = 0; i < steps; i++) {
        if (dx) moved = this.tryMove(dx, 0) || moved;
        if (dz) moved = this.tryMove(0, dz) || moved;
      }
    }
    const y = this.camera.position.y;
    if (this.lift || this.velocity) {
      this.velocity -= 15 * dt;
      this.lift += this.velocity * dt;
      if (this.lift < 0) this.lift = this.velocity = 0;
    }
    this.eye = THREE.MathUtils.damp(this.eye, this.floor + 1.68 * this.scale, 18, dt);
    this.camera.position.y = this.eye + this.lift * this.scale;
    return moved || Math.abs(y - this.camera.position.y) > .0001;
  }
}
