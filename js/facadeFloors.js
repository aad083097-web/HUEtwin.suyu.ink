// Storey bands measured in the authored campus model, before world scaling.
// The upper two library levels must also remain lit on the north facade.
const civicEdges = [0, 5, 9.2, 13.5, 17.7, 25.2];
export const FACADE_FLOORS = {
  libraryGlass: {
    // 沿用之前广受好评的经典图书馆分层灯光：干净利落的横向阅览室清冷亮层 + 暗带节奏
    edges: [0, 7.8, 12, 18.6, 25.2, 33, 37, 45.5],
    light: [.32, 0, .35, .37, 0, .41, .37],
    color: [.85, .88, .96],
  },
  administrationGlass: {
    edges: civicEdges,
    light: [.26, .30, .32, .36, .30],
    color: [1, .85, .67],
  },
  conferenceGlass: {
    edges: civicEdges,
    light: [.28, .32, .32, .36, .30],
    color: [1, .89, .75],
  },
  teachingGlass: {
    edges: [0, 4.4, 8.6, 12.8, 17.0, 21.2, 28.0],
    light: [.24, .30, .28, .32, .26, .22],
    color: [1, .87, .68],
  },
};

export const civicFloorLights = {
  administrationGlass: {value:new Float32Array(5)},
  conferenceGlass: {value:new Float32Array(5)},
};

let previousNight;
export function setCivicNight(day, hours) {
  const night=day-(hours<12?1:0);
  if (previousNight===night) return;
  previousNight=night;
  let seed=(Math.imul(night+109,0x85ebca6b)^0x2c9277b5)>>>0;
  const next=()=>{
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/0x100000000;
  };
  const adminCount=next()<.5?2:3;
  for(const [kind,count] of [['administrationGlass',adminCount],['conferenceGlass',5-adminCount]]) {
    const order=[0,1,2,3,4];
    for(let i=order.length-1;i>0;i--) {
      const j=Math.floor(next()*(i+1));
      [order[i],order[j]]=[order[j],order[i]];
    }
    const values=civicFloorLights[kind].value;
    values.fill(0);
    for (const i of order.slice(0,count)) values[i]=FACADE_FLOORS[kind].light[i];
  }
}
setCivicNight(1,22);

const gl = value => value.toFixed(3);

export function facadeFloorShader(kind) {
  const { edges, light, color } = FACADE_FLOORS[kind];
  const floorLevels = light.map((level, i) =>
    `(${civicFloorLights[kind]?`uCivicFloorLight[${i}]`:gl(level)} * step(${gl(edges[i])}, floorY) * (1.0 - step(${gl(edges[i + 1])}, floorY)))`).join(' + ');
  const floorJoints = edges.slice(1, -1).reduce((distance, floor) =>
    `min(${distance}, abs(p.y - ${gl(floor)}))`, '20.0');
  // The library's mullions already exist in the GLB. Only the two civic
  // buildings need extra narrow divisions on their broad, continuous panes.
  // Vertical mullions must filter with fwidth(along): the old edge used
  // fwidth(p.y), so distant horizontal pixels still aliased the 2.85 m period
  // into moiré / sparkle on administration and conference glass.
  const verticalJoints = kind === 'libraryGlass' ? '' : `
      float along = abs(face.x) > abs(face.z) ? p.z : p.x;
      float period = along / 2.85;
      float pillar = abs(fract(period + .5) - .5) * 2.85;
      float pillarFw = fwidth(along);
      float pillarSoft = max(pillarFw * .55, .001);
      float pillarLine = 1.0 - smoothstep(.032, .055 + pillarSoft, pillar);
      // 无论多远都保持竖向幕墙线条清晰可见
      float pillarFade = mix(.62, 1.0, 1.0 - smoothstep(.75, 2.20, pillarFw));
      mullion = max(mullion, pillarLine * pillarFade
        * smoothstep(3.3, 5.7, vWindowChart.z));`;
  return /* glsl */ `
    {
      vec3 p = vFloorPosition;
      // 使用真实几何面法线判断竖直立面，避免 3D 窗盒顶底面法线插值导致图书馆/教学楼夜间大片不亮
      vec3 rawFloorFace = cross(dFdx(vWorldPosFx), dFdy(vWorldPosFx));
      float rawFloorLen = length(rawFloorFace);
      vec3 face = rawFloorLen > 1e-7 ? (rawFloorFace / rawFloorLen) : inverseTransformDirection(normal, viewMatrix);
      float upright = 1.0 - smoothstep(.38, .72, abs(face.y));
      float curtain = step(3.45, vWindowChart.w);
      float floorY = p.y;
      float level = ${floorLevels};
      float edge = min(fwidth(p.y) * .7, .10);
      float slab = (1.0 - smoothstep(.075, .115 + edge, ${floorJoints})) * curtain;
      float mullion = slab;
      ${verticalJoints}
      vec3 lampColor = vec3(${color.map(gl).join(', ')});
      float lighting = smoothstep(.18, .88, uNight);
      ${kind === 'libraryGlass'
        ? 'outgoingLight += lampColor * level * lighting * upright * .45;'
        : `float bayAlong = abs(face.x) > abs(face.z) ? p.z : p.x;
      float baySeedF = fract(sin(floor(bayAlong / 4.2) * 19.7 + floor(p.y / 4.2) * 37.3) * 43758.5453);
      float bayMod = mix(.62, 1.12, baySeedF);
      outgoingLight += lampColor * level * bayMod * lighting * upright * .45;`}
      vec3 frameColor = mix(vec3(.015,.021,.025), vec3(.088,.108,.120), uDay);
      outgoingLight = mix(outgoingLight, frameColor, mullion * upright * .92);
    }
  `;
}
