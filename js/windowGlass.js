import { Float32BufferAttribute } from 'three';

const GLAZING = /玻璃|蓝灰幕墙|航拍窗扇|门卫窗|^校园材质 63$|^内嵌窗(?:\s*·\s*\d+)?$|^天窗$|弧面采光板/;
export const isWindowGlass = material => GLAZING.test(material.name)
  && !/窗框|压条|窗台|百叶|护栏/.test(material.name);

// 玻璃比窗框小一圈时，四周会透出一条暗缝。按「单片玻璃」把玻璃在立面方向撑大一点，
// 顶到窗框里侧把缝盖住；进深方向（法线方向）保持不动，避免玻璃穿出墙面。
const PANE_GROW = .045;
function widenPanes(geometry) {
  if (geometry.userData.paneWidened) return;
  geometry.userData.paneWidened = true;
  const position = geometry.attributes.position;
  if (!position || position.count < 3) return;
  const index = geometry.index?.array;
  const count = position.count;
  const roots = new Int32Array(count);
  for (let i = 0; i < count; i++) roots[i] = i;
  const find = i => {
    while (roots[i] !== i) {
      roots[i] = roots[roots[i]];
      i = roots[i];
    }
    return i;
  };
  const total = index ? index.length : count;
  for (let i = 0; i + 2 < total; i += 3) {
    const root = find(index ? index[i] : i);
    roots[find(index ? index[i + 1] : i + 1)] = root;
    roots[find(index ? index[i + 2] : i + 2)] = root;
  }
  const panes = new Map();
  for (let i = 0; i < count; i++) {
    const root = find(i), x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    let pane = panes.get(root);
    if (!pane) panes.set(root, pane = {
      x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, z0: Infinity, z1: -Infinity, verts: [],
    });
    pane.verts.push(i);
    if (x < pane.x0) pane.x0 = x;
    if (x > pane.x1) pane.x1 = x;
    if (y < pane.y0) pane.y0 = y;
    if (y > pane.y1) pane.y1 = y;
    if (z < pane.z0) pane.z0 = z;
    if (z > pane.z1) pane.z1 = z;
  }
  for (const pane of panes.values()) {
    const dx = pane.x1 - pane.x0, dy = pane.y1 - pane.y0, dz = pane.z1 - pane.z0;
    const alongX = dx >= dz;
    const wide = alongX ? dx : dz;
    if (wide < .08 || dy < .08) continue;
    // 每边最多外扩 PANE_GROW 米，且不超过该方向尺寸的 8%：邻近窗格不会互相吃掉。
    const grow = Math.min(PANE_GROW, wide * .08), growY = Math.min(PANE_GROW, dy * .08);
    if (grow < .003 && growY < .003) continue;
    const sx = (wide + grow * 2) / wide, sy = (dy + growY * 2) / dy;
    const cx = (pane.x0 + pane.x1) * .5, cy = (pane.y0 + pane.y1) * .5, cz = (pane.z0 + pane.z1) * .5;
    for (const i of pane.verts) {
      const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
      position.setXYZ(i,
        alongX ? cx + (x - cx) * sx : x,
        cy + (y - cy) * sy,
        alongX ? z : cz + (z - cz) * sx);
    }
    position.needsUpdate = true;
  }
}

// Draco preserves each flat pane as connected triangles. Give that pane its
// own coordinates for the shallow room seen through it, even without GLB UVs.
export function addWindowCharts(geometry) {
  widenPanes(geometry);
  if (geometry.hasAttribute('aWindowChart')) return;
  const { position, normal } = geometry.attributes;
  const index = geometry.index?.array;
  const roots = Int32Array.from({ length: position.count }, (_, i) => i);
  function find(i) {
    while (roots[i] !== i) {
      roots[i] = roots[roots[i]];
      i = roots[i];
    }
    return i;
  }
  for (let i = 0; i < (index?.length ?? position.count); i += 3) {
    const root = find(index ? index[i] : i);
    roots[find(index ? index[i + 1] : i + 1)] = root;
    roots[find(index ? index[i + 2] : i + 2)] = root;
  }

  const panes = new Map();
  const chart = new Float32Array(position.count * 4);
  const seeds = new Float32Array(position.count);
  const tangents = new Float32Array(position.count * 3);
  // 第一遍：按连通块求真实 3D 包围盒，用较宽的水平轴做切线方向，避免 3D 窗盒顶底面法线污染导致东西朝向窗户宽度塌缩为 0.01m 发黑
  for (let i = 0; i < position.count; i++) {
    const root = find(i);
    let pane = panes.get(root);
    if (!pane) {
      const key = Math.sin(position.getX(root) * 12.99 + position.getY(root) * 17.23 + position.getZ(root) * 39.31) * 43758.55;
      pane = {
        seed: key - Math.floor(key),
        bx0: Infinity, bx1: -Infinity, bz0: Infinity, bz1: -Infinity,
        minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity,
        tx: 1, tz: 0,
      };
      panes.set(root, pane);
    }
    const px = position.getX(i), py = position.getY(i), pz = position.getZ(i);
    if (px < pane.bx0) pane.bx0 = px; if (px > pane.bx1) pane.bx1 = px;
    if (pz < pane.bz0) pane.bz0 = pz; if (pz > pane.bz1) pane.bz1 = pz;
    if (py < pane.minY) pane.minY = py; if (py > pane.maxY) pane.maxY = py;
  }
  for (const pane of panes.values()) {
    const dx = pane.bx1 - pane.bx0, dz = pane.bz1 - pane.bz0;
    if (dx >= dz) { pane.tx = 1; pane.tz = 0; }
    else { pane.tx = 0; pane.tz = 1; }
  }
  for (let i = 0; i < position.count; i++) {
    const pane = panes.get(find(i));
    const x = position.getX(i) * pane.tx + position.getZ(i) * pane.tz;
    const y = position.getY(i);
    pane.minX = Math.min(pane.minX, x);
    pane.maxX = Math.max(pane.maxX, x);
    chart[i * 4] = x;
    chart[i * 4 + 1] = y;
  }
  for (let i = 0; i < position.count; i++) {
    const pane = panes.get(find(i));
    const width = Math.max(.01, pane.maxX - pane.minX);
    const height = Math.max(.01, pane.maxY - pane.minY);
    const offset = i * 4;
    chart[offset + 0] = (chart[offset] - pane.minX) / width;
    chart[offset + 1] = (chart[offset + 1] - pane.minY) / height;
    chart[offset + 2] = width;
    chart[offset + 3] = height;
    seeds[i] = pane.seed;
    // 与 aWindowChart.x 增大方向一致的世界切线（模型局部坐标，顶点着色器转到世界空间）。
    // 着色器不能再从朝向相机的法线临时旋转切线，否则法线反号时视差方向会随窗面反转。
    tangents[i * 3] = pane.tx;
    tangents[i * 3 + 1] = 0;
    tangents[i * 3 + 2] = pane.tz;
  }
  geometry.setAttribute('aWindowChart', new Float32BufferAttribute(chart, 4));
  geometry.setAttribute('aWindowSeed', new Float32BufferAttribute(seeds, 1));
  geometry.setAttribute('aWindowTangent', new Float32BufferAttribute(tangents, 3));
}

export const WINDOW_GLASS_GLSL = /* glsl */ `
#ifdef IS_WINDOW_GLASS
uniform vec3 uWindowSky, uWindowHorizon;
uniform sampler2D uJluSky;
varying vec4 vWindowChart;
varying float vWindowSeed;
varying vec3 vWindowTangent;

// Find the first inside surface struck by the sightline past the glass.
// The back wall, ceiling and side walls shift differently as the player moves.
// 借鉴 JLU Campus 的 lobby 着色：每扇窗后不是一张贴图，而是一间有纵深的大堂/教室。
// 摄像机视线与房间盒求交：后墙、侧墙、天花板灯带、抛光地板、立柱和内层玻璃窗带各自产生视差，
// 近看能明确读出室内结构，而不是一层反光贴膜。
vec3 windowRoom(vec4 pane, vec2 direction, float seed, float detail, float indoorLight, vec3 lightColor) {
  // 连续幕墙会合成整面大玻璃（几十米宽），按标准开间（3.0m × 3.8m）切分成独立房间。
  vec2 cells = max(vec2(1.0), floor(pane.zw / vec2(3.0, 3.8) + 0.5));
  vec2 cellIdx = floor(clamp(pane.xy, 0.0, 0.9999) * cells);
  vec2 uv = clamp(fract(pane.xy * cells), 0.0, 1.0);
  vec2 baySize = pane.zw / cells;
  float roomSeed = cells.x * cells.y > 1.5
    ? fract(sin(dot(cellIdx + vec2(seed * 37.3, seed * 19.7), vec2(12.9898, 78.233))) * 43758.5453)
    : seed;

  // 房间尺寸（米）：窗洞只占墙面中段，天花 / 地面 / 侧墙都留出可见的进深，
  // 否则大幕墙整格贴到天花，仰视时只能看到一片白顶，读不出“里面有房间”。
  float roomH = clamp(baySize.y * 1.45 + .5, 3.2, 5.2);
  float halfW = max(baySize.x * .82, 1.55);
  float roomD = mix(4.4, 6.6, roomSeed);
  float openH = min(baySize.y, roomH * .52);
  float sill = clamp((roomH - openH) * .34, .28, .90);
  vec3 ro = vec3((uv.x - .5) * baySize.x, sill + uv.y * openH, 0.0);
  vec3 rd = vec3(direction, 1.0);
  float tx = abs(rd.x) < 1e-3 ? 1e4 : ((rd.x > 0.0 ? halfW : -halfW) - ro.x) / rd.x;
  float ty = abs(rd.y) < 1e-3 ? 1e4 : ((rd.y > 0.0 ? roomH : 0.0) - ro.y) / rd.y;
  float tz = roomD / max(rd.z, 1e-3);
  float t = min(tz, min(tx, ty));
  vec3 hit = ro + rd * t;
  float soft = clamp(length(fwidth(hit)) * 1.1, .003, .10);

  vec3 ceilingCol = mix(vec3(.46, .48, .51), vec3(.38, .41, .45), roomSeed);
  vec3 wallCol = mix(vec3(.66, .56, .43), vec3(.50, .45, .38), roomSeed);
  vec3 floorCol = vec3(.16, .14, .12) + wallCol * .16;
  vec3 col = wallCol;
  float lamp = 0.0;
  float floorMask = 0.0;

  if (ty <= tx && ty <= tz) {
    if (rd.y > 0.0) {
      // 天花板：深色格栅分缝与方形藻井 + 成排宽幅嵌入式灯板（透视消失点明确）
      col = ceilingCol * .74;
      vec2 tile = abs(fract(hit.xz / vec2(1.26, 2.52)) - .5);
      float grid = smoothstep(.44, .5, max(tile.x, tile.y));
      col *= 1.0 - .44 * grid;
      vec2 lampUv = hit.xz / vec2(2.15, 1.57);
      vec2 lampR = abs(fract(lampUv) - .5);
      float lampSoft = clamp(length(fwidth(lampUv)) * 1.1, .004, .22);
      float lampRows = (1.0 - smoothstep(.285, .33 + lampSoft, lampR.x))
        * (1.0 - smoothstep(.060, .095 + lampSoft, lampR.y));
      lamp = lampRows * smoothstep(.42, .92, hit.z) * (1.0 - smoothstep(roomD * .72, roomD * .90, hit.z)) * detail;
      col *= .90 + .10 * lamp;
    } else {
      // 抛光深色地面：砖缝 + 天花宽幅灯板的倒影
      floorMask = 1.0;
      col = floorCol * .86;
      vec2 tile = abs(fract(hit.xz / vec2(.78, .78)) - .5);
      col *= 1.0 - .18 * smoothstep(.455, .5, max(tile.x, tile.y));
      vec2 lampUv = hit.xz / vec2(2.15, 1.57);
      vec2 lampR = abs(fract(lampUv) - .5);
      float sheen = (1.0 - smoothstep(.20, .43, lampR.x)) * (1.0 - smoothstep(.03, .15, lampR.y))
        * smoothstep(.55, 1.2, hit.z) * (1.0 - smoothstep(roomD * .58, roomD * .95, hit.z));
      col += lightColor * sheen * .36 * detail;
    }
  } else if (tx < tz) {
    // 侧墙：暖色墙面、深色墙裙与竖向分缝，背光一侧更暗以拉开纵深
    col = wallCol * (rd.x > 0.0 ? .74 : .48);
    col *= .62 + .38 * smoothstep(0.0, roomH * .82, hit.y);
    float seam = abs(fract(hit.z / 1.62) - .5);
    col *= 1.0 - .20 * smoothstep(.46, .5, seam);
    col *= 1.0 - .34 * (1.0 - smoothstep(.05, .14, hit.y));
  } else {
    // 后墙：深色墙裙 + 立柱 + 中段内层玻璃窗带 + 底部服务台 / 书架剪影
    col = wallCol * mix(vec3(1.24), vec3(1.04, 1.06, 1.10), .55);
    float column = 1.0 - smoothstep(.085, .085 + soft * 1.4, abs(abs(hit.x) - halfW * .62));
    float innerWin = smoothstep(.92, 1.05, hit.y) * (1.0 - smoothstep(roomH - 1.70, roomH - 1.54, hit.y));
    float frameX = smoothstep(.43, .475, abs(fract(hit.x / 1.12) - .5));
    float frameY = smoothstep(.43, .475, abs(fract(hit.y / 1.35) - .5));
    float innerFrame = max(frameX, frameY) * innerWin;
    vec3 glassIn = mix(vec3(.030, .052, .074), lightColor * .16, .28);
    float desk = smoothstep(.08, .12, hit.y) * (1.0 - smoothstep(.74, .86, hit.y));
    float deskTop = smoothstep(.82, .88, hit.y) * (1.0 - smoothstep(.92, .98, hit.y));
    col = mix(col, glassIn, innerWin * (.84 + .12 * roomSeed));
    col = mix(col, vec3(.075, .060, .048), desk * .62);
    col += lightColor * deskTop * .10 * detail;
    col *= 1.0 - .42 * column;
    col *= 1.0 - .42 * innerFrame;
    col += lightColor * innerWin * (.035 + .05 * indoorLight) * detail;
  }

  // 纵深明暗：上亮下暗、远端压暗，柱与内窗形成清晰剪影
  col *= mix(.70, 1.04, clamp(hit.y / roomH, 0.0, 1.0));
  col *= mix(1.0, .58, smoothstep(.8, roomD, hit.z));
  // 百叶只占极少数开间，其余窗面完整露出室内
  float blindEdge = mix(.25, .62, roomSeed);
  float slatPhase = uv.y * 102.0;
  float slatFw = fwidth(slatPhase);
  float slatAmp = .16 * (1.0 - smoothstep(.6, 1.8, slatFw));
  float slats = .84 + slatAmp * cos(slatPhase);
  float blind = step(.90, roomSeed) * smoothstep(blindEdge - .014, blindEdge + .014, uv.y);
  col = mix(col, wallCol * slats * .78, blind * .78);

  // 室内整体压暗、保留灯具与抛光地面的高光，避免白墙像半透明贴纸；
  // 夜间未开灯的室内只剩很弱的月色轮廓，避免整片没亮灯的房间也泛白发光。
  vec3 glow = lightColor * (lamp * .80 * (1.0 - floorMask) + indoorLight * .42) * (.32 + .68 * detail);
  return col * .25 * mix(.05, 1.0, uDay) + glow;
}
#endif
`;

export const APPLY_WINDOW_GLASS_GLSL = /* glsl */ `
#ifdef IS_WINDOW_GLASS
{
  // 使用像素级真实几何面法线，彻底消除 3D 窗盒顶底面法线插值导致的“立面发黑 / 夜间不亮”问题
  vec3 rawFace = cross(dFdx(vWorldPosFx), dFdy(vWorldPosFx));
  float rawLen = length(rawFace);
  vec3 worldNormal = rawLen > 1e-7 ? (rawFace / rawLen) : normalize(inverseTransformDirection(normal, viewMatrix));
  vec3 eye = normalize(cameraPosition - vWorldPosFx);
  if (dot(worldNormal, eye) < 0.0) worldNormal = -worldNormal;
  float facing = clamp(dot(worldNormal, eye), 0.0, 1.0);
  float rim = pow(1.0 - facing, 3.0);
  vec3 reflection = reflect(-eye, worldNormal);

  float skyline = smoothstep(-.18, .24, reflection.y);
  vec3 sky = mix(uWindowHorizon, uWindowSky, smoothstep(0.0, .85, reflection.y));
  // JLU Campus 立面玻璃：采样同一张日落全景 HDR 的天空反射，让整面幕墙随视角映出真实晚霞。
  if (uJluMaps > .5) {
    vec3 rd = normalize(reflection);
    vec2 panoUv = vec2(atan(rd.z, rd.x) / 6.2831853 + .5, asin(clamp(rd.y, -1., 1.)) / 3.14159265 + .5);
    vec3 jluSky = pow(texture2D(uJluSky, panoUv).rgb, vec3(2.2));
    sky = mix(sky, jluSky * (.62 + .5 * uDay), .68);
  }
  // 克制的灰蓝环境反射 + 菲涅尔边缘高光：正视透进明亮室内房间，侧视呈现真实玻璃反光
  vec3 groundReflection = vec3(.115,.140,.165);
  vec3 reflectedColor = mix(groundReflection, sky, skyline);
  // 正视只留很薄的天空反射，让室内结构透出来；掠射角才逐渐回到镜面反光。
  float reflectance = mix(.024, .42, smoothstep(.0, .85, rim));
  reflectance *= mix(.25, .75, uDay);
  // 正视时几乎通透（室内结构占主导），掠射角才逐渐过渡回天空/环境反射玻璃膜；
  // 原玻璃贴图的灰蓝底色压暗，避免它把室内景冲成一张不透明贴纸
  float coat = mix(.07, .74, smoothstep(.20, .92, rim));
  // 玻璃由本着色器整体重绘：丢弃原 PBR 材质在强环境光下过曝的灰蓝底色，只保留可控反射层，
  // 否则底光比室内亮得多，会把房间透视完全冲成一块磨砂贴纸。
  outgoingLight = reflectedColor * reflectance;

  // 若窗格属性缺失（例如尚未写入 aWindowChart），自动退回按世界坐标 3.0m × 3.8m 开间生成室内视差
  vec4 effectiveChart = vWindowChart;
  float effectiveSeed = vWindowSeed;
  if (effectiveChart.z < .01 || effectiveChart.w < .01) {
    float along = abs(worldNormal.x) > abs(worldNormal.z) ? vWorldPosFx.z : vWorldPosFx.x;
    vec2 cell = floor(vec2(along / 3.0, vWorldPosFx.y / 3.8));
    effectiveChart = vec4(fract(along / 3.0), fract(vWorldPosFx.y / 3.8), 3.0, 3.8);
    effectiveSeed = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
  }
  vec2 bayCells = max(vec2(1.0), floor(effectiveChart.zw / vec2(3.0, 3.8) + 0.5));
  vec2 bayIdx = floor(clamp(effectiveChart.xy, 0.0, 0.9999) * bayCells);
  float baySeed = bayCells.x * bayCells.y > 1.5
    ? fract(sin(dot(bayIdx + vec2(effectiveSeed * 37.3, effectiveSeed * 19.7), vec2(12.9898, 78.233))) * 43758.5453)
    : effectiveSeed;

  float upright = 1.0 - smoothstep(.38, .72, abs(worldNormal.y));
  float interior = upright * (1.0 - rim * .75);
  float distanceToPane = distance(cameraPosition, vWorldPosFx);
  float indoorLight = 0.0;
  vec3 lightColor = mix(vec3(1.0,.72,.42), vec3(.78,.88,1.0), step(.72,baySeed));
#if defined(IS_RESIDENTIAL_GLASS)
  // 校外高楼住宅与最高摩天楼（住宅玻璃 59 / 校园材质 63）：按真实 7.2m 开间 × 3.4m 层高排布，
  // 一排最多 6~8 扇独立清晰窗口，且仅约 30% 随机亮灯，避免密密麻麻全亮成蜂窝点阵。
  float resAlong = abs(worldNormal.x) > abs(worldNormal.z) ? vWorldPosFx.z : vWorldPosFx.x;
  vec2 resCell = floor(vec2(resAlong / 7.2, vWorldPosFx.y / 3.4));
  vec2 resLocal = fract(vec2(resAlong / 7.2, vWorldPosFx.y / 3.4));
  float resRand = fract(sin(dot(resCell, vec2(127.1, 311.7))) * 43758.5453);
  float resTone = fract(sin(dot(resCell, vec2(269.5, 183.3))) * 43758.5453);
  float resWin = smoothstep(.18, .25, resLocal.x) * (1.0 - smoothstep(.75, .82, resLocal.x))
    * smoothstep(.20, .28, resLocal.y) * (1.0 - smoothstep(.74, .82, resLocal.y));
  indoorLight = smoothstep(.17, .82, uNight) * step(.68, resRand) * resWin * mix(.55, 1.05, resTone);
  lightColor = mix(vec3(1.0, .74, .44), vec3(.82, .90, 1.0), step(.76, resTone));
#elif defined(IS_FLOOR_GLASS)
  // 图书馆 / 行政楼 / 会议中心 / 教学楼幕墙由 facadeFloorShader 按整层波段亮灯，不叠加逐格随机灯。
  indoorLight = 0.0;
#else
  // 校内普通建筑与创新创业中心玻璃：按 3m × 3.8m 开间自然随机亮灯。
  indoorLight = smoothstep(.17, .79, uNight) * step(.46, fract(baySeed * 13.79));
#endif
  float roomFade = 1.0 - smoothstep(75.0, 145.0, distanceToPane);
  float lightFade = 1.0 - smoothstep(280.0, 460.0, distanceToPane);
  outgoingLight += lightColor * indoorLight * interior * lightFade * .40;
  outgoingLight += mix(vec3(.13,.15,.17), vec3(.20,.22,.24), baySeed) * interior * roomFade * uDay * .030;
  if (interior > .02 && roomFade > .001) {
    // 切线必须与 aWindowChart.x 同向（由几何属性给出），不能用朝向相机的法线现算：
    // 法线翻面时切线会反号，窗内房间就会随镜头左右 / 前后漂移，甚至整片乱跳。
    vec3 tangentW = vWindowTangent - worldNormal * dot(vWindowTangent, worldNormal);
    if (dot(tangentW, tangentW) < .01) {
      tangentW = abs(worldNormal.x) > abs(worldNormal.z) ? vec3(0., 0., 1.) : vec3(1., 0., 0.);
      tangentW -= worldNormal * dot(tangentW, worldNormal);
    }
    tangentW = normalize(tangentW);
    vec3 upW = vec3(0., 1., 0.) - worldNormal * worldNormal.y;
    upW = dot(upW, upW) > .01 ? normalize(upW) : normalize(cross(tangentW, worldNormal));
    // 相机在窗格右侧时，射入室内的视线朝左；正负号按固定切线统一，所有朝向的窗户视差方向一致。
    vec2 sightline = -vec2(dot(eye, tangentW), dot(eye, upW)) / max(.16, facing);
    sightline = clamp(sightline, vec2(-2.8), vec2(2.8));
    float detail = 1.0 - smoothstep(26.0, 110.0, distanceToPane);
    vec3 transmitted = windowRoom(effectiveChart, sightline, effectiveSeed, detail, indoorLight, lightColor);
    outgoingLight += transmitted * interior * roomFade;
  }
  // 幕墙在白天以连续的天空渐变为主，入夜保留室内视差和灯光。
  float altitude = smoothstep(-.23, .34, reflection.y);
  vec3 glazing = mix(vec3(.027,.069,.109), vec3(.153,.314,.466), altitude);
  glazing += sky * (.065 + rim * .22);
  // 白天正对玻璃只留一薄层反射色，其余显示室内视差；掠射角或远距离再回到整面天空反射。
  float farCoat = .58 * smoothstep(70.0, 140.0, distanceToPane);
  outgoingLight = mix(outgoingLight, glazing * uLightTint, upright * uDay * max(coat, farCoat));
#if !defined(IS_RESIDENTIAL_GLASS) && !defined(IS_AUTHORED_GLASS)
  // 全距离清晰窗格线条（竖梃 + 横档 + 窗框边框）：按窗面真实物理尺寸等分，并以屏幕像素宽度托底，
  // 无论多近多远都不被玻璃吞没、不消失、不遮挡夜间室内亮灯。
  if (upright > .2) {
    float paneW = max(.6, effectiveChart.z);
    float paneH = max(.6, effectiveChart.w);
    float cols = max(1.0, floor(paneW / 1.50 + .5));
    float rows = paneH > 1.75 ? max(2.0, floor(paneH / 1.85 + .5)) : 1.0;
    float mx = effectiveChart.x * paneW;
    float my = effectiveChart.y * paneH;
    float cellW = paneW / cols;
    float cellH = paneH / rows;
    float distV = min(min(mx, paneW - mx), abs(fract(mx / cellW + .5) - .5) * cellW);
    float distH = min(min(my, paneH - my), abs(fract(my / cellH + .5) - .5) * cellH);
    float fwV = clamp(fwidth(mx), .002, cellW * .24);
    float fwH = clamp(fwidth(my), .002, cellH * .24);
    float halfV = max(.032, fwV * .62);
    float halfH = max(.032, fwH * .62);
    float lineV = 1.0 - smoothstep(halfV * .45, halfV + fwV * .45, distV);
    float lineH = 1.0 - smoothstep(halfH * .45, halfH + fwH * .45, distH);
    // 远距像素宽度接近整格时温和收口，既保持线条可见又避免整窗变黑
    float keepV = mix(.68, 1.0, 1.0 - smoothstep(cellW * .16, cellW * .42, fwV));
    float keepH = mix(.68, 1.0, 1.0 - smoothstep(cellH * .16, cellH * .42, fwH));
    float mullionMask = max(lineV * keepV, lineH * keepH) * upright;
    vec3 mullionCol = mix(vec3(.020, .026, .034), vec3(.078, .092, .106) * uLightTint, uDay);
    outgoingLight = mix(outgoingLight, mullionCol, mullionMask * .86);
  }
#endif
}
#endif
`;
