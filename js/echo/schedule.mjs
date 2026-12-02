// 校园回声 · 作息与约定
// 只放数据与纯函数，不放渲染逻辑。引擎见 actors.js 与 story.js。
// 口径：故事与人物均为虚构，不影射真实院系、师生与事件。

// 一天 6 档，每档 4 游戏小时。按步行速度换算，一次跨校区移动约吃掉 2 个游戏小时，
// 切成 2 小时一档会让玩家永远在赶路，所以这里刻意做粗。
export const SHIFTS = [
  { id: 'dawn',      from: 5,  to: 9,  name: '清晨' },
  { id: 'morning',   from: 9,  to: 13, name: '上午' },
  { id: 'afternoon', from: 13, to: 17, name: '下午' },
  { id: 'dusk',      from: 17, to: 21, name: '傍晚' },
  { id: 'evening',   from: 21, to: 1,  name: '夜里' },
  { id: 'late',      from: 1,  to: 5,  name: '深夜' },
];

export function shiftOf(hours) {
  const h = ((hours % 24) + 24) % 24;
  return SHIFTS.find(s => s.to > s.from ? h >= s.from && h < s.to : h >= s.from || h < s.to) || SHIFTS[0];
}

// spot: 世界坐标 [x, z]，与 world.mjs 的人物锚点同一套坐标。
// place: null 表示这个时段不在场——不渲染、不出现、也问不到。
export const ROUTINE = {
  zhao: [
    { shift: 'morning',   place: 'library', spot: [33, 277],   bearing: 211, doing: '整理还书车' },
    { shift: 'afternoon', place: 'j01',     spot: [-194, 116], bearing: 90,  doing: '上课' },
    { shift: 'dusk',      place: 'library', spot: [22, 249],   bearing: 200, doing: '在台阶下等人' },
    { shift: 'evening',   place: 'library', spot: [33, 277],   bearing: 211, doing: '值夜班' },
    { shift: 'late',      place: null, doing: '回宿舍了' },
  ],
  lin: [
    { shift: 'dawn',      place: 'lake', spot: [-13, -49], bearing: 255, doing: '拍晨雾' },
    { shift: 'morning',   place: 'lake', spot: [-13, -49], bearing: 255, doing: '在湖边散步' },
    { shift: 'afternoon', place: 'hill', spot: [-20, -504], bearing: 350, doing: '在坡上取景' },
    { shift: 'dusk',      place: 'lake', spot: [-23, -49], bearing: 255, doing: '等落日' },
    { shift: 'evening',   place: 'lake', spot: [-13, -49], bearing: 255, doing: '夜拍' },
    { shift: 'late',      place: null, doing: '睡了' },
  ],
  he: [
    { shift: 'morning',   place: 'gate',    spot: [19, 550],  bearing: 245, doing: '修车' },
    { shift: 'afternoon', place: null, doing: '在教室' },
    { shift: 'dusk',      place: 'gate',    spot: [19, 550],  bearing: 245, doing: '给车打气' },
    { shift: 'evening',   place: 'stadium', spot: [-488, 462], bearing: 285, doing: '绕内环夜骑' },
    { shift: 'late',      place: null, doing: '回宿舍了' },
  ],
  wen: [
    { shift: 'morning',   place: 'j01',     spot: [-209, 139], bearing: 145, doing: '在步桥边等人' },
    { shift: 'afternoon', place: null, doing: '在图书馆查资料' },
    { shift: 'dusk',      place: 'library', spot: [24, 286],   bearing: 180, doing: '翻旧报纸' },
    { shift: 'evening',   place: 'j01',     spot: [-209, 139], bearing: 145, doing: '上三楼' },
    { shift: 'late',      place: null, doing: '不知道去哪了' },
  ],
  xu: [
    { shift: 'dawn',      place: 'stadium', spot: [-478, 455], bearing: 90,  doing: '晨跑' },
    { shift: 'morning',   place: null, doing: '在早课' },
    { shift: 'afternoon', place: 'stadium', spot: [-488, 462], bearing: 285, doing: '练冲刺' },
    { shift: 'dusk',      place: 'stadium', spot: [-478, 455], bearing: 90,  doing: '慢跑' },
    { shift: 'evening',   place: 'stadium', spot: [-478, 455], bearing: 90,  doing: '夜跑' },
    { shift: 'late',      place: null, doing: '回去了' },
  ],
  lan: [
    { shift: 'dawn',      place: 'hill', spot: [-35, -470], bearing: 155, doing: '看雾' },
    { shift: 'morning',   place: 'hill', spot: [-35, -470], bearing: 155, doing: '记天气' },
    { shift: 'afternoon', place: null, doing: '在教室' },
    { shift: 'dusk',      place: 'hill', spot: [-20, -504], bearing: 350, doing: '等日落' },
    { shift: 'evening',   place: 'hill', spot: [-20, -504], bearing: 350, doing: '看星', weather: ['sunny', 'clear', 'clouds', 'cloudy'] },
    { shift: 'late',      place: null, doing: '下山了' },
  ],
  song: [
    { shift: 'morning',   place: null, doing: '还没起' },
    { shift: 'afternoon', place: 'lake',    spot: [-54, -46], bearing: 145, doing: '藏线索' },
    { shift: 'dusk',      place: 'library', spot: [22, 249],  bearing: 200, doing: '抄谜面' },
    { shift: 'evening',   place: null, doing: '不出来了' },
    { shift: 'late',      place: null, doing: '睡了' },
  ],
  qiao: [
    { shift: 'morning',   place: 'j01', spot: [-197, 138], bearing: 140, doing: '刨木头' },
    { shift: 'afternoon', place: 'j01', spot: [-197, 138], bearing: 140, doing: '装音箱' },
    { shift: 'dusk',      place: null, doing: '收工回宿舍' },
    { shift: 'evening',   place: null, doing: '回工位了' },
    { shift: 'late',      place: null, doing: '睡了' },
  ],
  an: [
    { shift: 'morning',   place: 'library', spot: [-16, 280], bearing: 153, doing: '守档案桌' },
    { shift: 'afternoon', place: 'library', spot: [-16, 280], bearing: 153, doing: '整理声景' },
    { shift: 'dusk',      place: null, doing: '闭馆后走了' },
    { shift: 'evening',   place: null, doing: '回去了' },
    { shift: 'late',      place: null, doing: '睡了' },
  ],
  lu: [
    { shift: 'dawn',      place: 'lake', spot: [-34, -46], bearing: 160, doing: '收声' },
    { shift: 'morning',   place: 'lake', spot: [-34, -46], bearing: 160, doing: '记水鸟' },
    { shift: 'afternoon', place: null, doing: '回去了' },
    { shift: 'dusk',      place: null, doing: '不在湖边' },
    { shift: 'evening',   place: null, doing: '回去了' },
    { shift: 'late',      place: null, doing: '睡了' },
  ],
  gu: [
    { shift: 'morning',   place: 'j01', spot: [-182, 142], bearing: 330, doing: '点器材' },
    { shift: 'afternoon', place: 'j01', spot: [-185, 136], bearing: 330, doing: '修巡检车' },
    { shift: 'dusk',      place: null, doing: '锁完门走了' },
    { shift: 'evening',   place: null, doing: '下班了' },
    { shift: 'late',      place: null, doing: '睡了' },
  ],
  ran: [
    { shift: 'morning',   place: 'stadium', spot: [-477, 460], bearing: 280, doing: '开看台门' },
    { shift: 'afternoon', place: 'stadium', spot: [-477, 460], bearing: 280, doing: '值班' },
    { shift: 'dusk',      place: 'stadium', spot: [-488, 462], bearing: 280, doing: '收器材' },
    { shift: 'evening',   place: null, doing: '锁场了' },
    { shift: 'late',      place: null, doing: '睡了' },
  ],
};

// 纯函数：某个时刻他在哪。返回 null 表示不在场。
export function whereIs(npcId, hours, weather) {
  const slots = ROUTINE[npcId];
  if (!slots) return null;
  const id = shiftOf(hours).id;
  const slot = slots.find(s => s.shift === id);
  if (!slot || !slot.place) return null;
  if (slot.weather && weather && !slot.weather.includes(weather)) return null;
  return { ...slot, shiftName: shiftOf(hours).name };
}

// 纯函数：下一次出现的时段，用于目标提示。
export function nextAppearance(npcId, hours) {
  const slots = ROUTINE[npcId];
  if (!slots) return null;
  const order = SHIFTS.map(s => s.id);
  const at = order.indexOf(shiftOf(hours).id);
  for (let step = 1; step <= order.length; step++) {
    const id = order[(at + step) % order.length];
    const slot = slots.find(s => s.shift === id);
    if (slot?.place) return { ...slot, shiftName: SHIFTS.find(s => s.id === id).name };
  }
  return null;
}

// ---- 约定：三天一轮 ----
// days 用「游戏日 % 3」判断，三天一循环。单次游玩 12 分钟一天，三天就是 36 分钟，
// 一周一轮要 84 分钟，对一次坐下来玩的人太长了。
export const APPOINTMENTS = [
  {
    id: 'radio-night', cycle: 0, from: 21, to: 23, place: 'j01', npc: 'wen', frag: 'f12',
    title: '广播站的那半小时', where: 'J01 三楼',
    met: '你在 J01 三楼听完了那半小时。温野把音量拧小，说这段没人听过。',
    miss: '昨晚 21:40，J01 三楼亮过一次灯。',
  },
  {
    id: 'night-run', cycle: 0, from: 21, to: 22.5, place: 'stadium', npc: 'xu',
    title: '许程的夜跑', where: '体育中心',
    met: '你陪许程跑完了那一圈。他把手机塞给你看，是刚才操场的夜景。',
    miss: '昨晚体育中心的灯亮到很晚，跑道上一直有人在。',
  },
  {
    id: 'dawn-sample', cycle: 1, from: 5, to: 8, place: 'lake', npc: 'lu',
    title: '清晨收声', where: '精工湖',
    met: '天没亮透，陆禾把耳机递给你，里面是刚收的湖面。',
    miss: '今早湖面起过雾，有人在那儿站了很久。',
  },
  {
    id: 'dawn-hill', cycle: 1, from: 5, to: 8, place: 'hill', npc: 'lan',
    title: '坡上看日出', where: '情人坡',
    met: '你和蓝禾在坡上等到了日出。她说这个季节的云最好看。',
    miss: '今早情人坡那边出了太阳，坡顶站着一个人。',
  },
  {
    id: 'workshop-rush', cycle: 2, from: 20, to: 22, place: 'j01', npc: 'qiao',
    title: '手作社赶工', where: 'J01 门外',
    met: '你陪着把最后一批音箱装完。乔木说校庆那天能用上。',
    miss: '昨晚 J01 门外一直有锯木头的声音，到十点才停。',
  },
  {
    id: 'library-close', cycle: 2, from: 21, to: 22.5, place: 'library', npc: 'zhao',
    title: '闭馆那十分钟', where: '图书馆',
    met: '闭馆音乐响完，赵知夏把最后一排灯关掉，你们一起走出来。',
    miss: '昨晚图书馆的闭馆音乐放过两遍，第二遍没人关。',
  },
];

const cycleOf = day => ((Math.floor(day) % 3) + 3) % 3;

export function appointmentsFor(day) {
  return APPOINTMENTS.filter(a => a.cycle === cycleOf(day)).map(a => ({
    ...a,
    conflicts: APPOINTMENTS.some(b => b !== a && b.cycle === a.cycle &&
      Math.min(a.to, b.to) - Math.max(a.from, b.from) > 0),
  }));
}

export function appointmentNow(day, hours) {
  return appointmentsFor(day).filter(a => hours >= a.from && hours < a.to);
}
