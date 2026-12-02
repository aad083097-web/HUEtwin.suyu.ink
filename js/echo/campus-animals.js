import * as T from 'three';
import { nameTag } from './scene.js';
import { PLACE } from './world.mjs';
import { makeCampusAnimal } from './campus-animal-model.js';
const firstNames=['团子','芝麻','橘宝','栗子','小满','小米','年糕','豆包','松果','布丁','乌梅','雪球','豆花','阿福','大黄'];
const secondNames=['','仔','崽','同学','老师'];

export function createCampusAnimals({scene,walk,requestRender},places,minimap) {
  const group=new T.Group();
  group.name='校园动物';
  group.position.copy(walk.model.position);
  group.scale.copy(walk.model.scale);
  scene.add(group);
  const roadHabitats=[PLACE.gate,PLACE.library,PLACE.j01,PLACE.stadium,PLACE.lake,
    {x:104,z:316},{x:104,z:412},{x:-180,z:152},{x:-408,z:448},
  ];
  const habitats=[
    ...roadHabitats,
    ...places.filter(p=>p.category==='学生宿舍').slice(0,12),
    ...places.filter(p=>p.category==='教学科研').slice(0,10),
    ...roadHabitats,
  ];
  const units=[],occupied=[];
  const names=firstNames.flatMap(first=>secondNames.map(last=>first+last));
  for(let i=names.length-1;i>0;i--) {
    const j=Math.floor(Math.random()*(i+1));
    [names[i],names[j]]=[names[j],names[i]];
  }
  const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
  function floorAt(x,z) {
    const s=walk.scale;
    const y=walk.walkableGround(group.position.x+x*s,group.position.z+z*s);
    return y===undefined?undefined:(y-group.position.y)/s;
  }
  const keepOut=(p,f)=>f && p.x>f.left-4&&p.x<f.right+4&&p.z>f.top-4&&p.z<f.bottom+4;
  function seedOne(i) {
    const kind=i%6===5?'dog':'cat';
    for(let k=0;k<habitats.length;k++) {
      const spot=habitats[(i+k)%habitats.length];
      const candidates=minimap.walkableNear(spot,60).filter(p=>!keepOut(p,spot.footprint)&&distance(p,spot)>5);
      const offset=Math.floor(Math.random()*Math.min(18,candidates.length));
      for(const [index,point] of candidates.slice(offset,offset+32).entries()) {
        if(occupied.some(other=>distance(point,other)<2.8)) continue;
        const floor=floorAt(point.x,point.z);
        if(floor===undefined) continue;
        const animal={kind,name:names[i],home:point,model:makeCampusAnimal(kind,i),x:point.x,z:point.z,
          floor,phase:index,next:Math.random()*4000};
        animal.model.root.name=animal.name;
        animal.model.root.userData.species=kind;
        animal.model.root.position.set(point.x,floor,point.z);
        animal.model.root.visible=false;
        group.add(animal.model.root);
        occupied.push(point);
        units.push(animal);
        return true;
      }
    }
    return false;
  }
  function placeLabel(animal) {
    if(animal.label) return;
    const label=nameTag(animal.name,{compact:true,textOnly:true});
    label.position.y=.74;label.scale.multiplyScalar(.45);
    animal.model.root.add(label);
    animal.label=label;
  }
  function choose(animal,now) {
    const radius=animal.kind==='cat'?7:10;
    const angle=Math.random()*2*Math.PI;
    const x=animal.x+Math.cos(angle)*(2+Math.random()*3);
    const z=animal.z+Math.sin(angle)*(2+Math.random()*3);
    animal.next=now+2300+Math.random()*7300;
    if(distance({x,z},animal.home)<radius&&floorAt(x,z)!==undefined) animal.goal={x,z};
  }
  function tick(now,dt,pose,paused) {
    if(units.length<60&&minimap.walkableNear(PLACE.gate,28).length) {
      for(let i=0;i<5&&units.length<60;i++) if(!seedOne(units.length)) break;
    }
    let render=false;
    for(const animal of units) {
      const near=distance(animal,pose);
      const model=animal.model;
      const visible=near<48;
      render||=model.root.visible!==visible;
      model.root.visible=visible;
      if(!visible) continue;
      if(near<7) placeLabel(animal);
      if(animal.label) animal.label.visible=near<7;
      const action=animal.action&&now<animal.until?animal.action:null;
      if(!action&&now>=animal.next&&!paused&&!animal.goal) choose(animal,now);
      let speed=0;
      if(animal.goal&&!action&&!paused&&dt>0) {
        const dx=animal.goal.x-animal.x,dz=animal.goal.z-animal.z,gap=Math.hypot(dx,dz);
        const step=Math.min(gap,dt*(animal.kind==='cat'?.88:1.3));
        if(gap<.12) animal.goal=null;
        else {
          const x=animal.x+dx/gap*step,z=animal.z+dz/gap*step;
          const floor=floorAt(x,z);
          if(floor===undefined||Math.abs(floor-animal.floor)>.22) animal.goal=null;
          else {
            animal.x=x;animal.z=z;animal.floor=floor;speed=step/dt;
            model.root.rotation.y=Math.atan2(-dx,-dz);
          }
        }
      }
      animal.phase+=dt*speed*6;
      model.root.position.set(animal.x,animal.floor+.012,animal.z);
      const fraction=action?(now-animal.actionStart)/(animal.until-animal.actionStart):0;
      model.animate(now,animal.phase,speed,action,fraction);
      render=true;
    }
    if(render) requestRender();
  }
  function nearby(pose) {return units.filter(animal=>distance(animal,pose)<5);}
  function pick(ray,pose) {
    const candidates=nearby(pose);
    for(const {object} of ray.intersectObjects(candidates.map(animal=>animal.model.root),true)) {
      let node=object;
      while(node.parent&&node.parent!==group) node=node.parent;
      const found=candidates.find(animal=>animal.model.root===node);
      if(found) return found;
    }
  }
  function interact(animal,action) {
    animal.action=action;
    animal.actionStart=performance.now();
    animal.until=animal.actionStart+(action==='feed'?4700:2700);
    animal.next=animal.until+2500;
    animal.goal=null;
    requestRender();
  }
  return {tick,nearby,pick,interact};
}
