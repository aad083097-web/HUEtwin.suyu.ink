// 照片统一压缩：最长边 1920、短边 1080（1080P），体积硬压到 100 KB 以内。
// 校园相册、图鉴快照、现实对照、故事点上传都走这里，别让大图进 localStorage / 上传接口。

export const PHOTO_LONG_EDGE = 1920;
export const PHOTO_SHORT_EDGE = 1080;
export const PHOTO_MAX_BYTES = 100 * 1024;
// 档位少一点：手机上一张 1080P 编码一次约 0.3–0.8 秒，不能来回试十几遍。
const QUALITY_STEPS = [0.6, 0.45, 0.33, 0.25];

// 1080P：长边不超过 1920、短边不超过 1080，小图不放大。
export function fitPhotoSize(width, height, { longEdge = PHOTO_LONG_EDGE, shortEdge = PHOTO_SHORT_EDGE } = {}) {
  if (!(width > 0) || !(height > 0)) return { width: 1, height: 1, scale: 1 };
  const long = Math.max(width, height);
  const short = Math.min(width, height);
  const scale = Math.min(1, longEdge / long, shortEdge / short);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    scale,
  };
}

const isBlob = value => typeof Blob !== 'undefined' && value instanceof Blob;

async function toBlob(source) {
  if (isBlob(source)) return source;
  if (typeof source === 'string') {
    const response = await fetch(source);
    if (!response.ok) throw Error('这张照片读不出来');
    return response.blob();
  }
  throw Error('这张照片读不出来');
}

async function decode(source) {
  const blob = await toBlob(source);
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      return { image: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close?.() };
    } catch { /* 微信老内核走下面那条路 */ }
  }
  const url = URL.createObjectURL(blob);
  try {
    const image = await new Promise((resolve, reject) => {
      const node = new Image();
      node.onload = () => resolve(node);
      node.onerror = () => reject(Error('这张照片读不出来'));
      node.src = url;
    });
    return { image, width: image.naturalWidth || image.width, height: image.naturalHeight || image.height, close: () => URL.revokeObjectURL(url) };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

function encode(canvas, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => (blob ? resolve(blob) : reject(Error('照片压缩失败'))), 'image/jpeg', quality);
  });
}

// 先按 1080P 缩放，再逐档降质量；还超标就继续缩边，直到 100 KB 以内。
export async function compressPhoto(source, {
  maxBytes = PHOTO_MAX_BYTES,
  longEdge = PHOTO_LONG_EDGE,
  shortEdge = PHOTO_SHORT_EDGE,
  minWidth = 640,
} = {}) {
  const decoded = await decode(source);
  try {
    let { width, height } = fitPhotoSize(decoded.width, decoded.height, { longEdge, shortEdge });
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    let best = null;
    for (let round = 0; round < 4; round++) {
      canvas.width = width;
      canvas.height = height;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(decoded.image, 0, 0, width, height);
      for (const quality of QUALITY_STEPS) {
        const blob = await encode(canvas, quality);
        if (!best || blob.size < best.size) best = blob;
        if (blob.size <= maxBytes) {
          canvas.width = canvas.height = 1;
          return blob;
        }
      }
      if (width <= minWidth) break;
      width = Math.max(minWidth, Math.round(width * 0.8));
      height = Math.max(1, Math.round(height * 0.8));
    }
    canvas.width = canvas.height = 1;
    if (!best) throw Error('照片压缩失败');
    return best;
  } finally {
    decoded.close?.();
  }
}

export function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || Error('照片读取失败'));
    reader.readAsDataURL(blob);
  });
}

export async function compressToDataUrl(source, options = {}) {
  const blob = await compressPhoto(source, options);
  return blobToDataUrl(blob);
}

export const photoSizeLabel = bytes => `${Math.max(1, Math.round((bytes || 0) / 1024))} KB`;
