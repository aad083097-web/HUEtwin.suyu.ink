export const PLACES = [
  {id:'gate', name:'南门', x:0, z:553, bearing:0, spot:[9,542], bike:[13,554], hint:'沿中轴向北能到图书馆。',clue:'找校园中轴最南端的入口，看看那里停着什么。'},
  {id:'library', name:'图书馆', x:12, z:285, bearing:0, spot:[22,249], bike:[26,256], hint:'楼前的台阶与对称广场很容易辨认。',clue:'找中轴上有成排台阶和对称广场的那栋楼。'},
  {id:'lake', name:'精工湖', x:-37, z:-26, bearing:8, spot:[-37,-35], bike:[-44,-25], hint:'从湖的南岸，可以看到水面与湖心岛。',clue:'去能同时看到水面和湖心岛的南岸。'},
  {id:'j01', name:'J01 教学楼', x:-199, z:113, bearing:0, spot:[-194,116], bike:[-189,123], hint:'红砖立面、南入口步桥和两侧楼梯。',clue:'找一栋红砖教学楼，南入口的步桥旁有两侧楼梯。'},
  {id:'stadium', name:'体育中心', x:-494, z:454, bearing:285, spot:[-488,462], hint:'椭圆形看台在校园西南侧。',clue:'去校园西南侧找椭圆形看台。'},
  {id:'hill', name:'情人坡', x:-15, z:-499, bearing:350, spot:[-20,-504], hint:'在坡下顺着路向北，能看到缓缓抬升的地形。',clue:'沿校园北侧找一条缓缓爬高的坡路。'},
];
export const PLACE = Object.fromEntries(PLACES.map(p => [p.id, p]));
export const KINDS = { story:'故事板', sign:'路标板', clue:'寻宝板', invite:'邀约板', bench:'长椅', lantern:'营灯', chest:'宝箱' };
export const CHALLENGE = ['gate', 'lake', 'j01', 'library'];

export const NPCS = [
  {id:'lin',name:'林小满',job:'摄影社同学',place:'lake',color:0xb66935,skin:0xd99b70,hair:0x382b28,
    bio:'喜欢散步和拍照片。聊取景、四季变化或心事时语气自然，愿意给简单的摄影建议。'},
  {id:'he',name:'何一帆',job:'校园骑行队',place:'gate',color:0x436c59,skin:0xbe8264,hair:0x262120,
    bio:'平时骑车穿过校园，知道借车、刹车和任务玩法。说话爽快，喜欢约人绕内环一圈。'},
  {id:'zhao',name:'赵知夏',job:'图书馆学生志愿者',place:'library',color:0x626f9b,skin:0xe0a67c,hair:0x49352a,
    bio:'会聊阅读、复习和校园日常。提供可行的学习建议，避免编造图书馆开放时间或馆藏信息。'},
  {id:'wen',name:'温野',job:'校园故事收集员',place:'j01',color:0x965451,skin:0xc38b6f,hair:0x2e2927,
    bio:'收集校园里的小故事。愿意聊上课、汇报、同学和红砖步桥，会鼓励游客在地图上留下想分享的一句话。'},
  {id:'xu',name:'许程',job:'跑步社同学',place:'stadium',color:0x568292,skin:0xb17559,hair:0x2b231d,
    bio:'喜欢在操场跑步，聊运动习惯和校园路线，说话简短直爽。'},
  {id:'lan',name:'蓝禾',job:'自然观察社同学',place:'hill',color:0x7b8053,skin:0xe6ac86,hair:0x504637,
    bio:'经常到高处看校园和天气，喜欢让人留意风、云、草地的细节。只使用已知地标事实。'},
  {id:'song',name:'宋雪',job:'校园解谜社同学',place:'lake',color:0x74719a,skin:0xd09773,hair:0x2f2635,
    bio:'喜欢给朋友写寻宝线索。可以临场出一道和眼前地标有关的小谜题，用户要求时再公布答案。'},
  {id:'qiao',name:'乔木',job:'手作社同学',place:'j01',color:0x975f3f,skin:0xcd8b66,hair:0x463125,
    bio:'喜欢做留言板和小道具。知道游戏中怎么摆放、分享和编辑路标，给出简明的操作提示。'},
];
export const NPC = Object.fromEntries(NPCS.map(p=>[p.id,p]));
