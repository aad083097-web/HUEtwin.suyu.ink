// 校园图鉴：照片收集、称号、拍摄挑战与「第一卷 · 显影」副本的规则。
// 这一层只管数据，界面在 menus.js，照片存在 IndexedDB（photo.js）。
import { SEASON_LABELS } from '../campus-clock.mjs';

export const CODEX_KEY = 'campus-echo-codex-v1';
export const shotPhotoKey = id => 'codex-shot-' + id;
export const realPhotoKey = key => 'codex-real-' + key;
export const stagePhotoKey = id => 'codex-stage-' + id;

export const VOLUME = {
  id: 'reel-1',
  name: '第一卷 · 显影',
  note: '六格底片，一栋一栋拍下来，拍齐了副本才点亮。',
  frames: [
    { id: 'gate', name: '南门', hint: '中轴最南端的入口' },
    { id: 'library', name: '图书馆', hint: '有台阶和对称广场的那栋' },
    { id: 'j01', name: 'J01 教学楼', hint: '红砖立面与南入口步桥' },
    { id: 'lake', name: '精工湖', hint: '能同时看见水面和湖心岛的南岸' },
    { id: 'stadium', name: '体育中心', hint: '校园西南的椭圆看台' },
    { id: 'hill', name: '情人坡', hint: '北侧缓缓抬高的坡路' },
  ],
};

// 猫毛色在界面上的小色块，没配到的按灰处理。
export const COAT_COLORS = {
  狸花白: '#c9b79c', 黑猫: '#2f3034', 纯白猫: '#f1ede6', 银虎斑: '#b7bcc2',
  深棕虎斑: '#6b543f', 黑白燕尾服: '#33363a', 奶油白: '#e8d7bb', 棕重点色: '#8b6b52',
  灰重点色: '#8e8c93', 三花: '#d8a978', 蓝灰猫: '#9aa3ad', 金棕豹纹: '#c08a4e',
  熊猫花: '#dfd8cf', 棕白: '#a8804f', 浅橘虎斑: '#d99a63',
  低多边形黑猫: '#31343a', 低多边形灰猫: '#a9adb4', 低多边形橘猫: '#e0a267', 低多边形白猫: '#f0ece5',
};

export const emptyCodex = () => ({ v: 1, shots: {}, animals: {}, real: {}, challenges: {}, titles: {}, volume: null });

const object = value => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});

export function normalizeCodex(raw) {
  if (!raw || typeof raw !== 'object') return emptyCodex();
  return {
    v: 1,
    shots: object(raw.shots),
    animals: object(raw.animals),
    real: object(raw.real),
    challenges: object(raw.challenges),
    titles: object(raw.titles),
    volume: Number.isFinite(raw.volume) ? raw.volume : null,
  };
}

export function readCodex() {
  try {
    return normalizeCodex(JSON.parse(localStorage.getItem(CODEX_KEY) || 'null'));
  } catch { return emptyCodex(); }
}

export function writeCodex(data) {
  try { localStorage.setItem(CODEX_KEY, JSON.stringify(normalizeCodex(data))); return true; }
  catch { return false; }
}

export const shotList = data => Object.entries(data.shots).map(([id, shot]) => ({ id, ...shot }));

export function codexStats(data, places = []) {
  const shots = shotList(data);
  const ids = new Set(shots.map(shot => shot.id));
  const landmarks = VOLUME.frames.filter(frame => ids.has(frame.id)).length;
  const seasons = new Set();
  for (const shot of shots) for (const season of shot.seasons || (shot.season ? [shot.season] : [])) seasons.add(season);
  const teaching = places.filter(place => place.category === '教学科研');
  return {
    shots: shots.length,
    places: places.length,
    landmarks,
    volume: VOLUME.frames.length,
    seasons: [...seasons],
    animals: Object.keys(data.animals).length,
    real: Object.keys(data.real).length,
    challenges: Object.keys(data.challenges).length,
    teaching: teaching.filter(place => ids.has(place.id)).length,
    teachingTotal: teaching.length,
    night: shots.some(shot => Number.isFinite(shot.hours) && (shot.hours >= 19 || shot.hours < 6)),
  };
}

const sameSeasons = max => ({ data }) => Object.values(data.shots)
  .some(shot => new Set([...(shot.seasons || []), shot.season].filter(Boolean)).size >= max);

export const PHOTO_CHALLENGES = [
  { id: 'night-library', name: '夜里的图书馆', hint: '19 点以后拍一张图书馆',
    test: ({ data }) => shotList(data).some(shot => shot.name === '图书馆' && Number.isFinite(shot.hours) && (shot.hours >= 19 || shot.hours < 6)) },
  { id: 'rain-lake', name: '雨天精工湖', hint: '下雨时拍一张精工湖',
    test: ({ data }) => shotList(data).some(shot => shot.name === '精工湖' && /^rain/.test(shot.weather || '')) },
  { id: 'snow-gate', name: '雪落南门', hint: '下雪时拍一张南门',
    test: ({ data }) => shotList(data).some(shot => shot.name === '南门' && /^snow/.test(shot.weather || '')) },
  { id: 'one-building-four-seasons', name: '一栋楼的四季', hint: '同一个地方拍到春、夏、秋、冬',
    test: sameSeasons(4) },
  { id: 'teaching-tour', name: '教学区巡礼', hint: '拍齐所有教学科研楼',
    test: ({ stats }) => stats.teachingTotal > 0 && stats.teaching >= stats.teachingTotal },
  { id: 'strays', name: '校园生灵', hint: '收录 3 种猫狗的毛色',
    test: ({ stats }) => stats.animals >= 3 },
  { id: 'reel-one', name: '第一卷显影', hint: '拍齐副本「第一卷」的六格底片',
    test: ({ stats }) => stats.landmarks >= stats.volume },
];

// goal 返回 [已有, 需要]，称号按这个进度点亮。
export const TITLES = [
  { id: 'first-shot', name: '初摄', desc: '拍下第一张校园照片', goal: stats => [stats.shots, 1] },
  { id: 'recorder', name: '校园记录者', desc: '拍到 8 个不同的地方', goal: stats => [stats.shots, 8] },
  { id: 'dev', name: '显影师', desc: '点亮副本「第一卷 · 显影」', goal: stats => [stats.landmarks, stats.volume] },
  { id: 'cat-person', name: '铲屎官', desc: '收录 3 种猫狗', goal: stats => [stats.animals, 3] },
  { id: 'mirror', name: '照镜子的人', desc: '上传 3 张现实照片做对照', goal: stats => [stats.real, 3] },
  { id: 'rider', name: '挑战者', desc: '完成一次校园挑战', goal: stats => [stats.challenges, 1] },
  { id: 'night-watch', name: '夜巡', desc: '在夜里拍一张照片', goal: stats => [stats.night ? 1 : 0, 1] },
  { id: 'four-seasons', name: '四季收藏', desc: '集齐春、夏、秋、冬的照片', goal: stats => [stats.seasons.length, 4] },
  { id: 'teacher', name: '教学区熟人', desc: '拍齐所有教学科研楼', goal: stats => [stats.teaching, stats.teachingTotal] },
  { id: 'whole-campus', name: '校园全图', desc: '拍齐图鉴里的每一处', goal: stats => [stats.shots, stats.places] },
];

export const seasonText = key => SEASON_LABELS[key] || '';

export function codexTitle(data) {
  const earned = TITLES.filter(title => data.titles[title.id]);
  return earned.length ? earned[earned.length - 1].name : '还没拿到称号';
}
