import { STORY_SITES } from './world.mjs';
// 校园回声 · 剧情数据
// 规则：这里只放数据，不放逻辑。引擎见 story.js。
// 文案口径：故事与人物均为虚构，不影射真实院系、师生与事件。

export const SPEAKERS = {
  zhou: '门卫老周', zhao: '赵知夏', lin: '林小满', he: '何一帆', wen: '温野',
  xu: '许程', lan: '蓝禾', song: '宋雪', qiao: '乔木', mai: '麦芽',
  echo: '回声', you: '你', radio: '旧广播', sys: '校园回声',
};

export const CHAPTERS = [
  { id: 'p0', no: '序章', title: '报到日', sub: '一台坏掉的随身听，把你留在了这里。' },
  { id: 'c1', no: '第一章', title: '失物招领', sub: '三件旧东西，指向同一场没播完的广播。' },
  { id: 'c2', no: '第二章', title: '旧广播站', sub: '灰尘下面，机器还是热的。' },
  { id: 'c3', no: '第三章', title: '湖底的唱片', sub: '水把声音藏了十三年。' },
  { id: 'c4', no: '第四章', title: '回声之夜', sub: '把没说完的话，说完。' },
];

const L = (who, text) => ({ who, text });
const talk = (who, at, text, lines, extra = {}) => ({ t: 'talk', who, at, text, lines, ...extra });
const npc = (who, text, lines, extra = {}) => ({ t: 'npc', npc: who, text, lines, ...extra });
const reach = (at, text, extra = {}) => ({ t: 'reach', at, text, ...extra });
const take = (at, item, text, extra = {}) => ({ t: 'take', at, item, text, ...extra });
const choose = (text, options) => ({ t: 'choose', text, options });
const wait = (seconds, text, extra = {}) => ({ t: 'wait', seconds, text, ...extra });
const act = (text, label, repeat, extra = {}) => ({ t: 'do', text, label, repeat, ...extra });
const cond = (text, extra = {}) => ({ t: 'condition', text, ...extra });
const Q = (id, chapter, title, place, summary, steps, reward = {}, extra = {}) =>
  ({ id, chapter, title, place, summary, steps, reward, ...extra });

const puzzle = (id, at, text, label, evidence, options, answer, extra = {}) =>
  ({ t: 'puzzle', id, at, text, label, evidence, options, answer, ...extra });
const listen = (text, label, segments, extra = {}) => ({ t: 'listen', at: 'library', text, label, segments, ...extra });

export const BROADCAST_STEPS = {
  small: 1,
  big: 3,
};

export const QUESTS = {
  // ---------------- 序章 · 报到日 ----------------
  'p0-1': Q('p0-1', 'p0', '南门', 'gate',
    '拖着箱子站在南门口。先找门卫老周报到。',
    [
      talk('zhou', 'gate', '去门卫室找老周', [
        L('zhou', '哟，这个点儿才到？行李箱轮子都快磨平了吧。'),
        L('you', '路上绕了两圈，导航把我带到北门去了。'),
        L('zhou', '正常。这校园南北门长得一个样，第一次来的人十有八九走反。'),
        L('zhou', '校园卡给你，宿舍在西边，食堂在东边。别急着找宿舍。'),
        L('you', '那先干什么？'),
        L('zhou', '图书馆门口有个姑娘，天天守着几箱旧纸。她一个人搬不动。'),
        L('zhou', '去搭把手。这学校别的不好说，人情味还是有的。'),
      ]),
      reach('library', '走到图书馆广场', { x: 12, z: 285, r: 22 }),
    ], { mood: 4, rep: 2, stamina: 6 }),

  'p0-2': Q('p0-2', 'p0', '那箱旧纸', 'library',
    '图书馆台阶下堆着几箱校史资料，赵知夏正一个人搬。',
    [
      npc('zhao', '找赵知夏搭话', [
        L('zhao', '同学，你是来帮忙的？太好了，我手都快断了。'),
        L('you', '老周让我来的。这些是什么？'),
        L('zhao', '校史社的东西。十几年前的广播稿、照片、磁带，一股霉味。'),
        L('zhao', '学校要办一个声音档案的小展，结果翻出来的东西比想象中多。'),
        L('zhao', '先帮我把最上面这箱搬到东侧收货点，那里有收货箱。'),
      ]),
      reach('library', '把箱子搬到图书馆东侧收货点', { ...STORY_SITES.libraryDelivery, r: 10, text: '把箱子搬到图书馆东侧收货点' }),
      npc('zhao', '回去找赵知夏', [
        L('zhao', '谢了。这个给你，算是工钱。'),
        L('zhao', '一台旧随身听。箱底翻出来的，不知道还能不能转。'),
        L('you', '……它刚才好像响了一下。'),
        L('zhao', '别吓我。这玩意儿十几年没装电池了。'),
        L('zhao', '你要是好奇就留着吧，我这儿实在没地方放。'),
      ]),
    ], { mood: 6, rep: 3, item: '旧随身听' }),

  'p0-3': Q('p0-3', 'p0', '第一段回声', 'library',
    '随身听在口袋里发烫。它在等一个安静的地方。',
    [
      listen('在图书馆用随身听重放第一段回声', '播放第一段回声', [
        '〔磁带底噪〕这里是校园广播站。再过四十分钟，晚自习就下课了。',
        '今天下了雨。经过教学楼的人，你们有没有留意，最顶上那盏灯还亮着？',
        '〔录音中断〕',
      ]),
      choose('声音里有人在说话。你要怎么处理这台随身听？', [
        { key: 'keep', label: '留在自己这儿', note: '你还没想好要不要把它交出去。', reply: '你把随身听塞回口袋。它凉了一点，像刚说完一句话。' },
        { key: 'give', label: '交给赵知夏的校史社', note: '让它回到该待的地方。', reply: '赵知夏愣了一下，把机器接过去，又还给你：先放你那儿吧，展还没做呢。' },
      ]),
      reach('lake', '去精工湖边走走', { r: 26, hours: [18, 24], loose: true, lateText: '天还没黑，湖边现在只有风。' }),
    ], { mood: 8, rep: 4, echo: 1 }),

  // ---------------- 第一章 · 失物招领 ----------------
  'c1-1': Q('c1-1', 'c1', '清单', 'library',
    '赵知夏列了一张清单：钥匙、饭卡、磁带，三件东西指向同一场广播。',
    [
      npc('zhao', '看看赵知夏的清单', [
        L('zhao', '我把箱子里缺的东西列出来了，三样。'),
        L('zhao', '一把旧钥匙，南门车棚；一张饭卡，J01 阶梯教室；一盘磁带，体育中心看台。'),
        L('you', '你怎么知道在哪儿？'),
        L('zhao', '因为每样东西上都贴着标签，标签上写着——归还日期：2013 年 6 月。'),
        L('zhao', '十三年了，没人去领。'),
        L('you', '那我们去领。'),
        L('zhao', '先找何一帆借辆车，车棚的锁只有他有钥匙。'),
      ]),
    ], { rep: 3, echo: 1 }),

  'c1-2': Q('c1-2', 'c1', '车棚的钥匙', 'gate',
    '何一帆在车棚修车。旧钥匙就挂在最里面那排。',
    [
      npc('he', '找何一帆借车', [
        L('he', '借车？随便挑，别挑那辆蓝的，链子刚断。'),
        L('you', '我在找一把旧钥匙，据说在车棚里。'),
        L('he', '最里面那排铁皮柜，锁早锈死了，谁都能拉开。'),
        L('he', '不过你得先帮我个忙——把那辆倒了的车扶起来，压着我工具包了。'),
      ]),
      take('gate', '旧钥匙', '在最里面那排铁皮柜找钥匙', { ...STORY_SITES.gateStorage, r: 9 }),
      npc('he', '给何一帆看钥匙', [
        L('he', '这钥匙……我小时候见过。车棚最里面那间工具房，一直锁着。'),
        L('he', '听说是以前广播站的人放的，具体谁的不知道。'),
        L('he', '你要真能打开，记得叫我一声。我好奇十几年了。'),
      ]),
    ], { rep: 4, echo: 1 }),

  'c1-3': Q('c1-3', 'c1', 'J01 的饭卡', 'j01',
    '有张饭卡在 J01 阶梯教室的桌肚里卡了十三年。它刚被清出来。',
    [
      npc('wen', '找温野打听阶梯教室', [
        L('wen', '阶梯教室？最里面那间，灯坏了一半，平时没人去。'),
        L('wen', '不过那儿有故事。听说以前有人在那儿录过广播，录到一半停电了。'),
        L('you', '你怎么知道？'),
        L('wen', '我收集故事啊。故事不用是真的，但得有人记得。'),
        L('wen', '最后一排靠窗的桌子刚清过，找出来的东西都放在门外了。'),
      ]),
      take('j01', '旧饭卡', '在 J01 门外的待领物品里找饭卡', { ...STORY_SITES.j01Supplies, r: 9 }),
      npc('wen', '把饭卡给温野看', [
        L('wen', '2013 届……这卡的主人姓周。'),
        L('you', '老周？门卫老周？'),
        L('wen', '那我就不知道了。不过你可以去问问他，他最爱讲当年的事。'),
        L('wen', '对了，这张卡背面写着一句话：节目没录完，对不起。'),
      ]),
    ], { rep: 4, echo: 1 }),

  'c1-4': Q('c1-4', 'c1', '看台的磁带', 'stadium',
    '体育中心看台最上层，风把一张旧报纸吹得哗哗响。',
    [
      npc('xu', '找许程问问看台', [
        L('xu', '看台？我天天在这儿跑，没注意过什么磁带。'),
        L('xu', '不过最上层靠西那边，有个位置永远没人坐，说是以前广播站的人喜欢坐那儿。'),
        L('xu', '看台刚整理过，找出来的东西放在外侧。你先去看看，我跑完这圈就来。'),
      ]),
      take('stadium', '旧磁带', '到看台外侧找磁带', { ...STORY_SITES.stadiumStand, r: 10 }),
      npc('xu', '和许程一起看看磁带', [
        L('xu', '磁带盒上写着：毕业晚会·终版。'),
        L('xu', '终版？那怎么还在这儿。'),
        L('you', '可能没来得及播。'),
        L('xu', '……那挺难受的。准备了那么久的东西，最后没播出去。'),
      ]),
    ], { rep: 4, echo: 1 }),

  'c1-5': Q('c1-5', 'c1', '修好它', 'j01',
    '磁带、钥匙、饭卡都齐了。还差一台能转的机器。',
    [
      npc('qiao', '找乔木借工具修随身听', [
        L('qiao', '皮带老化了，换一根就行。磁头也得擦。'),
        L('qiao', '工具我有，但得你自己动手。手作社不代做。'),
        L('qiao', '拆的时候慢一点，这机器比我们岁数都大。'),
      ]),
      puzzle('player', 'j01', '检查随身听的走带故障', '打开随身听', [
        '马达低鸣，但磁带不走。打开后盖，皮带已经裂开。',
        '检修便签：先恢复传动，再清理磁头，最后装带试听。',
      ], ['装带试听', '换下断裂的皮带', '擦净磁头'], [1, 2, 0]),
      wait(5, '把磁带放进去，按下播放', { hint: '听它转起来' }),
      npc('qiao', '告诉乔木修好了', [
        L('qiao', '成了？声音怎么样？'),
        L('you', '有杂音，但是能听清。'),
        L('qiao', '那就够了。旧东西能出声，就已经很给面子了。'),
        L('qiao', '钥匙你试过没有？我猜它不是开宿舍门的。'),
      ]),
    ], { mood: 6, rep: 4, echo: 2 }),

  'c1-6': Q('c1-6', 'c1', '广播站', 'gate',
    '钥匙上的锈，和 J01 顶楼那扇门的锁孔很像。',
    [
      talk('zhou', 'gate', '回南门找老周', [
        L('you', '老周，这把钥匙是开哪儿的？'),
        L('zhou', '……你从哪儿翻出来的。'),
        L('you', '车棚。还有这张饭卡，上面姓周。'),
        L('zhou', '（他沉默了一会儿，把手在裤子上擦了擦）'),
        L('zhou', '广播设备原来在 J01 顶楼。后来搬出来了，钥匙我还留着。'),
        L('you', '为什么？'),
        L('zhou', '因为里面那期节目，是我录砸的。'),
        L('zhou', '那天暴雨，线路跳了。我说等雨停再录，结果第二天大家就毕业走了。'),
        L('zhou', '十三年了。你要开就开吧，我不拦你。'),
      ]),
      reach('j01', '去 J01 外的广播设备台', { ...STORY_SITES.j01Broadcast, r: 12 }),
    ], { rep: 6, echo: 2 }),

  // ---------------- 第二章 · 旧广播站 ----------------
  'c2-1': Q('c2-1', 'c2', '三个零件', 'j01',
    '发射机缺三样东西：电子管、皮带、天线。',
    [
      npc('zhao', '和赵知夏清点设备', [
        L('zhao', '机器还能救。缺三样：电子管、传动皮带、天线。'),
        L('zhao', '电子管在图书馆收货点，皮带在体育中心的器材交接处，天线在情人坡小径旁。'),
        L('you', '你连这个都知道？'),
        L('zhao', '校史社不是白待的。资料里写得清清楚楚，就是没人去拿。'),
        L('zhao', '分头行动太慢，你跑一趟吧，我在这儿守着机器。'),
      ], { x:-203,z:145,bearing:145,at:'j01' }),
      take('library', '电子管', '在图书馆收货箱旁找电子管', { ...STORY_SITES.libraryDelivery, r: 9 }),
      take('stadium', '传动皮带', '在体育中心的器材交接处找皮带', { ...STORY_SITES.stadiumEquipment, r: 9 }),
      take('hill', '天线', '在情人坡小径旁找天线', { ...STORY_SITES.hillFinds, r: 9 }),
    ], { rep: 5, echo: 2, stamina: -6 }),

  'c2-2': Q('c2-2', 'c2', '当年的声音', 'hill',
    '设备齐了，但没人知道那期节目原本要说什么。',
    [
      npc('lan', '去情人坡问蓝禾', [
        L('lan', '信号塔？我常在这儿看云，塔下面确实埋着东西。'),
        L('lan', '不过你要找的不是天线，是人。当年广播站有个女生，天天在坡上练声。'),
        L('lan', '她说声音要往远处送，就得先学会听风。'),
        L('you', '她现在在哪儿？'),
        L('lan', '不知道。但她留下过一句话，我记到现在：'),
        L('lan', '「节目没有结尾，是因为结尾还没发生。」'),
      ]),
      npc('song', '去湖边找宋雪解一段话', [
        L('song', '你们在拼那期广播？我这儿正好有个谜。'),
        L('song', '磁带盒里夹了张纸条，上面写着三个词：雨、灯、门。'),
        L('song', '我猜是顺序。先下雨，再点灯，最后开门。'),
        L('you', '门是指广播站的门？'),
        L('song', '也许。谜底从来不在谜面上。'),
      ]),
      talk('zhou', 'gate', '把纸条拿给老周看', [
        L('zhou', '雨、灯、门……是我们那期节目的三段。'),
        L('zhou', '第一段写雨，第二段写晚自习的灯，第三段写毕业那天的门。'),
        L('zhou', '第三段我录了七遍，没一遍满意。'),
        L('you', '那就录第八遍。'),
        L('zhou', '（他笑了一下）你这孩子，说话倒挺像她。'),
      ]),
    ], { rep: 6, echo: 2, mood: 4 }),

  'c2-3': Q('c2-3', 'c2', '接通电源', 'j01',
    '零件装回去，还差最后一步：通电。',
    [
      puzzle('station', 'j01', '复原旧广播站的线路', '检查广播机', [
        '设备铭牌：电源未接通时先装好机内零件，最后接室外天线。',
        '检修手册：电子管装回插座后，才能检查传动皮带有没有打滑。',
      ], ['接室外天线', '装回电子管', '接好传动皮带'], [1, 2, 0], { ...STORY_SITES.j01Broadcast }),
      puzzle('tape', 'j01', '按旧节目单校准三段磁带', '校准节目带', [
        '盒中纸条写着「雨、灯、门」。',
        '老周记得，晚自习的灯在中间，毕业那天的门是压轴。',
      ], ['晚自习的灯', '毕业那天的门', '傍晚的雨'], [2, 0, 1], { ...STORY_SITES.j01Broadcast }),
      wait(6, '等机器热起来', { hint: '指示灯在闪' }),
    ], { rep: 5, stamina: -12, echo: 1 }),

  'c2-4': Q('c2-4', 'c2', '试播', 'j01',
    '机器响了。整栋楼都听见了。',
    [
      wait(8, '把磁带放进去，试播', { hint: '全楼都能听见' }),
      npc('zhao', '听赵知夏说完', [
        L('zhao', '……刚才那段，楼上楼下都探头出来了。'),
        L('you', '抱歉，音量没调好。'),
        L('zhao', '不用道歉。你知道吗，这栋楼十三年没响过广播了。'),
        L('zhao', '刚才有个男生跑下来问，是不是校庆要开始了。'),
        L('zhao', '我都没好意思说，我们只是修好了一台旧机器。'),
      ]),
    ], { mood: 8, rep: 5, echo: 1 }),

  'c2-5': Q('c2-5', 'c2', '被剪掉的那段', 'j01',
    '母带最后三十秒是空的。那里本来应该有结尾。',
    [
      choose('最后三十秒，怎么处理？', [
        { key: 'new', label: '准备一段新的结尾', note: '校庆直播时接上一句当下的留言。', flag: 'tape:record', reply: '赵知夏把话筒推到你面前：那你说吧，说什么都行。' },
        { key: 'old', label: '原样播出，让空白留着', note: '校庆直播时保留原带。', flag: 'tape:original', reply: '赵知夏点点头：也好。没说完的话，本来就不该替人说。' },
      ]),
      npc('zhao', '和赵知夏定下校庆的事', [
        L('zhao', '既然机器能用了，校庆那天我们把它播出去吧。'),
        L('zhao', '不过在那之前，还有件事。'),
        L('zhao', '湖在清淤，蓝禾说捞上来一个铁盒，钥匙孔很小。'),
        L('zhao', '我觉得，那里面才是真正的结尾。'),
      ]),
    ], { rep: 5, echo: 1, flag: 'cut' }),

  // ---------------- 第三章 · 湖底的唱片 ----------------
  'c3-1': Q('c3-1', 'c3', '清淤', 'lake',
    '湖底清淤，挖出来一个上锁的铁盒。',
    [
      npc('lan', '去湖边找蓝禾', [
        L('lan', '清淤的师傅昨天捞上来一个铁盒，锈得不成样子。'),
        L('lan', '他们撬了半天没撬开，就搁在岸边了。'),
        L('you', '钥匙孔是什么形状的？'),
        L('lan', '很小，圆的，像老式挂锁。'),
        L('lan', '对了，昨天半夜我路过，听见湖心亭那边有声音。'),
        L('lan', '像收音机没信号那种沙沙声。'),
      ], { ...STORY_SITES.lakeLan, at:'lake' }),
      reach('lake', '到湖边看向湖心亭', { x: -36, z: -52, r: 12, hours: [21, 24], loose: true, lateText: '湖心亭的动静要等天黑以后才听得清。' }),
      take('lake', '生锈的小钥匙', '在岸边石凳下摸到一把钥匙', { ...STORY_SITES.lakeBench, r: 8 }),
    ], { rep: 5, echo: 2, mood: -2 }),

  'c3-2': Q('c3-2', 'c3', '打开铁盒', 'library',
    '铁盒里不是钱，是一盘母带和一张合影。',
    [
      npc('zhao', '把铁盒带回图书馆', [
        L('zhao', '你真找到了。'),
        L('you', '钥匙在湖心亭的石凳下面。'),
        L('zhao', '（她把铁盒擦干净，钥匙转了两圈）'),
        L('zhao', '开了。'),
        L('zhao', '一盘母带。还有一张照片，边角都泡烂了。'),
      ]),
      wait(6, '把母带放进机器，听一遍', { hint: '这次是完整的' }),
      npc('zhao', '看照片背面写了什么', [
        L('zhao', '照片背面有字：2013 届毕业晚会，广播站全体。'),
        L('zhao', '中间那个男生……你觉不觉得眼熟？'),
        L('you', '……老周。'),
        L('zhao', '他年轻的时候，头发还挺多。'),
      ]),
    ], { mood: 6, rep: 5, echo: 2 }),

  'c3-3': Q('c3-3', 'c3', '照片上的人', 'gate',
    '拿着照片去南门，老周正在扫地。',
    [
      talk('zhou', 'gate', '把照片给老周', [
        L('you', '这张照片，是你们那届吧。'),
        L('zhou', '（他停下来，扫帚拄在地上）'),
        L('zhou', '……从哪儿捞出来的。'),
        L('you', '湖里。铁盒里还有一盘母带，是完整的。'),
        L('zhou', '完整的？'),
        L('zhou', '那年我们录到第三段，雨太大，线路跳了。'),
        L('zhou', '我说等雨停，可第二天一早，大家就都走了。'),
        L('zhou', '母带我一直以为丢了。'),
        L('you', '它没丢。它在湖里等了十三年。'),
        L('zhou', '（他抬手擦了擦眼睛，又装作在擦汗）'),
        L('zhou', '那……你们打算怎么办。'),
      ]),
      npc('zhao', '回图书馆和赵知夏商量', [
        L('zhao', '我想在校庆那天，把它播完。'),
        L('zhao', '不是放录音，是把它接到现场，让全校都听见。'),
        L('you', '老周会同意吗？'),
        L('zhao', '他要是不同意，刚才就不会问你「打算怎么办」。'),
      ]),
    ], { mood: 8, rep: 8, echo: 1 }),

  'c3-4': Q('c3-4', 'c3', '决定', 'library',
    '校庆还有三天。这件事要做成什么样，得你定。',
    [
      choose('这场广播，你想做成什么？', [
        { key: 'big', label: '把全校都叫来', note: '布置三个播出点，完成后额外获得 8 点声望。', flag: 'broadcast:big', reply: '赵知夏在纸上画了三个圈：图书馆、J01、湖心亭。' },
        { key: 'small', label: '只叫该来的人', note: '只布置图书馆广场，保留同样的结局选择。', flag: 'broadcast:small', reply: '赵知夏点点头：也好。有些人听见就够了。' },
      ]),
      npc('zhao', '领校庆的任务', [
        L('zhao', '三天后校庆。要做的事不少，我列一下。'),
        L('zhao', '按刚才选的场地架音箱。我已经把位置记进任务了。'),
        L('zhao', '还要有人来。你去请。'),
        L('you', '请谁？'),
        L('zhao', '该来的人。'),
      ]),
    ], { rep: 6, echo: 1, flag: 'scale' }),

  // ---------------- 第四章 · 回声之夜 ----------------
  'c4-1': Q('c4-1', 'c4', '布置播出点', 'library',
    '按照你选的校庆方案，把音箱架到对应地点。',
    [
      act('在图书馆广场架音箱', '架音箱', 2, { at: 'library', x: 12, z: 285 }),
      act('在 J01 门外架音箱', '架音箱', 2, { at: 'j01', x: -199, z: 113 }),
      act('在朝向湖心亭的岸边架音箱', '架音箱', 2, { at: 'lake', x: -36, z: -52 }),
    ], { rep: 5, stamina: -10, echo: 1 }),

  'c4-2': Q('c4-2', 'c4', '邀请', 'lake',
    '该来的人，得你一个个去请。',
    [
      npc('lin', '去湖边请林小满', [
        L('you', '校庆那天，图书馆会播一段广播。你来吗？'),
        L('lin', '播什么？'),
        L('you', '十三年没播完的一期节目。'),
        L('lin', '（她放下相机）那我得带够电池。'),
        L('lin', '这种事，一辈子碰不上几次。'),
      ]),
      npc('he', '去南门请何一帆', [
        L('he', '广播？我骑车路过能听见吗？'),
        L('you', '到图书馆广场就是播出现场。'),
        L('he', '那我骑车过去，顺路去接一位老同学。'),
        L('he', '放心，我准时到。'),
      ]),
      npc('xu', '去体育中心请许程', [
        L('xu', '我一个跑步的，去听广播？'),
        L('you', '有一段是写晚自习的灯。'),
        L('xu', '……那我去。我晚自习坐最后一排，灯总坏。'),
      ]),
    ], { rep: 6, mood: 4, echo: 1 }),

  'c4-3': Q('c4-3', 'c4', '突发', 'j01',
    '校庆当天下午，天阴了。',
    [
      reach('j01', '把设备转移到 J01 的广播设备台', { ...STORY_SITES.j01Broadcast, r: 12 }),
      puzzle('storm', 'j01', '在暴雨到来前保护广播设备', '处理受潮线路', [
        '雨水已经沿电缆往配电箱流。箱盖贴着「带电时不得碰线」。',
        '备用设备放在干燥处，等旧线路隔离后可以切换。',
      ], ['转移并遮好旧设备', '接通干燥的备用设备', '先断开旧电源'], [2, 0, 1], { ...STORY_SITES.j01Broadcast }),
      puzzle('air', 'j01', '检查回声之夜的播出顺序', '检查播出清单', [
        '现场单：先确认返听，再打开对外输出；母带只在确认信号后播放。',
        '赵知夏举起写着「先听到自己」的纸。',
      ], ['播放母带', '开启对外输出', '检查返听'], [2, 1, 0], { ...STORY_SITES.j01Broadcast }),
    ], { rep: 6, stamina: -14, mood: -2 }),

  'c4-4': Q('c4-4', 'c4', '回声之夜', 'library',
    '晚上七点，图书馆广场。人比想象中多。',
    [
      npc('zhao', '和赵知夏最后确认', [
        L('zhao', '都准备好了。'),
        L('you', '紧张吗？'),
        L('zhao', '紧张。但比紧张更多的是——终于。'),
        L('zhao', '老周在台下第二排。他穿了件新衬衫。'),
      ]),
      listen('播放母带，完成回声之夜的广播', '播出母带', [
        '雨。那天我们在窗台放了只空杯子，想知道一场雨能装满多少话。',
        '灯。操场散场后，只有教室顶上那一盏灯一直留着。',
        '门。明天出南门的人，记得替后面的人扶一下门。',
        '〔尾声〕谢谢你听了这么久。河北工程大学校园广播，今天播送到这里。',
      ], { recordedLine: '〔现场补录〕今天出南门的人也帮我留一下门。后面还有一届要进来。' }),
      npc('zhao', '广播结束之后', [
        L('zhao', '……播完了。'),
        L('you', '嗯。'),
        L('zhao', '台下没人走。'),
        L('zhao', '老周一直在鼓掌，手都红了。'),
      ]),
    ], { mood: 12, rep: 10, echo: 2 }),

  'c4-5': Q('c4-5', 'c4', '尾声', 'library',
    '母带已经播完。接下来，它该去哪儿。',
    [
      choose('这盘母带，最后放在哪里？', [
        { key: 'archive', label: '交给校史社，做成常设展', note: '让以后每一届都听得见。需要声望 60、完成 4 条支线。', need: { rep: 60, side: 4 }, reply: '赵知夏把母带放进玻璃柜，标签上写：2013—2026，未完成，已续。' },
        { key: 'new', label: '把你的声音也录进去', note: '旧的声音加上新的，一起留着。', reply: '你对着话筒说了三十秒。赵知夏没问内容，只是按下了录音键。' },
        { key: 'silent', label: '让它回到湖里', note: '有些东西，听过就够了。', reply: '你把母带装回铁盒，走回湖心亭，把它放回水里。湖面很静。' },
      ]),
    ], {}, { ending: true }),
};

// ---------------- 支线 ----------------
export const SIDE = {
  s1: {
    id: 's1', title: '麦芽的旧项圈', giver: '麦芽', place: 'hill', chapter: 'c1',
    summary: '麦芽在情人坡上转圈，像在找什么。',
    steps: [
      take('hill', '旧项圈', '在情人坡的草丛里找项圈', { ...STORY_SITES.hillFinds, r: 9 }),
      reach('lake', '带麦芽去湖边走走', { r: 26 }),
    ],
    reward: { mood: 8, rep: 2, echo: 1 },
    done: '麦芽叼着项圈不肯松口，一路小跑。项圈内侧刻着一个旧名字。',
  },
  s2: {
    id: 's2', title: '陪许程跑一圈', giver: '许程', place: 'stadium', chapter: 'c1',
    summary: '体测快到了，许程缺个陪跑的。',
    steps: [
      reach('stadium', '在体育中心集合', { r: 24 }),
      reach('stadium', '绕到看台东侧', { x: -470, z: 470, r: 16 }),
      reach('stadium', '绕到看台西侧', { x: -492, z: 440, r: 16 }),
      reach('stadium', '回到起点', { r: 20 }),
    ],
    reward: { stamina: -8, mood: 6, rep: 3, credits: 1 },
    done: '绕完看台，许程递给你一瓶水：你比看着能跑。',
  },
  s3: {
    id: 's3', title: '湖边的鱼', giver: '蓝禾', place: 'lake', chapter: 'c1',
    summary: '蓝禾想看看今年湖里能钓上什么。',
    steps: [{ t: 'fish', count: 1, text: '在精工湖钓一条鱼' }],
    reward: { mood: 5, rep: 2, echo: 1 },
    done: '鱼放回了水里。蓝禾在记录本上写：又多一种。',
  },
  s4: {
    id: 's4', title: '图书馆的还书车', giver: '赵知夏', place: 'library', chapter: 'c1',
    summary: '还书车堆了两层，赵知夏一个人整理不完。',
    steps: [{ t: 'do', text: '把还书车上的书码回架子', label: '整理一层', repeat: 2, at: 'library' }],
    reward: { mood: 3, rep: 3, credits: 1 },
    done: '最后一本归位。赵知夏说：你要是想打工，图书馆真缺人。',
  },
  s5: {
    id: 's5', title: '给乔木找木料', giver: '乔木', place: 'j01', chapter: 'c2',
    summary: '手作社要做一批校庆用的音箱外壳。',
    steps: [
      take('hill', '木料', '在情人坡捡一段干木', { ...STORY_SITES.hillPath, r: 9 }),
      take('j01', '木料', '在 J01 门外捡木托盘', { ...STORY_SITES.j01Supplies, r: 9 }),
      take('gate', '木料', '在南门车棚找废木板', { ...STORY_SITES.gateStorage, r: 9 }),
    ],
    reward: { mood: 5, rep: 4, item: '手作音箱' },
    done: '乔木把音箱递给你：校庆那天用这个，比买的强。',
  },
  s6: {
    id: 's6', title: '计时骑行', giver: '何一帆', place: 'gate', chapter: 'c1',
    summary: '何一帆想看看你能不能骑进六分钟。',
    steps: [{ t: 'mission', kind: 'race', text: '完成一次校园计时骑行' }],
    reward: { mood: 5, rep: 3, stamina: -6 },
    done: '何一帆看了眼成绩：行啊，下次带你走内环近路。',
  },
  s7: {
    id: 's7', title: '雨夜送件', giver: '何一帆', place: 'gate', chapter: 'c1',
    summary: '雨夜有一单急件，从 J01 送到图书馆。',
    steps: [{ t: 'mission', kind: 'rain', text: '完成一次雨夜送件' }],
    reward: { mood: 6, rep: 4 },
    done: '包裹送到时还干着。收件人说了声谢谢，声音很轻。',
  },
  s8: {
    id: 's8', title: '坡上的星星', giver: '蓝禾', place: 'hill', chapter: 'c2',
    summary: '蓝禾说今晚适合看星星，前提是天气够好。',
    steps: [
      reach('hill', '到情人坡和蓝禾会合'),
      cond('在情人坡等到 21:00 后的晴天', { at: 'hill', hours: [21, 24], weather: ['sunny', 'clear', 'blue'] }),
      wait(8, '在情人坡停留，观察星空', { at: 'hill' }),
    ],
    reward: { mood: 10, rep: 2, echo: 1 },
    done: '蓝禾说：你看，那是北斗。你看了半天，只看见很多星星。',
  },
};

// ---------------- 随机事件 ----------------
export const EVENTS = [
  {
    id: 'rain', title: '雨中偶遇', weight: 3, cooldown: 240,
    cond: { weather: ['rainy'], minChapter: 1 },
    lines: [L('sys', '天说变就变，雨点砸在肩上。')],
    effect: { mood: -3 },
  },
  {
    id: 'snack', title: '阿姨的加餐', weight: 2, cooldown: 300,
    cond: { place: ['j01', 'library'], minChapter: 0 },
    lines: [L('sys', '食堂阿姨路过，往你手里塞了个热包子。'), L('you', '……谢谢阿姨。')],
    effect: { stamina: 16, mood: 4 },
  },
  {
    id: 'flyer', title: '社团招新', weight: 2, cooldown: 260,
    cond: { place: ['library', 'gate'], minChapter: 0 },
    lines: [L('sys', '有人往你手里塞了张传单，还没看清人就跑了。'), L('you', '图书馆门口，社团展，今天最后一天。')],
    effect: { rep: 1, mood: 1 },
    quest: { title: '去图书馆看社团展', place: 'library', seconds: 240 },
  },
  {
    id: 'mai', title: '麦芽叼来的东西', weight: 2, cooldown: 360,
    cond: { minChapter: 1 },
    lines: [L('sys', '麦芽不知道从哪儿叼来个零件，放在你脚边，尾巴摇得飞快。')],
    effect: { part: 1, mood: 3 },
  },
  {
    id: 'flat', title: '车胎没气', weight: 2, cooldown: 420,
    cond: { minChapter: 1, riding: true },
    lines: [L('sys', '后轮一软，车圈蹭着地面响。')],
    effect: { mood: -4, stamina: -4 },
    options: [
      { key: 'fix', label: '蹲下来补胎', note: '花几分钟，但能继续骑。', effect: { stamina: -6 }, reply: '你补好了胎，手上全是黑的。' },
      { key: 'walk', label: '推着走', note: '省事，但心情好不了。', effect: { mood: -4 }, reply: '你推着车走了一段，链条一路在响。' },
    ],
  },
  {
    id: 'echo', title: '随身听自己响了', weight: 3, cooldown: 200,
    cond: { minChapter: 1 },
    lines: [L('echo', '（沙沙声）……第三段，再录一次。'), L('you', '谁在说话？')],
    effect: { echo: 1, mood: 2 },
  },
  {
    id: 'ask', title: '有人问路', weight: 2, cooldown: 200,
    cond: { minChapter: 0, place: ['gate', 'library', 'j01'] },
    lines: [L('sys', '一个新生举着手机问你：图书馆往哪边走？')],
    options: [
      { key: 'walk', label: '带他走过去', note: '绕一段路，但人家记住了你。', effect: { rep: 3, mood: 2, stamina: -4 }, reply: '他一路说了三次谢谢。' },
      { key: 'point', label: '指个方向', note: '省时间。', effect: { rep: 1 }, reply: '他道了谢，往你指的方向跑了。' },
    ],
  },
  {
    id: 'ball', title: '球场缺人', weight: 2, cooldown: 300,
    cond: { place: ['stadium'], minChapter: 1 },
    lines: [L('sys', '球滚到你脚边，场上有人喊：哥们儿，来一个？')],
    options: [
      { key: 'join', label: '上场打十分钟', note: '出一身汗。', effect: { stamina: -12, mood: 6, rep: 2 }, reply: '你投进了一个，场边有人吹口哨。' },
      { key: 'pass', label: '把球踢回去', note: '今天算了。', effect: { mood: 1 }, reply: '球滚回去，场上的人朝你摆摆手。' },
    ],
  },
  {
    id: 'fog', title: '湖面晨光', weight: 2, cooldown: 360,
    cond: { place: ['lake'], weather: ['sunny', 'clear'], minChapter: 1 },
    lines: [L('sys', '阳光落在湖面上，湖心亭的倒影随着水波轻轻晃动。')],
    effect: { mood: 4, echo: 1 },
  },
  {
    id: 'parcel', title: '快递到了', weight: 2, cooldown: 480,
    cond: { minChapter: 2 },
    lines: [L('sys', '手机震了一下：快递已到南门驿站，三天后自动退回。')],
    effect: { mood: 1 },
    quest: { title: '去南门取快递', place: 'gate', seconds: 180 },
  },
  {
    id: 'lamp', title: '路灯闪了一下', weight: 1, cooldown: 500,
    cond: { hours: [20, 24], minChapter: 2 },
    lines: [L('sys', '头顶的路灯闪了两下，灭了。'), L('echo', '（很轻的一声）……门没关。')],
    effect: { mood: -3, echo: 1 },
    quest: { title: '去 J01 确认旧广播站的门', place: 'j01', seconds: 300 },
  },
  {
    id: 'sunset', title: '火烧云', weight: 2, cooldown: 600,
    cond: { hours: [17, 19], weather: ['sunny', 'clear', 'blue'], minChapter: 1 },
    lines: [L('sys', '西边的云烧起来了，整条路都是橘色的。')],
    effect: { mood: 6 },
  },
];

// ---------------- 结局 ----------------
export const ENDINGS = {
  archive: {
    id: 'archive', title: '回声长存', badge: '守声人',
    text: '校史社多了一个常设展，玻璃柜里放着那盘母带。标签上写：2013—2026，未完成，已续。\n后来每届新生入学，都会在展柜前站一会儿。老周退休那天，把扫帚靠在门边，进去听了最后一遍。',
  },
  new: {
    id: 'new', title: '新的开始', badge: '续写者',
    text: '母带的最后三十秒，现在是你的声音。\n赵知夏说，这样这期节目就有两个结尾了：一个属于 2013，一个属于现在。\n你把随身听收进抽屉。它偶尔还会响，但不再是因为旧事。',
  },
  silent: {
    id: 'silent', title: '静默告别', badge: '听风的人',
    text: '铁盒沉回湖底，水面合上，没有声音。\n老周在岸边站了很久，说：这样也好，它本来就该在水里。\n第二天清淤结束，湖面恢复了原来的样子。你路过时，总觉得水下有人在说话。',
  },
};

export const ACHIEVEMENTS = [
  { id: 'first', title: '第一段回声', note: '收集到第一片回声', test: s => s.stats.echoes >= 1 },
  { id: 'collector', title: '拾声者', note: '收集 10 片回声', test: s => s.stats.echoes >= 10 },
  { id: 'known', title: '校园名人', note: '声望达到 80', test: s => s.stats.rep >= 80 },
  { id: 'warm', title: '老好人', note: '心情达到 90', test: s => s.stats.mood >= 90 },
  { id: 'walker', title: '走遍校园', note: '到访全部 6 个地点', test: s => s.visited >= 6 },
  { id: 'helper', title: '支线达人', note: '完成 6 条支线', test: s => s.sideDone >= 6 },
  { id: 'night', title: '夜行者', note: '在 0 点到 4 点之间还在校园里', test: s => s.hours >= 0 && s.hours < 4 },
  { id: 'finish', title: '通关', note: '完成主线', test: s => Boolean(s.ending) },
];

export const MAIN = [
  'p0-1', 'p0-2', 'p0-3',
  'c1-1', 'c1-2', 'c1-3', 'c1-4', 'c1-5', 'c1-6',
  'c2-1', 'c2-2', 'c2-3', 'c2-4', 'c2-5',
  'c3-1', 'c3-2', 'c3-3', 'c3-4',
  'c4-1', 'c4-2', 'c4-3', 'c4-4', 'c4-5',
];
