import { previewDbName } from '../preview-storage.js';
import { Vector2 } from 'three';

const PAPER = '#fff3dc';
const FONT = '"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif';

function markPhoto(ctx,w,h,place) {
  const short=Math.min(w,h), edge=Math.round(short*.028), rail=Math.round(short*.085);
  const base=h-edge-34;
  const fade=ctx.createLinearGradient(0,h-rail*1.65,0,h);
  fade.addColorStop(0,'rgba(16,21,28,0)');
  fade.addColorStop(1,'rgba(16,21,28,.84)');
  ctx.fillStyle=fade;
  ctx.fillRect(0,h-rail*1.65,w,rail*1.65);

  // Four short frame marks keep the photograph full-bleed.
  const arm=Math.round(short*.032);
  ctx.beginPath();
  for (const [x,y,dx,dy] of [[edge,edge,1,1],[w-edge,edge,-1,1],[edge,h-edge,1,-1],[w-edge,h-edge,-1,-1]]) {
    ctx.moveTo(x,y+dy*arm);ctx.lineTo(x,y);ctx.lineTo(x+dx*arm,y);
  }
  ctx.lineWidth=10;
  ctx.strokeStyle='rgba(17,22,30,.46)';
  ctx.stroke();
  ctx.lineWidth=4;
  ctx.strokeStyle=PAPER;
  ctx.stroke();

  const inset=edge+36, icon=25;
  const ruleY=base-103;
  ctx.strokeStyle='rgba(255,243,220,.62)';
  ctx.lineWidth=2;
  ctx.beginPath();ctx.moveTo(inset,ruleY);ctx.lineTo(w-inset,ruleY);ctx.stroke();
  ctx.save();
  ctx.translate(inset+icon,base-34);
  ctx.rotate(Math.PI/4);
  ctx.strokeStyle=PAPER;
  ctx.lineWidth=3;
  ctx.strokeRect(-17,-17,34,34);
  ctx.fillStyle='#e6a5a2';
  ctx.fillRect(-8,-8,16,16);
  ctx.restore();

  ctx.fillStyle=PAPER;
  ctx.textBaseline='middle';
  ctx.font=`650 58px ${FONT}`;
  ctx.fillText('校园回声',inset+67,base-35);

  ctx.font=`500 44px ${FONT}`;
  const maxPlaceWidth=w/2-inset-67;
  let label=place;
  if (ctx.measureText(label).width>maxPlaceWidth) {
    while (label&&ctx.measureText(label+'…').width>maxPlaceWidth) label=label.slice(0,-1);
    label+='…';
  }
  const px=w-inset-ctx.measureText(label).width-48, py=base-38;
  ctx.strokeStyle='#e6a5a2';
  ctx.lineWidth=4;
  ctx.beginPath();
  ctx.moveTo(px,py+17);
  ctx.bezierCurveTo(px-8,py+6,px-14,py,px-14,py-7);
  ctx.arc(px,py-7,14,Math.PI,0);
  ctx.bezierCurveTo(px+14,py,px+8,py+6,px,py+17);
  ctx.stroke();
  ctx.beginPath();ctx.arc(px,py-7,4,0,Math.PI*2);ctx.stroke();
  ctx.textAlign='right';
  ctx.fillText(label,w-inset,base-35);
}

export function renderPhoto(renderer,scene,camera,preview,landscape,place) {
  const w=landscape?3840:2160,h=landscape?2160:3840;
  const image=document.createElement('canvas');
  image.width=w;image.height=h;
  const ctx=image.getContext('2d');
  const oldSize=renderer.getSize(new Vector2()),oldRatio=renderer.getPixelRatio();
  const gl=renderer.getContext();
  try {
    // Render a new 4K frame at the chosen aspect. CSS keeps the live viewfinder size.
    renderer.setDrawingBufferSize(w,h,1);
    if (gl.drawingBufferWidth!==w||gl.drawingBufferHeight!==h) throw Error('当前设备无法生成 4K 照片。');
    renderer.render(scene,camera);
    ctx.drawImage(renderer.domElement,0,0);
  } finally {
    renderer.setDrawingBufferSize(oldSize.x,oldSize.y,oldRatio);
    renderer.render(scene,preview);
  }
  markPhoto(ctx,w,h,place);
  const thumb=document.createElement('canvas');
  thumb.width=w/4;thumb.height=h/4;
  thumb.getContext('2d').drawImage(image,0,0,thumb.width,thumb.height);
  return {
    preview:thumb.toDataURL('image/jpeg',.82),
    original:new Promise((resolve,reject)=>image.toBlob(blob=>{
      image.width=image.height=1;
      if (blob) resolve(blob);
      else reject(Error('照片编码失败，请再拍一次。'));
    },'image/jpeg',.96)),
  };
}

function photoStore(mode,operation) {
  return new Promise((resolve,reject)=>{
    const open=indexedDB.open(previewDbName('campus-echo-photos'),1);
    open.onupgradeneeded=()=>open.result.createObjectStore('originals');
    open.onerror=()=>reject(open.error);
    open.onsuccess=()=>{
      const db=open.result;
      const transaction=db.transaction('originals',mode);
      const request=operation(transaction.objectStore('originals'));
      transaction.oncomplete=()=>{db.close();resolve(request?.result);};
      transaction.onabort=()=>{db.close();reject(transaction.error);};
    };
  });
}
export const writePhoto=(id,blob)=>photoStore('readwrite',store=>store.put(blob,id));
export const readPhoto=id=>photoStore('readonly',store=>store.get(id));
export const removePhoto=id=>photoStore('readwrite',store=>store.delete(id));

export function downloadPhoto(blob,filename) {
  const url=URL.createObjectURL(blob);
  const link=document.createElement('a');
  link.href=url;link.download=filename;
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
