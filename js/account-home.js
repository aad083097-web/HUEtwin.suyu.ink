import { localStore } from './preview-storage.js';
import { ACHIEVEMENTS, MAIN } from './echo/story-data.js';
import { fillDormOptions } from './echo/account-profile.js';

const apiBase=new URL('../echo-api/wx/',import.meta.url);
const byId=id=>document.getElementById(id);
async function request(path,body) {
  const response=await fetch(new URL(path,apiBase),{cache:'no-store',...(body===undefined?{}:{
    method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)
  })});
  const result=await response.json();
  if(!response.ok||result.ok===false) throw Error(result.error||'操作未完成，请重试');
  return result;
}
function status(id,text) {
  const node=byId(id);
  node.textContent=text;
  node.hidden=!text;
}

const form=byId('profile-form');
const dorm=form.elements.namedItem('dorm');
fillDormOptions(dorm,dorm.dataset.current);
form.addEventListener('submit',async event=>{
  event.preventDefault();
  const button=event.submitter;
  if(button) button.disabled=true;
  status('profile-status','正在保存…');
  try {
    const result=await request('profile',Object.fromEntries(new FormData(form)));
    byId('account-name').textContent=result.user.name;
    status('profile-status','资料已保存到账号');
  } catch(error) {status('profile-status',error.message);}
  finally {if(button) button.disabled=false;}
});

const sound=byId('game-sound');
try {sound.checked=localStore.getItem('campus-echo-muted')!=='1';} catch {sound.checked=true;}
sound.addEventListener('change',()=>{
  try {localStore.setItem('campus-echo-muted',sound.checked?'0':'1');} catch { /* Browser storage can be unavailable. */ }
});

request('progress').then(({current})=>{
  const story=current?.save?.story;
  const earned=ACHIEVEMENTS.filter(item=>story?.achievements?.includes(item.id));
  byId('quest-count').textContent=MAIN.filter(id=>story?.done?.[id]).length+' / '+MAIN.length;
  byId('achievement-count').textContent=earned.length+' / '+ACHIEVEMENTS.length;
  status('progress-state',current?'最近同步 · '+new Date(current.updatedAt).toLocaleString('zh-CN',{dateStyle:'medium',timeStyle:'short'}):
    '这个账号还没有云存档。进入游戏后开始保存。');
  if(earned.length) {
    const details=byId('achievements');
    details.hidden=false;
    details.querySelector('ul').replaceChildren(...earned.map(item=>{
      const node=document.createElement('li');
      node.textContent=item.title;
      return node;
    }));
  }
}).catch(error=>status('progress-state',error.message));

byId('browser-open').addEventListener('click',async event=>{
  const button=event.currentTarget;
  button.disabled=true;
  try {
    const {url}=await request('handoff',{});
    location.assign(url);
  } catch(error) {status('browser-status',error.message);button.disabled=false;}
});
