// 光源预算：流畅/均衡/高画质只保留基础环境光（半球光 + 平行光），
// 舞台染色点光与黄昏补光半球光这类「氛围灯」只在电影档挂载；
// 其余档位靠发光材质、灯泡光晕与地面光池贴片表达同样的氛围，省掉逐片元的多光源 BRDF。
// 切档只在 apply() 里发生（不每帧改灯数），避免 three 重新编译全部材质。
const extras = new Set();
let enabled = false;

export function setExtraLights(on) {
  enabled = !!on;
  for (const light of extras) light.visible = enabled;
}

export function registerExtraLight(light) {
  extras.add(light);
  light.visible = enabled;
  return light;
}

export function extraLightsEnabled() {
  return enabled;
}
