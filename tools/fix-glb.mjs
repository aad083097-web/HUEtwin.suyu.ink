// 修 Blender 导出的 GLB 常见的两个坑：
//   1. 导出时没勾「+Y Up」，模型是 Z 轴朝上 → 进 three 就躺在地上
//   2. 没材质（只靠顶点色），glTF 默认材质 metallic=1、roughness=1，
//      引擎里没有环境贴图时几乎全黑 → 看着「偏暗」
// 用法：
//   node tools/fix-glb.mjs <文件或目录> [--out 输出目录] [--no-up] [--no-material]
// 默认原地改，原文件备份成 <名字>.orig.glb
import { readFileSync, writeFileSync, copyFileSync, readdirSync, statSync, mkdirSync, existsSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { parseGlb, buildGlb } from '../js/glb-compress.js';

const argv = process.argv.slice(2);
const flags = new Set(argv.filter(a => a.startsWith('--')));
const outIndex = argv.indexOf('--out');
const outDir = outIndex >= 0 ? argv[outIndex + 1] : null;
const skipIndex = outIndex >= 0 ? outIndex + 1 : -1;
const targets = argv.filter((a, i) => !a.startsWith('--') && i !== skipIndex);

const doUp = !flags.has('--no-up');
const doMaterial = !flags.has('--no-material');

// -90° 绕 X：Z 轴朝上 → Y 轴朝上
const ROTATE_UP = [-Math.SQRT1_2, 0, 0, Math.SQRT1_2];

function hasTransform(node) {
  return Boolean(node.rotation || node.matrix || node.translation || node.scale);
}

function fixUp(json) {
  const roots = json.scenes?.[json.scene ?? 0]?.nodes ?? [];
  if (!roots.length) return '没有场景根节点';
  if (json.nodes.some(hasTransform)) return '已经带节点变换，跳过（可能本来就对）';
  for (const index of roots) json.nodes[index].rotation = [...ROTATE_UP];
  return `根节点加了 -90°X 旋转（${roots.length} 个）`;
}

const DEFAULT_MATERIAL = {
  name: '__default',
  pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 0.85 },
};

function fixMaterial(json) {
  const materials = json.materials ?? [];
  let demetal = 0;
  for (const material of materials) {
    const pbr = material.pbrMetallicRoughness ?? (material.pbrMetallicRoughness = {});
    // 默认 metallic 就是 1，没写等于「全金属」，游戏里没环境贴图就是黑的
    if (pbr.metallicFactor === undefined || pbr.metallicFactor > 0.5) { pbr.metallicFactor = 0; demetal += 1; }
    if (pbr.roughnessFactor === undefined) pbr.roughnessFactor = 0.85;
  }
  const bare = [];
  for (const mesh of json.meshes ?? []) {
    for (const primitive of mesh.primitives ?? []) if (primitive.material === undefined) bare.push(primitive);
  }
  let added = 0;
  if (bare.length) {
    let index = materials.findIndex(m => m.name === DEFAULT_MATERIAL.name);
    if (index < 0) { materials.push(structuredClone(DEFAULT_MATERIAL)); index = materials.length - 1; }
    for (const primitive of bare) primitive.material = index;
    added = bare.length;
  }
  if (materials.length) json.materials = materials;
  return [demetal ? `${demetal} 个材质去掉金属感` : '', added ? `${added} 个图元补了默认材质` : ''].filter(Boolean).join('，') || '材质本来就正常';
}

function collect(path) {
  if (statSync(path).isDirectory()) {
    return readdirSync(path).filter(name => /\.glb$/i.test(name) && !/\.orig\.glb$/i.test(name)).sort().map(name => join(path, name));
  }
  return [path];
}

const files = targets.flatMap(collect);
if (!files.length) { console.error('没找到 .glb 文件'); process.exit(1); }
if (outDir) mkdirSync(outDir, { recursive: true });

for (const file of files) {
  const raw = readFileSync(file);
  const buffer = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
  let parsed;
  try { parsed = parseGlb(buffer); }
  catch (error) { console.log(`✗ ${basename(file)} — 读不了：${error.message}`); continue; }

  const notes = [];
  if (doUp) notes.push(fixUp(parsed.json));
  if (doMaterial) notes.push(fixMaterial(parsed.json));

  const out = buildGlb(parsed.json, parsed.bin);
  const name = basename(file);
  if (outDir) {
    writeFileSync(join(outDir, name), out);
  } else {
    const backup = join(dirname(file), `${name.replace(/\.glb$/i, '')}.orig.glb`);
    if (!existsSync(backup)) copyFileSync(file, backup);
    writeFileSync(file, out);
  }
  console.log(`✓ ${name.padEnd(28)} ${(raw.length / 1024).toFixed(0)}KB → ${(out.length / 1024).toFixed(0)}KB  ${notes.join('；')}`);
}
