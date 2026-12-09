// 校园回声 · 后台内容安全 AI 定时审核模块（每 3 分钟自动扫描并直接删除违规消息）
import { readFileSync } from 'node:fs';
import { checkSensitiveText } from '../js/echo/sensitive-words.mjs';

export const AUDIT_INTERVAL_MS = 3 * 60 * 1000; // 每 3 分钟审核一次

export function resolveAiAuditConfig() {
  let fileCfg = {};
  const providerFile = process.env.ECHO_AI_PROVIDER_FILE;
  if (providerFile) {
    try { fileCfg = JSON.parse(readFileSync(providerFile, 'utf8')); } catch {}
  }
  const base = (process.env.ECHO_MODERATION_AI_URL || fileCfg.base || process.env.ECHO_AI_URL || process.env.OPENAI_BASE_URL || '').replace(/\/$/, '');
  const key = process.env.ECHO_MODERATION_AI_KEY || fileCfg.key || process.env.ECHO_AI_KEY || process.env.OPENAI_API_KEY || '';
  const model = process.env.ECHO_MODERATION_AI_MODEL || fileCfg.model || process.env.ECHO_AI_MODEL || 'qwen-turbo';
  return { enabled: Boolean(base && key), base, key, model };
}

// 调用 OpenAI 兼容接口批量审核消息，返回违规消息 id 集合
export async function auditBatchWithAi(items, config = resolveAiAuditConfig(), fetchImpl = globalThis.fetch) {
  if (!items.length || !config?.enabled || typeof fetchImpl !== 'function') return new Set();
  const payloadLines = items.map(it => `[${it.id}] (${it.kind}) ${it.text}`).join('\n');
  const systemPrompt = [
    '你是河北工程大学校园虚拟社区的内容安全审核官。',
    '请逐条检查以下用户发言是否包含：辱骂攻击、低俗色情、赌博诈骗、违法违禁、政治敏感、广告引流（加微信/QQ/刷单/代考/代跑）、人身骚扰。',
    '正常校园闲聊、吐槽早八/食堂/学习/游戏互动均属于合规内容，请勿误杀。',
    '只输出严格 JSON：{"violations":["违规消息id"]}，若全部合规输出 {"violations":[]}。',
  ].join('\n');

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetchImpl(`${config.base}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${config.key}`,
      },
      body: JSON.stringify({
        model: config.model,
        temperature: 0,
        max_tokens: 300,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: payloadLines },
        ],
      }),
      signal: ctrl.signal,
    });
    if (!res.ok) return new Set();
    const data = await res.json();
    const content = String(data?.choices?.[0]?.message?.content || '');
    const match = content.match(/\{[\s\S]*\}/);
    if (!match) return new Set();
    const parsed = JSON.parse(match[0]);
    const list = Array.isArray(parsed?.violations) ? parsed.violations : [];
    const validIds = new Set(items.map(it => it.id));
    return new Set(list.map(String).filter(id => validIds.has(id)));
  } catch (err) {
    console.warn('[moderation] AI 审核请求跳过:', err?.message || err);
    return new Set();
  } finally {
    clearTimeout(timer);
  }
}

// 执行一轮全量增量审核（敏感词引擎 + AI 模型审核），发现违规直接删除
export async function runModerationPass({ store, aiConfig, fetchImpl, onDeleted } = {}) {
  if (!store) return { checked: 0, deletedChatIds: [], deletedDmKeys: [], deletedBoardIds: [] };
  const candidates = [];

  // 1. 收集未审核的世界聊天、留言板、私聊消息
  for (const m of store.chat || []) {
    if (!m.audited && m.text) {
      if (!m.id) m.id = `c${m.at || Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      candidates.push({ id: m.id, kind: 'world', text: m.text, ref: m });
    }
  }
  for (const b of store.board || []) {
    if (!b.audited && b.text) {
      if (!b.id) b.id = `b${b.at || Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      candidates.push({ id: b.id, kind: 'board', text: b.text, ref: b });
    }
  }
  for (const [key, list] of Object.entries(store.dms || {})) {
    for (const d of list || []) {
      if (!d.audited && d.text) {
        if (!d.id) d.id = `d${d.at || Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        candidates.push({ id: d.id, kind: 'dm', dmKey: key, text: d.text, ref: d });
      }
    }
  }

  if (!candidates.length) {
    return { checked: 0, deletedChatIds: [], deletedDmKeys: [], deletedBoardIds: [] };
  }

  const flaggedIds = new Set();
  const needAi = [];

  // 第一道：敏感词库强校验
  for (const item of candidates) {
    const check = checkSensitiveText(item.text);
    if (!check.ok) flaggedIds.add(item.id);
    else needAi.push(item);
  }

  // 第二道：后台 AI 模型语义审核（每次最多批量送 40 条）
  if (needAi.length) {
    const cfg = aiConfig || resolveAiAuditConfig();
    if (cfg.enabled) {
      for (let i = 0; i < needAi.length; i += 40) {
        const aiHits = await auditBatchWithAi(needAi.slice(i, i + 40), cfg, fetchImpl);
        for (const id of aiHits) flaggedIds.add(id);
      }
    }
  }

  // 标记已审，并直接删除违规条目
  const deletedChatIds = [];
  const deletedBoardIds = [];
  const deletedDmKeys = new Set();

  if (Array.isArray(store.chat)) {
    store.chat = store.chat.filter(m => {
      if (m.id && flaggedIds.has(m.id)) { deletedChatIds.push(m.id); return false; }
      m.audited = true;
      return true;
    });
  }
  if (Array.isArray(store.board)) {
    store.board = store.board.filter(b => {
      if (b.id && flaggedIds.has(b.id)) { deletedBoardIds.push(b.id); return false; }
      b.audited = true;
      return true;
    });
  }
  if (store.dms && typeof store.dms === 'object') {
    for (const [key, list] of Object.entries(store.dms)) {
      if (!Array.isArray(list)) continue;
      const next = list.filter(d => {
        if (d.id && flaggedIds.has(d.id)) { deletedDmKeys.add(key); return false; }
        d.audited = true;
        return true;
      });
      store.dms[key] = next;
    }
  }

  const summary = {
    checked: candidates.length,
    deletedChatIds,
    deletedBoardIds,
    deletedDmKeys: [...deletedDmKeys],
  };
  if (deletedChatIds.length || deletedBoardIds.length || deletedDmKeys.size) {
    onDeleted?.(summary);
  }
  return summary;
}

export function startModerationScheduler({ getStore, saveStore, onDeleted, intervalMs = AUDIT_INTERVAL_MS }) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const store = getStore();
      const res = await runModerationPass({ store, onDeleted });
      if (res.checked > 0) saveStore?.();
      if (res.deletedChatIds.length || res.deletedBoardIds.length || res.deletedDmKeys.length) {
        console.log(`[moderation] 自动审核完成：扫描 ${res.checked} 条，删除世界 ${res.deletedChatIds.length} / 留言 ${res.deletedBoardIds.length} / 私聊会话 ${res.deletedDmKeys.length}`);
      }
    } catch (err) {
      console.warn('[moderation] 定时审核异常:', err?.message || err);
    } finally {
      running = false;
    }
  };
  const timer = setInterval(tick, intervalMs);
  timer.unref?.();
  return { stop: () => clearInterval(timer), runNow: tick };
}
