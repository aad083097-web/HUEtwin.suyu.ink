// 校园回声 · 统一敏感词库与合规过滤引擎（前后端共用，拦截违规与变体绕过）

const RAW_KEYWORDS = [
  // 违规引流 / 诈骗 / 黑产 / 校园代考代跑
  '加微信', '加vx', '加v信', '加微', '加qq', '加扣扣', '私信加v', 'vx同号', '威信', '微信号',
  '刷单', '兼职日结', '日结兼职', '轻松日赚', '网络兼职', '裸贷', '校园贷', '套现', '花呗套现',
  '代考', '替考', '枪手代考', '代写论文', '论文代写', '代跑包过', '校园跑代跑', '代刷网课', '外挂', '卖号',
  '办证', '刻章', '假证', '代开发票', '售卖答案', '考研答案', '四六级答案',

  // 辱骂 / 人身攻击 / 不文明用语
  '傻逼', '煞笔', '沙比', '傻比', 'sb', 'nmsl', 'cnm', 'tmd', 'rnm', 'cao你', '操你', '草泥马', '草你妈',
  '妈的', '他妈的', '你妈死了', '死全家', '滚蛋', '去死', '死开', '智障', '脑残', '弱智', '贱人', '婊子',
  '狗东西', '畜生', '垃圾人', '杂种', '王八蛋', '混蛋', '臭不要脸', '死妈', '孤儿', '废物东西',

  // 赌博 / 色情 / 违禁 / 违法
  '赌博', '博彩', '网赌', '六合彩', '时时彩', '澳门赌场', '真人发牌', '老虎机', '菠菜网',
  '色情', '黄片', '毛片', '约炮', '一夜情', '援交', '裸聊', '嫖娼', '卖淫', '招嫖', '情色', '成人网站', 'av视频',
  '毒品', '冰毒', '大麻', '海洛因', '摇头丸', '吸毒', '贩毒', '笑气',
  '枪支', '弹药', '炸药', '雷管', '管制刀具', '迷药', '蒙汗药', '窃听器',
  '邪教', '法轮功', '自杀指南', '教唆自杀', '买卖账号', '洗钱', '跑分',
];

// 归一化：全角转半角、去零宽字符、转小写、去插空符号（防 "加 微 信" / "傻*逼" 绕过）
export function normalizeForModeration(input) {
  let s = String(input || '');
  // 全角 ASCII 转半角
  s = s.replace(/[\uFF01-\uFF5E]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
  // 去零宽字符与控制符
  s = s.replace(/[\u200B-\u200F\uFEFF\u00AD\r\n\t]/g, '');
  s = s.toLowerCase();
  // 去掉用于隔开敏感词的空白和常见标点/装饰符
  const compact = s.replace(/[\s\-_.*·•,，。!！?？/\\|'"`~@#$%^&()+=[\]{}<>《》【】「」：:;；]/g, '');
  return { raw: s, compact };
}

const COMPILED_WORDS = RAW_KEYWORDS.map(w => ({
  word: w,
  norm: normalizeForModeration(w).compact,
  ascii: /^[a-z0-9]+$/i.test(w),
}));

// 纯英文短词（如 sb / cnm）按词边界匹配，避免误伤正常英文单词（如 "usb"）
export function checkSensitiveText(input) {
  const text = String(input || '').replace(/\s+/g, ' ').trim();
  if (!text) return { ok: false, reason: '内容不能为空', matched: '' };
  const { raw, compact } = normalizeForModeration(text);

  for (const item of COMPILED_WORDS) {
    if (!item.norm) continue;
    if (item.ascii) {
      const re = new RegExp(`(^|[^a-z0-9])${item.norm}([^a-z0-9]|$)`, 'i');
      if (re.test(raw)) {
        return { ok: false, reason: '内容包含敏感或违规词，无法发送，请文明发言', matched: item.word };
      }
    } else if (compact.includes(item.norm)) {
      return { ok: false, reason: '内容包含敏感或违规词，无法发送，请文明发言', matched: item.word };
    }
  }

  // 额外规则：拦截连续 9 位以上数字（疑似手机号/QQ号引流）
  if (/(?:加|联|系|v|vx|qq|微|扣)[^0-9]{0,4}\d{7,12}/i.test(raw)) {
    return { ok: false, reason: '请勿在公屏发布联系方式或推广引流信息', matched: 'contact-spam' };
  }

  return { ok: true, text };
}

export const SENSITIVE_WORD_COUNT = COMPILED_WORDS.length;
