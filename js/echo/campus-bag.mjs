// 河工大校园背包与小卖部：物品图鉴、装备/食物/活动道具/漂流瓶库存与鱼类售卖估值

export const BAG_STORAGE_KEY = 'campus-echo-bag-v1';

export const BAG_CATEGORIES = [
  { id: 'gear', label: '探索装备', icon: 'shoe' },
  { id: 'food', label: '校园美食', icon: 'utensils' },
  { id: 'gift', label: '好友礼物', icon: 'gift' },
  { id: 'activity', label: '活动装备', icon: 'sparkles' },
  { id: 'bottle', label: '漂流瓶', icon: 'bottle' },
];

export const SHOP_ITEMS = [
  // ---- 探索装备（永久，可装备/卸下） ----
  {
    id: 'running-shoes', category: 'gear', permanent: true, icon: 'shoe',
    name: '青春缓震跑鞋', price: 60, rarity: '精良',
    summary: '轻盈回弹，日常逛校与校园跑更省力。',
    detail: '河工大跑步社联名配色。装备后为日常步行与冲刺提供轻盈速度加成（+10%），是跑完体育中心外环的好搭档。',
    effect: 'equip-speed',
  },
  {
    id: 'carbon-rod', category: 'gear', permanent: true, icon: 'fish',
    name: '精工湖碳素鱼竿', price: 80, rarity: '精良',
    summary: '轻量碳素手竿，精工湖老钓友标配。',
    detail: '选用轻量高碳纤维材质，手感柔韧。装备后去精工湖南岸或冬季冰洞垂钓更具仪式感，传说能提升偶遇好鱼的缘分。',
    effect: 'equip-fish',
  },
  {
    id: 'polaroid-cam', category: 'gear', permanent: true, icon: 'camera',
    name: '红砖限定拍立得', price: 95, rarity: '稀有',
    summary: '河工大红砖限定涂装，定格四季光影。',
    detail: '机身采用 J01 教学楼同款红砖暖橙涂装，背在身上逛情人坡、海棠大道与有琴亭，随时定格最美大学瞬间。',
    effect: 'equip-photo',
  },
  {
    id: 'glow-bracelet', category: 'gear', permanent: true, icon: 'sparkles',
    name: '夜跑荧光手环', price: 45, rarity: '常见',
    summary: '东/西操场夜跑与晚间音乐会专属荧光配饰。',
    detail: '内置多巴胺渐变柔光灯带，夜晚在东操场与西操场听现场音乐会或夜跑时闪闪发光。',
    effect: 'equip-glow',
  },

  // ---- 校园美食（消耗品，可在背包随时享用） ----
  {
    id: 'shouzhua-bing', category: 'food', permanent: false, icon: 'utensils',
    name: '南门手抓饼', price: 14, rarity: '常见',
    summary: '享用后 3 分钟「轻功弹跳」跳跃高度 +45%！',
    detail: '金黄酥脆加鸡蛋生菜里脊！吃完身轻如燕，3 分钟内跳跃高度大幅提升 +45%，跳上台阶和花坛超轻松！',
    effect: 'buff-jump',
    buff: { id: 'shouzhua-bing', name: '南门手抓饼 · 轻功弹跳', icon: 'utensils', effect: 'jump', jumpMult: 1.45, durationSec: 180 },
  },
  {
    id: 'jianbing-guozi', category: 'food', permanent: false, icon: 'utensils',
    name: '脆皮煎饼果子', price: 16, rarity: '常见',
    summary: '享用后 3 分钟「铁腿冲刺」移速 +22%！',
    detail: '现摊薄脆刷甜面酱撒葱花，满满碳水能量！3 分钟内步行与跑步速度提升 +22%，追外卖大盗、赶早八一骑绝尘。',
    effect: 'buff-speed',
    buff: { id: 'jianbing-guozi', name: '脆皮煎饼果子 · 铁腿冲刺', icon: 'utensils', effect: 'speed', speedAdd: 0.22, durationSec: 180 },
  },
  {
    id: 'lemon-water', category: 'food', permanent: false, icon: 'cup',
    name: '冰鲜柠檬水', price: 10, rarity: '常见',
    summary: '享用后 3 分钟移速 +12% 且跳跃 +20%！',
    detail: '酸甜解暑、清爽醒神，河工大性价比之王！同时提供轻盈移速与弹跳双加成，逛全校都不累。',
    effect: 'buff-agile',
    buff: { id: 'lemon-water', name: '冰鲜柠檬水 · 清凉醒神', icon: 'cup', effect: 'agile', speedAdd: 0.12, jumpMult: 1.2, durationSec: 180 },
  },
  {
    id: 'bbq-skewers', category: 'food', permanent: false, icon: 'fire',
    name: '操场炸串大满贯', price: 22, rarity: '精良',
    summary: '享用后 4 分钟活动币 +50% 且捞漂流瓶概率翻倍！',
    detail: '深夜操场边的终极快乐！4 分钟内同时获得「活动奖励 +50%」与「精工湖捞漂流瓶概率翻倍」双重欧气 Buff！',
    effect: 'buff-feast',
    buff: { id: 'bbq-skewers', name: '操场炸串 · 欧气爆棚', icon: 'fire', effect: 'feast', durationSec: 240 },
  },
  {
    id: 'iced-americano', category: 'food', permanent: false, icon: 'coffee',
    name: '早八续命冰美式', price: 12, rarity: '常见',
    summary: '享用后 3 分钟移速 +18%，早八赶课神器。',
    detail: '双份浓缩加满冰块，一口清醒！使用后立即激活 3 分钟移速加成 Buff，冲进 J01 早八教室绝不迟到。',
    effect: 'buff-speed',
    buff: { id: 'iced-americano', name: '早八续命冰美式', icon: 'coffee', effect: 'speed', speedAdd: 0.18, durationSec: 180 },
  },
  {
    id: 'grilled-noodle', category: 'food', permanent: false, icon: 'utensils',
    name: '南门灵魂烤冷面', price: 15, rarity: '常见',
    summary: '享用后 4 分钟打卡/活动校园币 +50%。',
    detail: '加蛋加肠刷满甜辣酱，南门外最让人想念的香气！使用后 4 分钟内完成校园打卡、点球、投篮、抓贼额外获 +50% 校园币。',
    effect: 'buff-lucky',
    buff: { id: 'grilled-noodle', name: '南门灵魂烤冷面', icon: 'utensils', effect: 'lucky', durationSec: 240 },
  },
  {
    id: 'begonia-tea', category: 'food', permanent: false, icon: 'cup',
    name: '海棠芝士轻乳茶', price: 18, rarity: '精良',
    summary: '享用后 4 分钟精工湖捞漂流瓶概率翻倍。',
    detail: '绵密芝士奶盖搭配淡淡花香，坐在精工湖边边喝边钓鱼，4 分钟内顺手捞起青春漂流瓶的概率翻倍！',
    effect: 'buff-bottle',
    buff: { id: 'begonia-tea', name: '海棠芝士轻乳茶', icon: 'cup', effect: 'bottle', durationSec: 240 },
  },
  {
    id: 'cat-snack', category: 'food', permanent: false, icon: 'fish',
    name: '精工湖冻干猫条', price: 10, rarity: '常见',
    summary: '校园流浪猫最爱的小零食，随时补充好心情。',
    detail: '纯肉冻干配方，精工湖畔和图书馆门口的 57 只校园猫闻到都会摇尾巴凑过来。',
    effect: 'use-snack',
  },

  // ---- 好友礼物（送给好友增加成语好感度） ----
  {
    id: 'gift-begonia', category: 'gift', permanent: false, icon: 'heart',
    name: '一支海棠花', price: 15, rarity: '常见', affinity: 15,
    summary: '送给好友增加 +15 好感度，传递春日心意。',
    detail: '采自海棠大道的校园纪念干花书签，在好友列表点「送礼」送给朋友，立增 15 点友情好感度。',
    effect: 'gift',
  },
  {
    id: 'gift-milktea', category: 'gift', permanent: false, icon: 'cup',
    name: '双拼分享奶茶', price: 25, rarity: '常见', affinity: 28,
    summary: '送给好友增加 +28 好感度，一起吨吨吨！',
    detail: '加满珍珠和椰果的双杯分享装！送给校园里的搭子，立增 28 点好感度，加速迈向「一见如故」。',
    effect: 'gift',
  },
  {
    id: 'gift-cat-charm', category: 'gift', permanent: false, icon: 'gift',
    name: '精工湖猫爪挂件', price: 40, rarity: '精良', affinity: 48,
    summary: '送给好友增加 +48 好感度，软萌治愈。',
    detail: '以精工湖畔网红橘猫为原型设计的立体挂件，送给好友立增 48 点好感度！',
    effect: 'gift',
  },
  {
    id: 'gift-glowbox', category: 'gift', permanent: false, icon: 'music',
    name: '操场夜光应援礼盒', price: 65, rarity: '稀有', affinity: 85,
    summary: '送给好友增加 +85 好感度，晚会最佳伴手礼。',
    detail: '内含多巴胺荧光手环与音乐会限定徽章，送给一起听过操场晚会的朋友，立增 85 点好感度！',
    effect: 'gift',
  },
  {
    id: 'gift-bookmark', category: 'gift', permanent: false, icon: 'award',
    name: '邯郸成语金书签', price: 99, rarity: '限定', affinity: 140,
    summary: '送给好友增加 +140 好感度，直冲莫逆/管鲍之交！',
    detail: '镀金镂空“管鲍之交”典藏纪念书签，河工大最高规格友情信物，赠送立增 140 点好感度！',
    effect: 'gift',
  },

  // ---- 活动装备（趣味消耗品 / 专属永久徽章） ----
  {
    id: 'glow-stick', category: 'activity', permanent: false, icon: 'sparkles',
    name: '舞美荧光应援棒', price: 20, rarity: '常见',
    summary: '在操场舞台或任意位置放出一场多巴胺彩纸礼花！',
    detail: '东/西操场晚间青春音乐会必备应援装备！在背包里点击使用，即可在脚下原地绽放缤纷多巴胺庆祝彩纸。',
    effect: 'use-confetti',
  },
  {
    id: 'campus-balloon', category: 'activity', permanent: false, icon: 'sparkles',
    name: '青春彩色气球束', price: 25, rarity: '精良',
    summary: '点亮草坪派对气氛并放飞彩色气球！',
    detail: '五彩马卡龙色氦气球束，使用后会在当前位置放出庆祝彩纸，并点亮附近的青春音乐派对氛围。',
    effect: 'use-balloon',
  },
  {
    id: 'compass-charm', category: 'activity', permanent: true, icon: 'compass',
    name: '定向越野指南挂件', price: 55, rarity: '精良',
    summary: '邯郸成语定向越野专属纪念挂件。',
    detail: '刻有“登堂入室·革故鼎新”微雕字样的金属小指南针，装备后为你的定向越野之旅增添仪式感。',
    effect: 'equip-compass',
  },
  {
    id: 'whistle-badge', category: 'activity', permanent: true, icon: 'bell',
    name: '反外卖贼正义哨子', price: 40, rarity: '稀有',
    summary: '南门守卫者专属徽章，专治偷外卖小贼。',
    detail: '河工大“美团大学”护食小分队认证装备！装备后巡逻南门与外环，让外卖大盗无处遁形。',
    effect: 'equip-whistle',
  },

  // ---- 漂流瓶道具 ----
  {
    id: 'empty-bottle', category: 'bottle', permanent: false, icon: 'bottle',
    name: '空白玻璃漂流瓶', price: 8, rarity: '常见',
    summary: '随时随地写下一句青春留言投入精工湖。',
    detail: '晶莹剔透的软木塞玻璃瓶，在背包中点击使用即可写下 80 字以内的校园留言并投入精工湖，等待有缘人捞起。',
    effect: 'use-bottle',
    bottleTag: '青春',
  },
  {
    id: 'star-bottle', category: 'bottle', permanent: false, icon: 'star',
    name: '星光许愿漂流瓶', price: 16, rarity: '稀有',
    summary: '自带「星愿」标签的发光玻璃瓶，投入精工湖。',
    detail: '瓶身撒有夜光星粉，在背包中点击使用可投出一只带有专属「#星愿」标签的浪漫漂流瓶。',
    effect: 'use-bottle',
    bottleTag: '星愿',
  },
];

export const ITEM_BY_ID = Object.fromEntries(SHOP_ITEMS.map(item => [item.id, item]));

// 鱼类按稀有度档位折算出售校园币价格
export const FISH_SELL_PRICES = {
  common: 10,
  uncommon: 24,
  rare: 48,
  special: 85,
};

export function fishSellPrice(fishType) {
  return FISH_SELL_PRICES[fishType?.tier] ?? 12;
}

export function emptyBagState() {
  return {
    v: 1,
    items: {
      'empty-bottle': 1, // 新生入学默认赠送 1 只空白玻璃漂流瓶
    },
    equipped: [], // 已装备的永久装备 ID 列表
  };
}

export function normalizeBagState(raw) {
  if (!raw || typeof raw !== 'object') return emptyBagState();
  const items = {};
  if (raw.items && typeof raw.items === 'object') {
    for (const [id, count] of Object.entries(raw.items)) {
      if (ITEM_BY_ID[id] && Number.isFinite(count) && count > 0) {
        items[id] = Math.floor(count);
      }
    }
  }
  const equipped = Array.isArray(raw.equipped)
    ? [...new Set(raw.equipped.filter(id => ITEM_BY_ID[id]?.permanent && items[id] > 0))]
    : [];
  return { v: 1, items, equipped };
}

export function readBagState() {
  try {
    return normalizeBagState(JSON.parse(localStorage.getItem(BAG_STORAGE_KEY) || 'null'));
  } catch {
    return emptyBagState();
  }
}

export function writeBagState(state) {
  try {
    localStorage.setItem(BAG_STORAGE_KEY, JSON.stringify(normalizeBagState(state)));
    return true;
  } catch {
    return false;
  }
}

export function bagTotalCount(bagState, fishRecords = {}) {
  let total = 0;
  for (const n of Object.values(bagState?.items || {})) total += Number(n) || 0;
  for (const rec of Object.values(fishRecords || {})) total += Number(rec?.count) || 0;
  return total;
}
