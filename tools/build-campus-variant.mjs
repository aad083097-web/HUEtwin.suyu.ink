// 把交付的原始 glb 压成游戏用的 campus-<hash>.glb + .glb.gz，并写出对应的流式清单。
// 压缩形式与现有校园模型完全一致：glTF-Transform 4.4.2 / Draco 几何 / WebP 贴图 / gzip。
//
//   node tools/build-campus-variant.mjs <输入.glb> <变体id> <显示名> [--out models/campus-blocks]
//
// 产出：campus-<rev>.glb、campus-<rev>.glb.gz、manifest-campus-stream-<id>.json
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join, basename } from 'node:path';

const CLI = '/Users/suyu/.npm-global/lib/node_modules/@gltf-transform/cli/node_modules';
const { NodeIO } = await import(`${CLI}/@gltf-transform/core/dist/index.js`);
const { ALL_EXTENSIONS } = await import(`${CLI}/@gltf-transform/extensions/dist/index.js`);
const { dedup, prune, draco, textureCompress } = await import(`${CLI}/@gltf-transform/functions/dist/index.js`);
const draco3d = (await import(`${CLI}/draco3dgltf/draco3dgltf.js`)).default;
const sharp = (await import(`${CLI}/sharp/lib/index.js`)).default;

const args = process.argv.slice(2);
const positional = args.filter(arg => !arg.startsWith('--'));
const outFlag = args.indexOf('--out');
const outDir = outFlag >= 0 ? args[outFlag + 1] : 'models/campus-blocks';
const [input, id, label] = positional;
if (!input || !id) {
  console.error('用法：node tools/build-campus-variant.mjs <输入.glb> <变体id> <显示名> [--out 目录]');
  process.exit(2);
}

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.encoder': await draco3d.createEncoderModule(),
  'draco3d.decoder': await draco3d.createDecoderModule(),
});

const t0 = Date.now();
const stamp = () => `${((Date.now() - t0) / 1000).toFixed(1)}s`;
const maxFlag = args.indexOf('--max-mb');
const maxMb = maxFlag >= 0 ? Number(args[maxFlag + 1]) : 0;
console.log(`[${id}] 读取 ${basename(input)} …`);
const doc = await io.read(input);
const prims = doc.getRoot().listMeshes().reduce((n, mesh) => n + mesh.listPrimitives().length, 0);
console.log(`[${id}] ${stamp()} ${doc.getRoot().listMeshes().length} mesh / ${prims} primitive / ${doc.getRoot().listMaterials().length} material`);

// keepAttributes：prune 默认会把「用不到的」顶点属性删掉，其中包含 TEXCOORD_1；
// 而 CG/MG 有十几个材质是拿 uv1 采样铺装的（texCoord: 1），删了就会按 uv0 平铺 ——
// 表现是地面/铺装整片发黑或拉伸。这里必须保留。
async function compressWith(size, quality) {
  // 每档从源文件重读：glTF-Transform 4 的 doc.clone() 已停用，重读比深拷贝更稳
  const doc = await io.read(input);
  await doc.transform(dedup(), prune({ keepAttributes: true }));
  await doc.transform(textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [size, size], quality }));
  await doc.transform(draco({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 }));
  return Buffer.from(await io.writeBinary(doc));
}

// 有 --max-mb 时按「线上真正传输的 .glb.gz」判定（十进制 MB），不够就逐档降贴图。
// 实测这套复修模型 99% 的体积是几何（Draco 后 ~10MB），贴图只占几百 KB，
// 所以降贴图基本只影响画质、换不来体积；真压不下去就得动几何，脚本不擅自做。
const LADDER = [[1024, 80], [896, 78], [768, 75], [640, 72], [512, 68]];
let glb, usedSize = 1024, usedQuality = 80, gzMb = 0;
if (maxMb > 0) {
  for (const [size, quality] of LADDER) {
    glb = await compressWith(size, quality);
    usedSize = size; usedQuality = quality;
    gzMb = gzipSync(glb, { level: 9 }).length / 1e6;
    console.log(`[${id}] ${stamp()} 贴图 ${size}/${quality} → glb ${(glb.length/1048576).toFixed(2)}MB / gzip ${gzMb.toFixed(2)}MB${gzMb <= maxMb ? ' ✔' : ''}`);
    if (gzMb <= maxMb) break;
  }
} else {
  glb = await compressWith(usedSize, usedQuality);
  gzMb = gzipSync(glb, { level: 9 }).length / 1e6;
}
console.log(`[${id}] ${stamp()} 压缩完成（贴图 ${usedSize}px / q${usedQuality}）`);

const revision = createHash('sha256').update(glb).digest('hex').slice(0, 16);
const gz = gzipSync(glb, { level: 9 });
const gzRevision = createHash('sha256').update(gz).digest('hex').slice(0, 16);

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, `campus-${revision}.glb`), glb);
writeFileSync(join(outDir, `campus-${gzRevision}.glb.gz`), gz);

// 资源自检：包围盒必须与现有模型一致（同一个世界坐标系，不能有位移/缩放偏差）
const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8'));
const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
let triangles = 0;
for (const mesh of json.meshes || []) for (const prim of mesh.primitives || []) {
  const accessor = json.accessors[prim.attributes.POSITION];
  if (accessor?.min) for (let i = 0; i < 3; i++) {
    lo[i] = Math.min(lo[i], accessor.min[i]);
    hi[i] = Math.max(hi[i], accessor.max[i]);
  }
  const count = json.accessors[prim.indices ?? prim.attributes.POSITION].count;
  triangles += (prim.mode === undefined || prim.mode === 4) ? Math.floor(count / 3) : 0;
}

const manifest = {
  version: 2,
  style: 'authored-materials',
  label: label || id,
  model: {
    file: `campus-${revision}.glb`,
    name: label || id,
    bytes: glb.length,
    revision,
    gzip: { file: `campus-${gzRevision}.glb.gz`, bytes: gz.length, revision: gzRevision },
  },
  terrain: [],
  buildingZones: [],
  deferred: [],
};
writeFileSync(join(outDir, `manifest-campus-stream-${id}.json`), JSON.stringify(manifest) + '\n');

console.log(`[${id}] ${stamp()} campus-${revision}.glb ${(glb.length / 1048576).toFixed(2)}MB → gzip ${(gz.length / 1048576).toFixed(2)}MB`);
console.log(`[${id}] 三角形 ${triangles.toLocaleString()}  包围盒 min [${lo.map(v => v.toFixed(1))}] max [${hi.map(v => v.toFixed(1))}]`);
console.log(`[${id}] 清单 manifest-campus-stream-${id}.json`);
