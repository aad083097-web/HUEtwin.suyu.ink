export const INTERACTION_KEYS=['E','F','G','H'];

export function rankNearbyInteractions(actions,pose) {
  const bearing=pose.bearing*Math.PI/180;
  const x=Math.sin(bearing),z=-Math.cos(bearing);
  return actions.flatMap(action=>{
    if(!action.target) return [{action,score:action.kind==='exit-vehicle'?-10:2.2,range:0}];
    const dx=action.target.x-pose.x,dz=action.target.z-pose.z;
    const range=Math.hypot(dx,dz);
    const reach=action.id==='checkpoint'||action.kind==='swan'?action.reach:Math.min(action.reach,action.kind==='board'?4.5:3.4);
    if(range>reach) return [];
    const cosine=range<.25?1:Math.max(-1,Math.min(1,(dx*x+dz*z)/range));
    // 距离权重 (40%) + 朝向权重 (60%)，背对目标 (cosine < -0.05) 额外 +1.2 惩罚靠后
    const facingScore=(1-cosine)*.6+(cosine<-.05?1.2:0);
    const distScore=(range/Math.max(reach,.5))*.4;
    return [{action,score:facingScore+distScore,range}];
  }).sort((a,b)=>a.score-b.score||a.range-b.range).map(({action})=>action);
}

export function assignInteractionKeys(actions) {
  const fish=actions.find(action=>action.id==='fish');
  const cat=actions.find(action=>action.kind==='cat');
  const ordinary=actions.filter(action=>action.id!=='fish'&&action.kind!=='cat');
  const vehicle=ordinary.find(action=>action.kind==='exit-vehicle')??ordinary.find(action=>action.kind==='board');
  const available=['E','G'];
  if(!vehicle) available.unshift('F');
  if(!fish) available.push('H');

  const firstChoices=vehicle?[vehicle,ordinary.find(action=>action!==vehicle)]:ordinary.slice(0,2);
  const selected=ordinary.filter(action=>firstChoices.includes(action));
  const entries=selected.map(action=>({key:action===vehicle?'F':available.shift(),action}));
  if(cat) entries.push({key:['E','G','F','H'].find(key=>available.includes(key)),action:cat,side:true});
  if(fish) entries.push({key:'H',action:fish,side:true});
  return entries;
}
