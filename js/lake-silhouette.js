import * as THREE from 'three';
import {fx} from './materialFx.js?v=20261217-jlu17';

// 岸景只读初始模型的几何，避免流式立面加载/卸载时倒影切换。
// 建筑和山体合批，树冠按游戏里的种植点实例化，天空复用当前天气。
export function createLakeSilhouette(model, bounds, trees, sky, terrain, roadMirror = false) {
  const scene = new THREE.Scene();
  const limit = bounds.clone().expandByScalar(225 * model.scale.x);
  const box = new THREE.Box3(), p = new THREE.Vector3(), a = p.clone(), b = p.clone();
  const positions = [], colors = [], kinds = [], indices = [];
  const green = new THREE.Color(0x64823b), glass = new THREE.Color(0x7092a9), brick = new THREE.Color(0x883a28);
  model.updateWorldMatrix(true, true);
  model.traverseVisible(mesh => {
    if (!mesh.isMesh || mesh.isInstancedMesh || !mesh.material.color) return;
    const {geometry:g, material:m, matrixWorld} = mesh;
    const hill = /^积雪 |草坡|航拍表面 · grass/.test(m.name);
    const pavilion = /瓦面|立柱|朱红木构|亭顶|红棕木柱/.test(m.name);
    const glassMat = /^玻璃|^内嵌窗|学院楼 · .*玻璃|低反射中空玻璃|餐厅 · 天光玻璃|二餐 · 夹层玻璃/.test(m.name);
    const wallMat = /^(?:砖墙|校园材质 0$|学院楼 · 暖红陶砖|文法 · 陶砖|建艺 · 浅陶砖|建艺 · 陶板|餐厅 · 米白铝板|二餐 · 暖白干挂板|一餐 · 白色瓷板|三餐 · 暖米石材|二餐 · 石墨铝板|东孙庄村 · 哑光白模)/.test(m.name);
    if (roadMirror && hill) return;
    if (!hill && !pavilion && !glassMat && !wallMat &&
        !(roadMirror && /住宅|幕墙|远景建筑立面后衬|玻璃|天窗|采光板|陶砖|屋面/.test(m.name))) return;
    if (!g.boundingBox) g.computeBoundingBox();
    box.copy(g.boundingBox).applyMatrix4(matrixWorld);
    if (!box.intersectsBox(limit) || box.max.y < bounds.max.y + 3 * model.scale.y) return;
    const isGlass = glassMat ? 1 : hill ? -1 : 0;
    const brickTex = m.map && /陶砖|砖墙|陶板/.test(m.name);
    const color = hill ? green : glassMat ? glass : brickTex ? brick : m.color;
    const pos = g.attributes.position, index = g.index?.array;
    const remap = new Int32Array(pos.count).fill(-1);
    const vertex = (i,v) => {
      if (remap[i] < 0) {
        remap[i] = positions.length / 3;
        positions.push(v.x,v.y,v.z);
        colors.push(Math.round(color.r*255),Math.round(color.g*255),Math.round(color.b*255));
        kinds.push(isGlass);
      }
      return remap[i];
    };
    // 去掉细小构件，保留窗洞、屋脊和楼体的真实投影。
    const threshold = (2 * (pavilion ? .018 : roadMirror ? 1.2 : .28) * model.scale.x ** 2) ** 2;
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
  geometry.setAttribute('aKind',new THREE.Float32BufferAttribute(kinds,1));
  geometry.setIndex(indices);
  const scale = model.scale.x || 1;
  const material = new THREE.ShaderMaterial({
    vertexColors:true, side:THREE.DoubleSide,
    uniforms:{cure:fx.uGrassCure, snow:fx.uSnow, day:fx.uDay, night:fx.uNight, tint:fx.uLightTint, sun:fx.uBuildingSunDir, mist:fx.uWindowHorizon, uScale:{value:scale}},
    vertexShader: /* glsl */ `
      attribute float aKind;
      varying vec3 shade, place;
      varying float vKind;
      void main() {
        place = position;
        shade = color;
        vKind = aKind;
        #ifdef USE_INSTANCING
          place = (instanceMatrix * vec4(position,1.)).xyz;
          shade = instanceColor;
          vKind = -2.;
        #endif
        gl_Position = projectionMatrix * viewMatrix * vec4(place,1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 shade, place;
      varying float vKind;
      uniform vec3 tint, sun, mist;
      uniform float day, night, uScale, cure, snow;
      void main() {
        vec3 n = normalize(cross(dFdx(place),dFdy(place)));
        float lit = max(0.,dot(n,sun));
        vec3 base = shade;
        if (vKind < -.5) {
          base = mix(base, vKind < -1.5 ? vec3(.43,.18,.038) : vec3(.42,.31,.105),cure);
          base = mix(base,vec3(.82,.89,.97),smoothstep(.02,.8,snow)*(vKind < -1.5 ? .52 : 1.));
        }
        vec3 c = base * tint * (.12 + day * (.50 + .72 * lit));
        ${roadMirror ? 'c += (vec3(.023,.027,.057) + shade*vec3(.30,.25,.28))*night;' : ''}
        if (vKind > .5) {
          // 夜晚倒影窗户与上方真实楼体保持一致：未亮灯玻璃压暗，仅约 32% 房间柔和亮灯，不再整面反白发亮
          float nAmt = smoothstep(.18, .82, night);
          float along = abs(n.x) > abs(n.z) ? place.z : place.x;
          float roomW = max(.5, 4.4 * uScale);
          float roomH = max(.5, 4.2 * uScale);
          vec2 cell = floor(vec2(along / roomW, place.y / roomH));
          vec2 local = fract(vec2(along / roomW, place.y / roomH));
          float rnd = fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
          float win = smoothstep(.14, .22, local.x) * (1. - smoothstep(.78, .86, local.x))
            * smoothstep(.18, .26, local.y) * (1. - smoothstep(.74, .82, local.y));
          vec3 lamp = mix(vec3(.88, .66, .40), vec3(.72, .80, .92), step(.78, rnd));
          vec3 darkGlass = vec3(.020, .026, .038);
          vec3 nightWin = darkGlass + lamp * step(.68, rnd) * win * .50;
          c = mix(c, ${roadMirror ? 'vec3(.066,.078,.101) + .028*sin(place.y*5.)' : 'nightWin'}, nAmt);
        }
        float haze = smoothstep(80.,480.,distance(place,cameraPosition)) * .24;
        gl_FragColor = vec4(mix(c, mist, haze), 1.);
      }`,
  });
  if (indices.length) scene.add(new THREE.Mesh(geometry,material));
  const crownGeo = new THREE.IcosahedronGeometry(1,0);
  crownGeo.setAttribute('aKind', new THREE.Float32BufferAttribute(new Float32Array(crownGeo.attributes.position.count), 1));
  const crown = new THREE.InstancedMesh(crownGeo,material,trees.length);
  const transform = new THREE.Matrix4(), color = new THREE.Color();
  let count = 0;
  let proxyTree = 0;
  for (const [x,z,y,w,h] of trees) {
    if (roadMirror && (proxyTree++ % 3 || h < 2)) continue;
    const height = Math.min(18,Math.max(1,h)) * scale;
    const radius = Math.max(1.2,w || 4) * scale * .68;
    p.set(x,y,z).applyMatrix4(model.matrixWorld);
    if (!limit.containsPoint(p)) continue;
    p.y += height * .54;
    transform.makeScale(radius,height*.58,radius).setPosition(p);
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
  // 加入远山地形剪影：太阳落到山后时由山体真实遮挡天空太阳盘，湖面倒影不再出现穿山太阳反光柱
  if (terrain?.geometry) {
    const mtnMat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { day: fx.uDay, mist: fx.uWindowHorizon },
      vertexShader: /* glsl */ `
        varying float vY;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.);
          vY = wp.y;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */ `
        varying float vY;
        uniform float day;
        uniform vec3 mist;
        void main() {
          vec3 col = mix(vec3(.04, .05, .07), vec3(.14, .16, .18), smoothstep(.05, .6, day));
          float haze = mix(.22, .42, smoothstep(10., 400., vY));
          gl_FragColor = vec4(mix(col, mist * .55, haze), 1.);
        }`,
    });
    const mtn = new THREE.Mesh(terrain.geometry, mtnMat);
    mtn.position.copy(terrain.position);
    mtn.rotation.copy(terrain.rotation);
    mtn.scale.copy(terrain.scale);
    mtn.frustumCulled = false;
    scene.add(mtn);
  }
  return {scene,dome,triangles:indices.length/3 + count*20, trees:count, crown};
}
