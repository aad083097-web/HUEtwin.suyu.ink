// 交互：轨道控制、点击拾取、选中高亮、视角预设（带平滑飞行）
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export class Interaction {
  constructor(camera, dom, box, pick, { onSelect, onChange }) {
    this.camera = camera;
    this.box = box;
    this.pick = pick;
    this.onSelect = onSelect;
    this.onChange = onChange;
    this.size = box.getSize(new THREE.Vector3());
    const R = Math.max(this.size.x, this.size.z) / 2;
    this.R = R;

    // 轨道控制：左键旋转（阻尼惯性）、右键平移、滚轮缩放
    const c = new OrbitControls(camera, dom);
    c.enableDamping = true;
    c.dampingFactor = 0.08;
    c.screenSpacePanning = false;            // 平移沿地面进行，不会把视角拖到地下
    c.minDistance = R * 0.04;                // 近边界：避免钻进建筑
    c.maxDistance = R * 3.2;                 // 远边界
    c.maxPolarAngle = THREE.MathUtils.degToRad(86); // 不允许转到地平线以下
    c.zoomToCursor = true;
    c.addEventListener('change', () => { this.#clampTarget(); onChange(); });
    this.controls = c;

    // 选中高亮框
    this.highlight = new THREE.Box3Helper(new THREE.Box3(), new THREE.Color('#efbd78'));
    this.highlight.visible = false;
    this.highlight.material.depthTest = false;
    this.highlight.renderOrder = 10;

    this.raycaster = new THREE.Raycaster();
    this.#bindPointer(dom);
    this.tween = null;
  }

  /** 视角预设：总览 / 俯瞰 / 若干特写 */
  presets() {
    const R = this.R, list = [
      { key: 'overview', label: '总览', pos: [R * 0.15, R * 0.72, R * 1.15], target: [0, 0, 0] },
      { key: 'top', label: '俯瞰', pos: [0, R * 2.1, R * 0.02], target: [0, 0, 0] },
    ];
    const closeups = [['01_library', '特写 · 图书馆'], ['lake', '特写 · 校园湖'], ['sports_center', '特写 · 体育中心'],
      ['first_field', '特写 · 第一操场'], ['j01', '特写 · 第一基础教学楼']];
    for (const [id, label] of closeups) if (this.pick.byId.has(id)) list.push({ key: id, label, focusId: id });
    return list;
  }

  goPreset(p) {
    if (p.focusId) return this.focus(p.focusId);
    this.flyTo(new THREE.Vector3(...p.pos), new THREE.Vector3(...p.target));
  }

  /** 特写某个节点：按其包围盒自动计算机位 */
  focus(id) {
    const item = this.pick.byId.get(id);
    if (!item) return;
    const b = new THREE.Box3().setFromObject(item.root);
    const center = b.getCenter(new THREE.Vector3());
    const s = b.getSize(new THREE.Vector3());
    const d = Math.max(s.x, s.z, s.y * 2, 40) * 1.3 + 30;
    // 从当前视线方向靠近，保持方位感
    const dir = this.camera.position.clone().sub(this.controls.target).setY(0).normalize();
    if (dir.lengthSq() < 0.5) dir.set(0, 0, 1);
    const pos = center.clone().addScaledVector(dir, d * 0.85).setY(center.y + d * 0.6);
    this.flyTo(pos, center);
  }

  flyTo(pos, target, duration = 1.4) {
    this.tween = {
      t: 0, duration,
      fromPos: this.camera.position.clone(), toPos: pos,
      fromTarget: this.controls.target.clone(), toTarget: target,
    };
  }

  /** 返回是否需要继续渲染 */
  update(dt) {
    let moving = false;
    if (this.tween) {
      const tw = this.tween;
      tw.t = Math.min(1, tw.t + dt / tw.duration);
      const k = easeInOut(tw.t);
      this.camera.position.lerpVectors(tw.fromPos, tw.toPos, k);
      this.controls.target.lerpVectors(tw.fromTarget, tw.toTarget, k);
      if (tw.t >= 1) this.tween = null;
      moving = true;
    }
    this.controls.update(dt);
    return moving;
  }

  select(id, hitObject) {
    const item = id && this.pick.byId.get(id);
    if (!item) {
      this.highlight.visible = false;
      this.onSelect(null);
      return;
    }
    this.highlight.box.setFromObject(item.root);
    this.highlight.visible = true;
    this.onSelect(item, hitObject);
  }

  #clampTarget() {
    // 平移范围限制在校园附近，防止拖丢
    const t = this.controls.target, hx = this.size.x * 0.65, hz = this.size.z * 0.65;
    t.x = THREE.MathUtils.clamp(t.x, -hx, hx);
    t.z = THREE.MathUtils.clamp(t.z, -hz, hz);
    t.y = THREE.MathUtils.clamp(t.y, 0, this.size.y);
    if (this.camera.position.y < 3) this.camera.position.y = 3;
  }

  #bindPointer(dom) {
    const pointers = new Set();
    let tap = null;
    dom.addEventListener('pointerdown', event => {
      if (!this.controls.enabled) return;
      pointers.add(event.pointerId);
      tap = event.button === 0 && pointers.size === 1
        ? { id: event.pointerId, x: event.clientX, y: event.clientY } : null;
      this.tween = null;
    });
    dom.addEventListener('pointermove', event => {
      if (tap?.id === event.pointerId && Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > 7) tap = null;
    });
    const cancel = event => {
      pointers.delete(event.pointerId);
      if (tap?.id === event.pointerId) tap = null;
    };
    dom.addEventListener('pointercancel', cancel);
    dom.addEventListener('lostpointercapture', cancel);
    dom.addEventListener('pointerup', event => {
      pointers.delete(event.pointerId);
      if (tap?.id !== event.pointerId) return;
      const moved = Math.hypot(event.clientX - tap.x, event.clientY - tap.y) > 7;
      tap = null;
      if (moved || !this.controls.enabled) return;
      const rect = dom.getBoundingClientRect();
      const ndc = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1);
      this.raycaster.setFromCamera(ndc, this.camera);
      const hit = this.raycaster.intersectObjects(this.pick.meshes, false)[0];
      this.select(hit?.object.userData.pickId, hit?.object);
    });
  }
}
