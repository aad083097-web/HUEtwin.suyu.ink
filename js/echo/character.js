import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const finish = new T.MeshStandardMaterial({vertexColors:true,roughness:.88});
const sphere = new T.SphereGeometry(1,16,12);
const cube = new T.BoxGeometry(1,1,1);
const denimColors = [0x414b55,0x4d4d48,0x404953,0x605e50];
const offWhite=0xe2ddd2, clothBlack=0x272c30, red=0x80554c;
const soleRim=Array.from({length:8},(_,i)=>{
  const a=i*Math.PI/4;
  return [.058*Math.cos(a),-.099,-.037+.135*Math.sin(a)];
});
soleRim.push([0,-.101,0]);


function joint(parent,name,x,y,z) {
  const part=new T.Group();
  part.name=name;part.position.set(x,y,z);parent?.add(part);
  return part;
}
function form(parent,geometry,color,x=0,y=0,z=0,sx=1,sy=1,sz=1) {
  const part=new T.Object3D();
  part.position.set(x,y,z);part.scale.set(sx,sy,sz);
  part.userData={geometry,color};parent.add(part);
  return part;
}
const oval=(parent,color,x,y,z,sx,sy,sz)=>form(parent,sphere,color,x,y,z,sx,sy,sz);
const block=(parent,color,x,y,z,sx,sy,sz)=>form(parent,cube,color,x,y,z,sx,sy,sz);

// Ring profiles define the clothing silhouette in metres. Each ring has its own rake and centre.
function profile(rings,segments=24,ripple=0) {
  const positions=[],indices=[];
  rings.forEach(([y,rx,rz,z=0],level)=>{
    for(let k=0;k<segments;k++) {
      const a=k*2*Math.PI/segments;
      const fold=1+ripple*Math.cos(5*a+.85*level);
      positions.push(Math.cos(a)*rx*fold,y,Math.sin(a)*rz*fold+z);
    }
    if(!level) return;
    for(let k=0;k<segments;k++) {
      const lower=(level-1)*segments,upper=level*segments,next=(k+1)%segments;
      indices.push(lower+k,upper+k,upper+next, lower+k,upper+next,lower+next);
    }
  });
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setIndex(indices);geometry.computeVertexNormals();
  return geometry;
}
function shell(part,color,rings,ripple=0) {
  const geometry=profile(rings,24,ripple);
  const item=form(part,geometry,color);
  item.userData.owned=true;
  return item;
}
function cord(part,color,points,radius=.002) {
  const curve=new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)));
  const geometry=new T.TubeGeometry(curve,Math.max(4,points.length*2),radius,5,false);
  form(part,geometry,color).userData.owned=true;
}
function mix(color,other,t) {
  return new T.Color(color).lerp(new T.Color(other),t).getHex();
}
function tint(geometry,color) {
  const colors=new Float32Array(geometry.attributes.position.count*3);
  const tone=new T.Color(color);
  for(let k=0;k<colors.length;k+=3) tone.toArray(colors,k);
  geometry.setAttribute('color',new T.BufferAttribute(colors,3));
}

function bake(part) {
  const geometries=[];
  for(const child of [...part.children]) {
    const {geometry,color,owned}=child.userData;
    if(!geometry) continue;
    child.updateMatrix();
    const baked=geometry.clone().applyMatrix4(child.matrix);
    baked.deleteAttribute('uv');
    tint(baked,color);
    geometries.push(baked);child.removeFromParent();
    if(owned) geometry.dispose();
  }
  if(!geometries.length) return;
  const combined=mergeGeometries(geometries);
  geometries.forEach(geometry=>geometry.dispose());
  part.add(new T.Mesh(combined,finish));
}

function tailoredLimb(parent,name,pivot,rings,color) {
  const geometry=profile(rings,24,.035);
  tint(geometry,color);
  const position=geometry.attributes.position;
  const indices=[],weights=[];
  for(let i=0;i<position.count;i++) {
    const blend=T.MathUtils.smoothstep(pivot-position.getY(i),-.071,.077);
    indices.push(0,1,0,0);weights.push(1-blend,blend,0,0);
  }
  geometry.setAttribute('skinIndex',new T.Uint16BufferAttribute(indices,4));
  geometry.setAttribute('skinWeight',new T.Float32BufferAttribute(weights,4));
  const mesh=new T.SkinnedMesh(geometry,finish);
  const fixed=new T.Bone(),bending=new T.Bone();
  bending.name=name;bending.position.y=pivot;fixed.add(bending);mesh.add(fixed);parent.add(mesh);
  mesh.updateWorldMatrix(true,true);
  mesh.bind(new T.Skeleton([fixed,bending]));
  return bending;
}

function undershirt(torso,color) {
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute([
    -.048,.481,-.057, 0,.481,-.069, .048,.481,-.057,
    -.043,.437,-.091, 0,.437,-.104, .043,.437,-.091,
    -.022,.393,-.104, 0,.383,-.111, .022,.393,-.104,
  ],3));
  geometry.setIndex([0,1,4,0,4,3,1,2,5,1,5,4,3,4,7,3,7,6,4,5,8,4,8,7]);
  geometry.computeVertexNormals();
  form(torso,geometry,color).userData.owned=true;
}

function face(neck,skin,hair,style) {
  const head=joint(neck,'头部',0,.561,0);
  shell(head,skin,[[-.116,.001,.004,-.016],[-.106,.035,.042,-.013],[-.082,.061,.066,-.003],
    [-.046,.076,.081,.000],[-.010,.083,.090,.004],[.034,.086,.090,.006],[.076,.077,.078,.013],
    [.108,.055,.054,.014],[.124,.002,.014,.015]]);
  const crown=shell(head,hair,[[-.031,.077,.074,.027],[.003,.087,.086,.017],[.042,.090,.091,.014],
    [.078,.084,.082,.016],[.102,.069,.069,.019],[.125,.042,.047,.021],[.135,.001,.004,.024]],.025);
  if(style===1||style===2) crown.rotation.z=style===1?-.06:.05;
  for(const side of [-1,1]) {
    oval(head,skin,side*.080,-.023,.003,.021,.033,.018).rotation.z=side*-.09;
    oval(head,mix(skin,red,.42),side*.091,-.025,-.009,.009,.019,.006);
    const eye=oval(head,0x242222,side*.034,-.012,-.078,.015,.008,.008);
    eye.rotation.y=side*-.22;
    oval(head,0xd0c7b9,side*.035,-.013,-.084,.012,.0055,.004);
    oval(head,0x422f2b,side*.033,-.013,-.087,.0058,.0057,.0041);
    oval(head,0xe6e2d6,side*.033-.001,-.011,-.091,.0016,.0016,.001);
    cord(head,hair,[[side*.020,.008,-.085],[side*.034,.012,-.083],[side*.049,.010,-.078]],.0028);
  }
  oval(head,skin,0,-.028,-.081,.012,.024,.014);
  oval(head,mix(skin,red,.09),0,-.043,-.091,.015,.009,.010);
  cord(head,mix(skin,red,.63),[[-.018,-.069,-.067],[0,-.072,-.077],[.018,-.069,-.067]],.0020);
  if(style===0||style===3) {
    oval(head,hair,0,-.039,.062,.078,.097,.040);
    const tie=style===3?-.089:0;
    oval(head,hair,tie,-.137,.075,.048,.081,.039).rotation.z=style===3?-.27:.02;
    oval(head,style===3?0x92634a:0x364b50,tie,-.075,.089,.029,.013,.025);
  }
  for(let i=0;i<5;i++) {
    const sweep=style===2?-1:1;
    const x=sweep*(-.070+i*.024);
    const tuft=oval(head,mix(hair,0x767067,.065+i*.019),x,.065-i*.005,-.055,
      .024,.046+i*.002,.032-i*.001);
    tuft.rotation.z=-sweep*(.37+i*.12);
  }
  if(style===3) {
    for(const side of [-1,1]) {
      cord(head,0x6f6b56,[[side*.013,-.004,-.093],[side*.047,-.002,-.091],[side*.063,-.009,-.083],
        [side*.055,-.028,-.087],[side*.022,-.028,-.095],[side*.013,-.004,-.093]],.0024);
      cord(head,0x6f6b56,[[side*.063,-.009,-.083],[side*.078,-.011,-.046]],.002);
    }
    cord(head,0x6f6b56,[[-.013,-.009,-.093],[0,-.005,-.097],[.013,-.009,-.093]],.0023);
  }
  bake(head);
  return head;
}

export function makeCharacter(colors,style=1,{backpack=true}={}) {
  style%=4;
  const root=joint(null,'角色',0,0,0);
  const stature=[.964,1,.987,.95][style];
  root.scale.setScalar(stature);
  const hips=joint(root,'骨盆',0,.865,0);
  const torso=joint(hips,'胸廓',0,0,0);
  const coat=colors.color, shade=mix(coat,0x182128,.41), seam=mix(coat,offWhite,.28);
  const skin=colors.skin, jeans=denimColors[style], shoes=style%2?0x384448:0x605653;
  shell(hips,jeans,[[-.145,.001,.001],[-.137,.114,.055],[-.098,.155,.093],[-.028,.158,.094],[.039,.146,.085],[.059,.001,.001]]);
  shell(torso,coat,[[-.044,.001,.001],[-.04,.148,.090],[.002,.157,.099],[.080,.143,.097],
    [.185,.149,.106],[.310,.168,.111],[.401,.187,.103],[.465,.174,.086],[.493,.094,.063],[.502,.001,.001]],.039);
  shell(torso,shade,[[-.037,.145,.089],[-.028,.155,.10],[-.007,.154,.101],[.009,.147,.091]],.02);
  shell(torso,skin,[[.461,.034,.028],[.476,.052,.044],[.520,.047,.047],[.554,.051,.042],[.564,.001,.004]]);
  undershirt(torso,style===3?0xbcb8b4:offWhite);
  const hood=oval(torso,shade,0,.425,.063,.104,.084,.056);hood.rotation.x=-.16;
  for(const side of [-1,1]) {
    cord(torso,seam,[[side*.062,.470,-.065],[side*.052,.431,-.093],[side*.025,.389,-.108]],.0028);
    cord(torso,shade,[[side*.122,.074,-.066],[side*.104,.098,-.087],[side*.063,.121,-.099]],.0039);
    if(backpack) cord(torso,clothBlack,[[side*.078,.456,.073],[side*.127,.454,-.049],
      [side*.116,.337,-.088],[side*.101,.209,-.092],[side*.081,.073,-.054]],.011);
  }
  if(style!==0) {
    cord(torso,shade,[[0,-.019,-.100],[0,.116,-.108],[0,.267,-.113],[0,.372,-.105]],.0031);
    block(torso,seam,0,.348,-.113,.010,.017,.005);
  }
  const insignia=block(torso,style%2?0xd29b60:0xcec5a8,-.076,.323,-.106,.035,.013,.005);
  insignia.rotation.y=.12;
  if(backpack) {
    const pack=oval(torso,0x403b31,0,.231,.108,.131,.194,.094);pack.rotation.x=-.08;
    oval(torso,style%2?0x886b45:0x6c6550,0,.227,.141,.121,.165,.082);
    oval(torso,style%2?0xa28355:0x847960,0,.146,.180,.091,.074,.048);
    cord(torso,0x484437,[[-.085,.166,.207],[0,.188,.226],[.082,.167,.207]],.003);
    cord(torso,0x322e29,[[-.037,.411,.123],[-.030,.437,.134],[.028,.437,.134],[.037,.410,.123]],.007);
    block(torso,0xd6b876,.054,.147,.224,.028,.012,.003);
  }
  const head=face(torso,skin,colors.hair,style);
  const arms=[],elbows=[],fishingArms=[],legs=[],knees=[],feet=[];
  for(const side of [-1,1]) {
    const arm=joint(torso,'肩',side*.163,.399,0);
    arm.rotation.z=side*.16;
    const elbow=tailoredLimb(arm,'肘',-.251,[[-.484,.027,.026],[-.427,.035,.032],[-.365,.038,.035],
      [-.295,.041,.039],[-.253,.042,.040],[-.211,.044,.040],[-.153,.048,.046],[-.058,.057,.051],
      [.010,.056,.050],[.047,.031,.030],[.064,.001,.001]],coat);
    shell(elbow,shade,[[-.232,.029,.027],[-.217,.035,.033],[-.192,.034,.032]]);
    oval(elbow,skin,0,-.259,-.001,.030,.047,.024).rotation.x=-.19;
    oval(elbow,skin,-side*.021,-.251,-.013,.013,.029,.013).rotation.z=-side*.24;
    cord(elbow,mix(skin,red,.31),[[-.016,-.268,-.019],[0,-.275,-.023],[.019,-.271,-.019]],.0014);
    arms.push(arm);elbows.push(elbow);
    fishingArms.push([arm,elbow,joint(elbow,'握点',0,-.259,0)]);
    const leg=joint(hips,'髋',side*.084,-.034,.002);
    const knee=tailoredLimb(leg,'膝',-.389,[[-.756,.036,.035],[-.700,.042,.040],[-.607,.048,.046],
      [-.520,.051,.047],[-.433,.049,.049],[-.389,.051,.049],[-.346,.057,.050],[-.285,.061,.054],
      [-.229,.066,.060],[-.077,.078,.079],[.047,.077,.065],[.061,.004,.004]],jeans);
    const foot=joint(knee,'踝',0,-.340,.002);
    shell(foot,offWhite,[[-.101,.001,.001],[-.099,.058,.135,-.037],[-.079,.060,.138,-.037],[-.064,.056,.134,-.037],[-.058,.001,.001,-.034]]);
    shell(foot,shoes,[[-.073,.056,.127,-.037],[-.054,.059,.133,-.039],[-.034,.055,.124,-.036],[-.011,.041,.081,-.020],[.022,.035,.045],[.027,.001,.001]]);
    for(let lace=0;lace<3;lace++) cord(foot,offWhite,[[-.020,-.019-lace*.003,-.058-lace*.015],[.020,-.018-lace*.003,-.064-lace*.015]],.0021);
    legs.push(leg);knees.push(knee);feet.push(foot);
  }
  for(const part of [hips,torso,...arms,...elbows,...legs,...knees,...feet]) bake(part);

  function animate(phase,speed,dt,{jump=0,turn=0,punch,boatSeat}={}) {
    const stride=Math.min(.77,speed*.21);
    const run=T.MathUtils.smoothstep(speed,3.6,7);
    const pose=(object,axis,value)=>{object.rotation[axis]=T.MathUtils.damp(object.rotation[axis],value,15,dt);};
    const jab=punch===undefined?0:T.MathUtils.smoothstep(punch,.15,.42)*(1-T.MathUtils.smoothstep(punch,.48,1));
    const support=Math.abs(Math.cos(phase));
    hips.position.y=boatSeat?boatSeat.height+.12:.865-Math.max(0,stride)*support*.031;
    pose(hips,'z',Math.sin(phase)*stride*.038);
    pose(torso,'x',run*-.17-stride*.048+jump*.12);
    pose(torso,'y',Math.sin(phase)*stride*-.11+jab*.16);
    pose(head,'x',run*.11);
    pose(head,'y',turn*.20);
    for(let i=0;i<2;i++) {
      const t=phase+i*Math.PI,step=Math.sin(t),lift=Math.max(0,Math.cos(t));
      pose(legs[i],'x',boatSeat?1.40:step*stride-jump*.15);
      pose(knees[i],'x',boatSeat?-1.30:-lift*stride*(.72+run*.72)-jump*.32);
      pose(feet[i],'x',boatSeat?-.10:-.68*knees[i].rotation.x-legs[i].rotation.x*.44);
      pose(arms[i],'x',-step*stride*(.70+run*.29)-jump*.44-(i===1?1.43*jab:0));
      pose(arms[i],'y',0);
      pose(arms[i],'z',i===0?-.16:.16);
      pose(elbows[i],'x',.15+lift*stride*.31+run*.63);
      pose(elbows[i],'y',0);
      pose(elbows[i],'z',0);
    }
  }
  const contact=new T.Vector3(), worldScale=new T.Vector3(), soleRotation=new T.Quaternion();
  function groundFeet(physics, grounded) {
    let correction=grounded ? -Infinity : 0;
    const size=root.getWorldScale(worldScale).y;
    for (const foot of feet) {
      foot.updateWorldMatrix(true,false);
      contact.set(0,-.095,-.037).applyMatrix4(foot.matrixWorld);
      foot.getWorldQuaternion(soleRotation);
      const offset=physics.soleCorrection(contact,soleRotation,size);
      if (offset!==undefined) correction=Math.max(correction,offset);
      for (const sample of soleRim) {
        contact.fromArray(sample).applyMatrix4(foot.matrixWorld);
        const top=contact.y+.34*size;
        const floor=physics.support(contact.x,contact.z,top,.58*size);
        if(floor!==undefined) correction=Math.max(correction,floor+.006*size-contact.y);
      }
    }
    if (!Number.isFinite(correction)) return;
    // The raised shoe can meet the lip of the adjacent tread on a stair.
    if (correction>.025*size) {
      const raised=T.MathUtils.clamp(correction/size,0,.42)*size;
      for (const foot of feet) {
        for (const sample of soleRim) {
          contact.fromArray(sample).applyMatrix4(foot.matrixWorld);
          const top=contact.y+raised+.29*size;
          const floor=physics.support(contact.x,contact.z,top,.58*size);
          if(floor!==undefined) correction=Math.max(correction,floor+.006*size-contact.y);
        }
      }
    }
    hips.position.y+=T.MathUtils.clamp(correction/size,-.055,.42);
  }

  animate(0,0,1);
  return {root,animate,groundFeet,fishingArms};
}
