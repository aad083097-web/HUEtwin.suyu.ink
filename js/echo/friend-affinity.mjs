// 好友成语好感度系统：聊天 (+5，每日上限 50)、组队 (+25)、送礼物 (+15~+140) 累计升级友情成语称号

export const AFFINITY_STORAGE_KEY = 'campus-echo-affinity-v1';

export const AFFINITY_TIERS = [
  { min: 0,    name: '萍水相逢', color: '#94a3b8', note: '校园初遇，故事刚刚开始' },
  { min: 100,  name: '一见如故', color: '#38d9a9', note: '聊得投机，越逛越熟络' },
  { min: 200,  name: '志同道合', color: '#4dabf7', note: '一起打卡漫游的最佳拍档' },
  { min: 350,  name: '形影不离', color: '#b197fc', note: '精工湖畔与操场总能见到你们' },
  { min: 550,  name: '莫逆之交', color: '#f783ac', note: '默契十足，心照不宣' },
  { min: 800,  name: '肝胆相照', color: '#ff922b', note: '彼此信赖的铁杆好友' },
  { min: 1200, name: '管鲍之交', color: '#ffd43b', note: '最高友情境界，青春不散场' },
];

export const AFFINITY_RULES = {
  chatDelta: 5,
  chatDailyCap: 50,
  teamDelta: 25,
};

const todayKey = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format();

export function getAffinityTier(points = 0) {
  const pts = Math.max(0, Math.floor(Number(points) || 0));
  let idx = 0;
  for (let i = AFFINITY_TIERS.length - 1; i >= 0; i--) {
    if (pts >= AFFINITY_TIERS[i].min) {
      idx = i;
      break;
    }
  }
  const cur = AFFINITY_TIERS[idx];
  const next = AFFINITY_TIERS[idx + 1] || null;
  const progress = next ? Math.min(1, (pts - cur.min) / (next.min - cur.min)) : 1;
  return {
    points: pts,
    name: cur.name,
    color: cur.color,
    note: cur.note,
    min: cur.min,
    nextMin: next ? next.min : null,
    nextName: next ? next.name : null,
    progress,
  };
}

export function normalizeAffinityMap(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  for (const [uid, rec] of Object.entries(raw)) {
    if (!uid || !rec || typeof rec !== 'object') continue;
    out[uid] = {
      points: Math.max(0, Math.floor(Number(rec.points) || 0)),
      chatDay: typeof rec.chatDay === 'string' ? rec.chatDay : '',
      chatToday: Math.max(0, Math.floor(Number(rec.chatToday) || 0)),
      gifts: Math.max(0, Math.floor(Number(rec.gifts) || 0)),
      teams: Math.max(0, Math.floor(Number(rec.teams) || 0)),
    };
  }
  return out;
}

export function readAffinityMap() {
  try {
    return normalizeAffinityMap(JSON.parse(localStorage.getItem(AFFINITY_STORAGE_KEY) || 'null'));
  } catch {
    return {};
  }
}

export function writeAffinityMap(map) {
  try {
    localStorage.setItem(AFFINITY_STORAGE_KEY, JSON.stringify(normalizeAffinityMap(map)));
    return true;
  } catch {
    return false;
  }
}

export function applyAffinityGain(map, uid, delta, kind = 'gift', day = todayKey()) {
  if (!uid || !(delta > 0)) return { added: 0, upgraded: null, tier: getAffinityTier(map?.[uid]?.points || 0) };
  const rec = map[uid] || { points: 0, chatDay: '', chatToday: 0, gifts: 0, teams: 0 };
  const before = getAffinityTier(rec.points);
  let gain = Math.floor(delta);
  if (kind === 'chat') {
    if (rec.chatDay !== day) {
      rec.chatDay = day;
      rec.chatToday = 0;
    }
    const left = Math.max(0, AFFINITY_RULES.chatDailyCap - rec.chatToday);
    gain = Math.min(gain, left);
    rec.chatToday += gain;
  } else if (kind === 'gift') {
    rec.gifts += 1;
  } else if (kind === 'team') {
    rec.teams += 1;
  }
  rec.points += gain;
  map[uid] = rec;
  const after = getAffinityTier(rec.points);
  const upgraded = after.name !== before.name ? { from: before.name, to: after.name } : null;
  return { added: gain, upgraded, tier: after };
}
