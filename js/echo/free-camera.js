import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const KEYS = new Set(['KeyW','KeyA','KeyS','KeyD','KeyQ','KeyE','ShiftLeft','ShiftRight']);
export function createFreeCamera(twin, hud) {
  const { walk, requestRender } = twin;
  let camera, controls;
  const pressed = new Set();
  const forward = new T.Vector3(), right = new T.Vector3(), shift = new T.Vector3();
  const up = new T.Vector3(0, 1, 0);
  const close = () => {
    if (!controls) return;
    controls.dispose();
    controls = null;
    pressed.clear();
    walk.cameraMode = false;
    hud.hidden = true;
    document.body.classList.remove('echo-filming');
    walk.canvas.focus();
    requestRender();
  };
  function open(source) {
    walk.releaseLock();
    walk.keys.clear();
    walk.cameraMode = true;
    camera = source.clone();
    camera.near = .15;
    camera.updateProjectionMatrix();
    controls = new OrbitControls(camera, walk.canvas);
    controls.enableDamping = true;
    controls.screenSpacePanning = true;
    controls.rotateSpeed = .68;
    controls.minDistance = 1.4 * walk.scale;
    controls.maxDistance = 840 * walk.scale;
    controls.target.copy(walk.camera.position);
    controls.target.y -= .65 * walk.scale;
    controls.update();
    controls.addEventListener('change', requestFrame);
    hud.hidden = false;
    document.body.classList.add('echo-filming');
    hud.querySelector('button').focus();
    requestRender();
  }
  function requestFrame() { requestRender(); }
  hud.querySelector('button').addEventListener('click', close);
  document.addEventListener('keydown', event => {
    if (!controls || !KEYS.has(event.code) || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    pressed.add(event.code);
  });
  document.addEventListener('keyup', event => pressed.delete(event.code));
  window.addEventListener('blur', () => pressed.clear());
  return {
    open, close,
    get active() { return Boolean(controls); },
    get camera() { return controls ? camera : null; },
    tick(dt) {
      if (!controls) return;
      if (camera.aspect !== walk.camera.aspect) {
        camera.aspect = walk.camera.aspect;
        camera.updateProjectionMatrix();
      }
      camera.getWorldDirection(forward).setY(0).normalize();
      right.crossVectors(forward, up);
      shift.copy(forward).multiplyScalar(Number(pressed.has('KeyW')) - Number(pressed.has('KeyS')));
      shift.addScaledVector(right, Number(pressed.has('KeyD')) - Number(pressed.has('KeyA')));
      shift.y = Number(pressed.has('KeyE')) - Number(pressed.has('KeyQ'));
      if (shift.lengthSq()) {
        const fast = pressed.has('ShiftLeft') || pressed.has('ShiftRight');
        shift.normalize().multiplyScalar((fast ? 64 : 18) * walk.scale * dt);
        camera.position.add(shift);
        controls.target.add(shift);
        requestRender();
      }
      const floor = walk.heightAt(camera.position.x, camera.position.z) ?? walk.baseY;
      const lowest = floor + .9 * walk.scale;
      const highest = walk.baseY + 380 * walk.scale;
      const correction = T.MathUtils.clamp(camera.position.y, lowest, highest) - camera.position.y;
      camera.position.y += correction;
      controls.target.y += correction;
      controls.update(dt);
    },
  };
}
