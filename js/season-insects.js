import * as THREE from 'three';

const TAU=Math.PI*2;
const STEP=6;
const VERTEX=`
  attribute float phase;
  uniform float uScale, uSize;
  varying float vPhase;
  void main() {
    vPhase=phase;
    vec4 mv=modelViewMatrix*vec4(position,1.0);
    gl_Position=projectionMatrix*mv;
    gl_PointSize=clamp(uSize*uScale/max(.8,-mv.z),1.0,54.0);
  }
`;
const FIREFLY=`
  uniform float uTime,uStrength;
  varying float vPhase;
  void main() {
    float radius=length(gl_PointCoord-.5)*2.0;
    float blink=pow(max(0.0,.5+.5*sin(uTime*2.4+vPhase*5.0)),2.2);
    float core=1.0-smoothstep(.02,.29,radius);
    float halo=exp(-4.8*radius*radius)*(1.0-smoothstep(.60,1.0,radius));
    gl_FragColor=vec4(mix(vec3(.51,.81,.13),vec3(1.0,.98,.64),core),
      (core*.8+halo*.40)*(.07+.87*blink)*uStrength);
    #include <colorspace_fragment>
  }
`;

function createCloud(capacity,fragmentShader,size) {
  const geometry=new THREE.BufferGeometry();
  const positions=new Float32Array(capacity*3);
  const phases=new Float32Array(capacity);
  geometry.setAttribute('position',new THREE.BufferAttribute(positions,3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('phase',new THREE.BufferAttribute(phases,1).setUsage(THREE.DynamicDrawUsage));
  geometry.setDrawRange(0,0);
  const uniforms={uScale:{value:1},uSize:{value:size},uTime:{value:0},uStrength:{value:0}};
  const material=new THREE.ShaderMaterial({uniforms,vertexShader:VERTEX,fragmentShader,
    transparent:true,depthWrite:false,blending:THREE.AdditiveBlending});
  const points=new THREE.Points(geometry,material);
  points.visible=false;
  points.frustumCulled=false;
  return {points,positions,phases,capacity,uniforms};
}
function random(i,j) {
  let h=Math.imul(i,0x3c91c7)^Math.imul(j,0xb79463);
  h=Math.imul(h^(h>>>16),0x7feb352d);
  return ((h^(h>>>15))>>>0)/4294967296;
}

export function createSeasonInsects(scene,model,sampleFloor,renderer) {
  const group=new THREE.Group();
  group.name='校园季节昆虫';
  scene.add(group);
  const fireflies=createCloud(52,FIREFLY,.22);
  fireflies.points.name='夏夜萤火虫';
  group.add(fireflies.points);

  let glow=0,last=-Infinity,spots=[];
  const onScreen=new THREE.Vector3(), anchor=new THREE.Vector3(Infinity,0,0);
  const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
  const floorCache=new Map();
  function collect(position) {
    spots=[];
    const i0=Math.floor(position.x/STEP),j0=Math.floor(position.z/STEP);
    for(let i=i0-6;i<=i0+6;i++) for(let j=j0-6;j<=j0+6;j++) {
      const key=i+':'+j;
      let spot=floorCache.get(key);
      if (!floorCache.has(key)) {
        const phase=random(i+17,j-29), chance=random(i,j);
        const x=(i+.25+.5*chance)*STEP,z=(j+.25+.5*phase)*STEP;
        const floor=chance>.27?sampleFloor(x,z):undefined;
        spot=floor===undefined?null:{x,y:floor,z,phase:phase*TAU};
        floorCache.set(key,spot);
      }
      if(spot&&Math.hypot(spot.x-position.x,spot.z-position.z)<34) spots.push(spot);
    }
    spots.sort((a,b)=>Math.hypot(a.x-position.x,a.z-position.z)-Math.hypot(b.x-position.x,b.z-position.z));
    if (floorCache.size>9500) floorCache.clear();
  }
  function paint(cloud,strength,time,scale) {
    cloud.points.visible=strength>.015&&spots.length>0;
    cloud.uniforms.uStrength.value=strength;
    if(!cloud.points.visible) return;
    const count=Math.min(cloud.capacity,spots.length);
    for(let i=0;i<count;i++) {
      const spot=spots[i], phase=spot.phase;
      const t=time*.64+phase;
      const radius=.94;
      onScreen.set(spot.x+Math.sin(t)*radius,
        spot.y+.36+Math.cos(t*1.7+phase)*.25,
        spot.z+Math.cos(t*.85+phase)*radius);
      onScreen.applyMatrix4(model.matrixWorld).toArray(cloud.positions,i*3);
      cloud.phases[i]=phase;
    }
    cloud.uniforms.uTime.value=reducedMotion.matches?0:time;
    cloud.uniforms.uScale.value=scale;
    cloud.points.geometry.setDrawRange(0,count);
    cloud.points.geometry.attributes.position.needsUpdate=true;
    cloud.points.geometry.attributes.phase.needsUpdate=true;
  }
  return {
    setClimate(season,climate) {
      glow=season.fireflies*THREE.MathUtils.smoothstep(climate.night,.56,.96)*(1-Math.min(1,climate.rain*1.4));
      if(glow<.015) fireflies.points.visible=false;
    },
    get active(){return glow>.015;},
    update(camera,now) {
      if(now-last<1000/24) return;
      last=now;
      const local=model.worldToLocal(onScreen.copy(camera.position));
      if(local.distanceToSquared(anchor)>7**2) {
        anchor.copy(local);
        if(local.y-(sampleFloor(local.x,local.z)??2)<30) collect(local);
        else spots=[];
      }
      const scale=renderer.domElement.height*.5/Math.tan(THREE.MathUtils.degToRad(camera.fov)*.5);
      const t=reducedMotion.matches?0:now*.001;
      paint(fireflies,glow,t,scale);
    },
  };
}
