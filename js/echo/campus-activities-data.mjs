// 河工大活力校园活动系统：纯数据与规则层（打卡护照、定向越野、操场趣玩、抓外卖贼、早八赶课、小吃Buff、精工湖漂流瓶）

export const ACTIVITIES_KEY = 'campus-echo-activities-v1';

// 8 处河工大真实地标打卡点（常规章 + 天象/时段金章）
export const CHECKIN_STAMPS = [
  {
    id: 'gate', name: '南门假山广场', short: '南门', x: 14, z: 542, color: '#ff6b6b',
    desc: '踏入河工大的第一站，假山翠竹与南门牌坊相映成趣。',
    goldHint: '清晨 06:00–08:30 打卡可解锁「晨曦金章」',
    goldName: '晨曦金章',
    isGold: ({ hours }) => hours >= 6 && hours <= 8.5,
  },
  {
    id: 'library', name: '图书馆中轴广场', short: '图书馆', x: 18, z: 266, color: '#4dabf7',
    desc: '对称长台阶与中轴广场，见证无数期末周的挑灯夜战。',
    goldHint: '夜晚 19:00–22:30 打卡可解锁「灯火金章」',
    goldName: '灯火金章',
    isGold: ({ hours }) => hours >= 19 && hours <= 22.5,
  },
  {
    id: 'zhuxin', name: '精工湖铸新碑', short: '铸新碑', x: 21, z: -36, color: '#ffd43b',
    desc: '精工湖南岸标志性地标，“革故鼎新”，新生合影必来处。',
    goldHint: '雨天打卡可解锁「烟雨金章」',
    goldName: '烟雨金章',
    isGold: ({ weather }) => /^rain/.test(weather || ''),
  },
  {
    id: 'youqin', name: '精工湖有琴亭', short: '有琴亭', x: 121, z: -396, color: '#38d9a9',
    desc: '临水雅亭，微风拂过湖面仿佛余音绕梁。',
    goldHint: '黄昏 17:00–19:00 打卡可解锁「琴韵金章」',
    goldName: '琴韵金章',
    isGold: ({ hours }) => hours >= 17 && hours <= 19,
  },
  {
    id: 'lake-east', name: '精工湖东侧观日落', short: '湖东日落', x: 180, z: -210, color: '#ff922b',
    desc: '河工大公认看日落绝佳机位，晚霞铺满整个精工湖。',
    goldHint: '傍晚 17:00–18:50 打卡可解锁「落日金章」',
    goldName: '落日金章',
    isGold: ({ hours }) => hours >= 17 && hours <= 18.85,
  },
  {
    id: 'hill', name: '情人坡全景台', short: '情人坡', x: -18, z: -498, color: '#f783ac',
    desc: '校园北侧制高点，俯瞰全校四季全景、看日出与夕阳。',
    goldHint: '日出 05:30–07:30 或夕阳 17:00–18:50 解锁「云霞金章」',
    goldName: '云霞金章',
    isGold: ({ hours }) => (hours >= 5.5 && hours <= 7.5) || (hours >= 17 && hours <= 18.85),
  },
  {
    id: 'sakura', name: '樱花海棠林荫道', short: '花荫大道', x: -110, z: 99, color: '#da77f2',
    desc: '春来满树繁花，骑着小黄车穿过林荫道最是青春。',
    goldHint: '春季打卡可解锁「花雨金章」',
    goldName: '花雨金章',
    isGold: ({ season }) => season === 'spring',
  },
  {
    id: 'stadium', name: '体育中心青春操场', short: '体育中心', x: -486, z: 448, color: '#20c997',
    desc: '校园跑、晚风音乐会与汗水交织的活力主场。',
    goldHint: '夜晚 18:00–22:00 打卡可解锁「星夜金章」',
    goldName: '星夜金章',
    isGold: ({ hours }) => hours >= 18 && hours <= 22,
  },
];

// 定向越野点位池（含邯郸成语谜面 + 校园线索）
export const ORIENTEERING_POINTS = [
  { id: 'gate', name: '南门假山', x: 14, z: 542, idiom: '登堂入室', clue: '校园中轴最南端，假山竹影迎新生。' },
  { id: 'library', name: '图书馆广场', x: 18, z: 266, idiom: '韦编三绝', clue: '成排对称长台阶，期末周座无虚席之地。' },
  { id: 'zhuxin', name: '精工湖铸新碑', x: 21, z: -36, idiom: '革故鼎新', clue: '精工湖南岸矗立的石碑，新生合照第一站。' },
  { id: 'j01', name: 'J01 红砖步桥', x: -194, z: 120, idiom: '循循善诱', clue: '西侧红砖教学楼，南入口有对称步桥楼梯。' },
  { id: 'sakura', name: '樱花大道', x: -110, z: 99, idiom: '春色满园', clue: '连接中轴与西区教学楼的浪漫林荫捷径。' },
  { id: 'lake-east', name: '精工湖东岸', x: 180, z: -210, idiom: '夕阳西下', clue: '精工湖东侧临水步道，最适合看满湖晚霞。' },
  { id: 'youqin', name: '有琴亭', x: 121, z: -396, idiom: '余音绕梁', clue: '精工湖北侧水畔亭台，听风拂水面。' },
  { id: 'hill', name: '情人坡顶', x: -18, z: -498, idiom: '登高望远', clue: '校园最北端缓缓抬升的坡顶，可拍全校全景。' },
  { id: 'stadium', name: '体育中心操场', x: -486, z: 448, idiom: '生龙活虎', clue: '校园西南侧椭圆看台与红色跑道。' },
];

export const ORIENTEERING_ROUTES = [
  {
    id: 'idiom-classic',
    name: '邯郸成语 · 青春漫游线',
    badge: '入门推荐',
    desc: '4 处经典地标，步行或骑小黄车均可轻松完成，感受河工大中轴与精工湖风光。',
    points: ['gate', 'library', 'zhuxin', 'sakura'],
    goldSec: 120, silverSec: 200, reward: 60,
  },
  {
    id: 'lake-sprint',
    name: '环精工湖 · 落日越野线',
    badge: '风景绝佳',
    desc: '环绕精工湖打卡铸新碑、东岸日落、有琴亭并冲上情人坡顶，骑行最爽！',
    points: ['zhuxin', 'lake-east', 'youqin', 'hill'],
    goldSec: 150, silverSec: 240, reward: 90,
  },
  {
    id: 'grand-campus',
    name: '全校大满贯 · 极限越野',
    badge: '硬核挑战',
    desc: '横跨南门、体育中心、J01、精工湖与情人坡，考验单车与校园公交接驳策略！',
    points: ['gate', 'stadium', 'j01', 'zhuxin', 'hill'],
    goldSec: 240, silverSec: 360, reward: 140,
  },
];

export function dailyOrienteeringRoute(dateKey) {
  const key = dateKey || new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format();
  let seed = 2166136261;
  for (let i = 0; i < key.length; i++) {
    seed ^= key.charCodeAt(i);
    seed = Math.imul(seed, 16777619) >>> 0;
  }
  const pool = [...ORIENTEERING_POINTS];
  const picked = [];
  for (let i = 0; i < 4 && pool.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const idx = seed % pool.length;
    picked.push(pool.splice(idx, 1)[0].id);
  }
  return {
    id: 'daily-' + key,
    name: `每日成语定向赛（${key.slice(5)}）`,
    badge: '每日限定',
    desc: '每天零点刷新 4 个随机成语谜面点位，不限交通方式，比拼最快完赛用时！',
    points: picked,
    goldSec: 165, silverSec: 260, reward: 100,
  };
}

// 东操场与西操场青春灯光舞美大舞台（精确落在第一操场 & 第三操场绿茵内场北侧，面朝草坪）
export const CONCERT_STAGES = [
  {
    id: 'west-stage',
    name: '西操场青春大舞台',
    fieldName: '西操场（第一操场）',
    style: 'west',
    x: -730,
    z: 46,
    yaw: 0,
    primary: '#38d9a9',
    secondary: '#4dabf7',
    accent: '#ffd43b',
    musicLabel: '夏夜青春 City-Pop',
    desc: '坐落于西操场蓝跑道绿茵场内，每晚 18:30–23:00 自动开启灯光舞美与现场音乐！',
  },
  {
    id: 'east-stage',
    name: '东操场星夜大舞台',
    fieldName: '东操场（第三操场）',
    style: 'east',
    x: 721,
    z: -412,
    yaw: 0,
    primary: '#ff6b6b',
    secondary: '#f783ac',
    accent: '#b197fc',
    musicLabel: '星夜活力 Synth-Pop',
    desc: '坐落于东操场草坪北侧，每晚 18:30–23:00 自动点亮摇头光束灯与电子流行演出！',
  },
];

// 判断现实北京时间是否处于晚间操场活动时段（18:30 – 23:00）
export function isRealEveningShow(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const h = Number(parts.find(p => p.type === 'hour')?.value || 0);
  const m = Number(parts.find(p => p.type === 'minute')?.value || 0);
  const mins = h * 60 + m;
  return mins >= 18 * 60 + 30 && mins <= 23 * 60;
}

// 操场活力区域各互动设施坐标（统一落在体育中心西南开阔区，落地自动贴合地形）
export const PLAYGROUND_SPOTS = {
  runStart:  { id: 'pg-run',     name: '青春校园跑拱门',   x: -486, z: 448, yaw: 0.25 },
  penalty:   { id: 'pg-penalty', name: '操场点球大战',     x: -474, z: 432, yaw: -1.1 },
  hoop:      { id: 'pg-hoop',    name: '街头定点投篮',     x: -468, z: 454, yaw: -1.5 },
  stage:     { id: 'pg-stage',   name: '草坪青春音乐舞台', x: -498, z: 468, yaw: 0.6 },
  snackCart: { id: 'pg-snack',   name: '河工大能量小吃车', x: -476, z: 472, yaw: -0.5 },
  gateSnack: { id: 'gate-snack', name: '南门元气小吃车',   x: 24,   z: 536, yaw: -2.4 },
  noticeBoard: { id: 'notice-board', name: '南门校园公告板', x: 4,  z: 538, yaw: 0 },
  fleaMarket: { id: 'flea-market', name: '图书馆南 · 跳蚤集市', x: -10, z: 304, yaw: 0 },
  bottleBox: { id: 'lake-bottle',name: '精工湖漂流瓶邮筒', x: -26,  z: -46, yaw: 0.1 },
};

// 所有内置活动与设施 3D 模型的默认配置（供后台 GLB 模型库统一调整位置、顶部介绍与名称颜色）
export const ACTIVITY_PROP_DEFAULTS = [
  { id: 'flea-market', category: '校园集市', name: '跳蚤集市 · 图书馆南', sub: '游戏物品交易', color: '#ff922b', x: PLAYGROUND_SPOTS.fleaMarket.x, z: PLAYGROUND_SPOTS.fleaMarket.z, yaw: PLAYGROUND_SPOTS.fleaMarket.yaw },
  { id: 'gate-snack',  category: '小卖部摊位', name: '南门元气小吃车', sub: '冰美式 / 手抓饼 / 烤冷面', color: '#ffd43b', x: PLAYGROUND_SPOTS.gateSnack.x, z: PLAYGROUND_SPOTS.gateSnack.z, yaw: PLAYGROUND_SPOTS.gateSnack.yaw },
  { id: 'pg-snack',    category: '小卖部摊位', name: '操场能量小吃车', sub: '冰美式 / 手抓饼 / 烤冷面', color: '#ffd43b', x: PLAYGROUND_SPOTS.snackCart.x, z: PLAYGROUND_SPOTS.snackCart.z, yaw: PLAYGROUND_SPOTS.snackCart.yaw },
  { id: 'notice-board',category: '广场设施', name: '校园公告板', sub: '每日签到 +10 币 / 公告 / 排行', color: '#ffd43b', x: PLAYGROUND_SPOTS.noticeBoard.x, z: PLAYGROUND_SPOTS.noticeBoard.z, yaw: PLAYGROUND_SPOTS.noticeBoard.yaw },
  ...CONCERT_STAGES.map(s => ({
    id: s.id, category: '操场舞台', name: s.name, sub: '每晚 18:30 舞美演出', color: s.primary, x: s.x, z: s.z, yaw: s.yaw,
  })),
  { id: 'pg-run',      category: '操场活动', name: '青春校园跑拱门', sub: '青春校园跑', color: '#ff6b6b', x: PLAYGROUND_SPOTS.runStart.x, z: PLAYGROUND_SPOTS.runStart.z, yaw: PLAYGROUND_SPOTS.runStart.yaw },
  { id: 'pg-penalty',  category: '操场活动', name: '操场点球大战', sub: '操场点球大战', color: '#38d9a9', x: PLAYGROUND_SPOTS.penalty.x, z: PLAYGROUND_SPOTS.penalty.z, yaw: PLAYGROUND_SPOTS.penalty.yaw },
  { id: 'pg-hoop',     category: '操场活动', name: '街头定点投篮', sub: '街头定点投篮', color: '#ff922b', x: PLAYGROUND_SPOTS.hoop.x, z: PLAYGROUND_SPOTS.hoop.z, yaw: PLAYGROUND_SPOTS.hoop.yaw },
  { id: 'pg-stage',    category: '操场舞台', name: '草坪青春音乐舞台', sub: '草坪音乐舞台', color: '#9775fa', x: PLAYGROUND_SPOTS.stage.x, z: PLAYGROUND_SPOTS.stage.z, yaw: PLAYGROUND_SPOTS.stage.yaw },
  { id: 'lake-bottle', category: '湖畔设施', name: '精工湖漂流瓶邮筒', sub: '投递 / 捞取漂流瓶', color: '#4dabf7', x: PLAYGROUND_SPOTS.bottleBox.x, z: PLAYGROUND_SPOTS.bottleBox.z, yaw: PLAYGROUND_SPOTS.bottleBox.yaw },
  ...CHECKIN_STAMPS.map(st => ({
    id: `stamp-${st.id}`, category: '地标打卡柱', name: `${st.short}地标打卡`, sub: st.goldHint, color: st.color, x: st.x, z: st.z, yaw: 0,
  })),
];

// 梗版「校园跑」6 个发光检查点（绕体育中心周边一圈）
export const CAMPUS_RUN_GATES = [
  { x: -486, z: 442, label: '起点拱门' },
  { x: -506, z: 422, label: '西弯道打卡点' },
  { x: -518, z: 396, label: '北看台冲刺点' },
  { x: -492, z: 388, label: '风口补给点' },
  { x: -468, z: 416, label: '东直道加速点' },
  { x: -486, z: 448, label: '终点冲线门' },
];

export const CAMPUS_RUN_QUIPS = [
  '体测老师远远比了个大拇指：配速很稳！',
  '恭喜！本学期校园跑进度 +1，距离免测还差 99 圈~',
  '刚跑完步风都是甜的，顺手拍张晚霞吧！',
  '步频在线，没有被巡逻保安怀疑你在骑电单车代跑！',
];

// 「捉住偷外卖的人」逃窜路线节点（从南门附近向校内环路奔逃）
export const THIEF_WAYPOINTS = [
  { x: 6, z: 528 },
  { x: 18, z: 470 },
  { x: 36, z: 400 },
  { x: 42, z: 320 },
  { x: -16, z: 270 },
  { x: -80, z: 220 },
  { x: -112, z: 145 },
  { x: -72, z: 62 },
  { x: -26, z: -18 },
  { x: 42, z: -30 },
];

// 校园能量小吃摊 Buff
export const SNACK_BUFFS = [
  {
    id: 'iced-americano',
    name: '早八续命冰美式',
    icon: '☕',
    price: 12,
    durationSec: 180,
    effect: 'speed',
    desc: '3 分钟内走路与跑步更有冲劲（移速 +18%），早八赶课必备！',
  },
  {
    id: 'grilled-noodle',
    name: '南门灵魂烤冷面',
    icon: '🥙',
    price: 15,
    durationSec: 240,
    effect: 'lucky',
    desc: '4 分钟内参与打卡、点球、投篮、抓贼额外获得 +50% 校园币！',
  },
  {
    id: 'begonia-tea',
    name: '海棠芝士轻乳茶',
    icon: '🧋',
    price: 18,
    durationSec: 240,
    effect: 'bottle',
    desc: '4 分钟内精工湖钓鱼捞起青春漂流瓶的概率翻倍！',
  },
];

// 精工湖内置青春漂流瓶语录
export const SEED_DRIFT_BOTTLES = [
  { id: 'seed-1', author: '海棠大道骑行手', text: '今天傍晚精工湖东侧的晚霞绝了，骑着小黄车吹风那一刻觉得大学真好。', likes: 18, tag: '晚霞' },
  { id: 'seed-2', author: '早八人精神寄托', text: '立个 Flag：这学期高数绝对不挂科！捞到这个瓶子的人也要逢考必过！', likes: 34, tag: '许愿' },
  { id: 'seed-3', author: '校园跑受害者', text: '刚在体育中心跑完 2 公里，腿已经不是自己的了，但操场晚风真的很治愈。', likes: 27, tag: '校园跑' },
  { id: 'seed-4', author: '精工湖钓鱼佬', text: '有琴亭旁边那只橘猫今天让我摸了三分钟，算不算人生巅峰？', likes: 41, tag: '撸猫' },
  { id: 'seed-5', author: '南门烤冷面爱好者', text: '偷偷许个愿：希望能和喜欢的人一起去情人坡看一次日出。', likes: 52, tag: '浪漫' },
  { id: 'seed-6', author: '图书馆常驻NPC', text: '如果你正觉得有点累，就去精工湖边坐五分钟吧，水面会把烦恼照得很轻。', likes: 39, tag: '治愈' },
  { id: 'seed-7', author: '美团大学在逃生', text: '求求了，别再偷我南门架子上的麻辣烫了，抓到请你喝冰美式行不行！', likes: 63, tag: '搞笑' },
  { id: 'seed-8', author: '铸新碑打卡员', text: '大一刚进校在铸新碑拍的合照，一晃都要毕业了，希望学弟学妹好好玩！', likes: 48, tag: '回忆' },
  { id: 'seed-9', author: '樱花雨摄影师', text: '春天的海棠和秋天的金槐树我都拍下来了，河工大的四季真的值得慢慢逛。', likes: 29, tag: '四季' },
  { id: 'seed-10', author: '操场夜跑荧光棒', text: '晚上操场草坪听歌太舒服了，欢迎路过的朋友一起坐下发呆！', likes: 22, tag: '夜生活' },
  { id: 'seed-11', author: '量子纠缠体', text: '刚从精工湖钓上来一条大草鱼，感觉今天运气爆棚，好运分你一半！', likes: 19, tag: '好运' },
  { id: 'seed-12', author: '被窝探险家', text: '谁懂啊，冬天精工湖结冰的时候在湖面上踩冰听咔嚓声超解压！', likes: 25, tag: '冬日' },
];

export function emptyActivitiesState() {
  return {
    v: 1,
    stamps: {},         // { [id]: { firstAt, goldAt } }
    orienteering: {},   // { [routeId]: { bestSec, medal, count } }
    campusRuns: 0,
    bestRunSec: null,
    bestPenalty: 0,
    bestHoop: 0,
    thievesCaught: 0,
    earlyClassWins: 0,
    bestEarlySec: null,
    myBottles: [],      // [{ id, author, text, tag, createdAt, likes }]
    foundBottles: [],   // [bottleId]
    likedBottles: [],   // [bottleId]
    partyCount: 0,
  };
}

export function normalizeActivitiesState(raw) {
  const base = emptyActivitiesState();
  if (!raw || typeof raw !== 'object') return base;
  return {
    ...base,
    stamps: raw.stamps && typeof raw.stamps === 'object' ? raw.stamps : {},
    orienteering: raw.orienteering && typeof raw.orienteering === 'object' ? raw.orienteering : {},
    campusRuns: Number.isFinite(raw.campusRuns) ? raw.campusRuns : 0,
    bestRunSec: Number.isFinite(raw.bestRunSec) ? raw.bestRunSec : null,
    bestPenalty: Number.isFinite(raw.bestPenalty) ? raw.bestPenalty : 0,
    bestHoop: Number.isFinite(raw.bestHoop) ? raw.bestHoop : 0,
    thievesCaught: Number.isFinite(raw.thievesCaught) ? raw.thievesCaught : 0,
    earlyClassWins: Number.isFinite(raw.earlyClassWins) ? raw.earlyClassWins : 0,
    bestEarlySec: Number.isFinite(raw.bestEarlySec) ? raw.bestEarlySec : null,
    myBottles: Array.isArray(raw.myBottles) ? raw.myBottles.slice(0, 40) : [],
    foundBottles: Array.isArray(raw.foundBottles) ? [...new Set(raw.foundBottles)] : [],
    likedBottles: Array.isArray(raw.likedBottles) ? [...new Set(raw.likedBottles)] : [],
    partyCount: Number.isFinite(raw.partyCount) ? raw.partyCount : 0,
  };
}

export function readActivitiesState() {
  try {
    return normalizeActivitiesState(JSON.parse(localStorage.getItem(ACTIVITIES_KEY) || 'null'));
  } catch {
    return emptyActivitiesState();
  }
}

export function writeActivitiesState(state) {
  try {
    localStorage.setItem(ACTIVITIES_KEY, JSON.stringify(normalizeActivitiesState(state)));
    return true;
  } catch {
    return false;
  }
}

export function pickDriftBottle(state, random = Math.random) {
  const pool = [...SEED_DRIFT_BOTTLES, ...(state?.myBottles || [])];
  if (!pool.length) return null;
  const unfound = pool.filter(b => !(state?.foundBottles || []).includes(b.id));
  const candidates = unfound.length ? unfound : pool;
  return candidates[Math.floor(random() * candidates.length)];
}
