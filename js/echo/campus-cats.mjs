const zones = [
  ['c1','第一社区',[-660,-272],5,38],
  ['c2','第二社区',[-364,-553],5,36],
  ['c3','第三社区',[396,-514],5,38],
  ['c4','第四社区',[680,-112],5,40],
  ['j01','基础一',[-198,148],5,31],
  ['j02','基础二',[174,102],5,38],
  ['library','图书馆南广场',[12,318],5,38],
  ['north','北广场',[16,57],5,38],
  ['hill','情人坡',[-22,-505],2,35],
  ['lake','精工湖畔',[[-47,-53],[93,-176],[166,-234],[-163,-342],[-222,-173]],5,68],
  ['roads','校园道路',[
    [-643,164],[-553,395],[-413,440],[-267,320],[-126,-385],
    [122,474],[352,355],[526,172],[644,-379],[167,-539],
  ],10,34],
];

export const CAT_COATS = [
  '狸花白','黑猫','纯白猫','银虎斑','深棕虎斑','黑白燕尾服','奶油白','棕重点色','灰重点色',
  '三花','蓝灰猫','金棕豹纹','熊猫花','棕白','浅橘虎斑','低多边形黑猫','低多边形灰猫','低多边形橘猫','低多边形白猫',
];
const names = [
  '团子','小满','芝麻','栗子','橘宝','年糕','豆包','松果','布丁','乌梅',
  '雪球','豆花','阿福','柚子','汤圆','可可','小米','拿铁','月饼','山茶',
  '毛豆','芋圆','木耳','茶茶','阿吉','桃子','丁香','奶盖','红豆','小葵',
  '瓦片','煎饼','番茄','花生','豆沙','萝卜','银杏','桂花','小栀','天冬',
  '嘟嘟','小橙','糯米','卷卷','小雨','松松','小鱼','薄荷','葡萄','奶茶',
  '麦片','垫垫','椰椰','小夏','石榴','饼干','小枫',
];
const roadAnchors = zones.at(-1)[2];
let nextCat = 0;
export const CAMPUS_CATS = zones.flatMap(([zone, area, anchors, count, radius]) =>
  Array.from({length:count}, (_,i) => {
    const index = nextCat++;
    const [x,z] = Array.isArray(anchors[0]) ? anchors[i] : anchors;
    const coat = index * 7 % CAT_COATS.length;
    return {id:'cat-'+String(index+1).padStart(2,'0'), name:names[index], kind:'cat', zone, area, x, z, radius, coat};
  }));
const dogNames = ['糯团','花卷','石头','旺仔','乐乐','栗栗','元宝','闪闪','阿布','土豆'];
export const CAMPUS_DOGS = roadAnchors.map(([x,z],i) => ({
  id:'dog-'+String(i+1).padStart(2,'0'), name:dogNames[i], kind:'dog', area:'道路与广场', x, z, radius:50, coat:0,
}));
export const CAT_LEVELS = [
  {points:0, name:'陌生', perk:'可以摸一摸、喂食'},
  {points:4, name:'眼熟', perk:'靠近时会抬头打招呼'},
  {points:12, name:'熟悉', perk:'会主动玩耍，投喂时可能送回礼'},
  {points:30, name:'亲密', perk:'解锁跟随和专属昵称'},
  {points:80, name:'挚友', perk:'获得「猫咪守护者」称号'},
  {points:200, name:'知己', perk:'可以领回你设置的宿舍'},
  {points:500, name:'家人', perk:'获得「猫咪家人」称号'},
];
export const CAT_FOLLOW_POINTS = 30;
export const CAT_ADOPT_POINTS = 200;
export const CAT_MAX_POINTS = 500;
export const CAT_FEEDS = {
  pet:{gain:1, cooldown:6000},
  feed:{gain:3, price:2, cooldown:20000, label:'猫粮'},
  treat:{gain:8, price:5, cooldown:20000, label:'猫条'},
  fish:{cooldown:20000},
};

export function catLevel(points) {
  return CAT_LEVELS.findLastIndex(level=>points>=level.points);
}

export function cleanCatSave(raw, cats=CAMPUS_CATS) {
  const records={};
  for (const {id} of cats) {
    const entry=raw?.records?.[id];
    if (!entry || !Number.isFinite(entry.points) || entry.points<=0) continue;
    const points=Math.min(CAT_MAX_POINTS,Math.floor(entry.points));
    const nick=points>=CAT_FOLLOW_POINTS&&typeof entry.nick==='string'?Array.from(entry.nick.trim()).slice(0,8).join(''):'';
    records[id]={
      points,nick,adopted:points>=CAT_ADOPT_POINTS&&entry.adopted===true,
      everAdopted:points>=CAT_ADOPT_POINTS&&(entry.everAdopted===true||entry.adopted===true),
      petAt:Number.isFinite(entry.petAt)?entry.petAt:0,feedAt:Number.isFinite(entry.feedAt)?entry.feedAt:0,
      visitDay:Number.isSafeInteger(entry.visitDay)?entry.visitDay:-1,
      streak:Number.isSafeInteger(entry.streak)?Math.max(0,Math.min(3650,entry.streak)):0,
    };
  }
  const following=records[raw?.following]?.points>=CAT_FOLLOW_POINTS?raw.following:null;
  const next={records,following,title:typeof raw?.title==='string'?raw.title:''};
  if (!catTitles(next).some(title=>title.id===next.title&&title.earned)) next.title='';
  return next;
}

export function catTitles(save) {
  const records=Object.values(save.records);
  const atLeast=points=>records.filter(record=>record.points>=points).length;
  return [
    {id:'hello', name:'猫猫初识', hint:'和任意一只猫成为「眼熟」',earned:atLeast(4)>=1},
    {id:'lover', name:'铲屎官', hint:'和任意一只猫成为「亲密」',earned:atLeast(30)>=1},
    {id:'guardian',name:'猫咪守护者',hint:'和任意一只猫成为「挚友」',earned:atLeast(80)>=1},
    {id:'roommate',name:'宿舍有猫',hint:'领一只猫回自己的宿舍',earned:records.some(record=>record.everAdopted||record.adopted)},
    {id:'friends',name:'校园猫缘',hint:'和 10 只不同的猫成为「熟悉」',earned:atLeast(12)>=10},
    {id:'family',name:'猫咪家人',hint:'和任意一只猫成为「家人」',earned:atLeast(500)>=1},
  ];
}
