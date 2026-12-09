export const DEVELOPING_CAST = {
  cheng: {name:'程野',model:'dev-cheng',color:0x596676},
  shen: {name:'沈知遥',model:'dev-shen',color:0xece8e0},
  zhouWan: {name:'周晚',model:'dev-zhou-wa',color:0x7d4a61},
  lin: {name:'林小满',model:'dev-lin',color:0x57715d},
  guard: {name:'老周',model:'dev-guard',color:0x454d3c},
};

export const DEVELOPING_ROUTES = {
  archive:{name:'校园跑与四季全景',item:'手记·四季篇',label:'走校园跑与情人坡四季全景线',note:'逛图书馆、J01、体育中心校园跑，登上情人坡思政亭拍全校全景、看日出夕阳与冬雪。',next:'archive1'},
  meeting:{name:'有琴亭与精工湖日落',item:'手记·湖畔篇',label:'走西南四亭、有琴亭与精工湖东侧日落线',note:'沿西南四亭水岸寻猫，打卡有琴亭与铸新碑，在精工湖东侧看最美日落。',next:'meeting1'},
  rewrite:{name:'捉住偷外卖的人',item:'外卖失窃线索单',label:'走「美团大学」抓偷外卖贼特别线',note:'南门外卖架又丢外卖了！和老周一起顺藤摸瓜，当场捉住顺手牵羊的家伙，完璧归赵。',next:'rewrite1'},
};

const point=(place,name,x,z,bearing=0)=>({place,name,x,z,bearing});
const gate=point('gate','南门外卖架与值班点',31,546,85);
const gateArch=point('gate','南门假山竹林广场',9,436,0);
const zhuxin=point('lake','精工湖铸新碑',21,-36,0);
const youqin=point('lake','有琴亭',121,-396,210);
const lakeEast=point('lake','精工湖东侧落日观景点',180,-210,270);
const loverHill=point('lake','情人坡思政亭全景台',25,-526,180);
const trail=point('lake','西南四亭水岸石板路',-185,148,55);
const library=point('library','图书馆南广场',40,292,150);
const libraryReturn=point('library','图书馆北路校刊展架',-39,114,45);
const exhibit=point('j01','J01 教学楼连廊',-177,154,65);
const stadiumRun=point('stadium','体育中心外环校园跑打卡点',-520,395,20);
const chaseFork=point('library','图书馆北路岔口',-18,116,270);
const thiefBench=point('lake','西南水岸长椅',-176,144,230);
const meetingStops={path:{shore:lakeEast,lamps:zhuxin}};

export const DEVELOPING_SETS = {
  overlook:{label:'情人坡思政亭全景台',at:point('lake','全景三脚架',23,-524,180),kind:'camera'},
  firstPortrait:{label:'精工湖铸新碑',at:point('lake','铸新碑留影点',19,-38,0),kind:'camera',
    actor:{id:'cheng',at:point('lake','程野',23,-36,200)}},
  graduation:{label:'情人坡全景机位',at:point('lake','全景三脚架',23,-524,180),kind:'camera',
    actor:{id:'zhouWan',at:point('lake','周晚',28,-526,160)}},
  trail:{label:'西南四亭水岸',at:point('lake','水岸路灯',-183,146,0),kind:'lamp'},
  shelter:{label:'有琴亭',at:point('lake','有琴亭长椅',119,-394,0),kind:'shelter',shoreLight:point('lake','精工湖东侧路灯',178,-208,270)},
  archives:{label:'图书馆南广场',at:point('library','迎新签字桌',42,290,0),kind:'archive'},
  exhibit:{label:'J01 校园展区',at:point('j01','招新展板',-174,151,220),kind:'display',
    actor:{id:'cheng',at:point('j01','程野',-172,155,260)}},
  libraryReturn:{label:'图书馆北路展架',at:point('library','校刊展架',-41,112,180),kind:'display'},
  guard:{label:'南门外卖架值班点',at:point('gate','门卫桌',34,546,0),kind:'guard'},
  road:{label:'图书馆北路岔口',at:point('library','路灯线索点',-16,114,0),kind:'lamp'},
  reunion:{label:'西南水岸长椅',at:point('lake','水岸长椅',-174,142,0),kind:'shelter',
    actor:{id:'cheng',at:point('lake','程野',-179,145,80)}},
};

const line=(who,text)=>({who,text});
const talk=(who,label,...lines)=>({type:'talk',who,label,lines:lines.map(([speaker,text])=>line(speaker,text))});
const choice=(label,text,options)=>({type:'choice',label,text,options});
const option=(label,note,effect={})=>({label,note,...effect});
const task=(label,text,at)=>({type:'task',label,text,at});
const chapter=(title,at,date,season,weather,hours,steps,set)=>({title,at,sky:{date,season,weather,hours},steps,set});

const bagChoice = choice(
  '翻开《河工大漫游手记》',
  '手记里夹着三张邯郸成语探索签：去跑校园跑并登情人坡看全景、去有琴亭与精工湖东侧看日落，或者去南门抓偷外卖的家伙。先走哪一条？',
  Object.entries(DEVELOPING_ROUTES).map(([route,data])=>option(data.label,data.note,{route,next:data.next})),
);

export const DEVELOPING_SCENES = {
  opening:chapter('邯郸学步',gateArch,'初春 · 迎新晨雾','spring','foggy',7+20/60,[
    talk('guard','和南门的老周聊聊',
      ['老周','同学，刚进南门吧？拉杆箱别卡着红砖缝，欢迎来到河北工程大学！'],
      ['你','大叔好！我在网上看学长学姐都管咱学校叫“宇达职业技术学院”，还叫“美团大学”？'],
      ['老周','哈哈，可不是嘛！咱们校区大、地势平，外卖小哥天天绕着南门和外环跑，大伙儿一边吐槽校园跑和丢外卖，一边又最爱在精工湖边吹晚风。'],
      ['程野','你好，我是摄影社的程野。邯郸是成语之都，我们做了本《河工大四季漫游手记》，每一站都用一句成语命名，带你把全校精华地标逛一遍。'],
      ['你','第一站叫《邯郸学步》？'],
      ['程野','对！刚入校先学着认路。等这阵晨雾散开，先拍下南门假山竹林的第一张打卡照，咱们再去精工湖铸新碑。']),
    {type:'wait',label:'等南门晨雾散开',text:'站在南门假山竹林前稍等片刻，看阳光照亮中轴广场。',hours:8+5/60,weather:'sunny',seconds:4},
    {type:'photo',label:'取景 · 拍下南门入校第一照',text:'把南门假山、微倾的竹林和中轴大道一起收进取景框。',subject:'gate',fallback:'保留入校打卡照'},
    {...talk('cheng','把打卡照贴进手记',
      ['程野','构图很稳！这第一页《邯郸学步》就算盖章了。'],
      ['老周','沿着中轴往北走过图书馆，就是精工湖和铸新碑。路上要是看见路边小黄车，直接骑着走，比走着省力多啦！'],
      ['旁白','你把第一张照片夹进手记，朝精工湖铸新碑走去。']),next:'origin2023'},
    bagChoice,
  ],'guard'),

  origin2023:chapter('初露锋芒',zhuxin,'春日 · 精工湖畔','spring','sunny',15+30/60,[
    talk('shen','在精工湖铸新碑前遇见沈知遥',
      ['沈知遥','你好呀！这就是精工湖南岸最标志性的「铸新碑」。'],
      ['程野','每届新生进来，十个里有八个会在铸新碑前面拍合影。你今天也帮我们按一张？'],
      ['沈知遥','别光顾着拍碑，把后面的精工湖水面和远处的思政亭也带进去才好看。'],
      ['你','你们在聊什么这么开心？'],
      ['沈知遥','在聊“美团大学”的日常！昨天周晚在体育中心跑校园跑差点超时，回来发现外卖还被顺走了，气得要在校刊上写一篇《抓贼指南》。']),
    {type:'photo',who:'shen',with:'cheng',label:'取景 · 精工湖铸新碑合影',text:'把铸新碑、沈知遥和程野，以及背后的精工湖水一起收入画面。',subject:'shen',fallback:'保留铸新碑合影'},
    talk('shen','在铸新碑下决定手记归属',
      ['沈知遥','拍得真不错！铸新碑讲究“革故鼎新”，你的大学第一页已经有了个漂亮开头。'],
      ['程野','这张铸新碑底片谁来保管？不管谁拿着，后面三条探索线都等你亲自去走完。']),
    choice('决定铸新碑纪念照由谁保管','三人看过照片都很满意，选一个人替大家收好这张铸新碑初遇照。',
      [option('交给沈知遥','她夹进成语笔记本里，约你去有琴亭看落日。',{set:{firstPrint:'shen'}}),
       option('交给程野','他放进相机包硬夹，约你上情人坡拍全景。',{set:{firstPrint:'cheng'}}),
       option('自己收进手记','你在背面写下今天的日期和“河北工程大学”。',{set:{firstPrint:'you'}})]),
    talk('shen','出发去图书馆南广场选路线',
      ['沈知遥','沿着广场往南走几步到图书馆南广场，就能正式开启三条探索路线了。']),
  ],'firstPortrait'),

  bagPresent:chapter('三顾茅庐',library,'春日 · 图书馆南广场','spring','sunny',10.0,[
    talk('lin','在图书馆南广场翻开探索路线',
      ['林小满','欢迎来到图书馆南广场！手记里的三条路线风格完全不同：'],
      ['林小满','想体验校园跑、四季变幻和情人坡拍全景日出夕阳，选「四季全景线」；想找橘猫、逛有琴亭、去精工湖东侧看最美日落，选「湖畔日落线」；'],
      ['林小满','如果你想替全校同学出一口恶气——现在南门外卖架刚报案，选「捉住偷外卖的人」特别线！']),
    bagChoice,
  ],'archives'),

  // ========== 路线一：校园生活、校园跑与情人坡四季全景 ==========
  archive1:chapter('春风得意',library,'春日 · 图书馆南广场','spring','clouds',15.0,[
    talk('lin','和林小满聊「美团大学」日常',
      ['林小满','刚踏进“宇达职业技术学院”，是不是觉得从宿舍走到教学楼像跨市通勤？'],
      ['你','怪不得大家戏称美团大学，骑上小黄车才算真正融入校园。'],
      ['林小满','哈哈，等会儿去 J01 教学楼连廊看看社团招新，再跟周晚去体育中心打个校园跑卡，最后一定要上情人坡思政亭拍一张全校全景！']),
    task('前往 J01 教学楼连廊','穿过海棠与樱花林荫道，去 J01 看看社团招新。',exhibit),
  ],'archives'),

  recruit2024:chapter('毛遂自荐',exhibit,'春日 · J01 教学楼连廊','spring','cloudy',15.5,[
    talk('lin','在 J01 连廊报名四季影像征集',
      ['林小满','邯郸最有名的成语之一就是《毛遂自荐》！摄影社和校刊正在招人拍“河工大四季全景”，敢不敢毛遂自荐接下这个任务？'],
      ['程野','只要你能拍齐情人坡的日出、夕阳、全景和冬雪，咱们直接给你挂在图书馆展架最显眼的位置！'],
      ['你','没问题，正好把校园每个角落都逛个透。']),
    choice('决定如何接下征集任务','林小满递来报名表，你可以按自己的节奏推进。',
      [option('豪气接单，全校四季我全包了','校刊展架为你预留头版位置。',{set:{archiveEnding:'exposure'}}),
       option('随缘慢逛，留点空白给后来人','一边漫游一边拍，不赶进度。',{set:{archiveEnding:'blank'}})]),
    task('去体育中心外环参加校园跑','沿着外环金槐大道前往体育中心，找周晚体验河工大吐槽最多的“校园跑”！',stadiumRun),
  ],'exhibit'),

  archive2:chapter('挥汗如雨',stadiumRun,'夏日 · 体育中心与外环金槐','summer','overcast',17.5,[
    talk('zhouWan','在体育中心外环和周晚吐槽校园跑',
      ['周晚','呼——终于又跑完两公里！你说这校园跑是不是全校吐槽排行榜第一名？'],
      ['你','第一是校园跑，第二是南门丢外卖，第三大概是早八抢不到小黄车！'],
      ['周晚','太真实了！不过说实话，傍晚沿着外环这一排金槐树和双臂路灯慢跑吹风，抬头看体育中心亮灯，其实还挺治愈的。'],
      ['程野','跑完步别急着走，帮我看看手记里的校刊展板，顺便去图书馆北路感受一下秋风。']),
    task('前往图书馆北路校刊展架','沿着红线装饰双臂灯步道走到图书馆北路，迎接深秋。',libraryReturn),
  ],'exhibit'),

  archive3:chapter('一叶知秋',libraryReturn,'深秋 · 图书馆北路与内环悬铃木','autumn','clouds',16.2,[
    talk('lin','在图书馆北路赏秋叶',
      ['林小满','你看，内环 1 米绿化带里的悬铃木和外环的金槐全黄了，一叶知秋，河工大的秋天是整年最出片的时候。'],
      ['你','接下来就是重头戏——上情人坡思政亭了吧？'],
      ['林小满','对！情人坡是全校视野最开阔的高点，看日出、看夕阳、拍学校全景全靠那儿。']),
    choice('整理秋季展板方案','你想在图书馆校刊展架上重点突出什么画面？',
      [option('挂满四季实景全景照','把春花、夏湖、秋槐、冬雪拼成河工大名片。',{set:{archiveEnding:'exposure'},next:'quiet2026'}),
       option('留出一块「校园回声」空白墙','邀请路过的同学自己贴照片、写故事。',{set:{archiveEnding:'blank'},next:'quiet2026'})]),
  ],'libraryReturn'),

  quiet2026:chapter('登高望远',loverHill,'深秋 · 情人坡夕阳','autumn','cloudy',17.7,[
    talk('cheng','在情人坡思政亭看夕阳',
      ['程野','站到思政亭前面往南看——精工湖、图书馆、教学楼、体育中心全在脚下，这就是河工大最经典的机位！'],
      ['旁白','傍晚的夕阳把整座校园染成暖金色，内环和外环的 900 多盏路灯正一盏盏亮起。'],
      ['程野','要不要顺手把这幕情人坡夕阳也拍进手记？']),
    choice('是否在情人坡拍下夕阳','夕阳正落在图书馆与精工湖之间。',
      [option('按下快门，留住情人坡夕阳','暖金色的校园全景收进相册。',{set:{quietPhoto:true}}),
       option('静静看一会儿，留给眼睛记着','不举相机，吹一会儿山坡上的秋风。',{set:{quietPhoto:false}})]),
    task('次日清晨在情人坡等日出','明天一早再来思政亭，看看晨光洒满校园的日出。',loverHill),
  ],'overlook'),

  lab2027:chapter('旭日东升',loverHill,'春日 · 情人坡日出','spring','sunny',6+20/60,[
    talk('lin','在情人坡思政亭看校园日出',
      ['林小满','早安！平时起不来早八，为了在情人坡看一次日出居然真的爬上来了！'],
      ['旁白','清晨第一缕橘红日光越过东侧楼群，精工湖面泛起一层细碎的金光，整座校园慢慢苏醒。'],
      ['林小满','把早起的这一刻记下来吧，等盛夏再来这儿拍一张全校全景毕业照。']),
    task('盛夏重回情人坡拍学校全景','等夏风吹起，在思政亭前拍下河工大最完整的全景。',loverHill),
  ],'overlook'),

  graduation2027:chapter('风华正茂',loverHill,'盛夏 · 情人坡全景打卡','summer','sunny',17.3,[
    talk('cheng','在情人坡准备拍全校全景',
      ['程野','全校最开阔的视角就在这儿！你可以选和我们一起站进全景框里，或者单独拍一张纯风景全校全景。'],
      ['周晚','放心，这次我不抢镜，保证把精工湖、图书馆和体育中心都框得整整齐齐！']),
    choice('决定情人坡全景照拍法','思政亭前视野极佳，整座河北工程大学尽收眼底。',
      [option('和伙伴一起站进全景框','把青春笑脸和全校风景一起定格。',{set:{graduationTogether:true}}),
       option('拍一张纯粹的河工大全景明信片','让红砖建筑、精工湖与林荫道当绝对主角。',{set:{graduationTogether:false}})]),
    {type:'photo',who:'cheng',label:'取景 · 情人坡拍学校全景合影',text:'站到程野身旁，以整座河工大校园为背景拍下全景合影。',subject:'cheng',requires:{graduationTogether:true},fallback:'保留全景合影'},
    {type:'photo',who:'cheng',portraitWithPlayer:false,label:'取景 · 情人坡拍河工大纯风景全景',text:'俯瞰整个校园中轴、精工湖与林荫大道，拍下最美全景。',subject:'cheng',requires:{graduationTogether:false},fallback:'保留全校全景照'},
    talk('cheng','约定初雪再登情人坡',
      ['程野','太绝了！这张全景照完全可以直接当学校宣传片封面。等今年第一场雪落下来，咱们再来思政亭看一次白雪河工大。']),
    task('初冬飘雪再访情人坡','在冬雪里完成四季漫游手记的最后一页。',loverHill),
  ],'graduation'),

  lastSnow2027:chapter('雪泥鸿爪',loverHill,'初冬 · 情人坡赏雪','winter','snowy',8.4,[
    talk('cheng','在初雪的思政亭合上手记',
      ['程野','下雪啦！你看山坡上踩出的脚印，正如苏轼写的“雪泥鸿爪”——走过的地方，总会留下痕迹。'],
      ['你','从南门《邯郸学步》走到情人坡看日出、夕阳、全景和冬雪，这一圈逛下来，好像真的在河工大过完了一整个四季。'],
      ['程野','最后一页交给你决定：是把这套四季全景公开展出，还是留出一格空白，让每个打开网页的同学自己续写？']),
    choice('决定四季手记的最终归宿','春夏秋冬已全部集齐，选一个最打动你的结局。',
      [option('公开展出《河工大四季全景》','让新生、校友和远方的朋友都能一眼看见母校四季。',{ending:'exposure',prefer:{archiveEnding:'exposure'}}),
       option('留白一页，写成「校园回声」','把最后一页留给每一个路过这里的人。',{ending:'blank',prefer:{archiveEnding:'blank'}})]),
  ],'overlook'),

  // ========== 路线二：西南四亭寻猫、有琴亭与精工湖东侧日落 ==========
  meeting1:chapter('按图索骥',trail,'夏日 · 西南四亭水岸','summer','sunny',16+20/60,[
    talk('shen','在西南四亭水岸跟着麦芽找橘猫',
      ['沈知遥','嘘——你看石板路边那四座亲水亭，小狗「麦芽」刚刚一直朝那边摇尾巴，校园里最胖的橘猫准在那儿晒太阳！'],
      ['你','这一排装饰双臂路灯配水岸四亭，风景真舒服。'],
      ['沈知遥','走，顺着水岸往精工湖东北方向去「有琴亭」，听说傍晚的风吹过湖面，亭子边上特别安静，像听见琴声一样。']),
    task('前往精工湖畔的有琴亭','沿湖岸步道前往有琴亭，准备看精工湖日落。',youqin),
  ],'trail'),

  meeting2:chapter('临渊羡鱼',youqin,'夏日 · 有琴亭畔','summer','overcast',17+35/60,[
    talk('shen','在有琴亭听精工湖典故',
      ['沈知遥','到了，这就是「有琴亭」。平时下午总有同学在这儿背书、看湖心月牙岛，或者在湖边钓鱼发呆。'],
      ['你','古人说“临渊羡鱼，不如退而结网”，咱们这儿是直接能在精工湖甩竿钓鱼、还能划船！'],
      ['沈知遥','太阳马上要沉到西边楼群后面了。接下来你想去「精工湖东侧」正对着看最美日落，还是回「铸新碑」前等夜灯亮起？']),
    choice('选择今晚的赏景机位','有琴亭往南是精工湖东侧落日观景点，往西南是铸新碑。',
      [option('去精工湖东侧看最美日落','正对西岸晚霞与湖面碎金，视野无敌。',{set:{path:'shore'}}),
       option('回精工湖铸新碑等华灯初上','在湖畔地标前看晚霞与路灯交替。',{set:{path:'lamps'}})]),
    {...task('前往选定的精工湖观景点','和沈知遥一起去湖畔迎接日落。'),atBy:meetingStops},
    {type:'photo',who:'shen',atBy:meetingStops,label:'取景 · 拍下精工湖落日余晖',text:'把沈知遥、泛着金光的精工湖面和湖心月牙岛一起拍进照片。',subject:'shen',fallback:'保留精工湖落日照'},
    {...talk('shen','在湖边看晚霞渐暗',
      ['沈知遥','你抓的这个光线太温柔了！精工湖东侧的日落，真的是河工大最值得打卡的瞬间之一。']),atBy:meetingStops},
  ],'shelter'),

  meeting3:chapter('夕阳西下',lakeEast,'秋日 · 精工湖东侧日落','autumn','cloudy',17.8,[
    talk('cheng','在精工湖东侧看最美日落',
      ['程野','果然在这里遇见你们！全校看日落最绝的地方就是精工湖东侧——夕阳正好倒映在湖心岛旁边，整片湖面都是橘子海。'],
      ['沈知遥','趁天还没全黑、湖边路灯刚亮起的那几分钟，要不要在这儿再拍一张亮灯合影，或者就静静坐一会儿？']),
    choice('在精工湖东侧的日落尾声做个决定','晚风轻吹，全校路灯正陆续点亮。',
      [option('趁路灯刚亮，拍一张湖畔合影','把晚霞、路灯和精工湖留在同一帧。',{set:{portrait:true},next:'meetingPortrait'}),
       option('收起相机，在湖边吹会儿晚风','有些风景，静静看就够了。',{set:{portrait:false},ending:'stay'})]),
  ],'shelter'),

  meetingPortrait:chapter('余音绕梁',lakeEast,'秋夜 · 精工湖东侧亮灯','autumn','cloudy',18.2,[
    {type:'photo',who:'cheng',label:'取景 · 精工湖东侧亮灯合影',text:'在温柔的暖黄灯光下，拍下湖畔夜色纪念照。',subject:'cheng',fallback:'保留湖畔亮灯合影'},
    talk('cheng','听见校园里的回声',
      ['程野','好了！不管是白天的有琴亭、傍晚精工湖东侧的日落，还是夜里的路灯，全都在这一卷里了。'],
      ['旁白','湖面微风吹过，仿佛能听见一届又一届河工大人的笑声在湖畔余音绕梁。']),
    choice('收好精工湖畔的纪念照','把今晚的湖光灯影封存进你的校园回声。',
      [option('收录进《校园回声》相册','留住这一刻的精工湖东侧日落与灯火。',{ending:'group'})]),
  ],'shelter'),

  // ========== 路线三：特色玩法——捉住偷外卖的人！ ==========
  rewrite1:chapter('顺手牵羊',gate,'秋夜 · 南门外卖架失窃案','autumn','rainy',18.8,[
    talk('guard','在南门外卖架听老周讲丢外卖案',
      ['老周','同学你来得正好！咱“美团大学”又出大案了——五分钟前，一份刚送到的豪华黄焖鸡加双份奶茶，放在南门外卖架上转眼就没了！'],
      ['林小满','这已经是这周第三次有人“顺手牵羊”偷外卖了！大伙儿在表白墙吐槽得不行，今天必须把偷外卖的家伙抓个现行！'],
      ['老周','我刚看了监控，那家伙拎着黄色的外卖袋往北跑了，袋子漏了点汤汁，沿着图书馆北路滴了一路。快，跟我追上去！']),
    task('沿汤汁线索追往图书馆北路岔口','跟着外卖汤汁和监控线索，火速赶往图书馆北路拦截偷外卖的人！',chaseFork),
  ],'guard'),

  rewrite2:chapter('穷追不舍',chaseFork,'秋夜 · 图书馆北路追击','autumn','rainy',18.95,[
    talk('lin','在图书馆北路岔口推理嫌犯去向',
      ['林小满','前面分岔了！一条往亮着灯的广场，一条往西南四亭水岸的长椅。'],
      ['老周','先别瞎冲！地上有两处线索：外卖小票被风吹向了西南水岸，那边石板路还滴着热腾腾的黄焖鸡汤汁，而且躲在亭子长椅边最不容易被路人看见！']),
    choice('判断偷外卖的家伙躲在哪里','仔细对照老周的线索，选对方向就能当场人赃并获！',
      [option('直奔西南四亭水岸长椅，当场包抄！','顺着汤汁和外卖小票方向堵截偷外卖的人。',{next:'rewriteChanged'}),
       option('先去教学楼顶层碰碰运气','跑太远了，外卖都要凉了——再看看地上的汤汁线索吧！',{retry:true}),
       option('算了，帮失主重新点一份并留张暖心便笺','不强行追赶，先在有琴亭把温暖留给失主。',{next:'rewriteReturn'})]),
  ],'road'),

  rewriteChanged:chapter('水落石出',thiefBench,'秋夜 · 当场捉住偷外卖的人！','autumn','overcast',19.1,[
    talk('guard','当场拦截偷外卖的家伙',
      ['老周','站住！手里那袋写着“南门 42 号 · 加麻加辣黄焖鸡 + 珍珠奶茶”的外卖，是你点的吗？！'],
      ['旁白','长椅边那人正准备拆筷子，被你和老周堵个正着，脸瞬间红到了耳根，连连摆手道歉：“我、我一时糊涂顺手拿错了，包装都没拆，我马上原封不动还回去并赔礼道歉！”'],
      ['林小满','总算水落石出、人赃并获！赶紧拍张“破案现场”打卡照，全校表白墙今天得给你刷屏点赞！']),
    {type:'photo',who:'cheng',label:'取景 · 拍下抓贼破案纪念照',text:'记录下在西南水岸成功截获失窃外卖的高光瞬间！',subject:'cheng',fallback:'保留破案纪念照'},
    talk('guard','凯旋归来',
      ['老周','干得漂亮！以后谁再敢在咱“美团大学”偷外卖，先问问你答不答应！明天一早咱们去精工湖铸新碑，把感谢信和徽章交给你。']),
    task('次日清晨到精工湖铸新碑领奖','把失窃外卖完璧归赵后，去铸新碑前收下全校同学的点赞。',zhuxin),
  ],'reunion'),

  rewritePresent:chapter('完璧归赵',zhuxin,'秋晨 · 精工湖铸新碑','autumn','clouds',7.4,[
    talk('cheng','在精工湖铸新碑收获「美团大学守护神」称号',
      ['程野','邯郸成语讲《完璧归赵》，昨天你把那份还冒着热气的黄焖鸡完璧归赵，表白墙昨晚直接爆了！'],
      ['老周','失主特意托我给你带了杯热奶茶，说以后在河工大逛累了，随时来南门找大叔聊天！'],
      ['旁白','晨光照在精工湖铸新碑上，你既是漫游风景的旅人，也成了守护校园烟火气的一份子。']),
    choice('收下「美团大学守护神」徽章','完美破获南门外卖失窃案，开启你的专属结局。',
      [option('光荣结案 · 完璧归赵','把这段爆笑又热血的校园奇遇写进《校园回声》。',{ending:'replace'})]),
  ],'firstPortrait'),

  rewriteReturn:chapter('黄粱一梦',youqin,'秋夜 · 有琴亭畔','autumn','rainy',18.9,[
    talk('shen','在有琴亭放下暖心便笺',
      ['沈知遥','虽然没追上那个顺手牵羊的家伙，但你给失主重新点了份热乎的饭、还在有琴亭下留了张鼓励的纸条，反而比抓人更让人心里一暖。'],
      ['旁白','细雨落在精工湖面，远处路灯朦胧。邯郸有“黄粱一梦”，而大学四年里那些微小的善意，却比梦更长久。']),
    choice('在有琴亭结束今晚的奇遇','把这份温柔留给校园里的陌生同学。',
      [option('合上手记 · 黄粱一梦','愿每一个在河工大奔波的夜晚，都有热饭与灯火相伴。',{ending:'return'})]),
  ],'shelter'),
};

export const DEVELOPING_NEXT = {
  origin2023:'bagPresent',archive1:'recruit2024',recruit2024:'archive2',archive2:'archive3',
  quiet2026:'lab2027',lab2027:'graduation2027',graduation2027:'lastSnow2027',
  meeting1:'meeting2',meeting2:'meeting3',
  rewrite1:'rewrite2',rewriteChanged:'rewritePresent',
};

export const DEVELOPING_ENDINGS = {
  exposure:{title:'锦上添花',badge:'情人坡四季全景收藏家',text:'你集齐了情人坡的日出、夕阳、全景与初雪，把河北工程大学的四季装进了《校园回声》，成为新生与校友最爱打开的云端画册。'},
  blank:{title:'留白生辉',badge:'校园回声共创者',text:'你在图书馆展架留下一格空白，邀请每一位走过海棠大道、跑过校园跑的同学，亲手写下属于自己的河工大故事。'},
  group:{title:'余音绕梁',badge:'精工湖东侧落日见证者',text:'从西南四亭到有琴亭，再到精工湖东侧的橘子海日落，你把最温柔的晚风与湖畔灯火留在了同一张照片里。'},
  stay:{title:'流连忘返',badge:'有琴亭慢游旅人',text:'你收起相机，在精工湖东侧静静看完一场完整的日落。有些风景不必急着发朋友圈，吹过晚风的人永远记得。'},
  replace:{title:'完璧归赵',badge:'美团大学外卖守护神',text:'你在西南水岸当场捉住偷外卖的家伙，把热乎的黄焖鸡完璧归赵！一夜之间火遍河工大表白墙，人称“宇达职业技术学院最强侦探”。'},
  return:{title:'黄粱一梦',badge:'有琴亭暖心侠',text:'一碗热饭、一张便笺，在细雨朦胧的有琴亭边，你把一份意想不到的温柔留给了素未谋面的河工大同学。'},
};
