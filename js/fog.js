// 雾的写法改一下：让朝向太阳的一侧带上太阳的暖色（日落时远山朝日一侧泛橙，背日一侧偏蓝），这是大气透视里最能看出“真实”的一点。
// 做法：直接替换 three 内置的 fog 着色器片段，所有带雾的材质（标准材质、自写 ShaderMaterial、点精灵）自动生效。
// 三个新 uniform（uFogSunDir / uFogSunColor / uFogSunK）由 materialFx.js 里的共享对象提供；没挂上的材质它们默认是 0，等于没有这一项。
// 必须在任何材质编译之前执行（main.js 第一行引入）。
import { ShaderChunk } from 'three';

// 手电、车灯、舞台灯保持挂载，避免开关时重新编译全部材质。
// 灯色是 uniform，整批像素可一起跳过零强度灯的衰减、阴影和 BRDF。
// 仅匹配当前 Three 的完整直射光代码段，升级后结构变化则保留默认实现。
ShaderChunk.lights_fragment_begin = ShaderChunk.lights_fragment_begin.replace(
  /((spotLight|pointLight) = \2s\[ i \];)([^{}]*?RE_Direct\([^;]+;)/g,
  (_, assignment, light, shading) =>
    `${assignment}\n\t\tif (any(notEqual(${light}.color, vec3(0.0)))) {${shading}\n\t\t}`
);

ShaderChunk.fog_pars_vertex = /* glsl */ `
#ifdef USE_FOG
  varying float vFogDepth;
  varying vec3 vFogDir;
#endif`;

ShaderChunk.fog_vertex = /* glsl */ `
#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vFogDir = (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz;      // 视线方向（世界坐标）：行向量乘矩阵 = 乘以转置 = 视图旋转的逆
#endif`;

ShaderChunk.fog_pars_fragment = /* glsl */ `
#ifdef USE_FOG
  uniform vec3 fogColor;
  varying float vFogDepth;
  varying vec3 vFogDir;
  uniform vec3 uFogSunDir, uFogSunColor;
  uniform float uFogSunK;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
#endif`;

ShaderChunk.fog_fragment = /* glsl */ `
#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp(-fogDensity * fogDensity * dot(vFogDir, vFogDir));
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
  #endif
  float fogSun = pow( max( dot( normalize( vFogDir ), uFogSunDir ), 0.0 ), 6.0 ) * uFogSunK;
  gl_FragColor.rgb = mix( gl_FragColor.rgb, mix( fogColor, uFogSunColor, fogSun ), fogFactor );
#endif`;
