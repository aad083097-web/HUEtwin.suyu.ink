// 河工大校园广场数据层：公告板 + 每日签到(+10币) + 排行榜 + 全服喊话(100币) + 图书馆南侧跳蚤集市(游戏内物品交易)
import { checkSensitiveText } from './sensitive-words.mjs';

export const PLAZA_STORAGE_KEY = 'campus-echo-plaza-v1';
export const BROADCAST_COST = 100;
export const BOARD_CHECKIN_REWARD = 10;
export const FLEA_MARKET_SPOT = {
  id: 'flea-market',
  name: '图书馆南 · 跳蚤集市',
  x: -10,
  z: 304,
  yaw: 0,
  tradeRadius: 15,
};

export const CAMPUS_NOTICES = [
  {
    id: 'n-stage',
    tag: '晚间活动',
    color: '#ff6b6b',
    title: '东操场 & 西操场青春灯光舞美音乐会每晚 18:30 开演！',
    body: '现实北京时间每晚 18:30–23:00，西操场（第一操场）与东操场（第三操场）大舞台自动点亮摇头光束灯、升空气球并播放现场音乐，靠近操场即可听到！白天也可以走到舞台旁按 F 提前试演。',
  },
  {
    id: 'n-bag',
    tag: '上新速递',
    color: '#38d9a9',
    title: '校园小卖部上新手抓饼、煎饼果子与好友礼物',
    body: '点击左下角钱包下方「背包」即可逛小卖部！手抓饼可触发 +45% 轻功弹跳、煎饼果子移速 +22%；还能购买海棠花、猫爪挂件、成语金书签送给好友，提升「萍水相逢 → 管鲍之交」成语好感度称号！',
  },
  {
    id: 'n-flea',
    tag: '跳蚤集市',
    color: '#4dabf7',
    title: '图书馆南侧「校园跳蚤集市」摊位正式开市！',
    body: '跳蚤市场仅支持游戏内物品与背包消耗品的校园币交易。必须亲自前往图书馆南侧广场的集市摊位才可买入或上架寄售，也可以在钱包页面一键快捷跳转过去摆摊淘货！',
  },
];

export const ABOUT_CAMPUS_ECHO = {
  title: '关于《校园回声 · 河北工程大学》',
  lines: [
    '「twin.suyu.ink」是一座基于 GIS 测绘与 WebGL 打造的 1:1 轻量化数字孪生校园，浏览器打开即玩。',
    '这里有真实还原的南门、图书馆、精工湖、有琴亭、情人坡与东西操场，也有四季昼夜、57 只校园猫、垂钓漂流瓶、邯郸成语成就与多人联机。',
    '建筑会老去，四季会更替，但你在河工大走过的每一步，这里永远有回声。',
  ],
};

// 5 大值得做的河工大校园排行榜
export const LEADERBOARD_TABS = [
  { id: 'stamps', label: '打卡探索榜', icon: 'pin', unit: '枚印章', desc: '统计 8 处地标印章与天象限定金章总分' },
  { id: 'runs',   label: '校园运动榜', icon: 'runner', unit: '步', desc: '云端暴走榜 · 统计你在游戏里用手指搓出来的校园步数，躺着也能占领封面，欢迎互相点赞' },
  { id: 'fish',   label: '精工湖钓王榜', icon: 'fish', unit: '条渔获', desc: '统计精工湖累计钓获总尾数' },
  { id: 'coins',  label: '校园富豪榜', icon: 'coin', unit: '校园币', desc: '统计当前持有校园币余额' },
  { id: 'idioms', label: '成语成就榜', icon: 'trophy', unit: '项成就', desc: '统计已解锁的邯郸成语与图鉴称号数' },
];

const SEED_LEADERS = {
  stamps: [
    { name: '情人坡看日出', title: '登高望远', score: 14 },
    { name: '海棠大道骑行手', title: '风驰电掣', score: 12 },
    { name: '铸新碑打卡员', title: '革故鼎新', score: 10 },
    { name: '精工湖晚风', title: '夕阳西下', score: 8 },
    { name: '早八人精神寄托', title: '闻鸡起舞', score: 6 },
  ],
  runs: [
    { name: '体育中心永动机', title: '生龙活虎', score: 18620, likes: 36 },
    { name: '海棠大道暴走王', title: '千里之行', score: 15480, likes: 24 },
    { name: '夜跑荧光棒', title: '星夜兼程', score: 12940, likes: 19 },
    { name: '脆皮煎饼果子', title: '健步如飞', score: 9850, likes: 11 },
    { name: '早八续命冰美式', title: '新生', score: 6420, likes: 7 },
  ],
  fish: [
    { name: '精工湖钓鱼佬', title: '满载而归', score: 64 },
    { name: '有琴亭摸鱼王', title: '临渊羡鱼', score: 42 },
    { name: '冰湖破洞专家', title: '水落石出', score: 29 },
    { name: '漂流瓶收藏家', title: '如鱼得水', score: 17 },
    { name: '橘猫供货商', title: '新生', score: 8 },
  ],
  coins: [
    { name: '南门烤冷面大亨', title: '日进斗金', score: 2680 },
    { name: '反外卖贼队长', title: '完璧归赵', score: 1920 },
    { name: '定向越野冠军', title: '一马当先', score: 1450 },
    { name: '精工湖卖鱼翁', title: '满载而归', score: 980 },
    { name: '小卖部常客', title: '新生', score: 520 },
  ],
  idioms: [
    { name: '邯郸成语活字典', title: '博古通今', score: 22 },
    { name: '河工大百晓生', title: '学富五车', score: 18 },
    { name: '四季摄影师', title: '春华秋实', score: 14 },
    { name: '湖畔散步员', title: '流连忘返', score: 9 },
    { name: '云游萌新', title: '新生', score: 5 },
  ],
};

export function buildLeaderboard(tabId, self) {
  const base = (SEED_LEADERS[tabId] || []).map(x => ({ ...x, isSelf: false }));
  if (self) {
    base.push({
      name: self.name || '你',
      title: self.title || '新生',
      score: Math.max(0, Math.floor(Number(self.score) || 0)),
      isSelf: true,
    });
  }
  base.sort((a, b) => b.score - a.score || (b.isSelf ? 1 : 0) - (a.isSelf ? 1 : 0));
  return base.map((row, idx) => ({ ...row, rank: idx + 1 }));
}

// 跳蚤市场：仅支持游戏内物品与背包道具校园币交易（须前往图书馆南侧集市摊位交易）
export const SEED_FLEA_VIRTUAL = [
  { id: 'virt-1', kind: 'virtual', itemId: 'shouzhua-bing', icon: 'utensils', title: '特价 · 南门手抓饼', price: 11, qty: 2, seller: '南门吃货学姐', desc: '囤多了吃不完，低价转给要练轻功弹跳（+45%）的同学！' },
  { id: 'virt-2', kind: 'virtual', itemId: 'gift-cat-charm', icon: 'gift', title: '精工湖猫爪挂件（礼盒装）', price: 34, qty: 1, seller: '撸猫社社长', desc: '送好友直接 +48 好感度，比小卖部便宜 6 币~' },
  { id: 'virt-3', kind: 'virtual', itemId: 'star-bottle', icon: 'star', title: '星光许愿漂流瓶', price: 13, qty: 3, seller: '精工湖守夜人', desc: '带 #星愿 标签，精工湖边投瓶超好看。' },
  { id: 'virt-4', kind: 'virtual', itemId: 'glow-stick', icon: 'sparkles', title: '操场舞美荧光应援棒', price: 16, qty: 2, seller: '东操场气氛组', desc: '今晚 18:30 东/西操场音乐会必备！' },
  { id: 'virt-5', kind: 'virtual', itemId: 'jianbing-guozi', icon: 'utensils', title: '脆皮煎饼果子（移速加成）', price: 12, qty: 2, seller: '早八冲刺王', desc: '吃下移速 +22%，定向越野和校园跑都好用！' },
  { id: 'virt-6', kind: 'virtual', itemId: 'gift-begonia', icon: 'heart', title: '海棠大道手作干花束', price: 18, qty: 2, seller: '海棠林摄影师', desc: '送给好友提升成语好感度称号的好礼。' },
];

// 统一内容合规过滤（全服喊话 & 公开文本，复用全局敏感词库）
export function sanitizePublicText(text, maxLen = 60) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
  if (!clean) return { ok: false, error: '先写点内容再发布吧~' };
  const res = checkSensitiveText(clean);
  if (!res.ok) return { ok: false, error: res.reason };
  return { ok: true, text: clean };
}

const todayKey = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format();

export function emptyPlazaState() {
  return {
    v: 1,
    lastCheckInDay: '',
    streak: 0,
    totalCheckIns: 0,
    broadcastCount: 0,
    myRealListings: [],
    myVirtualListings: [],
    myPurchases: [],
    boughtVirtualIds: [],
    sportLiked: [],
    reportedIds: [],
  };
}

export function normalizePlazaState(raw) {
  const base = emptyPlazaState();
  if (!raw || typeof raw !== 'object') return base;
  return {
    ...base,
    lastCheckInDay: typeof raw.lastCheckInDay === 'string' ? raw.lastCheckInDay : '',
    streak: Number.isFinite(raw.streak) ? raw.streak : 0,
    totalCheckIns: Number.isFinite(raw.totalCheckIns) ? raw.totalCheckIns : 0,
    broadcastCount: Number.isFinite(raw.broadcastCount) ? raw.broadcastCount : 0,
    myRealListings: Array.isArray(raw.myRealListings) ? raw.myRealListings.slice(0, 20) : [],
    myVirtualListings: Array.isArray(raw.myVirtualListings) ? raw.myVirtualListings.slice(0, 20) : [],
    myPurchases: Array.isArray(raw.myPurchases) ? raw.myPurchases.slice(0, 40) : [],
    boughtVirtualIds: Array.isArray(raw.boughtVirtualIds) ? [...new Set(raw.boughtVirtualIds)] : [],
    sportLiked: Array.isArray(raw.sportLiked) ? [...new Set(raw.sportLiked)] : [],
    reportedIds: Array.isArray(raw.reportedIds) ? [...new Set(raw.reportedIds)] : [],
  };
}

export function readPlazaState() {
  try {
    return normalizePlazaState(JSON.parse(localStorage.getItem(PLAZA_STORAGE_KEY) || 'null'));
  } catch {
    return emptyPlazaState();
  }
}

export function writePlazaState(state) {
  try {
    localStorage.setItem(PLAZA_STORAGE_KEY, JSON.stringify(normalizePlazaState(state)));
    return true;
  } catch {
    return false;
  }
}

export function claimBoardCheckIn(state, day = todayKey()) {
  if (state.lastCheckInDay === day) {
    return { granted: false, reward: 0, streak: state.streak };
  }
  const prevDate = state.lastCheckInDay ? new Date(state.lastCheckInDay + 'T00:00:00+08:00') : null;
  const curDate = new Date(day + 'T00:00:00+08:00');
  const diffDays = prevDate ? Math.round((curDate - prevDate) / 86400000) : 0;
  state.streak = diffDays === 1 ? state.streak + 1 : 1;
  state.lastCheckInDay = day;
  state.totalCheckIns += 1;
  return { granted: true, reward: BOARD_CHECKIN_REWARD, streak: state.streak };
}
