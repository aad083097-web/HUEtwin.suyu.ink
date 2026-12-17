import * as T from 'three';
import {createLakeSilhouette} from './lake-silhouette.js?v=20261217-jlu17';
import {rainUniforms as u} from './rain-finish.js';
import {fx} from './materialFx.js?v=20261217-jlu17';

// A single lightweight campus capture for all panes plus a projected road
// mirror. Neither pass renders the reflective materials themselves.
export function createRainReflections(model, trees, sky, night, mobile) {
  const mirror = new T.PerspectiveCamera();
  const dir = new T.Vector3(), eye = new T.Vector3();
  const vp = new T.Matrix4();
  const width = mobile ? 320 : 576;
  let proxy, road, cube, probe, last = -Infinity, weight = -1, lastRoad = -Infinity;
  const stats = {captures:0, roads:0};
  function build() {
    const bounds = new T.Box3(new T.Vector3(-1500,model.position.y,-1500),new T.Vector3(1500,model.position.y,1500));
    proxy = createLakeSilhouette(model,bounds,trees,sky,null,true);
    const positions = [];
    for (const lamp of night?.lamps ?? []) {
      for (const head of [lamp.head,lamp.lowHead]) if (head) positions.push(...head);
    }
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
    const lamps = new T.Points(geometry,new T.ShaderMaterial({
      uniforms:{power:fx.uNight},transparent:true,blending:T.AdditiveBlending,depthWrite:false,
      vertexShader:`void main(){
        vec4 v=modelViewMatrix*vec4(position,1.);
        gl_Position=projectionMatrix*v;
        gl_PointSize=clamp(235./max(.1,-v.z),2.,14.);
      }`,
      fragmentShader:`uniform float power;
      void main(){
        vec2 p=gl_PointCoord-.5;
        float shine=exp(-dot(p,p)*30.)+.38*exp(-abs(p.x)*14.-abs(p.y)*4.);
        gl_FragColor=vec4(1.,.635,.31,power*shine);
      }`,
    }));
    lamps.applyMatrix4(model.matrixWorld);
    proxy.scene.add(lamps);
    stats.triangles=proxy.triangles;
  }
  function release() {
    u.rainReady.value=u.rainStrength.value=0;
    u.rainCube.value=u.rainRoad.value=null;
    cube?.dispose();
    road?.dispose();
    cube=road=probe=null;
    last=-Infinity;
    lastRoad=-Infinity;
  }
  function render(renderer,camera) {
    if (!proxy) build();
    const now=performance.now();
    const previous=renderer.getRenderTarget();
    const shade=renderer.shadowMap;
    const auto=shade.autoUpdate, needs=shade.needsUpdate;
    const level=fx.uNight.value;
    camera.updateWorldMatrix(true,false);
    camera.getWorldPosition(eye);
    try {
      shade.autoUpdate=shade.needsUpdate=false;
      // The six directions are cached across camera rotations. A clock jump
      // refreshes immediately, walking only refreshes after appreciable travel.
      if (!cube || Math.abs(level-weight)>.09 || (now-last> (mobile?900:480)
          && (eye.distanceToSquared(u.rainCenter.value)>6 || now-last>4500))) {
        if (!cube) {
          cube=new T.WebGLCubeRenderTarget(mobile?96:192,{minFilter:T.LinearFilter,generateMipmaps:false});
          probe=new T.CubeCamera(.12,20000,cube);
        }
        probe.position.copy(eye);
        proxy.dome.position.copy(eye);
        probe.update(renderer,proxy.scene);
        u.rainCube.value=cube.texture;
        u.rainCenter.value.copy(eye);
        u.rainReady.value=1;
        weight=level;
        last=now;
        stats.captures++;
      }
      // Surveyed plaza paving (model space), independent of player height.
      const height=model.position.y+.063*model.scale.y;
      if (Math.max(level,fx.uWet.value)<.005 || fx.uSnow.value>.98) {
        u.rainStrength.value=0;
        return;
      }
      mirror.position.copy(eye);
      mirror.position.y=2*height-eye.y;
      camera.getWorldDirection(dir);
      dir.y*=-1;
      mirror.up.setFromMatrixColumn(camera.matrixWorld,1).negate();
      mirror.up.y*=-1;
      mirror.lookAt(dir.add(mirror.position));
      mirror.updateMatrixWorld();
      mirror.projectionMatrix.copy(camera.projectionMatrix);
      mirror.projectionMatrix.elements[0]*=.90;
      mirror.projectionMatrix.elements[5]*=.90;
      mirror.projectionMatrixInverse.copy(mirror.projectionMatrix).invert();
      // Reuse a capture only for the same eye, orientation and lens.
      vp.multiplyMatrices(mirror.projectionMatrix,mirror.matrixWorldInverse);
      if (u.rainStrength.value && vp.equals(u.rainVP.value) && now-lastRoad<160 && now!==last) return;
      road??=new T.WebGLRenderTarget(width,Math.round(width/camera.aspect));
      road.setSize(width,Math.max(32,Math.min(width,Math.round(width/camera.aspect))));
      proxy.dome.position.copy(mirror.position);
      renderer.setRenderTarget(road);
      renderer.render(proxy.scene,mirror);
      u.rainRoad.value=road.texture;
      u.rainVP.value.copy(vp);
      lastRoad=now;
      u.rainStrength.value=1;
      stats.roads++;
    } finally {
      renderer.setRenderTarget(previous);
      shade.autoUpdate=auto;
      shade.needsUpdate=needs;
    }
  }
  return {render,release,stats};
}
