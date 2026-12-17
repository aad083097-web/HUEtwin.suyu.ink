import * as T from 'three';
import { makePackCharacter } from './packCharacter.js';
import { nameTag } from './scene.js?v=20261217-jlu16';
import { DEVELOPING_CAST, DEVELOPING_SETS } from './developing-data.mjs';

const palette=new Map();
function material(color) {
  if(!palette.has(color)) palette.set(color,new T.MeshStandardMaterial({color,roughness:.86}));
  return palette.get(color);
}
const ink=0x252a30, atlas=0x8c6a50, paper=0xe1ceb1, metal=0x586967, warm=0xe6d3a3;

function prop(group,geometry,color,x,y,z) {
  const mesh=new T.Mesh(geometry,material(color));
  mesh.position.set(x,y,z);
  mesh.receiveShadow=true;
  group.add(mesh);
  return mesh;
}
function box(group,color,x,y,z,w,h,d) {
  return prop(group,new T.BoxGeometry(w,h,d),color,x,y,z);
}
function rod(group,color,start,end,radius) {
  const a=new T.Vector3(...start),b=new T.Vector3(...end);
  const center=a.clone().lerp(b,.5);
  const part=prop(group,new T.CylinderGeometry(radius,radius,a.distanceTo(b),8),color,...center.toArray());
  part.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),b.sub(a).normalize());
}
function camera(group,x,y,z,width=1) {
  const cam=new T.Group();
  cam.position.set(x,y,z);
  cam.scale.setScalar(width);
  group.add(cam);
  box(cam,ink,0,0,0,.29,.18,.10);
  box(cam,0x546369,0,.102,.01,.29,.03,.096);
  prop(cam,new T.CylinderGeometry(.065,.073,.09,12),ink,.025,0,-.087).rotation.x=Math.PI/2;
  prop(cam,new T.CylinderGeometry(.043,.043,.012,12),0x556d7b,.025,0,-.139).rotation.x=Math.PI/2;
  return cam;
}

export function addDevelopingAccessory(root,id) {
  if(id==='cheng') {
    rod(root,ink,[-.16,1.48,-.07],[.11,1.02,-.14],.022);
    camera(root,.075,1.025,-.18,1.1);
  } else if(id==='shen') {
    rod(root,0x9d9383,[.16,1.45,-.08],[-.16,.87,-.045],.014);
    box(root,0x9d9383,-.175,.83,-.06,.15,.15,.084).rotation.z=-.13;
    box(root,paper,-.177,.883,-.109,.10,.028,.016);
  } else if(id==='zhouWan') {
    rod(root,0x553744,[-.18,1.39,-.08],[.09,.98,-.11],.018);
    const instant=camera(root,.085,1,-.16,.72);
    box(instant,paper,0,.018,-.044,.27,.13,.025);
    box(instant,0x9b6275,-.017,-.052,-.059,.24,.026,.012);
  } else if(id==='lin') {
    box(root,paper,-.09,1.28,-.092,.07,.10,.015).rotation.z=.12;
    box(root,0x4a6468,.15,.94,-.115,.135,.225,.034).rotation.z=-.16;
    box(root,paper,.15,.942,-.136,.11,.195,.009).rotation.z=-.16;
  } else if(id==='guard') {
    prop(root,new T.CylinderGeometry(.095,.104,.055,10),0x494f3f,0,1.772,.008);
    box(root,0x494f3f,0,1.752,-.075,.18,.020,.11);
    box(root,0xb0a080,-.107,1.31,-.09,.09,.032,.011);
    const keys=prop(root,new T.TorusGeometry(.035,.006,5,10),warm,.145,.89,-.104);
    keys.rotation.y=.5;
    box(root,warm,.163,.837,-.106,.012,.063,.012);
  }
}

function tripod(group) {
  for(const x of [-.24,.24]) rod(group,ink,[0,.96,0],[x,.01,.12],.018);
  rod(group,ink,[0,.96,0],[0,.01,-.27],.018);
  rod(group,metal,[0,.8,0],[0,1.09,0],.022);
  camera(group,0,1.13,0,1.1);
  box(group,atlas,.49,.035,.17,.16,.07,.13);
}
function lamp(group,x=0,z=0) {
  box(group,metal,x,.055,z,.24,.11,.24);
  rod(group,metal,[x,.1,z],[x,2.5,z],.045);
  box(group,ink,x,2.52,z-.12,.27,.07,.42);
  const glow=box(group,warm,x,2.474,z-.14,.22,.027,.27);
  glow.material=new T.MeshStandardMaterial({color:warm,emissive:0xc9994b,emissiveIntensity:.9});
}
function shelter(group) {
  for(const x of [-1.25,1.25]) {
    rod(group,metal,[x,0,-.65],[x,2.1,-.65],.046);
    rod(group,metal,[x,0,.53],[x,2.1,.53],.046);
  }
  box(group,0x535e59,0,2.14,-.08,3,.08,1.58).rotation.x=.075;
  box(group,atlas,0,.47,.24,2.1,.10,.33);
  box(group,atlas,0,.73,.41,2.1,.14,.07);
  for(const x of [-.85,.85]) box(group,metal,x,.25,.25,.07,.46,.28);
  lamp(group,1.75,-.6);
}
function table(group,guard=false) {
  box(group,atlas,0,.76,0,1.6,.10,.77);
  for(const x of [-.69,.69]) for(const z of [-.29,.29]) box(group,metal,x,.36,z,.076,.72,.076);
  box(group,guard?0x566447:0x394451,-.34,.84,-.105,.43,.06,.28).rotation.y=-.12;
  box(group,paper,-.34,.875,-.105,.39,.014,.245).rotation.y=-.12;
  box(group,guard?0x976b47:0xb5a083,.35,.85,.1,.42,.085,.30);
  if(guard) lamp(group,1.16,.35);
}
function display(group) {
  for(const x of [-.72,.72]) {
    box(group,metal,x,.92,.16,.055,1.84,.055);
    box(group,metal,x,.03,.2,.10,.06,.56);
  }
  box(group,atlas,0,1.31,.088,1.62,.97,.09);
  box(group,paper,0,1.31,.029,1.48,.83,.028);
  const photograph=new T.Group(),chair=new T.Group();
  group.add(photograph,chair);
  box(photograph,0xfbedd3,-.24,1.37,.004,.78,.56,.016);
  box(photograph,0x7899a3,-.24,1.42,-.009,.70,.37,.015);
  box(photograph,0x798a64,-.24,1.29,-.02,.70,.10,.013);
  box(photograph,0x968775,-.39,1.15,-.013,.30,.04,.014);
  box(photograph,0xece2cb,.44,1.39,.003,.37,.27,.014).rotation.z=-.04;
  for(const y of [1.45,1.39,1.34]) box(photograph,0xa4977f,.43,y,-.008,.24,.014,.008);
  for(const x of [.75,1.06]) for(const z of [-.42,-.13]) box(chair,metal,x,.23,z,.04,.46,.045);
  box(chair,atlas,.91,.47,-.27,.37,.06,.38);
  box(chair,atlas,.91,.68,-.13,.37,.20,.045);
  return {photograph,chair};
}
const builders={camera:tripod,lamp,shelter,archive:table,display,guard:group=>table(group,true)};

export function createDevelopingSet({scene,walk,requestRender}) {
  const root=new T.Group();
  root.name='显影场景';
  root.position.copy(walk.model.position);
  root.scale.copy(walk.model.scale);
  scene.add(root);
  const sets=new Map();
  let current;
  function ground(group,at) {
    const x=root.position.x+at.x*walk.scale,z=root.position.z+at.z*walk.scale;
    const floor=walk.walkableGround(x,z)??walk.surfaceAt(x,z)??root.position.y;
    group.position.set(at.x,(floor-root.position.y)/walk.scale,at.z);
    group.rotation.y=-T.MathUtils.degToRad(at.bearing||0);
  }
  function build(key) {
    const data=DEVELOPING_SETS[key];
    const group=new T.Group(), structure=new T.Group();
    group.name=data.label;
    group.add(structure);
    ground(structure,data.at);
    const display=builders[data.kind](structure);
    if(key==='trail') {
      const destination=new T.Group();
      ground(destination,DEVELOPING_SETS.shelter.at);
      shelter(destination);
      group.add(destination);
    }
    if(data.shoreLight) {
      const shoreLight=new T.Group();
      ground(shoreLight,data.shoreLight);
      lamp(shoreLight);
      group.add(shoreLight);
    }
    const caption=nameTag(data.label,{compact:true});
    caption.position.set(0,data.kind==='camera'?1.62:2.82,0);
    caption.scale.multiplyScalar(.47);
    structure.add(caption);
    let cameo;
    if(data.actor) {
      const {id,at}=data.actor;
      const role=DEVELOPING_CAST[id];
      cameo=makePackCharacter(role.model,{colors:role,pack:'developing'},requestRender);
      cameo.root.name=role.name;
      addDevelopingAccessory(cameo.root,id);
      group.add(cameo.root);
      ground(cameo.root,at);
      const label=nameTag(role.name,{compact:true});
      label.position.y=2.15;
      label.scale.multiplyScalar(.5);
      cameo.root.add(label);
    }
    root.add(group);
    const item={group,cameo,id:data.actor?.id,display};
    sets.set(key,item);
    return item;
  }
  function show(goal) {
    const key=goal?.set;
    const old=current;
    if(key!==current) {
      current=key;
      if(old) sets.get(old).group.visible=false;
      if(key) (sets.get(key)||build(key)).group.visible=true;
      requestRender();
    }
    const item=sets.get(key);
    if(item?.cameo) item.cameo.root.visible=item.id!==goal.step.who;
    if(item?.display) {
      const hasPhoto=goal.display==='lake',hasChair=goal.display==='empty';
      const {photograph,chair}=item.display;
      if(photograph.visible!==hasPhoto||chair.visible!==hasChair) {
        photograph.visible=hasPhoto;
        chair.visible=hasChair;
        requestRender();
      }
    }
  }
  function tick(dt) {
    const item=sets.get(current);
    if(item?.cameo?.root.visible&&item.cameo.animate(0,0,dt)) {
      item.cameo.groundFeet(walk.physics,true);
      requestRender();
    }
  }
  function subject(id) {
    const item=sets.get(current);
    if(item?.id!==id||!item.cameo.root.visible) return;
    return item.cameo.root.localToWorld(new T.Vector3(0,1.15,0));
  }
  return {show,tick,subject};
}
