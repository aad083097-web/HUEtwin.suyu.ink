// 把 Unity 校园漫游的夜景数据（路灯、亮窗 CSV）转成 HUEtwin 模型坐标，输出 js/data/night.json
// 坐标关系：Unity 里 +z 是北，HUEtwin 模型里 -z 是北，所以 z 取反（树的数据也是这样对应的）。x、y 不变。
// 用法：node tools/convert-night.mjs <Unity 工程的 Realism/Resources 目录>
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = process.argv[2];
if (!src) { console.error('请传入 Realism/Resources 目录'); process.exit(1); }
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'js', 'data', 'night.json');
const rows = (name) => readFileSync(join(src, name), 'utf8').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => l.split(','));
const r = (v, n = 3) => Math.round(Number(v) * 10 ** n) / 10 ** n;

// 路灯：x, z, 朝向 dx, dz（朝向指向灯臂伸出和光池落下的一侧）
const lamps = rows('CampusRoadLamps.csv').map((c) => [r(c[0]), r(-c[1]), r(c[2], 4), r(-c[3], 4)]);
// 亮窗：中心 x, y, z、墙面切向 tx, tz、宽、高、明暗 shade
const windows = rows('CampusNightWindows.csv').map((c) => [r(c[0]), r(c[1]), r(-c[2]), r(c[3], 4), r(-c[4], 4), r(c[5], 2), r(c[6], 2), r(c[7], 2)]);

writeFileSync(out, JSON.stringify({ lamps, windows }));
console.log(`路灯 ${lamps.length} 盏，亮窗 ${windows.length} 扇 → ${out}`);
