import * as T from 'three';

// The same uniform is used by the sky, lake, buildings and both vegetation systems.
// Changing its value keeps the compiled programs valid, including streamed meshes.
export const artMode = { value: 0 };
export const styleIndex = mode => mode === 'cinematic' ? 1 : mode === 'anime' ? 2 : mode === 'rainnight' ? 3 : 0;

export function styleResolution(mode, mobile, fallback) {
  if (!mobile || !styleIndex(mode)) return fallback;
  const aspect = Math.max(innerWidth, innerHeight) / Math.min(innerWidth, innerHeight);
  return Math.floor(Math.min(720, 1360 / aspect));
}

// A twig and leaf atlas for each crown shape. Kept in linear lighting with a
// transparent cutout, shared by every distance band and generated only on demand.
const leafMaps = new Map();
export function crownMap(style, broad, original) {
  if (!style) return original;
  const key = style + '/' + broad;
  if (leafMaps.has(key)) return leafMaps.get(key);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d');
  let seed = broad ? 149 : 511;
  const rand = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
  const painted = style === 2;
  ctx.translate(256, 256);
  for (let j = 0; j < 29; j++) {
    const angle = j * 2.39996;
    const distance = 68 + 149 * Math.sqrt(rand());
    ctx.save();
    ctx.rotate(angle);
    ctx.strokeStyle = '#8d795c';
    ctx.lineWidth = painted ? 3.4 : 2.3;
    ctx.beginPath();
    ctx.moveTo(0,0);
    ctx.quadraticCurveTo(distance*.6, -20, distance, 0);
    ctx.stroke();
    const hue = 150 + Math.floor(rand()*58);
    for (let i = 0; i < 9; i++) {
      const t = .19 + .1 * i;
      const sign = i%2 ? 1 : -1;
      const length = (painted ? 56 : 42) * (.72 + rand()*.68);
      const width = length * (broad ? .48 : .30) * (painted ? 1.26 : 1);
      const v = Math.min(253, hue + Math.round(37*t + 22*rand()));
      ctx.save();
      ctx.translate(distance*t, -38*t*(1-t));
      ctx.rotate(sign * (.48 + rand()*.85));
      ctx.beginPath();
      ctx.moveTo(-2,0);
      if (broad) {
        for (const [x,y] of [[.18,-.49],[.33,-.39],[.41,-.86],[.62,-.41],[1,0],[.64,.34],[.37,.8],[.33,.41],[.15,.54]])
          ctx.lineTo(x*length,y*width);
      } else {
        ctx.quadraticCurveTo(length*.35,-width,length,0);
        ctx.quadraticCurveTo(length*.38,width,0,0);
      }
      ctx.closePath();
      if (painted) {
        ctx.fillStyle = v>210 ? '#fffed6' : v>180 ? '#beded2' : '#8cadbe';
      } else {
        const fill = ctx.createLinearGradient(0,-width*.7,0,width*.7);
        fill.addColorStop(0,'rgb('+v+','+v+','+(v-14)+')');
        fill.addColorStop(.54,'rgb('+(v-13)+','+v+','+(v-32)+')');
        fill.addColorStop(1,'rgb('+(v-36)+','+(v-30)+','+(v-16)+')');
        ctx.fillStyle = fill;
      }
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,210,.48)';
      ctx.lineWidth = painted ? 1.6 : 1.1;
      ctx.beginPath(); ctx.moveTo(0,0); ctx.lineTo(length*.88,0); ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 2;
  leafMaps.set(key, map);
  return map;
}

// Each triangle cluster is instanced on the existing lawn grid and receives its
// existing collision-free placement, wind and season colour. No added draw call.
export function bladeTuft(painted, mobile) {
  const positions = [], colors = [], indices = [];
  const count = painted ? 9 : mobile ? 11 : 16;
  for (let i = 0; i < count; i++) {
    const angle = 2.4*i + .26*Math.sin(i*71), dx = Math.cos(angle), dz = Math.sin(angle);
    const radius = .245*Math.sqrt((i+.25)/count);
    const height = (.16 + .15*(.5 + .5*Math.cos(i*17))) * (mobile ? .8 : 1);
    const width = painted ? .032 : .014;
    const start = positions.length/3;
    const levels = painted ? [0,1] : [0,.57,1];
    for (const t of levels) {
      const length = radius + (.04+.065*Math.abs(Math.sin(i*23)) + radius*.37)*t*t;
      const half = width*(1-t*.65);
      for (const side of t===1 ? [0] : [-1,1]) {
        positions.push(dx*length-dz*side*half,height*t,dz*length+dx*side*half);
        colors.push(.24+t*(.85+.23*Math.cos(i*15)),.42+t*.68,.31+t*.4);
      }
    }
    if (painted) indices.push(start,start+1,start+2);
    else for (const k of [0,1,2,2,1,3,2,3,4]) indices.push(start+k);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(positions,3));
  g.setAttribute('color', new T.Float32BufferAttribute(colors,3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}
