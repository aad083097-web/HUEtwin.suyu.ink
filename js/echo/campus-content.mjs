import { CAMPUS_CATS, CAMPUS_DOGS } from './campus-cats.mjs';
import { DEVELOPING_CAST, DEVELOPING_SCENES, DEVELOPING_ENDINGS, DEVELOPING_ROUTES } from './developing-data.mjs';
import { CHAPTERS, QUESTS, SIDE, EVENTS, ENDINGS, SPEAKERS } from './story-data.js';

const editable = new Set(['title','sub','label','text','note','hint','prompt','badge','desc','intro','summary','fallback']);
const fieldCatalog = new Map();
const fieldLabels={title:'标题',sub:'简介',label:'交互提示',text:'正文',note:'说明',hint:'线索',prompt:'问题',
  badge:'结局徽章',desc:'简介',intro:'开场',summary:'概要',fallback:'备用提示',choices:'选项',options:'选项',variants:'分支文案'};
function fieldLabel(path, key, owner) {
  const labels=[];
  for(let i=2;i<path.length;i++) {
    if(path[i]==='steps'&&/^\d+$/.test(path[i+1])) labels.push('步骤 '+(Number(path[++i])+1));
    else if(path[i]==='lines'&&/^\d+$/.test(path[i+1])) labels.push('第 '+(Number(path[++i])+1)+' 句');
    else labels.push(fieldLabels[path[i]]??path[i]);
  }
  if(key==='text'&&owner.who) labels.push(SPEAKERS[owner.who]??DEVELOPING_CAST[owner.who]?.name??owner.who);
  else labels.push(fieldLabels[key]??key);
  return labels.join(' · ');
}

function collect(value, path, fields) {
  for (const [key, item] of Object.entries(value)) {
    const id = [...path, key].join('.');
    if (typeof item === 'string' && editable.has(key)) {
      const field = {id, label:fieldLabel(path,key,value), text: item};
      fields.push(field);
      fieldCatalog.set(id, {owner:value, key});
    } else if (item && typeof item === 'object') collect(item, [...path,key], fields);
  }
}

export const storyCatalog = [
  ['developing','显影',DEVELOPING_SCENES], ['routes','显影路线',DEVELOPING_ROUTES],
  ['developingEndings','显影结局',DEVELOPING_ENDINGS], ['chapters','回声之夜章节',CHAPTERS],
  ['quests','回声之夜主线',QUESTS], ['side','支线任务',SIDE], ['events','校园事件',EVENTS],
  ['endings','回声之夜结局',ENDINGS],
].flatMap(([id, section, entries]) => Object.entries(entries).map(([key,value]) => {
  const fields = [];
  collect(value, [id,key], fields);
  return {id:id+'.'+key, label:section+' · '+(value.title||value.name||key), fields};
}).filter(({fields})=>fields.length));

export const storyFieldIds = new Set(fieldCatalog.keys());
export const animalCatalog = [...CAMPUS_CATS, ...CAMPUS_DOGS];

export function applyCampusStory(overrides) {
  for (const field of overrides ?? []) {
    const slot = fieldCatalog.get(field?.id);
    if (slot && typeof field.text === 'string') slot.owner[slot.key] = field.text;
  }
}
