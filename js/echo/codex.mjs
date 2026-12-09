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

export const emptyMetrics = () => ({
  playSeconds: 0, walkMeters: 0, bikeMeters: 0, boatMeters: 0,
  interactions: 0, sitSeconds: 0, chats: 0, parties: 0, boards: 0,
  bikeSplash: 0, fishCaught: 0, nightWalks: 0,
  spots: [], seasonsSeen: [],
});

export const emptyCodex = () => ({
  v: 1, shots: {}, animals: {}, real: {}, challenges: {}, titles: { freshman: Date.now() },
  volume: null, equippedTitle: 'freshman', titleColor: '', metrics: emptyMetrics(),
});

// 称号颜色：设置页的预设色板（'' 表示默认白字）
export const TITLE_COLORS = [
  { id: '',       name: '默认',   hex: '#fffdf8' },
  { id: '#ffd43b', name: '鎏金',   hex: '#ffd43b' },
  { id: '#ff8a4c', name: '丹砂',   hex: '#ff8a4c' },
  { id: '#4dd4ac', name: '青瓷',   hex: '#4dd4ac' },
  { id: '#74c0fc', name: '天青',   hex: '#74c0fc' },
  { id: '#c0a6ff', name: '藕荷',   hex: '#c0a6ff' },
  { id: '#ff9db5', name: '海棠',   hex: '#ff9db5' },
];

/** 只认 #rgb / #rrggbb，其他一律当默认 */
export function normalizeTitleColor(value) {
  if (typeof value !== 'string') return '';
  const text = value.trim().toLowerCase();
  if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/.test(text)) return '';
  return text;
}

const object = value => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});
const num = value => (Number.isFinite(value) && value > 0 ? value : 0);
const strList = value => (Array.isArray(value) ? [...new Set(value.filter(v => typeof v === 'string' && v))] : []);

export function normalizeMetrics(raw) {
  const m = object(raw);
  return {
    playSeconds: num(m.playSeconds),
    walkMeters: num(m.walkMeters),
    bikeMeters: num(m.bikeMeters),
    boatMeters: num(m.boatMeters),
    interactions: num(m.interactions),
    sitSeconds: num(m.sitSeconds),
    chats: num(m.chats),
    parties: num(m.parties),
    boards: num(m.boards),
    bikeSplash: num(m.bikeSplash),
    fishCaught: num(m.fishCaught),
    nightWalks: num(m.nightWalks),
    spots: strList(m.spots),
    seasonsSeen: strList(m.seasonsSeen),
  };
}

export function normalizeCodex(raw) {
  if (!raw || typeof raw !== 'object') return emptyCodex();
  const titles = object(raw.titles);
  if (!titles.freshman) titles.freshman = Date.now();
  const hasEquipped = Object.hasOwn(raw, 'equippedTitle');
  const equippedTitle = !hasEquipped
    ? 'freshman'
    : (typeof raw.equippedTitle === 'string' && raw.equippedTitle ? raw.equippedTitle : null);
  return {
    v: 1,
    shots: object(raw.shots),
    animals: object(raw.animals),
    real: object(raw.real),
    challenges: object(raw.challenges),
    titles,
    volume: Number.isFinite(raw.volume) ? raw.volume : null,
    equippedTitle,
    titleColor: normalizeTitleColor(raw.titleColor),
    metrics: normalizeMetrics(raw.metrics),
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
  const metrics = normalizeMetrics(data.metrics);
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
    metrics,
    totalMeters: metrics.walkMeters + metrics.bikeMeters + metrics.boatMeters,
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

// 邯郸成语成就：随漫游时长、运动距离、地标打卡、生活交互、四季昼夜与社交实时解锁
export const IDIOM_ACHIEVEMENTS = [
  { id: 'idiom-xuebu',   name: '邯郸学步', group: '足迹与运动', desc: '在校园里累计步行满 200 米', unit: 'm', goal: s => [Math.floor(s.metrics.walkMeters), 200] },
  { id: 'idiom-anbu',    name: '安步当车', group: '足迹与运动', desc: '用双脚丈量校园，累计步行 2,000 米', unit: 'm', goal: s => [Math.floor(s.metrics.walkMeters), 2000] },
  { id: 'idiom-fengchi', name: '风驰电掣', group: '足迹与运动', desc: '骑小黄车或电单车累计骑行 1,000 米', unit: 'm', goal: s => [Math.floor(s.metrics.bikeMeters), 1000] },
  { id: 'idiom-rixing',  name: '日行千里', group: '足迹与运动', desc: '步行、骑行与划船总里程突破 8,000 米', unit: 'm', goal: s => [Math.floor(s.totalMeters), 8000] },

  { id: 'idiom-yijian',  name: '一见如故', group: '时光与陪伴', desc: '在校园里累计漫游满 5 分钟', unit: '分', goal: s => [Math.floor(s.metrics.playSeconds / 60), 5] },
  { id: 'idiom-liulian', name: '流连忘返', group: '时光与陪伴', desc: '累计游玩时长达到 30 分钟', unit: '分', goal: s => [Math.floor(s.metrics.playSeconds / 60), 30] },
  { id: 'idiom-feiqin',  name: '废寝忘食', group: '时光与陪伴', desc: '累计游玩时长达到 120 分钟', unit: '分', goal: s => [Math.floor(s.metrics.playSeconds / 60), 120] },
  { id: 'idiom-denghuo', name: '灯火阑珊', group: '时光与陪伴', desc: '夜晚（19:30 后）漫步在亮灯的校园大道上', unit: '次', goal: s => [s.metrics.nightWalks >= 1 ? 1 : 0, 1] },

  { id: 'idiom-denggao', name: '登高望远', group: '地标与风景', desc: '登上情人坡思政亭俯瞰全校全景', unit: '', goal: s => [s.metrics.spots.includes('lover-hill') ? 1 : 0, 1] },
  { id: 'idiom-xuri',    name: '旭日东升', group: '地标与风景', desc: '清晨（05:30–07:30）在情人坡看一次日出', unit: '', goal: s => [s.metrics.spots.includes('hill-sunrise') ? 1 : 0, 1] },
  { id: 'idiom-xiyang',  name: '夕阳西下', group: '地标与风景', desc: '傍晚（17:00–18:50）在精工湖东侧看一次日落', unit: '', goal: s => [s.metrics.spots.includes('lake-sunset') ? 1 : 0, 1] },
  { id: 'idiom-yuyin',   name: '余音绕梁', group: '地标与风景', desc: '打卡精工湖畔有琴亭', unit: '', goal: s => [s.metrics.spots.includes('youqin') ? 1 : 0, 1] },
  { id: 'idiom-gexin',   name: '革故鼎新', group: '地标与风景', desc: '打卡精工湖铸新碑', unit: '', goal: s => [s.metrics.spots.includes('zhuxin') ? 1 : 0, 1] },
  { id: 'idiom-yiye',    name: '一叶知秋', group: '地标与风景', desc: '在秋季漫步校园，感受满目秋叶', unit: '', goal: s => [s.metrics.seasonsSeen.includes('autumn') ? 1 : 0, 1] },
  { id: 'idiom-xueni',   name: '雪泥鸿爪', group: '地标与风景', desc: '在冬季漫步雪后的河北工程大学', unit: '', goal: s => [s.metrics.seasonsSeen.includes('winter') ? 1 : 0, 1] },

  { id: 'idiom-linyuan', name: '临渊羡鱼', group: '生活与交互', desc: '在精工湖成功钓上第 1 条鱼', unit: '条', goal: s => [s.metrics.fishCaught, 1] },
  { id: 'idiom-manzai',  name: '满载而归', group: '生活与交互', desc: '在精工湖累计钓上 5 条鱼', unit: '条', goal: s => [s.metrics.fishCaught, 5] },
  { id: 'idiom-tongzhou',name: '同舟共济', group: '生活与交互', desc: '在精工湖划艇累计航行 200 米', unit: 'm', goal: s => [Math.floor(s.metrics.boatMeters), 200] },
  { id: 'idiom-aiwu',    name: '爱屋及乌', group: '生活与交互', desc: '与校园猫狗或 NPC 累计互动 5 次', unit: '次', goal: s => [s.metrics.interactions, 5] },
  { id: 'idiom-gaozhen', name: '高枕无忧', group: '生活与交互', desc: '在校园长椅坐下歇息满 15 秒', unit: '秒', goal: s => [Math.floor(s.metrics.sitSeconds), 15] },

  { id: 'idiom-maosui',  name: '毛遂自荐', group: '社交与彩蛋', desc: '在公共世界发送第一条聊天消息', unit: '条', goal: s => [s.metrics.chats, 1] },
  { id: 'idiom-zhitong', name: '志同道合', group: '社交与彩蛋', desc: '在公共世界和好友组队同游', unit: '次', goal: s => [s.metrics.parties, 1] },
  { id: 'idiom-qingshi', name: '青史留名', group: '社交与彩蛋', desc: '在校园地图留下第一块路标或故事点', unit: '个', goal: s => [s.metrics.boards, 1] },
  { id: 'idiom-luotang', name: '落汤之鸡', group: '社交与彩蛋', desc: '骑车不小心冲进精工湖落水一次', unit: '次', goal: s => [s.metrics.bikeSplash, 1] },
];

// goal 返回 [已有, 需要]，称号按这个进度点亮。
export const TITLES = [
  { id: 'first-shot', name: '初摄', group: '摄影与收集', desc: '拍下第一张校园照片', goal: stats => [stats.shots, 1] },
  { id: 'recorder', name: '校园记录者', group: '摄影与收集', desc: '拍到 8 个不同的地方', goal: stats => [stats.shots, 8] },
  { id: 'dev', name: '显影师', group: '摄影与收集', desc: '点亮副本「第一卷 · 显影」', goal: stats => [stats.landmarks, stats.volume] },
  { id: 'cat-person', name: '铲屎官', group: '摄影与收集', desc: '收录 3 种猫狗', goal: stats => [stats.animals, 3] },
  { id: 'mirror', name: '照镜子的人', group: '摄影与收集', desc: '上传 3 张现实照片做对照', goal: stats => [stats.real, 3] },
  { id: 'rider', name: '挑战者', group: '摄影与收集', desc: '完成一次校园挑战', goal: stats => [stats.challenges, 1] },
  { id: 'night-watch', name: '夜巡', group: '摄影与收集', desc: '在夜里拍一张照片', goal: stats => [stats.night ? 1 : 0, 1] },
  { id: 'four-seasons', name: '四季收藏', group: '摄影与收集', desc: '集齐春、夏、秋、冬的照片', goal: stats => [stats.seasons.length, 4] },
  { id: 'teacher', name: '教学区熟人', group: '摄影与收集', desc: '拍齐所有教学科研楼', goal: stats => [stats.teaching, stats.teachingTotal] },
  { id: 'whole-campus', name: '校园全图', group: '摄影与收集', desc: '拍齐图鉴里的每一处', goal: stats => [stats.shots, stats.places] },
];

export const INITIAL_TITLES = [
  { id: 'freshman', name: '新生', group: '初始称号', desc: '初入河北工程大学，每位新玩家的默认称号', goal: () => [1, 1] },
];

export const ALL_TITLES = [...INITIAL_TITLES, ...IDIOM_ACHIEVEMENTS, ...TITLES];
export const findTitle = id => ALL_TITLES.find(item => item.id === id) || null;

export const seasonText = key => SEASON_LABELS[key] || '';

export function codexTitle(data) {
  const earned = TITLES.filter(title => data.titles[title.id]);
  return earned.length ? earned[earned.length - 1].name : '还没拿到称号';
}
