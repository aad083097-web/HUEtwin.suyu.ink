export const INTERACTION_KEYS=['E','F','G','H'];
const actionRank=['npc','animal','story','board','vehicle-service','other'];

export function assignInteractionKeys(actions) {
  const remaining=actions.slice();
  const slots=new Map();
  function reserve(key, predicate) {
    const index=remaining.findIndex(predicate);
    if(index!==-1) slots.set(key,remaining.splice(index,1)[0]);
  }

  reserve('F',action=>action.kind==='exit-vehicle');
  if(!slots.has('F')) reserve('F',action=>action.kind==='board');
  reserve('H',action=>action.id==='fish');

  // Keep the aim and distance order within each action category.
  const rank=action=>{
    const index=actionRank.indexOf(action.kind);
    return index===-1?actionRank.length-1:index;
  };
  remaining.sort((a,b)=>rank(a)-rank(b));
  for(const key of ['F','E','G','H']) {
    if(!slots.has(key)&&remaining.length) slots.set(key,remaining.shift());
  }

  return [
    ...['F','E','G','H'].filter(key=>slots.has(key)).map(key=>({key,action:slots.get(key)})),
    ...remaining.map(action=>({key:null,action})),
  ];
}
