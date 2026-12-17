import { Vector2 } from 'three';

const PAPER = '#fff3dc';
const FONT = '"PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif';

// 拍立得相框：白边 + 底部留白，照片缩进内框。
// 参考实拍：左右/上边距约短边的 4.5%，底部留白约为 15%（经典宝丽来比例），
// 底边里写字，所以直接把照片画进内框，不再做满幅出血。
function polaroidLayout(w,h) {
  const short=Math.min(w,h);
  const side=Math.round(short*.045), top=side, bottom=Math.round(short*.155);
  return {side,top,bottom,innerX:side,innerY:top,innerW:w-side*2,innerH:h-top-bottom};
}

function markPolaroid(ctx,w,h,place) {
  const short=Math.min(w,h);
  const box=polaroidLayout(w,h);

  // 相纸：暖白（纯白在手机上会显得发灰）
  ctx.fillStyle='#f7f5f1';
  ctx.fillRect(0,0,w,h);
  // 圆角：JPEG 存不了透明角，所以用一圈极浅的圆角压边线把相纸的圆角「画」出来
  const rOuter=Math.round(short*.016);
  ctx.beginPath();
  ctx.roundRect(2,2,w-4,h-4,rOuter);
  ctx.strokeStyle='rgba(198,190,175,.55)';
  ctx.lineWidth=Math.max(2,Math.round(short*.0016));
  ctx.stroke();
  // 极轻的纸面颗粒，避免大片白看起来像没加载
  ctx.globalAlpha=.035;
  ctx.fillStyle='#8a8377';
  for(let i=0;i<2600;i++) {
    const x=Math.random()*w, y=Math.random()*h, r=Math.random()*2+1;
    ctx.fillRect(x,y,r,r);
  }
  ctx.globalAlpha=1;
}

function paintPolaroidText(ctx,w,h,place) {
  const short=Math.min(w,h);
  const box=polaroidLayout(w,h);
  const ink='#3b3f47', inkSoft='#7a7d84';
  const baseY=box.innerY+box.innerH+box.bottom*.46;
  const inset=box.innerX+Math.round(short*.012);
  ctx.textBaseline='middle';

  ctx.fillStyle=ink;
  ctx.font=`650 ${Math.round(short*.022)}px ${FONT}`;
  ctx.textAlign='left';
  ctx.fillText('校园回声',inset,baseY);

  // 小爱心，替代原来的手绘标记
  const heartSize=Math.round(short*.010);
  const hx=inset+ctx.measureText('校园回声').width+heartSize*2.2;
  ctx.save();
  ctx.translate(hx,baseY-heartSize*.2);
  ctx.fillStyle='#d98b93';
  ctx.beginPath();
  ctx.moveTo(0,heartSize*.75);
  ctx.bezierCurveTo(-heartSize*1.3,-heartSize*.15,-heartSize*.65,-heartSize*.95,0,-heartSize*.35);
  ctx.bezierCurveTo(heartSize*.65,-heartSize*.95,heartSize*1.3,-heartSize*.15,0,heartSize*.75);
  ctx.fill();
  ctx.restore();

  // 地点靠右，超长就省略
  ctx.font=`500 ${Math.round(short*.017)}px ${FONT}`;
  ctx.fillStyle=inkSoft;
  ctx.textAlign='right';
  const maxW=w-inset*2-ctx.measureText('校园回声').width-heartSize*6;
  let label=place||'';
  const ell=()=>ctx.measureText(label+'…').width;
  while(label&&ctx.measureText(label).width>maxW&&ell()<=maxW) label=label.slice(0,-1);
  if(label&&ctx.measureText(label).width>maxW) label+='…';
  if(label) ctx.fillText(label,w-inset,baseY);
}

export async function renderPhoto(renderer,scene,camera,preview,landscape,place,options={}) {
  const w=landscape?3840:2160,h=landscape?2160:3840;
  const image=document.createElement('canvas');
  image.width=w;image.height=h;
  const ctx=image.getContext('2d');
  const oldSize=renderer.getSize(new Vector2()),oldRatio=renderer.getPixelRatio();
  const gl=renderer.getContext();
  const slow=Math.max(0,Number(options.slow)||0);
  // 胶片色调/曝光：合成照片时用同一串 CSS 滤镜烧进最终画面
  const filter=typeof options.filter==='string'?options.filter.trim():'';
  // 先铺相纸，再把画面画进内框（不出血），这样相框和照片是同一张图
  const paint=(source,sw,sh)=>{
    const box=polaroidLayout(w,h);
    markPolaroid(ctx,w,h);
    // 照片四角也做圆角，和相纸的圆角呼应
    const rInner=Math.round(Math.min(w,h)*.012);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(box.innerX,box.innerY,box.innerW,box.innerH,rInner);
    ctx.clip();
    if (filter) ctx.filter=filter;
    ctx.drawImage(source,0,0,sw,sh,box.innerX,box.innerY,box.innerW,box.innerH);
    ctx.restore();
    // 照片内沿一道极细的压痕，像冲印出来的边
    ctx.strokeStyle='rgba(120,110,96,.20)';
    ctx.lineWidth=Math.max(2,Math.round(Math.min(w,h)*.0012));
    ctx.beginPath();
    ctx.roundRect(box.innerX,box.innerY,box.innerW,box.innerH,rInner);
    ctx.stroke();
    paintPolaroidText(ctx,w,h,place);
  };
  try {
    // Render a new 4K frame at the chosen aspect. CSS keeps the live viewfinder size.
    renderer.setDrawingBufferSize(w,h,1);
    if (gl.drawingBufferWidth!==w||gl.drawingBufferHeight!==h) throw Error('当前设备无法生成 4K 照片。');
    if (slow>0) {
      // 慢门：多帧叠加取平均，移动的灯光、人影和水面会拖出柔和拖影
      const acc=document.createElement('canvas');
      acc.width=w;acc.height=h;
      const actx=acc.getContext('2d');
      const samples=Math.max(3,Math.min(12,Math.round(slow*2.5)));
      const gap=slow*1000/samples;
      for (let i=0;i<samples;i++) {
        if (i>0) await new Promise(resolve=>setTimeout(resolve,Math.max(120,gap)));
        if (options.shouldCancel?.()) return null;
        renderer.render(scene,camera);
        actx.globalAlpha=1/(i+1);
        actx.drawImage(renderer.domElement,0,0,w,h);
      }
      actx.globalAlpha=1;
      paint(acc,w,h);
    } else {
      renderer.render(scene,camera);
      paint(renderer.domElement,gl.drawingBufferWidth,gl.drawingBufferHeight);
    }
  } finally {
    renderer.setDrawingBufferSize(oldSize.x,oldSize.y,oldRatio);
    renderer.render(scene,preview);
  }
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

export async function renderStoryPhoto(renderer,scene,camera,preview) {
  const image=document.createElement('canvas');
  const landscape=camera.aspect>=1;
  image.width=landscape?640:360;
  image.height=landscape?360:640;
  const size=renderer.getSize(new Vector2()),ratio=renderer.getPixelRatio();
  try {
    renderer.setDrawingBufferSize(image.width,image.height,1);
    renderer.render(scene,camera);
    image.getContext('2d').drawImage(renderer.domElement,0,0);
  } finally {
    renderer.setDrawingBufferSize(size.x,size.y,ratio);
    renderer.render(scene,preview);
  }
  return new Promise((resolve,reject)=>image.toBlob(blob=>{
    if(blob) resolve(blob);
    else reject(Error('照片编码失败，请再试一次。'));
  },'image/jpeg',.85));
}

function photoStore(mode,operation) {
  return new Promise((resolve,reject)=>{
    const open=indexedDB.open('campus-echo-photos',1);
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
