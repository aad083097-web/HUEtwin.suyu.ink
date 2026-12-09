import { Float32BufferAttribute } from 'three';

const GLAZING = /玻璃|蓝灰幕墙|航拍窗扇|门卫窗/;
export const isWindowGlass = material => GLAZING.test(material.name)
  && !/窗框|压条|窗台|百叶/.test(material.name);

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
  for (let i = 0; i < position.count; i++) {
    const root = find(i);
    let pane = panes.get(root);
    if (!pane) {
      const nx = normal.getX(root), nz = normal.getZ(root);
      const length = Math.hypot(nx, nz);
      const key = Math.sin(position.getX(root) * 12.99 + position.getY(root) * 17.23 + position.getZ(root) * 39.31) * 43758.55;
      pane = { seed: key - Math.floor(key), tx: length > .25 ? nz / length : 1, tz: length > .25 ? -nx / length : 0,
        minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
      panes.set(root, pane);
    }
    const x = position.getX(i) * pane.tx + position.getZ(i) * pane.tz;
    const y = position.getY(i);
    pane.minX = Math.min(pane.minX, x);
    pane.maxX = Math.max(pane.maxX, x);
    pane.minY = Math.min(pane.minY, y);
    pane.maxY = Math.max(pane.maxY, y);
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
  vec2 uv = clamp(pane.xy, 0.001, 0.999);
  vec2 ray = direction * .86 / clamp(pane.zw, vec2(.65), vec2(5.0));
  vec2 side = (step(vec2(0.0), ray) - uv) / mix(min(ray, vec2(-.0001)), max(ray, vec2(.0001)), step(vec2(0.0), ray));
  float depth = min(1.0, min(side.x, side.y));
  vec2 hit = uv + ray * depth;

  vec3 wall = mix(vec3(.18,.17,.15), vec3(.20,.228,.23), seed);
  float shade = mix(.52, .92, 1.0 - depth) * mix(.64, 1.14, hit.y);
  vec3 room = wall * shade;
  float lamp = 0.0;
  if (depth < 1.0) {
    if (side.y < side.x) {
      room *= ray.y > 0.0 ? 1.44 : .56;
      if (ray.y > 0.0) {
        lamp = smoothstep(.19,.28,hit.x) * (1.0 - smoothstep(.72,.81,hit.x))
          * smoothstep(.25,.36,depth) * (1.0 - smoothstep(.62,.74,depth));
      }
    } else room *= .52;
  } else {
    // Dim ceiling light and a simple sill/furniture silhouette behind it.
    float light = smoothstep(.18,.30,hit.x) * (1.0 - smoothstep(.68,.81,hit.x))
      * smoothstep(.75,.84,hit.y) * (1.0 - smoothstep(.88,.95,hit.y));
    float furnishing = smoothstep(.06,.19,hit.x) * (1.0 - smoothstep(.58,.67,hit.x))
      * (1.0 - smoothstep(.24,.31,hit.y));
    room = room * (1.0 - furnishing * .44) + vec3(.105,.098,.083) * light * detail;
  }
  float blindEdge = mix(.23, .61, seed);
  float blind = step(.62, seed) * smoothstep(blindEdge - .014, blindEdge + .014, uv.y);
  // High-frequency blind slats alias at mid distance even while detail fades;
  // attenuate cos amplitude from the pixel footprint so they stay crisp up close.
  float slatPhase = uv.y * 102.0;
  float slatFw = fwidth(slatPhase);
  float slatAmp = .16 * (1.0 - smoothstep(.6, 1.8, slatFw));
  float slats = .84 + slatAmp * cos(slatPhase);
  vec3 windowView = mix(room * mix(.08, .70, uDay), wall * mix(.97, slats, detail) * uDay * .70, blind * .8);
  vec3 glow = lightColor * indoorLight * (.23 * shade + lamp * .60 * detail);
  return windowView + glow * (1.0 - blind * .72);
}
#endif
`;

export const APPLY_WINDOW_GLASS_GLSL = /* glsl */ `
#ifdef IS_WINDOW_GLASS
{
  vec3 worldNormal = inverseTransformDirection(normal, viewMatrix);
  vec3 eye = inverseTransformDirection(normalize(vViewPosition), viewMatrix);
  float facing = clamp(dot(worldNormal, eye), 0.0, 1.0);
  float rim = pow(1.0 - facing, 3.0);
  vec3 reflection = reflect(-eye, worldNormal);

  float skyline = smoothstep(-.18, .24, reflection.y);
  vec3 sky = mix(uWindowHorizon, uWindowSky, smoothstep(0.0, .85, reflection.y));
  // The sky probe supplies the specular highlight; a subdued ground reflection
  // keeps vertical glass readable even when the sky appears nearly uniform.
  vec3 groundReflection = vec3(.105,.127,.105);
  vec3 reflectedColor = mix(groundReflection, sky, skyline);
  float reflectance = mix(.15, .64, rim);
  reflectance *= mix(.32, 1.0, uDay);
  outgoingLight = outgoingLight * mix(1.0, mix(.61, .36, rim), uDay) + reflectedColor * reflectance;

  float paneScale = min(vWindowChart.z, vWindowChart.w);
  float upright = 1.0 - smoothstep(.3, .68, abs(worldNormal.y));
  float interior = upright * smoothstep(.22,.58,paneScale) * (1.0 - rim);
  float distanceToPane = distance(cameraPosition, vWorldPosFx);
  float indoorLight = 0.0;
#if !defined(IS_FLOOR_GLASS) && !defined(IS_CIVIC_GLASS)
  // The room owns the light. Only the actual glass admits its glow.
  indoorLight = smoothstep(.17, .79, uNight) * step(.63, fract(vWindowSeed * 13.79));
#endif
  vec3 lightColor = mix(vec3(1.0,.65,.36), vec3(.72,.84,1.0), step(.73,vWindowSeed));
  float interiorFade = 1.0 - smoothstep(47.0,85.0,distanceToPane);
  outgoingLight += lightColor * indoorLight * interior * (1.0 - interiorFade) * .16;
  if (interior > .02 && distanceToPane < 85.0) {
    vec3 tangent = normalize(vec3(worldNormal.z, 0.0, -worldNormal.x));
    vec2 sightline = -vec2(dot(eye, tangent), eye.y) / max(.23, facing);
    float detail = 1.0 - smoothstep(18.0, 70.0, distanceToPane);
    vec3 transmitted = windowRoom(vWindowChart, sightline, vWindowSeed, detail, indoorLight, lightColor);
    outgoingLight += transmitted * interior * interiorFade;
  }
}
#endif
`;
