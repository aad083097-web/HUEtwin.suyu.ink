import { BUILDINGS } from '../data/buildings.js';

export function fillDormOptions(select, current = '') {
  const names=[...new Set(Object.values(BUILDINGS).filter(item=>item.category==='学生宿舍').map(item=>item.name))];
  if(current&&!names.includes(current)) names.push(current);
  select.replaceChildren(new Option('未设置',''),...names.map(name=>new Option(name,name)));
  select.value=current;
}
