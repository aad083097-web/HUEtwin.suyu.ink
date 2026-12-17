// 在独立的临时目录中完成南门双碑、教学楼立面修复和贴图压缩。
// --uncompressed 输出作为 build-campus-stream.mjs 的输入。输出目录会被清理。
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { join, basename } from 'node:path';

const CLI = '/Users/suyu/.npm-global/lib/node_modules/@gltf-transform/cli/node_modules';
const { NodeIO } = await import(`${CLI}/@gltf-transform/core/dist/index.js`);
const { ALL_EXTENSIONS } = await import(`${CLI}/@gltf-transform/extensions/dist/index.js`);
const { dedup, prune, draco, textureCompress } = await import(`${CLI}/@gltf-transform/functions/dist/index.js`);
const draco3d = (await import(`${CLI}/draco3dgltf/draco3dgltf.js`)).default;
const sharp = (await import(`${CLI}/sharp/lib/index.js`)).default;

const args = process.argv.slice(2);
const uncompressed = args.includes('--uncompressed');
const posArgs = args.filter(a => !a.startsWith('--'));
const inputPath = posArgs[0];
const outDir = posArgs[1] || 'models/campus-blocks';
const refStelePath = posArgs[2] || '';
if (!inputPath) {
  console.error('用法: node tools/pack-integrated-campus.mjs <输入.glb> [输出目录] [原版南门大牌参考.glb]');
  process.exit(1);
}

const t0 = Date.now();
const dt = () => ((Date.now() - t0) / 1000).toFixed(1) + 's';
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    'draco3d.decoder': await draco3d.createDecoderModule(),
    'draco3d.encoder': await draco3d.createEncoderModule(),
  });

console.log(`[integrated] 读取 ${basename(inputPath)} …`);
const doc = await io.read(inputPath);
const root = doc.getRoot();
const scene = root.getDefaultScene() || root.listScenes()[0];

// 统计初始信息
let initTris = 0;
for (const m of root.listMeshes()) {
  for (const p of m.listPrimitives()) {
    const idx = p.getIndices(), pos = p.getAttribute('POSITION');
    initTris += idx ? idx.getCount() / 3 : (pos ? pos.getCount() / 3 : 0);
  }
}
console.log(`[integrated] ${dt()} ${root.listNodes().length} node / ${root.listMeshes().length} mesh / ${root.listMaterials().length} material / ${Math.round(initTris).toLocaleString()} tris`);

// 1. 如提供参考原版模型，将南门两侧空白石碑壳体（校区_05-08_12 / 校区_06-08_13）替换为带高清雕刻贴图的南门文化大牌
if (refStelePath) {
  const BLANK_STELES = new Set(['校区_05-08_12', '校区_06-08_13', '校区_05-08_13', '校区_06-08_14']);
  let removed = 0;
  for (const n of [...root.listNodes()]) {
    if (BLANK_STELES.has(n.getName())) {
      n.dispose();
      removed++;
    }
  }
  if (removed > 0) {
    const refDoc = await io.read(refStelePath);
    const buffer = root.listBuffers()[0] || doc.createBuffer();
    const copiedTex = new Map();
    const copiedMat = new Map();
    const copyMaterial = srcMat => {
      if (!srcMat) return null;
      if (copiedMat.has(srcMat)) return copiedMat.get(srcMat);
      const dstMat = doc.createMaterial(srcMat.getName())
        .setBaseColorFactor(srcMat.getBaseColorFactor())
        .setRoughnessFactor(srcMat.getRoughnessFactor())
        .setMetallicFactor(srcMat.getMetallicFactor())
        .setAlphaMode(srcMat.getAlphaMode())
        .setAlphaCutoff(srcMat.getAlphaCutoff())
        .setDoubleSided(srcMat.getDoubleSided());
      const srcTex = srcMat.getBaseColorTexture();
      if (srcTex) {
        let dstTex = copiedTex.get(srcTex);
        if (!dstTex) {
          dstTex = doc.createTexture(srcTex.getName() || 'south-gate-stele')
            .setImage(srcTex.getImage())
            .setMimeType(srcTex.getMimeType());
          copiedTex.set(srcTex, dstTex);
        }
        dstMat.setBaseColorTexture(dstTex);
      }
      copiedMat.set(srcMat, dstMat);
      return dstMat;
    };

    let added = 0;
    for (const srcNode of refDoc.getRoot().listNodes()) {
      const name = srcNode.getName() || '';
      if (!name.startsWith('南门校正 · 校园文化大牌_')) continue;
      const srcMesh = srcNode.getMesh();
      if (!srcMesh) continue;
      // 对齐到南门草坪石碑实测位置：西牌 (-39.64, 514.64)、东牌 (57.26, 514.64)
      // 参考件的世界矩阵已经包含定位，不能再给子件二次平移。
      const worldMat = srcNode.getWorldMatrix();
      const dstMesh = doc.createMesh(name);
      for (const sp of srcMesh.listPrimitives()) {
        const dp = doc.createPrimitive().setMode(sp.getMode());
        const sm = sp.getMaterial();
        if (sm) dp.setMaterial(copyMaterial(sm));
        for (const sem of sp.listSemantics()) {
          const sa = sp.getAttribute(sem);
          const arr = sa.getArray().slice();
          if (sem === 'POSITION') {
            for (let i = 0; i < arr.length; i += 3) {
              const x = arr[i], y = arr[i + 1], z = arr[i + 2];
              const wx = worldMat[0] * x + worldMat[4] * y + worldMat[8] * z + worldMat[12];
              const wy = worldMat[1] * x + worldMat[5] * y + worldMat[9] * z + worldMat[13];
              const wz = worldMat[2] * x + worldMat[6] * y + worldMat[10] * z + worldMat[14];
              arr[i] = wx; arr[i + 1] = wy; arr[i + 2] = wz;
            }
          }
          const da = doc.createAccessor(sa.getName()).setType(sa.getType()).setArray(arr).setBuffer(buffer);
          dp.setAttribute(sem, da);
        }
        const si = sp.getIndices();
        if (si) {
          const idxArr = si.getArray().slice();
          dp.setIndices(doc.createAccessor().setType('SCALAR').setArray(idxArr).setBuffer(buffer));
        }
        dstMesh.addPrimitive(dp);
      }
      const dstNode = doc.createNode(name).setMesh(dstMesh);
      scene.addChild(dstNode);
      added++;
    }
    console.log(`[integrated] ${dt()} 南门石碑替换：移除空白石碑 ${removed} 个，注入原版高清贴图文化大牌 ${added} 个部件`);
  }
}

// 1b. 清理盖在「玻璃 2」正前方的整片实心「金属 1」窗洞遮板（保留全部细窄窗框线条与窗间深色饰带），
// 彻底解决窗户斜切黑面与走远后窗贴纸被吞没问题；同时压低南门假山后埋在草坪下 2mm 的旧道路面与校外公路重叠草片。
{
  const grid = new Map();
  const gKey = (ix, iy, iz) => `${ix},${iy},${iz}`;
  const v0 = [0, 0, 0], v1 = [0, 0, 0], v2 = [0, 0, 0];
  for (const n of root.listNodes()) {
    if (/百叶横片/.test(n.getName() || '')) continue;
    const m = n.getMesh(); if (!m) continue;
    for (const p of m.listPrimitives()) {
      if (p.getMaterial()?.getName() !== '玻璃 2') continue;
      const pos = p.getAttribute('POSITION'), idx = p.getIndices();
      if (!pos) continue;
      const count = idx ? idx.getCount() : pos.getCount();
      for (let i = 0; i < count; i += 3) {
        pos.getElement(idx ? idx.getScalar(i) : i, v0);
        pos.getElement(idx ? idx.getScalar(i + 1) : i + 1, v1);
        pos.getElement(idx ? idx.getScalar(i + 2) : i + 2, v2);
        const ax = v1[0] - v0[0], ay = v1[1] - v0[1], az = v1[2] - v0[2];
        const bx = v2[0] - v0[0], by = v2[1] - v0[1], bz = v2[2] - v0[2];
        let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
        const len = Math.hypot(nx, ny, nz);
        if (len < 1e-4) continue;
        nx /= len; ny /= len; nz /= len;
        if (Math.abs(ny) > 0.4) continue;
        const cx = (v0[0] + v1[0] + v2[0]) / 3, cy = (v0[1] + v1[1] + v2[1]) / 3, cz = (v0[2] + v1[2] + v2[2]) / 3;
        const mnX = Math.min(v0[0], v1[0], v2[0]), mxX = Math.max(v0[0], v1[0], v2[0]);
        const mnY = Math.min(v0[1], v1[1], v2[1]), mxY = Math.max(v0[1], v1[1], v2[1]);
        const mnZ = Math.min(v0[2], v1[2], v2[2]), mxZ = Math.max(v0[2], v1[2], v2[2]);
        const rec = { cx, cy, cz, nx, ny, nz, mnX, mxX, mnY, mxY, mnZ, mxZ };
        for (let ix = Math.floor(mnX / 4); ix <= Math.floor(mxX / 4); ix++) {
          for (let iy = Math.floor(mnY / 4); iy <= Math.floor(mxY / 4); iy++) {
            for (let iz = Math.floor(mnZ / 4); iz <= Math.floor(mxZ / 4); iz++) {
              const k = gKey(ix, iy, iz);
              let arr = grid.get(k); if (!arr) { arr = []; grid.set(k, arr); }
              arr.push(rec);
            }
          }
        }
      }
    }
  }
  let strippedMetal = 0, sunkGateRoad = 0, sunkHighwayGrass = 0;
  for (const n of root.listNodes()) {
    const nName = n.getName() || '';
    const m = n.getMesh(); if (!m) continue;
    for (const p of m.listPrimitives()) {
      const matName = p.getMaterial()?.getName() || '';
      const pos = p.getAttribute('POSITION');
      const idx = p.getIndices();
      if (!pos) continue;
      // A. 剥离覆盖在玻璃 2 正前方的实心金属 1 窗洞遮板
      if (matName === '金属 1' && idx && !/窗间深色饰带/.test(nName)) {
        const src = idx.getArray();
        const kept = new Uint32Array(src.length);
        let w = 0;
        for (let i = 0; i < src.length; i += 3) {
          const i0 = src[i], i1 = src[i + 1], i2 = src[i + 2];
          pos.getElement(i0, v0); pos.getElement(i1, v1); pos.getElement(i2, v2);
          const ax = v1[0] - v0[0], ay = v1[1] - v0[1], az = v1[2] - v0[2];
          const bx = v2[0] - v0[0], by = v2[1] - v0[1], bz = v2[2] - v0[2];
          let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
          const len = Math.hypot(nx, ny, nz);
          const area = 0.5 * len;
          let remove = false;
          if (area >= 0.25 && len > 1e-4) {
            nx /= len; ny /= len; nz /= len;
            if (Math.abs(ny) <= 0.35) {
              const e0 = Math.hypot(ax, ay, az), e1 = Math.hypot(bx, by, bz);
              const e2 = Math.hypot(v2[0] - v1[0], v2[1] - v1[1], v2[2] - v1[2]);
              const minAlt = (2 * area) / Math.max(e0, e1, e2, 1e-4);
              if (minAlt >= 0.22) {
                const cx = (v0[0] + v1[0] + v2[0]) / 3, cy = (v0[1] + v1[1] + v2[1]) / 3, cz = (v0[2] + v1[2] + v2[2]) / 3;
                const arr = grid.get(gKey(Math.floor(cx / 4), Math.floor(cy / 4), Math.floor(cz / 4)));
                if (arr) {
                  for (const g of arr) {
                    if (Math.abs(nx * g.nx + ny * g.ny + nz * g.nz) < 0.85) continue;
                    if (cx < g.mnX - 0.35 || cx > g.mxX + 0.35 || cy < g.mnY - 0.35 || cy > g.mxY + 0.35 || cz < g.mnZ - 0.35 || cz > g.mxZ + 0.35) continue;
                    const planeDist = Math.abs((cx - g.cx) * g.nx + (cy - g.cy) * g.ny + (cz - g.cz) * g.nz);
                    if (planeDist < 0.35) { remove = true; break; }
                  }
                }
              }
            }
          }
          if (remove) strippedMetal++;
          else { kept[w++] = i0; kept[w++] = i1; kept[w++] = i2; }
        }
        if (w < src.length) idx.setArray(kept.slice(0, w));
      }
      // B. 压低南门假山后方埋在绿地内的道路 7 灰面（避免假山后草坪出现蓝灰闪块）
      if (matName === '道路 7') {
        const arr = pos.getArray();
        let changed = false;
        for (let i = 0; i < arr.length; i += 3) {
          const x = arr[i], y = arr[i + 1], z = arr[i + 2];
          if (x >= -24 && x <= 32 && z >= 452 && z <= 493 && y >= -0.05 && y <= 0.12) {
            arr[i + 1] = -0.35;
            sunkGateRoad++;
            changed = true;
          }
        }
        if (changed) pos.setArray(arr);
      }
      // C. 压低校外主干道上方 y=0.168 的重叠草皮片，并抬高校外公路人行道/分隔带（校园材质 49）脱离 1.5cm 共面，消除校外公路锯齿闪面
      if (matName === '航拍表面 · grass') {
        const arr = pos.getArray();
        let changed = false;
        for (let i = 0; i < arr.length; i += 3) {
          const x = arr[i], y = arr[i + 1], z = arr[i + 2];
          if ((z >= 638 && z <= 678 || x <= -818 && x >= -862 && z >= 405) && y >= 0.155 && y <= 0.185) {
            arr[i + 1] = -0.10;
            sunkHighwayGrass++;
            changed = true;
          }
        }
        if (changed) pos.setArray(arr);
      }
      if (matName === '校园材质 49') {
        const arr = pos.getArray();
        let changed = false;
        for (let i = 0; i < arr.length; i += 3) {
          const y = arr[i + 1];
          if (y >= 0.145 && y <= 0.175) {
            arr[i + 1] = 0.235;
            changed = true;
          }
        }
        if (changed) pos.setArray(arr);
      }
    }
  }
  // D. 修复南门外「南门 · 统一沥青铺装」与「南门 · 主路补齐」：
  //    1) 原网格绕序朝下（normal.y = -1），Three.js 正面剔除后从上方完全不可见，导致下方锯齿状交替三角裸露；翻转绕序并重置朝上法线；
  //    2) 抬高到 y=0.205 / 0.195，彻底脱离下方 校园材质 47 (y=0.145) 仅 0.8~7mm 的共面 Z-fighting。
  let liftedSouthGateRoad = 0;
  for (const node of root.listNodes()) {
    const nName = node.getName() || '';
    const targetY = nName === '南门 · 统一沥青铺装' ? 0.205 : nName === '南门 · 主路补齐' ? 0.195 : null;
    if (targetY == null) continue;
    const mesh = node.getMesh();
    if (!mesh) continue;
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      if (!pos) continue;
      const arr = pos.getArray().slice();
      for (let i = 0; i < arr.length; i += 3) {
        arr[i + 1] = targetY;
        liftedSouthGateRoad++;
      }
      const idx = prim.getIndices();
      if (idx) {
        const ia = idx.getArray().slice();
        for (let t = 0; t + 2 < ia.length; t += 3) {
          const i0 = ia[t] * 3, i1 = ia[t + 1] * 3, i2 = ia[t + 2] * 3;
          const e1x = arr[i1] - arr[i0], e1z = arr[i1 + 2] - arr[i0 + 2];
          const e2x = arr[i2] - arr[i0], e2z = arr[i2 + 2] - arr[i0 + 2];
          const ny = e1z * e2x - e1x * e2z;
          if (ny < 0) { const tmp = ia[t + 1]; ia[t + 1] = ia[t + 2]; ia[t + 2] = tmp; }
        }
        idx.setArray(ia);
      } else {
        for (let t = 0; t + 8 < arr.length; t += 9) {
          const e1x = arr[t + 3] - arr[t], e1z = arr[t + 5] - arr[t + 2];
          const e2x = arr[t + 6] - arr[t], e2z = arr[t + 8] - arr[t + 2];
          const ny = e1z * e2x - e1x * e2z;
          if (ny < 0) {
            for (let k = 0; k < 3; k++) {
              const tmp = arr[t + 3 + k]; arr[t + 3 + k] = arr[t + 6 + k]; arr[t + 6 + k] = tmp;
            }
          }
        }
      }
      pos.setArray(arr);
      const nrm = prim.getAttribute('NORMAL');
      if (nrm) {
        const na = new Float32Array(nrm.getCount() * 3);
        for (let i = 0; i < na.length; i += 3) { na[i] = 0; na[i + 1] = 1; na[i + 2] = 0; }
        nrm.setArray(na);
      }
    }
  }
  console.log(`[integrated] ${dt()} 几何净修：剥离盖窗实心金属板 ${strippedMetal} 三角 / 沉降南门假山后旧路 ${sunkGateRoad} 点 / 沉降校外公路叠草 ${sunkHighwayGrass} 点 / 抬高南门共面公路 ${liftedSouthGateRoad} 点`);
}

import {repairSummer} from './repair-summer-facades.mjs';
const surface = args.find(a=>a.startsWith('--surface='))?.slice(10);
// The measured elevation seams are tied to this exact export, never to a later GLB.
const summerHash='1e3332ab93b3736cb6ef5b4659e4b7e59c727ab09c866a68d686660747e40fa3';
if(createHash('sha256').update(readFileSync(inputPath)).digest('hex')===summerHash) {
  const survey=surface ? readFileSync(surface,'utf8') :
    gunzipSync(readFileSync(new URL('./summer-upper-1e3332ab.json.gz',import.meta.url)));
  const seams=surface ? [] : JSON.parse(gunzipSync(readFileSync(new URL('./summer-seams-1e3332ab.json.gz',import.meta.url))));
  repairSummer(doc,scene,JSON.parse(survey),seams);
}
// 2. 合并重复材质/贴图 + 清理冗余 + WebP（如带 --uncompressed 则暂不做 Draco，交给 build-campus-stream 拆分 42 分区后再 Draco）
const transforms = [
  dedup(),
  prune(),
  textureCompress({
    encoder: sharp,
    targetFormat: 'webp',
    resize: [1024, 1024],
    quality: 82,
  }),
];
if (!uncompressed) {
  transforms.push(draco({
    method: 'edgebreaker',
    quantizePosition: 14,
    quantizeNormal: 10,
    quantizeTexcoord: 12,
    quantizeColor: 8,
    quantizeGeneric: 12,
  }));
}
await doc.transform(...transforms);
console.log(`[integrated] ${dt()} 压缩完成（dedup → ${root.listMaterials().length} material, WebP 1024px q82${uncompressed ? ', uncompressed for stream split' : ', Draco 14/10/12'}）`);

// 3. 清理旧的 campus-*.glb / .glb.gz / building-*.bin，写出单一整合包
mkdirSync(outDir, { recursive: true });
for (const f of readdirSync(outDir)) {
  if (/^(?:campus-[0-9a-f]+\.glb(?:\.gz)?|building-[0-9a-f]+\.bin)$/.test(f)) {
    rmSync(join(outDir, f), { force: true });
  }
}

const glbBytes = Buffer.from(await io.writeBinary(doc));
const rev = createHash('sha256').update(glbBytes).digest('hex').slice(0, 16);
const glbFile = `campus-${rev}.glb`;
writeFileSync(join(outDir, glbFile), glbBytes);

const gzBytes = gzipSync(glbBytes, { level: 9 });
const gzRev = createHash('sha256').update(gzBytes).digest('hex').slice(0, 16);
const gzFile = `campus-${gzRev}.glb.gz`;
writeFileSync(join(outDir, gzFile), gzBytes);

const manifest = {
  version: 2,
  style: 'authored-materials',
  model: {
    file: glbFile,
    bytes: glbBytes.length,
    revision: rev,
    gzip: {
      file: gzFile,
      bytes: gzBytes.length,
      revision: gzRev,
    },
  },
  terrain: [],
  deferred: [],
  turf: null,
  road: null,
  buildingZones: [],
  referenceBounds: [-829, -3.6, -641.2, 840, 46.1, 645.5],
};
const manifestFile = 'manifest-campus-stream-original.json';
writeFileSync(join(outDir, manifestFile), JSON.stringify(manifest, null, 2) + '\n');

console.log(`[integrated] ${dt()} 写出单包 ${glbFile} ${(glbBytes.length / 1048576).toFixed(2)}MB / gzip ${gzFile} ${(gzBytes.length / 1048576).toFixed(2)}MB`);
console.log(`[integrated] 清单 ${manifestFile}（buildingZones: 0，整校一体化直出）`);
