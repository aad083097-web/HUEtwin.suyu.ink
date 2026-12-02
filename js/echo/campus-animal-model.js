import * as T from 'three';

const oval=new T.SphereGeometry(1,12,9);
const point=new T.ConeGeometry(1,1,5);
const tray=new T.CylinderGeometry(.17,.135,.062,12);
const paint=color=>new T.MeshStandardMaterial({color,roughness:.84});
const black=paint(0x211b1a), white=paint(0xf9ecdc), pink=paint(0xad706e);
const iris=[0xc79943,0xa6bb62,0x80abc3,0x603d27].map(paint);
const coats=[[0xca8349,0x9e5631],[0x555253,0x33343b],[0xdbccb2,0xa79379],
  [0x92979b,0x676c73],[0x373638,0x5b4e49],[0xa47b51,0x74543f]].map(pair=>pair.map(paint));
const bowlPaint=paint(0x537269), kibble=paint(0x9e5729);
const collar=paint(0x438882), tag=paint(0xd5a34a);
const whiskerPoints=new Float32Array([
  .05,-.015,-.123,.205,.008,-.207,.05,-.03,-.127,.21,-.029,-.214,.05,-.041,-.119,.193,-.069,-.2,
]);
const whiskerGeometry=new T.BufferGeometry();
whiskerGeometry.setAttribute('position',new T.BufferAttribute(whiskerPoints,3));
const whiskerPaint=new T.LineBasicMaterial({color:0xf3e8d3});

function joint(parent,x,y,z) {
  const group=new T.Group();
  group.position.set(x,y,z);
  parent.add(group);
  return group;
}

function shape(parent,geometry,material,x,y,z,sx,sy,sz) {
  const mesh=new T.Mesh(geometry,material);
  mesh.position.set(x,y,z);
  mesh.scale.set(sx,sy,sz);
  parent.add(mesh);
  return mesh;
}

export function makeCampusAnimal(kind,index,{companion=false}={}) {
  const cat=kind==='cat';
  const [fur,mark]=coats[index%coats.length];
  const root=new T.Group();
  const body=joint(root,0,cat?.30:.38,0);
  root.scale.setScalar(cat?.88+(index%5)*.048:.95+(index%5)*.07);
  shape(body,oval,fur,0,0,.01,cat?.119:.165,cat?.125:.177,cat?.285:.36);
  shape(body,oval,cat?fur:white,0,-.024,-.145,cat?.101:.135,.128,.165);
  shape(body,oval,fur,0,.015,.19,cat?.124:.144,.14,.151);
  if(cat&&index%3===0) {
    for(const z of [-.055,.06,.165]) shape(body,oval,mark,0,.095,z,.108,.035,.033);
  }

  const neck=joint(body,0,.055,cat?-.228:-.30);
  shape(neck,oval,fur,0,.015,0,.086,.124,.118);
  if(companion) {
    shape(neck,oval,collar,0,.007,.022,.094,.12,.038);
    shape(neck,oval,tag,0,-.102,-.031,.034,.044,.017);
  }
  const head=joint(neck,0,.087,-.043);
  shape(head,oval,fur,0,.013,0,cat?.139:.15,cat?.117:.122,cat?.116:.15);
  const mouth=joint(head,0,-.06,cat?-.085:-.147);
  for(const side of [-1,1]) {
    const x=side*.068;
    shape(head,oval,cat?white:mark,x,-.039,cat?-.093:-.131,.062,.045,cat?.048:.092);
    shape(head,oval,iris[cat?index%3:3],x,.017,cat?-.104:-.125,.030,.026,.021);
    shape(head,oval,black,x,.016,cat?-.122:-.144,cat?.009:.014,.018,.009);
    shape(head,oval,white,x-.008,.024,cat?-.130:-.151,.006,.007,.005);
    const ear=joint(head,side*.089,.081,.024);
    if(cat) {
      shape(ear,point,mark,0,.063,0,.061,.164,.043).rotation.z=-side*.19;
      shape(ear,point,pink,0,.052,-.026,.035,.101,.021).rotation.z=-side*.19;
      const whiskers=new T.LineSegments(whiskerGeometry,whiskerPaint);
      whiskers.scale.x=side;head.add(whiskers);
    } else {
      shape(ear,oval,mark,side*.033,-.045,-.022,.057,.116,.057).rotation.z=side*.30;
      shape(ear,oval,fur,side*.056,-.106,-.027,.045,.058,.046);
    }
  }
  shape(head,cat?point:oval,cat?pink:black,0,-.041,cat?-.143:-.207,cat?.032:.043,.027,.025).rotation.z=cat?Math.PI:0;
  shape(mouth,oval,cat?fur:mark,0,-.005,0,.069,.028,.057);

  const tail=joint(body,0,.043,cat?.244:.30);
  const middle=joint(tail,0,.08,.08);
  const tip=joint(middle,0,.118,.09);
  shape(tail,oval,fur,0,.047,.045,.041,.085,.052).rotation.x=.4;
  shape(middle,oval,fur,0,.061,.047,.034,.096,.045).rotation.x=.48;
  shape(tip,oval,mark,0,.071,.026,.028,cat?.115:.085,.038).rotation.x=.44;
  const legs=[];
  for(const side of [-1,1]) for(const rear of [false,true]) {
    const hip=joint(body,side*(cat?.078:.109),-.024,rear?(cat?.181:.224):(cat?-.191:-.24));
    const knee=joint(hip,0,cat?-.124:-.165,rear?.018:-.014);
    shape(hip,oval,fur,0,cat?-.066:-.080,0,rear?.061:.046,cat?.093:.122,.048);
    shape(knee,oval,fur,0,cat?-.057:-.08,0,.034,cat?.078:.095,.035);
    shape(knee,oval,cat&&index%3===1?white:fur,0,cat?-.13:-.174,-.023,.043,.033,.068);
    legs.push({hip,knee,rear,side});
  }
  const bowl=joint(root,0,.043,-.59);
  shape(bowl,tray,bowlPaint,0,0,0,1,1,1);
  for(const [x,z] of [[-.06,-.04],[.065,.02],[0,.055],[.018,-.059]]) shape(bowl,oval,kibble,x,.035,z,.025,.015,.026);
  bowl.visible=false;

  function animate(now,phase,speed,action,progress) {
    const moving=speed>.01, breath=Math.sin(now*.003+index);
    const cycle=now*.012+index;
    const restPhase=(now/1000+index*7)%40;
    const resting=!moving&&!action&&restPhase>28;
    const sniff=!moving&&!action&&restPhase>22&&restPhase<25;
    const pulse=action?Math.sin(Math.PI*progress):0;
    const crouch=resting?(cat?.16:.12):0;
    const jumping=action==='hop'?Math.max(0,Math.sin(progress*Math.PI*2))*.23:0;
    body.position.y=(cat?.30:.38)-crouch+jumping+(moving?Math.abs(Math.sin(phase))*.018:.008*breath);
    body.rotation.y=action==='spin'?progress*Math.PI*2:0;
    body.rotation.x=action==='bow'?-.55*pulse:action==='feed'?-.15*pulse:sniff?-.1:0;
    body.rotation.z=action==='pet'?Math.sin(cycle)*.11*pulse:0;
    neck.rotation.x=action==='feed'?-.38+.055*Math.sin(cycle*2):sniff?-.28:resting?-.13:0;
    head.rotation.z=action==='pet'?(cat?.24:.15)*pulse:Math.sin(cycle*.23)*.053;
    head.rotation.y=sniff?Math.sin(cycle*.6)*.27:Math.sin(cycle*.19)*.09;
    mouth.rotation.x=action==='feed'?Math.sin(cycle*2.9)*.13:0;
    tail.rotation.y=Math.sin(cycle*(action?1:.45))*(cat?(action?.32:.16):(action?.83:.37));
    tail.rotation.x=cat?-.20+breath*.08:resting?.48:.16;
    middle.rotation.z=Math.sin(cycle*.81)*.17;
    tip.rotation.z=Math.sin(cycle*.9-.4)*.25;
    for(const {hip,knee,rear,side} of legs) {
      const beat=phase+((rear===(side>0))?Math.PI:0);
      hip.rotation.x=moving?Math.sin(beat)*(cat?.57:.51):resting?(rear?-.65:.38):0;
      knee.rotation.x=moving?Math.max(0,Math.cos(beat))*.57:resting?(rear?1.14:.57):0;
      if(action==='pet'&&cat&&!rear&&side>0) {hip.rotation.x=-.48*pulse;knee.rotation.x=.66*pulse;}
      if(action==='bow'&&!rear) {hip.rotation.x=-.58*pulse;knee.rotation.x=.93*pulse;}
    }
    bowl.visible=action==='feed';
  }
  return {root,animate};
}
