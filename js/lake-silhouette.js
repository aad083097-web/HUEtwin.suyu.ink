import * as THREE from 'three';
import {fx} from './materialFx.js';

// 岸景只读初始模型的几何，避免流式立面加载/卸载时倒影切换。
// 建筑和山体合批，树冠按游戏里的种植点实例化，天空复用当前天气。
export function createLakeSilhouette(model, bounds, trees, sky) {
  const scene = new THREE.Scene();
  const limit = bounds.clone().expandByScalar(225 * model.scale.x);
  const box = new THREE.Box3(), p = new THREE.Vector3(), a = p.clone(), b = p.clone();
  const positions = [], colors = [], indices = [];
  const green = new THREE.Color(0x64823b), glass = new THREE.Color(0x7092a9);
  model.updateWorldMatrix(true, true);
  model.traverseVisible(mesh => {
    if (!mesh.isMesh || mesh.isInstancedMesh || !mesh.material.color) return;
    const {geometry:g, material:m, matrixWorld} = mesh;
    const hill = /^积雪 |草坡/.test(m.name);
    const pavilion = /瓦面|立柱|朱红木构|亭顶|红棕木柱/.test(m.name);
    if (!hill && !pavilion && !/^(砖墙|玻璃|校园材质 0$)/.test(m.name)) return;
    if (!g.boundingBox) g.computeBoundingBox();
    box.copy(g.boundingBox).applyMatrix4(matrixWorld);
    if (!box.intersectsBox(limit) || box.max.y < bounds.max.y + 3 * model.scale.y) return;
    const color = hill ? green : m.name.startsWith('玻璃') ? glass : m.color;
    const pos = g.attributes.position, index = g.index?.array;
    const remap = new Int32Array(pos.count).fill(-1);
    const vertex = (i,v) => {
      if (remap[i] < 0) {
        remap[i] = positions.length / 3;
        positions.push(v.x,v.y,v.z);
        colors.push(Math.round(color.r*255),Math.round(color.g*255),Math.round(color.b*255));
      }
      return remap[i];
    };
    // 去掉细小构件，保留窗洞、屋脊和楼体的真实投影。
    const threshold = (2 * (pavilion ? .018 : .28) * model.scale.x ** 2) ** 2;
    const ab = new THREE.Vector3(), ac = new THREE.Vector3();
    for (let j=0; j<(index?.length ?? pos.count); j+=3) {
      const i0 = index ? index[j] : j, i1 = index ? index[j+1] : j+1, i2 = index ? index[j+2] : j+2;
      p.fromBufferAttribute(pos,i0).applyMatrix4(matrixWorld);
      if (!limit.containsPoint(p)) continue;
      a.fromBufferAttribute(pos,i1).applyMatrix4(matrixWorld);
      b.fromBufferAttribute(pos,i2).applyMatrix4(matrixWorld);
      if (ab.subVectors(a,p).cross(ac.subVectors(b,p)).lengthSq() < threshold) continue;
      indices.push(vertex(i0,p),vertex(i1,a),vertex(i2,b));
    }
  });

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('color',new THREE.Uint8BufferAttribute(colors,3,true));
  geometry.setIndex(indices);
  const material = new THREE.ShaderMaterial({
    vertexColors:true, side:THREE.DoubleSide,
    uniforms:{day:fx.uDay, tint:fx.uLightTint, sun:fx.uBuildingSunDir, mist:fx.uWindowHorizon},
    vertexShader: /* glsl */ `
      varying vec3 shade, place;
      void main() {
        place = position;
        shade = color;
        #ifdef USE_INSTANCING
          place = (instanceMatrix * vec4(position,1.)).xyz;
          shade = instanceColor;
        #endif
        gl_Position = projectionMatrix * viewMatrix * vec4(place,1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 shade, place;
      uniform vec3 tint, sun, mist;
      uniform float day;
      void main() {
        vec3 n = normalize(cross(dFdx(place),dFdy(place)));
        float lit = max(0.,dot(n,sun));
        vec3 c = shade * tint * (.12 + day * (.50 + .72 * lit));
        float haze = smoothstep(80.,480.,distance(place,cameraPosition)) * .24;
        gl_FragColor = vec4(mix(c, mist, haze), 1.);
      }`,
  });
  if (indices.length) scene.add(new THREE.Mesh(geometry,material));
  const crown = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1,0),material,trees.length);
  const transform = new THREE.Matrix4(), color = new THREE.Color();
  const scale = model.scale.x;
  let count = 0;
  for (const [x,z,y,w,h] of trees) {
    const height = Math.min(18,Math.max(1,h)) * scale;
    const radius = Math.max(1,w || 4) * scale * .58;
    p.set(x,y,z).applyMatrix4(model.matrixWorld);
    if (!limit.containsPoint(p)) continue;
    p.y += height * .62;
    transform.makeScale(radius,height*.48,radius).setPosition(p);
    crown.setMatrixAt(count,transform);
    crown.setColorAt(count,color.setHex(0x517633).multiplyScalar(.85 + .2 * Math.sin(x+z)));
    count++;
  }
  crown.count = count;
  if (count) scene.add(crown);
  const dome = new THREE.Mesh(sky.geometry,sky.material);
  dome.scale.copy(sky.scale);
  dome.frustumCulled = false;
  dome.renderOrder = sky.renderOrder;
  scene.add(dome);
  return {scene,dome,triangles:indices.length/3 + count*20, trees:count};
}
