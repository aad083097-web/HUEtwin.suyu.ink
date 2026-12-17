// 实际 3D 模型视角截屏缩略图：打开真实 GLB / 3D 模型，居中构图后截取 160x160 实拍缩略图并缓存
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

const cache = new Map();
const queue = [];
let busy = false;
let shared = null;

function ensureRenderer() {
  if (shared) return shared;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(160, 160);
  renderer.setPixelRatio(1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xfffaf0, 0x9c8e7a, 2.0));
  const key = new THREE.DirectionalLight(0xffffff, 1.8);
  key.position.set(5, 8, 6);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xdbeafe, 0.7);
  fill.position.set(-5, 3, -4);
  scene.add(fill);
  const camera = new THREE.PerspectiveCamera(34, 1, 0.02, 200);
  const draco = new DRACOLoader();
  draco.setDecoderPath(new URL('../libs/draco/', import.meta.url).href);
  const loader = new GLTFLoader();
  loader.setDRACOLoader(draco);
  shared = { renderer, scene, camera, loader };
  return shared;
}

function captureObject(root, { dispose = true } = {}) {
  const { renderer, scene, camera } = ensureRenderer();
  const wrapper = new THREE.Group();
  wrapper.add(root);
  wrapper.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(wrapper);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z, 0.001);
  const sc = 1.55 / maxDim;
  root.scale.multiplyScalar(sc);
  root.position.sub(center.multiplyScalar(sc));
  // 细高物体（如路灯）略微拉远一点以便完整看到灯头与灯杆
  const tall = size.y > Math.max(size.x, size.z) * 2.2;
  scene.add(wrapper);
  camera.position.set(tall ? 2.15 : 2.0, tall ? 1.05 : 1.45, tall ? 2.35 : 2.25);
  camera.lookAt(0, 0, 0);
  renderer.render(scene, camera);
  const dataUrl = renderer.domElement.toDataURL('image/png');
  scene.remove(wrapper);
  if (dispose) {
    wrapper.traverse(n => {
      if (n.isMesh) {
        n.geometry?.dispose?.();
        const ms = Array.isArray(n.material) ? n.material : [n.material];
        for (const m of ms) { m?.map?.dispose?.(); m?.dispose?.(); }
      }
    });
  }
  return dataUrl;
}

async function pump() {
  if (busy || !queue.length) return;
  busy = true;
  const job = queue.shift();
  try {
    if (cache.has(job.id)) {
      job.onReady(cache.get(job.id));
    } else if (job.url) {
      const { loader } = ensureRenderer();
      const gltf = await loader.loadAsync(job.url);
      const dataUrl = captureObject(gltf.scene, { dispose: true });
      cache.set(job.id, dataUrl);
      job.onReady(dataUrl);
    } else if (job.build) {
      const obj = job.build();
      if (obj) {
        const dataUrl = captureObject(obj, { dispose: Boolean(job.dispose) });
        cache.set(job.id, dataUrl);
        job.onReady(dataUrl);
      }
    }
  } catch (err) {
    console.warn('[缩略图] 截取失败', job.id, err);
  } finally {
    busy = false;
    if (queue.length) setTimeout(pump, 12);
  }
}

export function requestGlbThumb(id, url, onReady) {
  if (cache.has(id)) { onReady(cache.get(id)); return; }
  queue.push({ id, url, onReady });
  pump();
}

export function requestObjectThumb(id, build, onReady, { dispose = false } = {}) {
  if (cache.has(id)) { onReady(cache.get(id)); return; }
  queue.push({ id, build, onReady, dispose });
  pump();
}
