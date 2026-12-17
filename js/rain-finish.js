import * as T from 'three';
import { artMode } from './campus-art.js';

// Kept separate from isWindowGlass: a skylight or glass safety rail reflects
// the surroundings but must never acquire an interior or a row of lit rooms.
export function isReflector(name = '') {
  return /玻璃|蓝灰幕墙|天窗|内嵌窗|航拍窗扇|门卫窗|弧面采光板|^校园材质 63$|\b(?:glass|glazing|windshield)\b/i.test(name)
    && !/窗框|压条|窗台|百叶|铝框|窗套|金属边/.test(name);
}

export const rainUniforms = {
  rainCube: { value: null }, rainCenter: { value: new T.Vector3() },
  rainRoad: { value: null }, rainVP: { value: new T.Matrix4() },
  rainStrength: { value: 0 }, rainReady: { value: 0 },
};

const pane = /* glsl */ `
uniform samplerCube rainCube;
uniform vec3 rainCenter;
uniform float rainReady;
vec3 paneReflection(vec3 ray, vec3 position) {
  // Correct parallax for near panes without pulling distant reflections
  // around as the observer passes a pillar.
  vec3 offset = position - rainCenter;
  return textureCube(rainCube,ray + offset / (44. + length(offset)*1.8)).rgb;
}
`;
export const rainDecl = /* glsl */ `
#if defined(IS_WINDOW_GLASS) || defined(IS_RAIN_GLASS)
  ${pane}
#elif defined(IS_NIGHT_GROUND) || defined(IS_PLAZA) || defined(IS_PAVING) || defined(IS_ASPHALT)
  uniform sampler2D rainRoad;
  uniform mat4 rainVP;
  uniform float rainStrength;
#endif
`;

export const rainFinish = /* glsl */ `
if (uCampusArt > 2.5) {
  vec3 N = inverseTransformDirection(normal,viewMatrix);
  vec3 V = normalize(cameraPosition-vWorldPosFx);
  float angle = clamp(abs(dot(N,V)),0.,1.);
  float dark = smoothstep(.04,.96,uNight);
  #if defined(IS_WINDOW_GLASS) || defined(IS_RAIN_GLASS)
    if (rainReady > .5) {
      // Snell's interface: a second, uncoated layer catches the rim.
      float rim = pow(1.-angle,4.);
      vec3 R = reflect(-V,N);
      vec3 mirrored = paneReflection(R,vWorldPosFx);
      vec3 skyFilm = mix(vec3(.086,.175,.264),vec3(.053,.091,.177),dark);
      float lit = smoothstep(.13,.74,dot(outgoingLight,vec3(.24,.65,.11)));
      float spec = pow(max(dot(R,uBuildingSunDir),0.),330.)*uDay;
      vec3 backing = outgoingLight * mix(.58,.92,lit*dark);
      vec3 film = skyFilm * (.36+.47*smoothstep(-.32,.38,R.y));
      float coat = mix(.48,.91,rim)*(1.-.37*lit*dark);
      outgoingLight = backing*(1.-.66*coat) + film + mirrored*coat*vec3(.88,.98,1.09);
      outgoingLight += vec3(1.,.93,.77)*spec*.72;
      #ifdef IS_WINDOW_GLASS
        outgoingLight += dark*lit*vec3(.13,.067,.018);
      #endif
      #if defined(IS_RAIN_GLASS) && !defined(IS_WINDOW_GLASS)
        diffuseColor.a = max(diffuseColor.a,.26+.51*rim);
      #endif
    }
  #elif defined(IS_NIGHT_GROUND) || defined(IS_PLAZA) || defined(IS_PAVING) || defined(IS_ASPHALT)
    float coat = max(dark,uWet*.85) * smoothstep(.75,.97,abs(N.y))
      * (1.-max(uWinterCover,uSnow)) * rainStrength;
    if (coat > .001) {
      vec4 projected = rainVP*vec4(vWorldPosFx,1.);
      vec2 uv = .5+.5*projected.xy/max(.001,projected.w);
      vec2 margin = min(uv,1.-uv);
      float edge = smoothstep(.002,.055,min(margin.x,margin.y));
      vec2 p = vWorldPosFx.xz;
      float pool = smoothstep(.18,.86,fxNoise(p*.26)+.12*fxNoise(p*1.5));
      float rough = 1.-pool;
      float grain = fxNoise(p*vec2(4.6,16.1));
      float ripple = (grain-.5) * (.005+.016*rough);
      uv += vec2((fxNoise(p*1.77)-.5)*.0026,ripple);
      vec2 blur = vec2(.0007,.003+.007*rough);
      vec3 mirror = texture2D(rainRoad,uv).rgb*.50
        + (texture2D(rainRoad,uv-blur).rgb+texture2D(rainRoad,uv+blur).rgb)*.25;
      float grazing = pow(1.-angle,2.);
      float weight = (.20+.27*pool+.28*grazing)*coat*edge;
      outgoingLight *= 1.-.21*coat;
      outgoingLight += vec3(.037,.059,.115)*dark*coat*(.80+.28*grain);
      outgoingLight = mix(outgoingLight,mirror*vec3(.91,.99,1.12),weight);
    }
  #elif defined(IS_WATER)
    outgoingLight += vec3(.018,.033,.073)*dark*(1.-uIce);
  #elif defined(IS_VEG)
    outgoingLight += diffuseColor.rgb*vec3(.086,.129,.184)*dark;
  #else
    // Retain the brick colour under cool light. Do not tint lamp emissives.
    float wall = 1.-smoothstep(.22,.68,abs(N.y));
    vec3 fill = mix(vec3(.041,.053,.098),vec3(.019,.020,.046),wall);
    outgoingLight += dark * (fill + diffuseColor.rgb*vec3(.16,.14,.21));
  #endif
}
`;

// Transparent game props have no window chart. Apply only the thin film.
export function coatGlass(material) {
  const compile = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + '-rain-pane';
  material.onBeforeCompile = function(shader,renderer) {
    compile.call(this,shader,renderer);
    Object.assign(shader.uniforms,rainUniforms,{uCampusArt:artMode});
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uCampusArt;\n'+pane)
      .replace('#include <opaque_fragment>',`
        if (uCampusArt>2.5 && rainReady>.5) {
          vec3 V = inverseTransformDirection(normalize(vViewPosition),viewMatrix);
          vec3 N = inverseTransformDirection(normal,viewMatrix);
          float rim = pow(1.-clamp(abs(dot(N,V)),0.,1.),4.);
          vec3 reflection = paneReflection(reflect(-V,N), cameraPosition-V*length(vViewPosition));
          outgoingLight = mix(outgoingLight,reflection,.54+.37*rim);
          diffuseColor.a = max(diffuseColor.a,.23+.46*rim);
        }
        #include <opaque_fragment>`);
  };
  return material;
}
