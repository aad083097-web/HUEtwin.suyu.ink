import test from 'node:test';
import assert from 'node:assert/strict';
import { checkSensitiveText, SENSITIVE_WORD_COUNT } from '../js/echo/sensitive-words.mjs';
import { AUDIT_INTERVAL_MS, runModerationPass } from '../echo-server/moderation.mjs';
import { CHAT_TTL_MS } from '../echo-server/live-store.mjs';

test('敏感词库拦截违规与插空变体，且不误伤正常校园对话', () => {
  assert.ok(SENSITIVE_WORD_COUNT >= 50);
  assert.equal(checkSensitiveText('今天精工湖的晚霞真好看').ok, true);
  assert.equal(checkSensitiveText('图书馆二楼有空位吗，带了USB鼠标').ok, true);
  assert.equal(checkSensitiveText('加 微 信 刷单日结').ok, false);
  assert.equal(checkSensitiveText('你真是个傻*逼').ok, false);
  assert.equal(checkSensitiveText('期末代考包过').ok, false);
  assert.equal(checkSensitiveText('加v 13812345678 领资料').ok, false);
});

test('世界频道 24 小时过期阈值与 3 分钟定时 AI 审核周期正确', () => {
  assert.equal(CHAT_TTL_MS, 24 * 3600 * 1000);
  assert.equal(AUDIT_INTERVAL_MS, 3 * 60 * 1000);
});

test('后台 AI 审核能直接删除敏感词与 AI 判定的违规消息并保留合规消息', async () => {
  const store = {
    chat: [
      { id: 'c1', name: '同学A', text: '晚上去东操场听音乐会吗', at: Date.now() },
      { id: 'c2', name: '广告号', text: '专业代写论文包过', at: Date.now() },
      { id: 'c3', name: '喷子B', text: '疑似隐晦人身攻击内容', at: Date.now() },
    ],
    board: [
      { id: 'b1', name: '同学C', text: '祝大家期末不挂科', at: Date.now() },
    ],
    dms: {
      'u1|u2': [
        { id: 'd1', f: 'u1', t: 'u2', text: '一起去南门吃手抓饼', at: Date.now() },
      ],
    },
  };

  const mockFetch = async () => ({
    ok: true,
    async json() {
      return {
        choices: [{ message: { content: '{"violations":["c3"]}' } }],
      };
    },
  });

  let deletedSummary = null;
  const res = await runModerationPass({
    store,
    aiConfig: { enabled: true, base: 'https://mock.ai/v1', key: 'k', model: 'qwen-turbo' },
    fetchImpl: mockFetch,
    onDeleted: s => { deletedSummary = s; },
  });

  assert.equal(res.checked, 5);
  assert.deepEqual(res.deletedChatIds.sort(), ['c2', 'c3']);
  assert.equal(store.chat.length, 1);
  assert.equal(store.chat[0].id, 'c1');
  assert.equal(store.chat[0].audited, true);
  assert.ok(deletedSummary && deletedSummary.deletedChatIds.length === 2);
});
