import * as T from 'three';

const smooth = t => t * t * (3 - 2 * t);
const quint = t => t < .5 ? 16 * t ** 5 : 1 - (-2 * t + 2) ** 5 / 2;
const dampFactor = (lambda, dt) => 1 - Math.exp(-lambda * Math.min(dt, .1));

// 蓝调雨夜电影巡游分镜：世界坐标（Y 向上，+X 东，-Z 北）。
// 外围社区统一采用「由外向内」朝向校园核心取景，让湖面、中轴线与万家灯火充当远景层次。
export const CAMPUS_TOUR_SHOTS = [
  {
    id: 'gate', cn: '校门', en: 'MAIN GATE', dur: 5.5,
    pos: [[-8, 7.8, 426], [-2, 8.6, 392], [0, 9.6, 358]],
    tgt: [[4, 17, 160], [5, 17.5, 145], [6, 18, 130]],
    fov: [34, 37],
  },
  {
    id: 'library', cn: '图书馆', en: 'LIBRARY', dur: 8.5,
    pos: [[20, 5.6, 256], [8, 9.6, 226], [-4, 16, 200], [-14, 22, 186]],
    tgt: [[6.5, 15, 128], [6.5, 16.5, 124], [6.5, 18, 120], [6.5, 19, 118]],
    fov: [37, 33],
  },
  {
    id: 'admin', cn: '行政楼', en: 'ADMINISTRATION BUILDING', dur: 7.5,
    pos: [[-10, 19, 336], [-58, 22, 338], [-106, 18, 324]],
    tgt: [[-60, 10, 279], [-62, 10, 278], [-64, 10, 277]],
    fov: [39, 35],
  },
  {
    id: 'c1', cn: '第一社区', en: 'COMMUNITY 1', dur: 7.0,
    pos: [[-466, 38, -162], [-460, 32, -104], [-446, 27, -48]],
    tgt: [[-372, 9, -124], [-368, 10, -110], [-360, 10, -96]],
    fov: [38, 35],
  },
  {
    id: 'c2', cn: '第二社区', en: 'COMMUNITY 2', dur: 7.0,
    pos: [[-266, 36, -360], [-204, 31, -354], [-138, 26, -340]],
    tgt: [[-204, 9, -276], [-192, 10, -268], [-178, 10, -258]],
    fov: [38, 35],
  },
  {
    id: 'lake', cn: '精工湖', en: 'JINGGONG LAKE', dur: 8.5,
    pos: [[-36, 13.5, -184], [6, 11.5, -192], [44, 10, -188]],
    tgt: [[12, 10, -45], [10, 12, -15], [8, 14, 20]],
    fov: [38, 35],
  },
  {
    id: 'youqin', cn: '有琴亭', en: 'YOUQIN PAVILION', dur: 8.0,
    pos: [[32, 9.2, -196], [39, 8.2, -212], [45, 7.6, -228]],
    tgt: [[69, 7.2, -224], [69, 7.2, -224], [69, 7.4, -224]],
    fov: [36, 30],
  },
  {
    id: 'hill', cn: '情人坡', en: "LOVERS' SLOPE", dur: 8.5,
    pos: [[-18, 29.5, -330], [10, 31, -334], [38, 28.5, -326]],
    tgt: [[14, 21, -296], [14, 19.5, -286], [14, 18, -274]],
    fov: [39, 35],
  },
  {
    id: 'c3', cn: '第三社区', en: 'COMMUNITY 3', dur: 7.0,
    pos: [[292, 36, -364], [235, 31, -358], [175, 27, -346]],
    tgt: [[240, 9, -305], [228, 10, -300], [215, 10, -295]],
    fov: [38, 35],
  },
  {
    id: 'c4', cn: '第四社区', en: 'COMMUNITY 4', dur: 7.0,
    pos: [[466, 37, -56], [464, 32, 8], [454, 28, 70]],
    tgt: [[392, 9, -20], [390, 10, 8], [388, 10, 34]],
    fov: [38, 35],
  },
  {
    id: 'finale', cn: '河北工程大学', en: 'HEBEI UNIVERSITY OF ENGINEERING', dur: 8.5,
    pos: [[-55, 85, 345], [-25, 135, 300], [0, 195, 255]],
    tgt: [[6, 12, -30], [6, 10, -65], [6, 8, -95]],
    fov: [40, 45],
  },
];

function buildSplines(shots) {
  let cursor = 0;
  return shots.map((shot, index) => {
    const posCurve = new T.CatmullRomCurve3(
      shot.pos.map(p => new T.Vector3(...p)),
      false,
      'centripetal',
      .5,
    );
    const tgtCurve = new T.CatmullRomCurve3(
      shot.tgt.map(p => new T.Vector3(...p)),
      false,
      'centripetal',
      .5,
    );
    const start = cursor;
    cursor += shot.dur;
    return { ...shot, index, start, end: cursor, posCurve, tgtCurve };
  });
}

export function createCinematicTour(twin, { onHint, onStop } = {}) {
  const { walk, requestRender } = twin;
  const defaultShots = buildSplines(CAMPUS_TOUR_SHOTS);
  let compiled = defaultShots;
  const duration = () => compiled.at(-1)?.end ?? 0;
  let frameCaption;
  let customStartedAt=null;

  const caption = document.createElement('div');
  caption.id = 'echo-tour-caption';
  caption.className = 'echo-tour-caption';
  caption.hidden = true;
  caption.setAttribute('aria-hidden', 'true');
  caption.innerHTML = '<b></b><i></i>';
  const saveButton = document.createElement('button');
  saveButton.type = 'button';
  saveButton.className = 'echo-reel-save';
  saveButton.textContent = '结束并保存';
  saveButton.hidden = true;
  saveButton.onclick = () => stop();
  document.body.append(caption, saveButton);

  const desiredPos = new T.Vector3();
  const desiredTgt = new T.Vector3();
  const livePos = new T.Vector3();
  const liveTgt = new T.Vector3();

  let active = false;
  let elapsed = 0;
  let currentShotId = '';
  let savedEnv = null;
  let recorder = null;
  let recordTimer = 0;
  let muxCanvas = null;
  let muxCtx = null;

  function applyRainNightMood() {
    const controls = twin.environmentControls;
    if (!controls || savedEnv) return;
    savedEnv = {
      season: controls.season,
      weather: controls.weather,
      hours: twin.time.hours,
      wet: twin.weather.surface.wet,
      wetHold: twin.weather.surface.wetHold,
    };
    const blueHour = 18.85;
    controls.season = 'autumn';
    controls.weather = 'blue';
    twin.time.set(blueHour);
    controls.setTime(blueHour, blueHour);
    twin.season.set('autumn');
    twin.weather.set('blue');
    twin.season.blend.jump();
    twin.weather.blend.jump();
    twin.weather.surface.wet = .94;
    twin.weather.surface.wetHold = 3600;
    twin.applyClimate?.();
  }

  function restoreMood() {
    if (!savedEnv) return;
    const controls = twin.environmentControls;
    const prev = savedEnv;
    savedEnv = null;
    if (controls) {
      const autoHours = twin.automaticEnvironment?.()?.hours ?? prev.hours;
      controls.restore(twin.time.hours, autoHours);
      controls.season = prev.season;
      controls.weather = prev.weather;
    }
    twin.weather.surface.wet = prev.wet;
    twin.weather.surface.wetHold = prev.wetHold;
    twin.updateWorld?.(true);
    twin.applyClimate?.();
  }

  function sampleAt(timeSec) {
    const clamped = T.MathUtils.clamp(timeSec, 0, Math.max(0, duration() - 1e-4));
    const seg = compiled.find(s => clamped >= s.start && clamped < s.end) ?? compiled.at(-1);
    const localT = seg.dur > 0 ? (clamped - seg.start) / seg.dur : 0;
    const easedPos = smooth(T.MathUtils.clamp(localT, 0, 1));
    const localSec = clamped - seg.start;
    let fov = T.MathUtils.lerp(seg.fov[0], seg.fov[1], easedPos);
    let captionSeg = seg;
    let captionTime = localSec;
    if (seg.times) {
      // Both curves share waypoints and time, so there is no pose reset at a landmark.
      const next = seg.times.findIndex(time => time > localSec);
      const index = next < 1 ? seg.times.length-2 : next-1;
      const blend = T.MathUtils.clamp((localSec-seg.times[index])/(seg.times[index+1]-seg.times[index]),0,1);
      const progress = (index+blend)/(seg.times.length-1);
      seg.posCurve.getPoint(progress,desiredPos);
      seg.tgtCurve.getPoint(progress,desiredTgt);
      fov = T.MathUtils.lerp(seg.lenses[index],seg.lenses[index+1],smooth(blend));
      const stop = seg.stops.find(entry=>localSec>=entry.start && localSec<entry.end);
      if (stop?.dolly) {
        const start = seg.times.indexOf(stop.start)/(seg.times.length-1);
        const reference = seg.posCurve.getPoint(start).distanceTo(seg.tgtCurve.getPoint(start));
        const distance = desiredPos.distanceTo(desiredTgt);
        fov = T.MathUtils.radToDeg(2*Math.atan(Math.tan(T.MathUtils.degToRad(19)/2)*reference/Math.max(distance,1e-3)));
      }
      captionSeg = {...seg,cn:stop?.name || '',dur:stop ? stop.end-stop.start : seg.dur};
      captionTime = stop ? localSec-stop.start : localSec;
    } else {
      // 视线目标比机位略微延迟。
      const easedTgt = quint(T.MathUtils.clamp(localT * .96 + .02, 0, 1));
      seg.posCurve.getPointAt(easedPos, desiredPos);
      seg.tgtCurve.getPointAt(easedTgt, desiredTgt);
    }

    // 低频云台呼吸微漂移（收尾大航拍减弱）
    const driftScale = seg.id === 'finale' ? .04 : .11;
    desiredPos.x += Math.sin(clamped * .85) * driftScale;
    desiredPos.y += Math.sin(clamped * 1.25 + 1.1) * driftScale * .55;

    const floor = walk.heightAt?.(desiredPos.x, desiredPos.z);
    if (Number.isFinite(floor)) {
      desiredPos.y = Math.max(desiredPos.y, floor + 1.2 * walk.scale);
    }

    const captionOpacity = captionTime < .45
      ? Math.max(0, (captionTime - .12) / .33)
      : Math.min(1, Math.max(0, (captionSeg.dur - captionTime - .2) / .65));

    return { seg:captionSeg, fov, localSec, captionOpacity };
  }

  function updateCaption(seg, opacity) {
    if (caption.children[0].textContent !== seg.cn) {
      caption.children[0].textContent = seg.cn;
      caption.children[1].textContent = seg.en;
    }
    caption.hidden = false;
    caption.style.opacity = opacity.toFixed(3);
  }

  function drawMuxFrame(seg, captionOpacity) {
    if (!recorder || recorder.state !== 'recording' || !muxCanvas || !muxCtx) return;
    const src = walk.canvas;
    if (!src.width || !src.height) return;
    // The game changes render resolution dynamically. Keep the encoder's frame size fixed.
    const w = muxCanvas.width, h = muxCanvas.height;
    const scale = Math.min(w / src.width, h / src.height);
    const dw = Math.round(src.width * scale), dh = Math.round(src.height * scale);
    muxCtx.fillStyle = '#000';
    muxCtx.fillRect(0, 0, w, h);
    muxCtx.drawImage(src, Math.floor((w-dw)/2), Math.floor((h-dh)/2), dw, dh);
    if (captionOpacity > .02) {
      muxCtx.save();
      muxCtx.globalAlpha = captionOpacity;
      const x = Math.round(w * .038);
      const yBottom = Math.round(h * .922);
      const cnSize = Math.round(h * .048);
      const enSize = Math.round(h * .017);
      muxCtx.shadowColor = 'rgba(0, 0, 0, 0.58)';
      muxCtx.shadowBlur = Math.round(h * .012);
      muxCtx.shadowOffsetY = 2;
      muxCtx.fillStyle = 'rgba(255, 255, 255, 0.92)';
      muxCtx.fillRect(x, yBottom - cnSize - enSize - Math.round(h * .042), Math.round(h * .056), Math.max(2, Math.round(h * .003)));
      muxCtx.font = `600 ${cnSize}px "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif`;
      muxCtx.fillStyle = '#ffffff';
      muxCtx.fillText(seg.cn, x, yBottom - enSize - Math.round(h * .016));
      muxCtx.font = `500 ${enSize}px "PingFang SC", "Helvetica Neue", sans-serif`;
      muxCtx.fillStyle = 'rgba(255, 255, 255, 0.86)';
      muxCtx.fillText(seg.en.split('').join(' '), x, yBottom);
      muxCtx.restore();
    }
  }

  function stopRecording(cancelled = false) {
    if (!recorder) return;
    const rec = recorder;
    recorder = null;
    saveButton.hidden = true;
    rec._cancelled = cancelled;
    if (rec.state !== 'inactive') rec.stop();
  }

  function start(camera, { withMood = true, record = false, shots } = {}) {
    if (!camera) return;
    compiled = shots ? buildSplines(shots) : defaultShots;
    frameCaption = null;
    customStartedAt = null;
    active = true;
    elapsed = 0;
    currentShotId = '';
    if (withMood) applyRainNightMood();
    const { seg, fov, captionOpacity } = sampleAt(0);
    currentShotId = seg.id;
    frameCaption = {seg, captionOpacity};
    livePos.copy(desiredPos);
    liveTgt.copy(desiredTgt);
    camera.position.copy(livePos);
    camera.up.set(0, 1, 0);
    camera.lookAt(liveTgt);
    camera.fov = fov;
    camera.updateProjectionMatrix();
    updateCaption(seg, captionOpacity);
    document.body.classList.add('echo-camera-shot', 'echo-tour-playing');

    if (record) {
      try { beginMediaRecorder(Boolean(shots)); }
      catch (error) {
        stop({ silent: true });
        onHint?.(error.message || '视频录制无法启动，请重试。');
        return false;
      }
    }
    else onHint?.('电影巡游已开启 · [ / ] 切机位 · R 录制短片 · 移动或 G 接管', { duration: 3200 });
    requestRender(3);
  }

  function beginMediaRecorder(custom) {
    if (typeof MediaRecorder === 'undefined' || !HTMLCanvasElement.prototype.captureStream) {
      throw new Error('当前浏览器不支持录制，请用 Chrome、Edge 或 Safari 打开。');
    }
    stopRecording(true);
    muxCanvas = document.createElement('canvas');
    muxCanvas.width = Math.max(2, Math.floor((walk.canvas.width || 1920)/2)*2);
    muxCanvas.height = Math.max(2, Math.floor((walk.canvas.height || 1080)/2)*2);
    muxCtx = muxCanvas.getContext('2d');
    const candidates = [
      { mime: 'video/mp4;codecs=avc1.420028', ext: 'mp4' },
      { mime: 'video/mp4', ext: 'mp4' },
      { mime: 'video/webm;codecs=vp9', ext: 'webm' },
      { mime: 'video/webm', ext: 'webm' },
    ];
    const mime = candidates.find(c => MediaRecorder.isTypeSupported(c.mime))?.mime || '';
    const stream = muxCanvas.captureStream(30);
    const chunks = [];
    let rec;
    try {
      rec = new MediaRecorder(stream, {
        ...(mime ? { mimeType: mime } : {}),
        videoBitsPerSecond: 16_000_000,
      });
      rec.start(250);
    } catch (error) {
      stream.getTracks().forEach(track => track.stop());
      throw error;
    }
    rec.ondataavailable = e => { if (e.data?.size > 0) chunks.push(e.data); };
    rec.onstop = () => {
      stream.getTracks().forEach(track => track.stop());
      if (rec._cancelled) return;
      if (!chunks.length) { onHint?.('没有录到画面，请保持页面在前台后重试。'); return; }
      const type = rec.mimeType || chunks[0].type || mime || 'video/webm';
      const ext = type.startsWith('video/mp4') ? 'mp4' : 'webm';
      const blob = new Blob(chunks, { type });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `校园回声-${custom ? '自选运镜' : '雨夜电影巡游'}.${ext}`;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 15_000);
      onHint?.(`电影短片已导出（${ext.toUpperCase()}）`, { duration: 4200 });
    };
    rec.onerror = () => {
      if (recorder !== rec) return;
      stopRecording(true);
      stream.getTracks().forEach(track => track.stop());
      stop({ silent: true });
      onHint?.('录制中断，请重试。');
    };
    recorder = rec;
    if (custom) saveButton.textContent = compiled[0].times?'一镜到底 · 结束并保存':`镜头 1/${compiled.length} · 结束并保存`;
    saveButton.hidden = !custom;
    recordTimer = 0;
    onHint?.(custom ? '正在录制自选镜头，完成后自动下载。按 R 可提前保存。' : '正在录制雨夜电影巡游… 再次按 R 可提前结束并保存', { duration: 3600 });
  }

  function stop({ restore = true, silent = false } = {}) {
    const wasRecording = Boolean(recorder);
    stopRecording(false);
    if (!active) {
      if (restore) restoreMood();
      return;
    }
    active = false;
    currentShotId = '';
    caption.hidden = true;
    caption.style.opacity = '0';
    document.body.classList.remove('echo-camera-shot', 'echo-tour-playing');
    if (restore) restoreMood();
    onStop?.();
    if (!silent && !wasRecording) onHint?.('已退出电影巡游，恢复自由飞行', { duration: 2200 });
    requestRender(2);
  }

  function jumpShot(delta, camera) {
    if (!active || !camera || compiled.length<2) return;
    const idx = compiled.findIndex(s => s.id === currentShotId);
    const next = compiled[(Math.max(0, idx) + delta + compiled.length) % compiled.length];
    elapsed = next.start;
    if (customStartedAt!==null) customStartedAt=performance.now();
    currentShotId = '';
    tick(0, camera, true);
    onHint?.(`机位 ${next.index + 1}/${compiled.length} · ${next.cn}`, { duration: 1800 });
  }

  // 供确定性逐帧离线渲染直接调用（无帧率依赖）
  function seek(timeSec, camera) {
    if (!camera) return null;
    if (savedEnv) twin.weather.surface.wet = .94;
    const { seg, fov, captionOpacity } = sampleAt(timeSec);
    currentShotId = seg.id;
    livePos.copy(desiredPos);
    liveTgt.copy(desiredTgt);
    camera.position.copy(livePos);
    camera.up.set(0, 1, 0);
    camera.lookAt(liveTgt);
    camera.fov = fov;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    updateCaption(seg, captionOpacity);
    requestRender(3);
    return { seg, fov, captionOpacity, totalDuration: duration() };
  }

  function tick(dt, camera, snap = false) {
    if (!active || !camera) return false;
    if (savedEnv) {
      twin.weather.surface.wet = .94;
      twin.weather.surface.wetHold = 3600;
    }
    if (customStartedAt===null) elapsed+=dt;
    else {
      const now=performance.now();
      // Keep every shot on slower GPUs, even if a frame takes longer than a cut.
      elapsed+=Math.min(.25,(now-customStartedAt)/1000);
      customStartedAt=now;
    }
    if (elapsed >= duration()) {
      stop({ restore: true, silent: Boolean(recorder) });
      return true;
    }
    const { seg, fov, captionOpacity } = sampleAt(elapsed);
    const cut = snap || seg.id !== currentShotId;
    if (recorder && compiled!==defaultShots && cut) saveButton.textContent=
      `镜头 ${seg.index+1}/${compiled.length} · 结束并保存`;
    currentShotId = seg.id;
    if (cut || seg.times) {
      livePos.copy(desiredPos);
      liveTgt.copy(desiredTgt);
    } else {
      livePos.lerp(desiredPos, dampFactor(5.2, dt));
      liveTgt.lerp(desiredTgt, dampFactor(3.8, dt));
    }
    camera.position.copy(livePos);
    camera.up.set(0, 1, 0);
    camera.lookAt(liveTgt);
    camera.fov = cut || seg.times ? fov : T.MathUtils.damp(camera.fov, fov, 6, dt);
    camera.updateProjectionMatrix();
    updateCaption(seg, captionOpacity);

    if (recorder) {
      recordTimer += dt;
      if (recordTimer >= 1 / 30) {
        recordTimer %= 1 / 30;
        frameCaption = {seg, captionOpacity};
      }
    }
    requestRender(2);
    return true;
  }

  return {
    start,
    afterRender() {
      if (!frameCaption) return;
      if (recorder && compiled!==defaultShots && customStartedAt===null) customStartedAt=performance.now();
      drawMuxFrame(frameCaption.seg, frameCaption.captionOpacity);
      frameCaption = null;
    },
    stop,
    tick,
    seek,
    jumpShot,
    toggle(camera) {
      if (active) stop();
      else start(camera, { withMood: true, record: false });
    },
    toggleRecord(camera) {
      if (recorder) stop();
      else start(camera, { withMood: true, record: true });
    },
    get active() { return active; },
    get recording() { return Boolean(recorder); },
    get totalDuration() { return duration(); },
    shots: compiled,
  };
}
