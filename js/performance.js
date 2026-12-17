import { Vector2 } from 'three';
import { viewportScale, MODE_SHORT_SIDE, RENDER_RESOLUTION } from './render-scale.mjs?v=20261217-jlu17';
import { createPerformance, MODE_NAMES, QUALITY_MODES, DEFAULT_MODE } from './quality-adaptive.mjs?v=20261217-jlu17';

export { createPerformance, MODE_NAMES, MODE_SHORT_SIDE, QUALITY_MODES, DEFAULT_MODE };

/** 最近一次因 GPU 上限被夹住的比例，供调试/回报；未被夹则为 null。 */
export let lastScaleClamp = null;

export function resizeRenderer(renderer, targetShortSide) {
  const gl = renderer.getContext();
  const maxBuf = Math.min(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),gl.getParameter(gl.MAX_TEXTURE_SIZE));
  const target = targetShortSide * RENDER_RESOLUTION;
  const wanted = viewportScale(innerWidth,innerHeight,devicePixelRatio,target);
  const scale = viewportScale(innerWidth,innerHeight,devicePixelRatio,target,maxBuf);
  lastScaleClamp = wanted > scale ? {wanted,used:scale,maxBuf,css:[innerWidth,innerHeight]} : null;
  const current = renderer.getSize(new Vector2());
  if (renderer.getPixelRatio() === scale && current.x === innerWidth && current.y === innerHeight) return;
  renderer.setDrawingBufferSize(innerWidth, innerHeight, scale);
}
