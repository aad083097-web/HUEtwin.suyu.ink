// GLB 压缩：不依赖任何第三方库，纯浏览器里跑（主线程或 Worker 都能用）
// 干三件事：
//   1. 贴图重编码成 WebP 并按需缩小（Blender 导出的 PNG 往往占了大头）
//   2. 去掉 TANGENT 顶点属性（three 的法线贴图走导数算法，本来就不需要它）
//   3. 重新打包二进制块，相同的 bufferView 只留一份
// 不碰网格拓扑和 Draco，压完还是标准的自包含 GLB，游戏端原来的 GLTFLoader 就能读。

const GLB_MAGIC = 0x46546c67;
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;

const decoder = new TextDecoder();
const encoder = new TextEncoder();

export function parseGlb(buffer) {
  const view = new DataView(buffer);
  if (buffer.byteLength < 20) throw new Error('文件太短，不是 GLB');
  if (view.getUint32(0, true) !== GLB_MAGIC) throw new Error('不是 GLB 文件');
  if (view.getUint32(4, true) !== 2) throw new Error('只支持 glTF 2.0');
  const total = Math.min(view.getUint32(8, true), buffer.byteLength);
  let offset = 12;
  let json = null;
  let bin = null;
  while (offset + 8 <= total) {
    const length = view.getUint32(offset, true);
    const type = view.getUint32(offset + 4, true);
    const start = offset + 8;
    if (start + length > buffer.byteLength + 3) break;
    if (type === CHUNK_JSON) json = JSON.parse(decoder.decode(new Uint8Array(buffer, start, length)));
    else if (type === CHUNK_BIN) bin = new Uint8Array(buffer, start, Math.min(length, buffer.byteLength - start));
    offset = start + length;
  }
  if (!json) throw new Error('GLB 里没有 JSON 块');
  return { json, bin: bin ?? new Uint8Array(0) };
}

export function inspectGlb(buffer) {
  return parseGlb(buffer).json;
}

export function buildGlb(json, bin) {
  let jsonBytes = encoder.encode(JSON.stringify(json));
  const jsonPad = (4 - (jsonBytes.length % 4)) % 4;
  const binPad = bin ? (4 - (bin.length % 4)) % 4 : 0;
  const binLength = bin ? bin.length + binPad : 0;
  const total = 12 + 8 + jsonBytes.length + jsonPad + (bin ? 8 + binLength : 0);
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, GLB_MAGIC, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonBytes.length + jsonPad, true);
  view.setUint32(16, CHUNK_JSON, true);
  out.set(jsonBytes, 20);
  for (let i = 0; i < jsonPad; i++) out[20 + jsonBytes.length + i] = 0x20; // 空格补齐
  let cursor = 20 + jsonBytes.length + jsonPad;
  if (bin) {
    view.setUint32(cursor, binLength, true);
    view.setUint32(cursor + 4, CHUNK_BIN, true);
    out.set(bin, cursor + 8);
    cursor += 8 + bin.length;
    for (let i = 0; i < binPad; i++) out[cursor + i] = 0;
  }
  return out;
}

/** data: URI 解出来的字节；不是 data: 就返回 null */
function dataUriBytes(uri) {
  if (typeof uri !== 'string' || !uri.startsWith('data:')) return null;
  const comma = uri.indexOf(',');
  if (comma < 0) return null;
  const meta = uri.slice(5, comma);
  const body = uri.slice(comma + 1);
  try {
    if (meta.endsWith(';base64')) {
      const binary = atob(body);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return bytes;
    }
    return encoder.encode(decodeURIComponent(body));
  } catch {
    return null;
  }
}

function fnv(bytes) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function sameBytes(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** 找出一份 GLB 里实际被用到的东西，删掉没人引用的 bufferView 才能省体积 */
function collectReferences(json) {
  const accessors = new Set();
  const addAccessor = index => {
    if (typeof index !== 'number' || !json.accessors?.[index]) return;
    accessors.add(index);
    const accessor = json.accessors[index];
    if (accessor.sparse) {
      // 稀疏存储的数据在别的 view 里，这里只记 accessor，view 那边单独处理
    }
  };
  for (const mesh of json.meshes ?? []) {
    for (const primitive of mesh.primitives ?? []) {
      for (const index of Object.values(primitive.attributes ?? {})) addAccessor(index);
      if (primitive.indices !== undefined) addAccessor(primitive.indices);
      for (const target of primitive.targets ?? []) for (const index of Object.values(target)) addAccessor(index);
    }
  }
  for (const skin of json.skins ?? []) addAccessor(skin.inverseBindMatrices);
  for (const animation of json.animations ?? []) {
    for (const sampler of animation.samplers ?? []) {
      addAccessor(sampler.input);
      addAccessor(sampler.output);
    }
  }
  return accessors;
}

function resolveBin(json, bin) {
  const buffer = json.buffers?.[0];
  if (!buffer) return bin;
  if (buffer.uri === undefined) return bin;
  const fromUri = dataUriBytes(buffer.uri);
  if (fromUri) return fromUri;
  throw new Error('这个 GLB 的数据放在外部 .bin 文件里，先导出成内嵌的再上传');
}

/** 哪些贴图当法线贴图用：这些不降分辨率，质量也高一点 */
function normalMapSources(json) {
  const sources = new Set();
  for (const material of json.materials ?? []) {
    const index = material.normalTexture?.index;
    if (index === undefined) continue;
    const source = json.textures?.[index]?.source;
    if (source !== undefined) sources.add(source);
  }
  return sources;
}

const DEFAULT_MATERIAL = {
  name: '__default',
  pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.85 },
};

/**
 * Blender 导出的 GLB 经常一个材质都不带，只靠顶点色。
 * glTF 的默认材质是 metallic=1、roughness=1，引擎里没有环境贴图时几乎全黑 —— 就是「模型发暗」的元凶。
 * 这里给没材质的图元补一个不反光的默认材质，顺手把全金属的降下来。
 */
export function normalizeMaterials(json) {
  const materials = json.materials ?? [];
  let deMetal = 0;
  for (const material of materials) {
    const pbr = material.pbrMetallicRoughness ?? (material.pbrMetallicRoughness = {});
    if (pbr.metallicFactor === undefined || pbr.metallicFactor > 0.5) { pbr.metallicFactor = 0; deMetal += 1; }
    if (pbr.roughnessFactor === undefined) pbr.roughnessFactor = 0.85;
  }
  const bare = [];
  for (const mesh of json.meshes ?? []) {
    for (const primitive of mesh.primitives ?? []) if (primitive.material === undefined) bare.push(primitive);
  }
  let added = 0;
  if (bare.length) {
    let index = materials.findIndex(material => material.name === DEFAULT_MATERIAL.name);
    if (index < 0) { materials.push(structuredClone(DEFAULT_MATERIAL)); index = materials.length - 1; }
    for (const primitive of bare) primitive.material = index;
    added = bare.length;
  }
  if (materials.length) json.materials = materials;
  return { added, deMetal };
}

async function reencodeImage(bytes, mimeType, { maxSize, quality }) {
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas !== 'function') return null;
  let bitmap;
  try {
    bitmap = await createImageBitmap(new Blob([bytes], { type: mimeType }));
  } catch {
    return null; // 浏览器认不出的格式（比如 KTX2），原样留着
  }
  const longest = Math.max(bitmap.width, bitmap.height);
  const scale = longest > maxSize ? maxSize / longest : 1;
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();
  let blob;
  try {
    blob = await canvas.convertToBlob({ type: 'image/webp', quality });
  } catch {
    return null;
  }
  if (blob.type !== 'image/webp') return null; // 浏览器不支持 WebP 编码，别硬替
  const data = new Uint8Array(await blob.arrayBuffer());
  if (data.length >= bytes.length && scale === 1) return null; // 没变小就没必要换
  return { data, mime: 'image/webp', width, height };
}

export async function compressGlb(buffer, options = {}) {
  const {
    maxTexture = 1024,
    quality = 0.82,
    dropTangent = true,
    keepTextures = false,
    fixMaterials = true,
  } = options;

  const { json, bin: rawBin } = parseGlb(buffer);
  const source = resolveBin(json, rawBin);
  const report = {
    before: buffer.byteLength,
    after: buffer.byteLength,
    images: { count: 0, before: 0, after: 0, converted: 0 },
    tangentsRemoved: 0,
    materialsAdded: 0,
    droppedViews: 0,
    dedupedBytes: 0,
  };

  // 0. 补齐材质，免得进游戏发黑
  if (fixMaterials) {
    const fixed = normalizeMaterials(json);
    report.materialsAdded = fixed.added;
  }

  // 1. 去掉 TANGENT
  if (dropTangent) {
    for (const mesh of json.meshes ?? []) {
      for (const primitive of mesh.primitives ?? []) {
        if (primitive.attributes?.TANGENT !== undefined) {
          delete primitive.attributes.TANGENT;
          report.tangentsRemoved += 1;
        }
      }
    }
  }

  const oldViews = json.bufferViews ?? [];
  const readView = index => {
    const view = oldViews[index];
    if (!view) return new Uint8Array(0);
    const start = view.byteOffset ?? 0;
    return source.subarray(start, start + view.byteLength);
  };

  const newViews = [];
  const lookup = new Map(); // 内容指纹 -> 新 view 下标
  const pushView = (bytes, extras = {}) => {
    const key = `${bytes.length}:${fnv(bytes)}`;
    const seen = lookup.get(key);
    if (seen !== undefined) {
      if (sameBytes(newViews[seen].bytes, bytes)) {
        report.dedupedBytes += bytes.length;
        return seen;
      }
    }
    const index = newViews.length;
    newViews.push({ bytes, extras });
    if (seen === undefined) lookup.set(key, index);
    return index;
  };

  // 2. 贴图重编码
  const normalSources = normalMapSources(json);
  const images = json.images ?? [];
  for (let index = 0; index < images.length; index++) {
    const image = images[index];
    let bytes = null;
    if (image.bufferView !== undefined) bytes = readView(image.bufferView);
    else if (image.uri !== undefined) bytes = dataUriBytes(image.uri);
    if (!bytes || !bytes.length) continue;
    report.images.count += 1;
    report.images.before += bytes.length;

    const mime = image.mimeType ?? guessMime(bytes);
    let result = null;
    if (!keepTextures) {
      const isNormal = normalSources.has(index);
      result = await reencodeImage(bytes, mime, {
        maxSize: isNormal ? Math.max(maxTexture, 1024) : maxTexture,
        quality: isNormal ? Math.min(0.95, quality + 0.1) : quality,
      });
    }
    if (result) {
      const viewIndex = pushView(result.data, { name: 'image' });
      image.bufferView = viewIndex;
      image.mimeType = result.mime;
      report.images.after += result.data.length;
      report.images.converted += 1;
    } else {
      const viewIndex = pushView(bytes, { name: 'image' });
      image.bufferView = viewIndex;
      image.mimeType = mime;
      report.images.after += bytes.length;
    }
    delete image.uri;
  }

  // 3. 剩下的几何数据按引用来搬
  const accessors = collectReferences(json);
  const remap = new Map(); // 旧 view 下标 -> 新 view 下标
  const needOldView = index => {
    if (index === undefined || index === null) return null;
    if (remap.has(index)) return remap.get(index);
    const view = oldViews[index];
    if (!view) return null;
    const bytes = readView(index);
    const target = pushView(bytes, { byteStride: view.byteStride, target: view.target });
    remap.set(index, target);
    return target;
  };

  for (const index of accessors) {
    const accessor = json.accessors[index];
    if (!accessor) continue;
    if (accessor.bufferView !== undefined) {
      const target = needOldView(accessor.bufferView);
      if (target === null) delete accessor.bufferView;
      else accessor.bufferView = target;
    }
    if (accessor.sparse) {
      const sparse = accessor.sparse;
      if (sparse.indices?.bufferView !== undefined) {
        const target = needOldView(sparse.indices.bufferView);
        if (target === null) delete sparse.indices.bufferView;
        else sparse.indices.bufferView = target;
      }
      if (sparse.values?.bufferView !== undefined) {
        const target = needOldView(sparse.values.bufferView);
        if (target === null) delete sparse.values.bufferView;
        else sparse.values.bufferView = target;
      }
    }
  }

  report.droppedViews = Math.max(0, oldViews.length - remap.size - report.images.count);

  // 4. 拼新二进制块
  let size = 0;
  const offsets = newViews.map(item => {
    const offset = size;
    size += item.bytes.length;
    size += (4 - (size % 4)) % 4;
    return offset;
  });
  const bin = new Uint8Array(size);
  const bufferViews = newViews.map((item, index) => {
    bin.set(item.bytes, offsets[index]);
    const view = { buffer: 0, byteOffset: offsets[index], byteLength: item.bytes.length };
    if (item.extras.byteStride) view.byteStride = item.extras.byteStride;
    if (item.extras.target) view.target = item.extras.target;
    return view;
  });

  json.bufferViews = bufferViews;
  json.buffers = [{ byteLength: bin.length }];
  if (report.images.converted) {
    json.extensionsUsed = [...new Set([...(json.extensionsUsed ?? []), 'EXT_texture_webp'])];
  }
  if (!json.bufferViews.length) delete json.bufferViews;

  const out = buildGlb(json, bin);
  report.after = out.byteLength;
  report.ratio = report.before ? out.byteLength / report.before : 1;
  return { data: out, report };
}

function guessMime(bytes) {
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50) return 'image/png';
  if (bytes.length >= 12 && String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) === 'RIFF') return 'image/webp';
  return 'application/octet-stream';
}

/** 从 GLB 的 JSON 里读网格统计，卡片上不加载三维也能显示 */
export function summarize(json) {
  let triangles = 0;
  let vertices = 0;
  for (const mesh of json.meshes ?? []) {
    for (const primitive of mesh.primitives ?? []) {
      const position = json.accessors?.[primitive.attributes?.POSITION];
      if (position) vertices += position.count ?? 0;
      const indices = json.accessors?.[primitive.indices];
      triangles += Math.round((indices?.count ?? position?.count ?? 0) / 3);
    }
  }
  return {
    meshes: (json.meshes ?? []).length,
    materials: (json.materials ?? []).length,
    images: (json.images ?? []).length,
    animations: (json.animations ?? []).length,
    triangles,
    vertices,
  };
}
