export const fishTiers=[
  {id:'common',name:'常见',weight:10,color:0xa9c5cb},
  {id:'uncommon',name:'少见',weight:5,color:0x789c76},
  {id:'rare',name:'稀有',weight:2,color:0xc9975d},
  {id:'legendary',name:'传说',weight:.65,color:0xcd9a5d},
];

const species=[
  [
    ['silver','白条','常在近岸成群游动，转身时会闪出一道银光。'],
    ['crucian','鲫鱼','背高、鳞细，常在草间觅食。'],
    ['common-carp','鲤鱼','用嘴边的触须在泥底找食。'],
    ['grass','草鱼','常在水草边啃食嫩叶。','summer'],
    ['gudgeon','麦穗鱼','个头小，幼鱼身侧有一条深色细线。'],
    ['loach','泥鳅','贴着泥底游动，雨天更容易遇见。','rain'],
    ['bitterling','鳑鲏','春天的雄鱼带着一层鲜亮的色彩。','spring'],
  ],
  [
    ['bream','鳊鱼','身侧扁而高，转身时像一片银叶。'],
    ['snakehead','黑鱼','常伏在水草下，傍晚更活跃。','night'],
    ['catfish','鲶鱼','用长须摸索水底，夜里到岸边觅食。','night'],
    ['silver-carp','鲢鱼','常在开阔水域上层游动。'],
    ['bighead','鳙鱼','头宽、眼位低，喜欢在深水处浮游。'],
    ['yellowcat','黄颡鱼','体色泛黄，背鳍有硬刺。','night'],
    ['bass','大口黑鲈','天气暖时，常在浅水边追逐小鱼。','summer'],
    ['wuchang','团头鲂','背部隆起，秋天常在开阔水域活动。','autumn'],
    ['goby','虾虎鱼','喜欢贴在近岸石缝里。','rain'],
  ],
  [
    ['goldfish','金鱼','圆身短尾，游起来慢悠悠的。'],
    ['carp','锦鲤','浅色鱼身上有橘红斑块。'],
    ['culter','翘嘴鲌','嘴向上翘，会追逐水面上的小鱼。'],
    ['mandarin','鳜鱼','斑纹能融入水草和石块之间。','spring'],
    ['perch','花鲈','侧身布着细小斑点，天色暗时更活跃。','night'],
    ['eel','黄鳝','身形细长，雨后会钻出藏身的泥洞。','rain'],
    ['yellowcarp','黄河鲤','鱼鳞泛金，尾部带一点红色。','autumn'],
    ['icefish','银鱼','体色半透明，喜欢清冷的水。','winter'],
    ['blackcarp','青鱼','深灰色的背，常在深水找螺蛳。'],
    ['ganoid','鳡鱼','身形细而有力，入夜仍会追逐小鱼。','night'],
    ['sucker','胭脂鱼','幼鱼背鳍高，身上带深色横纹。','spring'],
  ],
  [
    ['goldkoi','黄金锦鲤','湖里偶尔会闪过一整片金色。'],
    ['winter-king','冰湖银鱼王','冬天的湖面下，能看见它透明的长鳍。','winter'],
    ['dragon-carp','龙门鲤','校园传闻说，春雨过后能看见它跃出湖面。','spring'],
    ['lake-dragon','精工湖神龙','只有图鉴里的校园传说记载过它的金色尾迹。','rain'],
  ],
];

const conditions={spring:'春天',summer:'夏天',autumn:'秋天',winter:'冬天',night:'夜间',rain:'雨天'};
export const fishTypes=species.flatMap((group,index)=>group.map(([id,name,detail,condition])=>({
  id,name,detail,condition,tier:fishTiers[index].id,color:fishTiers[index].color,
  weight:fishTiers[index].weight,
  habitat:condition?`${conditions[condition]}更常见`:'全天可遇见',
})));

export function chooseFish(records,{hours=12,season,weather}={},random=Math.random) {
  if(!fishTypes.some(fish=>records[fish.id]?.caught>0)) return fishTypes[0];
  const night=hours>=18||hours<6;
  const weights=fishTypes.map(fish=>{
    const favorable=fish.condition&&(fish.condition===season||
      fish.condition==='night'&&night||fish.condition==='rain'&&weather==='rainy');
    return fish.weight*(favorable?3:1)*(records[fish.id]?.caught>0?1:2);
  });
  let roll=random()*weights.reduce((sum,weight)=>sum+weight,0);
  return fishTypes.find((fish,index)=>(roll-=weights[index])<0)??fishTypes.at(-1);
}

export function restoreFish(raw) {
  return Object.fromEntries(fishTypes.flatMap(({id})=>{
    const record=raw?.[id];
    if(!record) return [];
    const number=value=>Number.isFinite(value)?Math.max(0,Math.floor(value)):0;
    const count=number(record.count);
    const stamp=number(record.stamp);
    const caught=Math.max(number(record.caught),count,Number(stamp>0));
    return caught?[[id,{count,caught,stamp}]]:[];
  }));
}

// A fish may have been consumed or sold; the HUD uses lifetime catches, not the bag.
export function fishingTotals(records) {
  const history=restoreFish(records);
  const species=fishTypes.flatMap(({id,name})=>history[id]?.caught
    ? [{id,name,count:history[id].caught}] : []);
  return {species,total:species.reduce((sum,row)=>sum+row.count,0)};
}
