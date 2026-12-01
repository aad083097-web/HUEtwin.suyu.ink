import { patchMaterial } from './materialFx.js';

export const LIBRARY_PREVIEW_POSE = { x: 111, z: 418, height: 91, bearing: 332, pitch: -15.5 };

const BRICK = 'brick';
const GLASS = 'glass';
const ROOF = 'roof';
const STONE = 'stone';
const FINISHES = {
  '图书馆__明亮橙砖墙': [BRICK, '#ffdec5', .83, 0],
  '图书馆__图书馆陶板接缝': [BRICK, '#cfad98', .85, 0],
  '图书馆__图书馆蓝灰幕墙': [GLASS, '#223e50', .21, .37],
  '图书馆__图书馆窗框': ['', '#42474c', .43, .35],
  '图书馆__图书馆屋顶压缝': ['', '#54535a', .87, 0],
  '图书馆__浅灰屋面': [ROOF, '#747174', .89, 0],
  '图书馆__浅色铺装': [STONE, '#a8a5a2', .86, 0],
  '图书馆__灰色金属': ['', '#656971', .36, .47],
  'library_square__图书馆广场浅灰石砖': [STONE, '#b4afa8', .85, 0],
  'library_square__图书馆广场深灰铺装': [STONE, '#7a7773', .88, 0],
  'library_square__图书馆广场石砖细缝': ['', '#85817f', .93, 0],
};

const COMMON = /* glsl */ `
  float finishSeam(vec2 p, float width) {
    vec2 edge = abs(fract(p + .5) - .5);
    vec2 pixel = fwidth(p);
    vec2 aa = clamp(pixel, vec2(.001), vec2(.15));
    vec2 inside = smoothstep(vec2(width) - aa, vec2(width) + aa, edge);
    return (1.0 - inside.x * inside.y) * (1.0 - smoothstep(.13, .46, max(pixel.x, pixel.y)));
  }

  vec3 finishBump(vec3 n, vec3 position, float height) {
    vec3 x = dFdx(position), y = dFdy(position);
    vec3 u = cross(y, n), v = cross(n, x);
    float det = dot(x, u);
    return normalize(max(abs(det), 1e-8) * n - sign(det) * (dFdx(height) * u + dFdy(height) * v));
  }
`;

const SURFACES = {
  [BRICK]: /* glsl */ `
    vec3 face = inverseTransformDirection(normal, viewMatrix);
    vec2 wall = abs(face.x) > abs(face.z) ? vWorldPosFx.zy : vWorldPosFx.xy;
    if (abs(face.y) > .75) wall = vWorldPosFx.xz;
    vec2 p = wall / vec2(.23, .075);
    p.x += mod(floor(p.y), 2.0) * .5;
    float seam = finishSeam(p, .052);
    float detail = 1.0 - smoothstep(14.0, 43.0, distance(cameraPosition, vWorldPosFx));
    float brickShade = mix(.87, 1.13, fxHash(floor(p)));
    float mottling = mix(.82, 1.15, fxNoise(wall * .66)) * mix(.88, 1.1, fxNoise(wall * 3.5));
    float damp = .79 + .21 * smoothstep(.1, 3.6, vWorldPosFx.y - uGround);
    float grain = fxNoise(wall * 66.0);
    float ceramic = dot(diffuseColor.rgb, vec3(.2126, .7152, .0722));
    diffuseColor.rgb = mix(diffuseColor.rgb, ceramic * vec3(1.23, .96, .84), .24);
    diffuseColor.rgb *= mottling * damp * mix(1.0, brickShade * (1.0 - .30 * seam) * mix(.90, 1.10, grain), detail);
    float brickHeight = detail * (.0030 * (1.0 - seam) + .0015 * grain);
    normal = finishBump(normal, -vViewPosition, brickHeight);
  `,
  [ROOF]: /* glsl */ `
    vec2 world = vWorldPosFx.xz;
    vec2 panel = world / vec2(2.25, 1.62);
    panel.x += .5 * mod(floor(panel.y), 2.0);
    float seam = finishSeam(panel, .018);
    vec2 pixel = fwidth(panel);
    float variation = 1.0 - smoothstep(.16, .8, max(pixel.x, pixel.y));
    float sheet = mix(.5, fxHash(floor(panel)), variation);
    float weathered = fxNoise(world * .084) * .62 + fxNoise(world * .42) * .38;
    float grit = fxNoise(world * 22.0);
    float closeUp = 1.0 - smoothstep(28.0, 85.0, distance(cameraPosition, vWorldPosFx));
    diffuseColor.rgb *= mix(.79, 1.22, weathered) * mix(.86, 1.17, sheet) * (1.0 - .24 * seam);
    diffuseColor.rgb *= mix(1.0, mix(.84, 1.16, grit), closeUp);
    roughnessFactor = clamp(roughnessFactor + (sheet - .5) * .12, .5, .98);
    float roofHeight = closeUp * (.009 * (1.0 - seam) + .003 * grit);
    normal = finishBump(normal, -vViewPosition, roofHeight);
  `,
  [STONE]: /* glsl */ `
    vec3 face = inverseTransformDirection(normal, viewMatrix);
    vec2 world = abs(face.y) > .62 ? vWorldPosFx.xz : (abs(face.x) > abs(face.z) ? vWorldPosFx.zy : vWorldPosFx.xy);
    vec2 p = world / vec2(.83, .63);
    float seam = finishSeam(p, .018);
    vec2 block = floor(p);
    vec2 pixel = fwidth(p);
    float variation = 1.0 - smoothstep(.19, .85, max(pixel.x, pixel.y));
    float stone = mix(.5, fxHash(block), variation);
    float longRun = fxHash(floor((block + vec2(1.0, 0.0)) / vec2(5.0, 3.0)));
    float broadStain = mix(.87, 1.12, fxNoise(world * .22));
    float grain = fxNoise(world * 24.0);
    float closeUp = 1.0 - smoothstep(20.0, 72.0, distance(cameraPosition, vWorldPosFx));
    vec3 tileTint = mix(vec3(.87, .94, 1.01), vec3(1.12, 1.05, .94), stone);
    diffuseColor.rgb *= tileTint * mix(.84, 1.15, stone) * broadStain * (1.0 - .24 * seam);
    diffuseColor.rgb *= mix(1.0, .82, step(.79, longRun)) * mix(1.0, mix(.86, 1.14, grain), closeUp);
    roughnessFactor = clamp(roughnessFactor + (stone - .5) * .13, .5, .96);
    float stoneHeight = closeUp * (.009 * (1.0 - seam) + .003 * grain);
    normal = finishBump(normal, -vViewPosition, stoneHeight);
  `,
  [GLASS]: /* glsl */ `
    vec3 face = inverseTransformDirection(normal, viewMatrix);
    vec3 viewDir = normalize(cameraPosition - vWorldPosFx);
    vec2 pane = vec2(dot(vWorldPosFx.xz, vec2(-face.z, face.x)) / 1.42, vWorldPosFx.y / 1.62);
    float shade = fxHash(floor(pane));
    float distanceFade = 1.0 - smoothstep(.18, .6, max(fwidth(pane.x), fwidth(pane.y)));
    vec3 reflection = reflect(-viewDir, face);
    float clouds = fxNoise(reflection.xz * 5.5 + reflection.y * 4.1);
    float horizon = smoothstep(-.13, .27, reflection.y);
    float fresnel = pow(1.0 - clamp(dot(face, viewDir), 0.0, 1.0), 2.0);
    diffuseColor.rgb *= mix(1.0, mix(.76, 1.23, shade), distanceFade);
    roughnessFactor = clamp(roughnessFactor + (shade - .5) * .14, .12, .35);
    vec3 skyColor = mix(vec3(.107, .169, .225), vec3(.43, .55, .63), smoothstep(.45, .82, clouds));
    vec3 mirrored = mix(vec3(.060, .093, .122), skyColor, horizon);
    totalEmissiveRadiance += mirrored * uDay * mix(.43, .77, fresnel) * mix(.87, 1.18, shade);
  `,
};

export function applyLibraryPreview(model) {
  const materials = new Map();
  model.traverse(mesh => {
    if (!mesh.isMesh) return;
    const name = mesh.userData.name || mesh.parent?.userData.name || mesh.name;
    if (!Object.hasOwn(FINISHES, name)) return;
    const [surface, color, roughness, metalness] = FINISHES[name];

    const finish = source => {
      const key = name + ':' + source.id;
      if (materials.has(key)) return materials.get(key);
      const material = source.clone();
      delete material.userData.fxPatched;
      material.color.set(color);
      material.roughness = roughness;
      material.metalness = metalness;
      if (surface === BRICK) material.bumpScale = .022;
      if (surface === ROOF) material.map = null;
      if (surface === GLASS) material.envMapIntensity = 1.6;
      patchMaterial(material, surface === GLASS ? 'libraryGlass' : 'base');
      if (surface) {
        const compile = material.onBeforeCompile;
        material.onBeforeCompile = (shader, renderer) => {
          compile(shader, renderer);
          shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\n' + COMMON)
            .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n{\n' + SURFACES[surface] + '\n}');
        };
        material.customProgramCacheKey = () => 'library-preview-' + surface;
      }
      material.name = '图书馆样板 · ' + source.name;
      materials.set(key, material);
      return material;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(finish) : finish(mesh.material);
  });
}
