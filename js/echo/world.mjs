// Named ground-level interaction points shared by story, props and navigation.
export const STORY_SITES = {
  libraryDelivery: {x:36,z:288},
  gateGuard: {x:-11,z:558,bearing:22},
  gateStorage: {x:25,z:555},
  j01Broadcast: {x:-197,z:145},
  j01Supplies: {x:-206,z:142},
  stadiumStand: {x:-480,z:476},
  stadiumEquipment: {x:-478,z:478},
  hillPath: {x:-34,z:-462},
  hillFinds: {x:-42,z:-463},
  lakeBoard: {x:-48,z:-49},
  lakeBench: {x:-28,z:-51},
  lakeLan: {x:-20,z:-47,bearing:237},
};

export const PLACES = [
  {id:'gate', name:'南门', x:0, z:553, bearing:0, taskSpot:[-11,558], spot:[9,542], bike:[24,548], hint:'沿中轴向北能到图书馆。',clue:'找校园中轴最南端的入口，看看那里停着什么。'},
  {id:'library', name:'图书馆', x:12, z:285, bearing:0, taskSpot:[24,286], spot:[22,249], bike:[46,288], hint:'楼前的台阶与对称广场很容易辨认。',clue:'找中轴上有成排台阶和对称广场的那栋楼。'},
  {id:'lake', name:'精工湖', x:-37, z:-26, bearing:8, taskSpot:[-23,-49], spot:[-37,-35], bike:[-44,-25], hint:'从湖的南岸，可以看到水面与湖心岛。',clue:'去能同时看到水面和湖心岛的南岸。'},
  {id:'j01', name:'J01 教学楼', x:-199, z:113, bearing:0, taskSpot:[-197,145], spot:[-194,116], bike:[-172,137], hint:'红砖立面、南入口步桥和两侧楼梯。',clue:'找一栋红砖教学楼，南入口的步桥旁有两侧楼梯。'},
  {id:'stadium', name:'体育中心', x:-494, z:454, bearing:285, taskSpot:[-479,471], spot:[-488,462], hint:'椭圆形看台在校园西南侧。',clue:'去校园西南侧找椭圆形看台。'},
  {id:'hill', name:'情人坡', x:-15, z:-499, bearing:350, approach:[-36,-460], taskSpot:[-34,-462], spot:[-20,-504], hint:'在坡下顺着路向北，能看到缓缓抬升的地形。',clue:'沿校园北侧找一条缓缓爬高的坡路。'},
];
export const PLACE = Object.fromEntries(PLACES.map(p => [p.id, p]));
export const KINDS = { story:'故事板', sign:'路标板', clue:'寻宝板', invite:'邀约板', bench:'长椅', lantern:'营灯', chest:'宝箱' };
export const CHALLENGE = ['gate', 'lake', 'j01', 'library'];

export const CAMPUS_DRIVERS = [
  {id:'zhou-driver',name:'周师傅',job:'接驳司机',place:'gate',color:0x3d747e,skin:0xc68962,hair:0x2c2b30},
];
const SERVICE_STAFF = [
  {id:'an',name:'安宁',job:'声音档案志愿者',place:'library',anchor:[-16,280,153],color:0x82648a,skin:0xd8a679,hair:0x3c2d25,
    bio:'负责保管录音机和收录校园声景。图书馆的声音档案桌可以领设备。'},
  {id:'lu',name:'陆禾',job:'湖畔观察员',place:'lake',anchor:[-34,-46,160],color:0x718b6d,skin:0xc98c66,hair:0x352b2e,
    bio:'记录精工湖水岸的风与鸟鸣，可以教玩家在哪里采集声景。'},
  {id:'gu',name:'顾舟',job:'器材管理员',place:'j01',anchor:[-182,142,330],color:0xa46c47,skin:0xcf9973,hair:0x30292a,
    bio:'管理工坊巡检车和器材，提醒玩家把补给送到图书馆收货点。'},
  {id:'ran',name:'冉青',job:'体育场值班员',place:'stadium',anchor:[-477,460,280],color:0x6b80a5,skin:0xdca679,hair:0x372d2a,
    bio:'负责看台边的器材交接，也会指给玩家操场声音点。'},
];
export const NPCS = [
  {id:'lin',name:'林小满',job:'摄影社同学',place:'lake',anchor:[-13,-49,255],color:0xb66935,skin:0xd99b70,hair:0x382b28,
    bio:'喜欢散步和拍照片。聊取景、四季变化或心事时语气自然，愿意给简单的摄影建议。'},
  {id:'he',name:'何一帆',job:'校园骑行队',place:'gate',anchor:[19,550,245],color:0x436c59,skin:0xbe8264,hair:0x262120,
    bio:'平时骑车穿过校园，知道借车、刹车和任务玩法。说话爽快，喜欢约人绕内环一圈。'},
  {id:'zhao',name:'赵知夏',job:'图书馆学生志愿者',place:'library',anchor:[33,277,211],color:0x626f9b,skin:0xe0a67c,hair:0x49352a,
    bio:'会聊阅读、复习和校园日常。提供可行的学习建议，避免编造图书馆开放时间或馆藏信息。'},
  {id:'wen',name:'温野',job:'校园故事收集员',place:'j01',anchor:[-209,139,145],color:0x965451,skin:0xc38b6f,hair:0x2e2927,
    bio:'收集校园里的小故事。愿意聊上课、汇报、同学和红砖步桥，会鼓励游客在地图上留下想分享的一句话。'},
  {id:'xu',name:'许程',job:'跑步社同学',place:'stadium',anchor:[-478,455,90],color:0x568292,skin:0xb17559,hair:0x2b231d,
    bio:'喜欢在操场跑步，聊运动习惯和校园路线，说话简短直爽。'},
  {id:'lan',name:'蓝禾',job:'自然观察社同学',place:'hill',anchor:[-35,-470,155],color:0x7b8053,skin:0xe6ac86,hair:0x504637,
    bio:'经常到高处看校园和天气，喜欢让人留意风、云、草地的细节。只使用已知地标事实。'},
  {id:'song',name:'宋雪',job:'校园解谜社同学',place:'lake',anchor:[-54,-46,145],color:0x74719a,skin:0xd09773,hair:0x2f2635,
    bio:'喜欢给朋友写寻宝线索。可以临场出一道和眼前地标有关的小谜题，用户要求时再公布答案。'},
  {id:'qiao',name:'乔木',job:'手作社同学',place:'j01',anchor:[-197,138,140],color:0x975f3f,skin:0xcd8b66,hair:0x463125,
    bio:'喜欢做留言板和小道具。知道游戏中怎么摆放、分享和编辑路标，给出简明的操作提示。'},
];
NPCS.push(...SERVICE_STAFF);
export const NPC = Object.fromEntries(NPCS.map(p=>[p.id,p]));
