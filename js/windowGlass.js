import { Float32BufferAttribute } from 'three';

const GLAZING = /玻璃|蓝灰幕墙|航拍窗扇|门卫窗/;
export const isWindowGlass = material => GLAZING.test(material.name)
  && !/窗框|压条|窗台|百叶|护栏/.test(material.name);

// Draco preserves each flat pane as connected triangles. Give that pane its
// own coordinates for the shallow room seen through it, even without GLB UVs.
export function addWindowCharts(geometry) {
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
    chart[offset] = (chart[offset] - pane.minX) / width;
    chart[offset + 1] = (chart[offset + 1] - pane.minY) / height;
    chart[offset + 2] = width;
    chart[offset + 3] = height;
    seeds[i] = pane.seed;
  }
  geometry.setAttribute('aWindowChart', new Float32BufferAttribute(chart, 4));
  geometry.setAttribute('aWindowSeed', new Float32BufferAttribute(seeds, 1));
}

export const WINDOW_GLASS_GLSL = /* glsl */ `
#ifdef IS_WINDOW_GLASS
uniform vec3 uWindowSky, uWindowHorizon;
varying vec4 vWindowChart;
varying float vWindowSeed;

// Find the first inside surface struck by the sightline past the glass.
// The back wall, ceiling and side walls shift differently as the player moves.
vec3 windowRoom(vec4 pane, vec2 direction, float seed, float detail, float indoorLight, vec3 lightColor) {
  // 雪版连续幕墙会合成整面大玻璃（几十米宽），按标准开间（3.0m × 3.8m）切分成独立房间，
  // 让每扇窗后都有清晰的立体室内透视（墙面、天花板、灯带、桌面剪影与百叶）随视角移动产生视差。
  vec2 cells = max(vec2(1.0), floor(pane.zw / vec2(3.0, 3.8) + 0.5));
  vec2 cellIdx = floor(clamp(pane.xy, 0.0, 0.9999) * cells);
  vec2 uv = clamp(fract(pane.xy * cells), 0.001, 0.999);
  vec2 baySize = pane.zw / cells;
  float roomSeed = cells.x * cells.y > 1.5
    ? fract(sin(dot(cellIdx + vec2(seed * 37.3, seed * 19.7), vec2(12.9898, 78.233))) * 43758.5453)
    : seed;

  vec2 ray = direction * .92 / clamp(baySize, vec2(.65), vec2(4.2));
  vec2 side = (step(vec2(0.0), ray) - uv) / mix(min(ray, vec2(-.0001)), max(ray, vec2(.0001)), step(vec2(0.0), ray));
  float depth = min(1.0, min(side.x, side.y));
  vec2 hit = uv + ray * depth;

  vec3 wall = mix(vec3(.38,.36,.33), vec3(.32,.37,.41), roomSeed);
  float shade = mix(.58, .98, 1.0 - depth) * mix(.70, 1.16, hit.y);
  vec3 room = wall * shade;
  float lamp = 0.0;
  if (depth < 1.0) {
    if (side.y < side.x) {
      room *= ray.y > 0.0 ? 1.40 : .64;
      if (ray.y > 0.0) {
        lamp = smoothstep(.18,.28,hit.x) * (1.0 - smoothstep(.72,.82,hit.x))
          * smoothstep(.24,.36,depth) * (1.0 - smoothstep(.62,.74,depth));
      }
    } else room *= .66;
  } else {
    // 室内后墙、顶灯与办公桌/书架剪影
    float light = smoothstep(.18,.30,hit.x) * (1.0 - smoothstep(.68,.81,hit.x))
      * smoothstep(.74,.84,hit.y) * (1.0 - smoothstep(.88,.95,hit.y));
    float furnishing = smoothstep(.06,.18,hit.x) * (1.0 - smoothstep(.58,.68,hit.x))
      * (1.0 - smoothstep(.24,.32,hit.y));
    room = room * (1.0 - furnishing * .42) + vec3(.16,.15,.13) * light * detail;
  }
  float blindEdge = mix(.24, .62, roomSeed);
  float blind = step(.66, roomSeed) * smoothstep(blindEdge - .014, blindEdge + .014, uv.y);
  // High-frequency blind slats alias at mid distance even while detail fades;
  // attenuate cos amplitude from the pixel footprint so they stay crisp up close.
  float slatPhase = uv.y * 102.0;
  float slatFw = fwidth(slatPhase);
  float slatAmp = .16 * (1.0 - smoothstep(.6, 1.8, slatFw));
  float slats = .84 + slatAmp * cos(slatPhase);
  vec3 windowView = mix(room * mix(.12, .94, uDay), wall * mix(.92, slats, detail) * uDay * .84, blind * .50);
  vec3 glow = lightColor * indoorLight * (.28 * shade + lamp * .65 * detail);
  return windowView + glow * (1.0 - blind * .62);
}
#endif
`;

export const APPLY_WINDOW_GLASS_GLSL = /* glsl */ `
#ifdef IS_WINDOW_GLASS
{
  // 使用像素级真实几何面法线，彻底消除 3D 窗盒顶底面法线插值导致的“立面发黑 / 夜间不亮”问题
  vec3 rawFace = cross(dFdx(vWorldPosFx), dFdy(vWorldPosFx));
  float rawLen = length(rawFace);
  vec3 worldNormal = rawLen > 1e-7 ? (rawFace / rawLen) : inverseTransformDirection(normal, viewMatrix);
  vec3 eye = inverseTransformDirection(normalize(vViewPosition), viewMatrix);
  if (dot(worldNormal, eye) < 0.0) worldNormal = -worldNormal;
  float facing = clamp(dot(worldNormal, eye), 0.0, 1.0);
  float rim = pow(1.0 - facing, 3.0);
  vec3 reflection = reflect(-eye, worldNormal);

  float skyline = smoothstep(-.18, .24, reflection.y);
  vec3 sky = mix(uWindowHorizon, uWindowSky, smoothstep(0.0, .85, reflection.y));
  // 克制的灰蓝环境反射 + 菲涅尔边缘高光：正视透进明亮室内房间，侧视呈现真实玻璃反光
  vec3 groundReflection = vec3(.115,.140,.165);
  vec3 reflectedColor = mix(groundReflection, sky, skyline);
  float reflectance = mix(.16, .52, rim);
  reflectance *= mix(.26, .76, uDay);
  outgoingLight = outgoingLight * mix(1.0, mix(.50, .30, rim), uDay) + reflectedColor * reflectance;

  // 若某个窗格因切分过细导致 vWindowChart 偏小，自动退回按世界坐标 3.0m × 3.8m 开间生成室内视差
  vec4 effectiveChart = vWindowChart;
  float effectiveSeed = vWindowSeed;
  if (min(effectiveChart.z, effectiveChart.w) < .35) {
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
#if !defined(IS_FLOOR_GLASS) && !defined(IS_CIVIC_GLASS)
  // 按每个独立房间开间随机亮灯，避免整面大楼同时全黑或全亮
  indoorLight = smoothstep(.17, .79, uNight) * step(.44, fract(baySeed * 13.79));
#endif
  vec3 lightColor = mix(vec3(1.0,.72,.42), vec3(.78,.88,1.0), step(.72,baySeed));
  float interiorFade = 1.0 - smoothstep(95.0,155.0,distanceToPane);
  outgoingLight += lightColor * indoorLight * interior * (1.0 - interiorFade) * .42;
  outgoingLight += mix(vec3(.13,.15,.17), vec3(.20,.22,.24), baySeed) * interior * (1.0 - interiorFade) * uDay;
  if (interior > .02 && distanceToPane < 155.0) {
    vec3 tangent = normalize(vec3(worldNormal.z, 0.0, -worldNormal.x));
    vec2 sightline = -vec2(dot(eye, tangent), eye.y) / max(.23, facing);
    float detail = 1.0 - smoothstep(26.0, 110.0, distanceToPane);
    vec3 transmitted = windowRoom(effectiveChart, sightline, effectiveSeed, detail, indoorLight, lightColor);
    outgoingLight += transmitted * interior * interiorFade;
  }
  // 幕墙在白天以连续的天空渐变为主，入夜保留室内视差和灯光。
  float altitude = smoothstep(-.23, .34, reflection.y);
  vec3 glazing = mix(vec3(.027,.069,.109), vec3(.153,.314,.466), altitude);
  glazing += sky * (.065 + rim * .22);
  outgoingLight = mix(outgoingLight, glazing * uLightTint, upright * uDay * (.78 + .12 * rim));
}
#endif
`;
