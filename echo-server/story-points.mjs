// 校园回声 · 故事点（地上会呼吸的金色光点）
// 职责：上传（图 + 文 + 站在哪儿）、AI 初审、公开列表、点赞举报、管理端审核与参数。
// 挂在 /echo-api/story/ 下，独立处理请求体（图片比普通 JSON 大），由 echo-server.mjs 传入 db/session/infer。

import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync, readFileSync, existsSync, unlinkSync, statSync, createReadStream } from 'node:fs';
import { dirname, join, resolve, extname } from 'node:path';

const MAX_MEDIA = 3.2 * 1024 * 1024;      // 单张图上限（base64 解码前）
const MAX_BODY = 5 * 1024 * 1024;         // 整个请求体上限
const DEFAULT_CONFIG = {
  enabled: '1',            // 总开关：关掉后前端不显示新上传入口
  autoReview: '1',         // 有 AI 时自动初审；关掉则全部人工
  dailyLimit: '6',         // 每个访客每天最多提交
  maxPending: '3',         // 每人同时待审上限
  minDistance: '14',       // 与已有故事点的最小间距（米）
  reach: '6.5',            // 靠近多少米可交互
  breatheSpeed: '1',       // 呼吸速度倍率 0.4 - 2
  glowScale: '1',          // 光晕大小倍率 0.6 - 2
  maxTitle: '28',
  maxBody: '600',
  reviewNote: '',          // 管理端展示给作者的说明
};

const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
const fail = (status, message) => Object.assign(new Error(message), { status });

function json(res, status, value, extra = {}) {
  const raw = JSON.stringify(value);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'private, no-store',
    'x-content-type-options': 'nosniff',
    ...extra,
  });
  res.end(raw);
}

async function readJson(req, limit = 20000) {
  const type = req.headers['content-type'] || '';
  if (!type.startsWith('application/json')) throw fail(415, '需要 JSON 请求');
  const parts = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > limit) throw fail(413, '内容太大了，换一张小一点的图');
    parts.push(part);
  }
  try {
    const value = JSON.parse(Buffer.concat(parts).toString('utf8'));
    if (!value || Array.isArray(value) || typeof value !== 'object') throw Error();
    return value;
  } catch { throw fail(400, '内容格式有误'); }
}

const clean = (value, max, min = 0) => {
  if (typeof value !== 'string') throw fail(400, '文字格式有误');
  const text = value.replace(/\r\n/g, '\n').trim();
  if (text.length < min) throw fail(400, `至少写 ${min} 个字`);
  if (text.length > max) throw fail(400, `不超过 ${max} 个字`);
  return text;
};

// 图片：只收 jpeg/png/webp 的 dataURL，落盘成文件，避免把二进制塞进数据库
function saveImage(dataUrl, mediaDir) {
  if (typeof dataUrl !== 'string') throw fail(400, '请先选一张照片');
  const match = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!match) throw fail(400, '只支持 JPG / PNG / WebP 照片');
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length < 2048) throw fail(400, '这张照片好像没内容');
  if (buffer.length > MAX_MEDIA) throw fail(413, '照片太大了，压到 3MB 以内再传');
  const ext = match[1] === 'png' ? '.png' : match[1] === 'webp' ? '.webp' : '.jpg';
  const name = randomBytes(12).toString('hex') + ext;
  const file = join(mediaDir, name);
  writeFileSync(file, buffer, { mode: 0o640 });
  return { name, bytes: buffer.length };
}

export function createStoryPoints({ db, session, infer, aiReady, mediaDir, adminToken, log = console }) {
  mkdirSync(mediaDir, { recursive: true, mode: 0o750 });

  // 没有配置口令时生成一个，写到磁盘并打印路径，避免把默认口令写死在代码里
  let token = adminToken;
  if (!token) {
    const file = join(mediaDir, 'admin-token.txt');
    if (!existsSync(file)) writeFileSync(file, randomBytes(9).toString('hex'), { mode: 0o600 });
    token = readFileSync(file, 'utf8').trim();
    log.info?.(`故事点管理口令在 ${file}`);
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS story_points (
      id TEXT PRIMARY KEY, owner TEXT, place TEXT,
      x REAL NOT NULL, z REAL NOT NULL, bearing REAL NOT NULL DEFAULT 0,
      title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '',
      media TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
      reason TEXT NOT NULL DEFAULT '', ai_score REAL,
      views INTEGER NOT NULL DEFAULT 0, likes INTEGER NOT NULL DEFAULT 0,
      created INTEGER NOT NULL, updated INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS story_status ON story_points(status, created);
    CREATE INDEX IF NOT EXISTS story_owner ON story_points(owner, created);
    CREATE TABLE IF NOT EXISTS story_flags (
      id TEXT PRIMARY KEY, point TEXT NOT NULL, owner TEXT, note TEXT, date INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS story_flags_point ON story_flags(point, date);
    CREATE TABLE IF NOT EXISTS story_config (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `);

  const all = sql => db.prepare(sql);
  const config = () => {
    const out = { ...DEFAULT_CONFIG };
    for (const row of all('SELECT key,value FROM story_config').all()) {
      if (Object.hasOwn(out, row.key)) out[row.key] = row.value;
    }
    return out;
  };
  // hi 可省略：省略时只做下界保护，不截上界（避免漏参导致 NaN，把校验整条废掉）
  const number = (key, lo, hi) => {
    const value = Number(config()[key]);
    if (!Number.isFinite(value)) return lo;
    return Math.max(lo, hi === undefined ? value : Math.min(hi, value));
  };
  const setConfig = patch => {
    const allowed = new Set(Object.keys(DEFAULT_CONFIG));
    const stmt = all('INSERT INTO story_config(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
    for (const [key, value] of Object.entries(patch || {})) {
      if (!allowed.has(key)) continue;
      stmt.run(key, String(value).slice(0, 400));
    }
    return config();
  };

  // 图片走独立地址，不依赖静态目录，release 换代也不会丢
  const mediaUrl = name => `./echo-api/story/media/${name}`;

  // 没有标题时给一个能放进「读「…」」提示里的短标签
  const labelOf = row => row.title || (row.body ? row.body.replace(/\s+/g, ' ').trim().slice(0, 12) : '一张照片');
  const view = row => row && {
    id: row.id, title: row.title, label: labelOf(row), body: row.body, media: mediaUrl(row.media),
    x: row.x, z: row.z, bearing: row.bearing, place: row.place,
    status: row.status, views: row.views, likes: row.likes,
    created: row.created, updated: row.updated,
    reason: row.status === 'approved' ? '' : row.reason,
  };

  function requireAdmin(req, url) {
    const given = String(req.headers['x-admin-token'] || url.searchParams.get('t') || '').trim();
    if (!token || given.length !== token.length) throw fail(401, '管理口令不对');
    // 定长比较，避免按字符试探
    let diff = 0;
    for (let i = 0; i < token.length; i++) diff |= given.charCodeAt(i) ^ token.charCodeAt(i);
    if (diff !== 0) throw fail(401, '管理口令不对');
  }

  function nearbyExists(x, z, exceptId) {
    const limit = number('minDistance', 0) ** 2;
    const rows = all('SELECT id,x,z FROM story_points WHERE status IN (\'approved\',\'pending\')').all();
    for (const row of rows) {
      if (row.id === exceptId) continue;
      const dx = row.x - x, dz = row.z - z;
      if (dx * dx + dz * dz < limit) return true;
    }
    return false;
  }

  // AI 初审：只判「能不能公开展示」，不替作者改字
  async function review({ title, body }) {
    if (config().autoReview !== '1' || !aiReady()) {
      return { pass: null, score: null, reason: '等待人工审核' };
    }
    const schema = {
      type: 'object', additionalProperties: false, required: ['pass', 'score', 'reason'],
      properties: {
        pass: { type: 'boolean' },
        score: { type: 'number' },
        reason: { type: 'string', maxLength: 60 },
      },
    };
    try {
      const raw = await infer([
        {
          role: 'system',
          content: [
            '你是校园游戏《校园回声》的内容审核员。玩家会在地图上放一张照片和一段文字，其他同学走近可以看到。',
            '只在出现下列情况时判为不通过：色情或性暗示、血腥暴力、违法违禁品、辱骂或人身攻击、歧视、',
            '广告导流与联系方式招揽、他人隐私（正脸特写配真实姓名/学号/手机号）、与校园完全无关的垃圾内容。',
            '风景、建筑、日常、心情、吐槽食堂、表白但不点真名、学习记录，一律通过。',
            'score 是 0 到 1 的把握程度。reason 用一句不超过 30 字的中文说明，通过时写「内容正常」。只返回 JSON。',
          ].join(''),
        },
        { role: 'user', content: `标题：${title || '（无标题）'}\n正文：${body || '（无正文）'}` },
      ], 120, schema);
      const parsed = JSON.parse(raw);
      const pass = parsed?.pass !== false;
      return {
        pass,
        score: Number.isFinite(parsed?.score) ? Math.max(0, Math.min(1, parsed.score)) : null,
        reason: String(parsed?.reason || (pass ? '内容正常' : '内容不适合公开展示')).slice(0, 60),
      };
    } catch (error) {
      log.warn?.('story review fallback', error?.message || error);
      return { pass: null, score: null, reason: 'AI 暂时没响应，转人工审核' };
    }
  }

  async function handle(req, res, url) {
    const path = url.pathname.replace(/^.*\/echo-api\/story\/?/, '');
    const method = req.method || 'GET';
    const parts = path.split('/').filter(Boolean);

    // ---- 图片 ----
    if (method === 'GET' && parts[0] === 'media' && parts[1]) {
      const name = parts[1];
      if (!/^[a-f0-9]{24}\.(jpg|png|webp)$/.test(name)) throw fail(404, '图片不存在');
      const file = resolve(join(mediaDir, name));
      if (!file.startsWith(resolve(mediaDir)) || !existsSync(file)) throw fail(404, '图片不存在');
      const stats = statSync(file);
      const headers = {
        'content-type': MIME[extname(file)] || 'application/octet-stream',
        'cache-control': 'public, max-age=604800, immutable',
        'content-length': stats.size,
        'x-content-type-options': 'nosniff',
      };
      if (req.headers['if-none-match'] === `"${stats.mtimeMs.toString(16)}"`) {
        res.writeHead(304, headers); return res.end();
      }
      res.writeHead(200, headers);
      return createReadStream(file).pipe(res);
    }

    // ---- 公开：参数 + 列表 ----
    if (method === 'GET' && parts[0] === 'config') {
      const cfg = config();
      return json(res, 200, {
        enabled: cfg.enabled === '1',
        reach: number('reach', 2) || 6.5,
        breatheSpeed: Math.max(0.4, Math.min(2, number('breatheSpeed', 0.4) || 1)),
        glowScale: Math.max(0.6, Math.min(2, number('glowScale', 0.6) || 1)),
        maxTitle: Math.max(6, Math.min(40, number('maxTitle', 6) || 28)),
        maxBody: Math.max(0, Math.min(1200, number('maxBody', 0) || 600)),
        minDistance: Math.max(2, Math.min(60, number('minDistance', 2) || 14)),
        dailyLimit: Math.max(1, Math.min(20, number('dailyLimit', 1) || 6)),
        reviewNote: cfg.reviewNote || '',
      });
    }

    if (method === 'GET' && (path === 'points' || path === '')) {
      const since = Math.max(0, Number(url.searchParams.get('since')) || 0);
      const rows = since
        ? all("SELECT * FROM story_points WHERE status='approved' AND created>? ORDER BY created DESC LIMIT 400").all(since)
        : all("SELECT * FROM story_points WHERE status='approved' ORDER BY created DESC LIMIT 400").all();
      // 公共列表不返回正文，正文在点开时单独取，省流量也少一次曝光
      return json(res, 200, {
        points: rows.map(row => ({
          id: row.id, title: row.title, label: labelOf(row), x: row.x, z: row.z, place: row.place,
          media: mediaUrl(row.media), likes: row.likes, views: row.views,
          created: row.created,
        })),
        since,
        serverTime: Date.now(),
      });
    }

    const who = session(req, res);
    const idMatch = /^points\/([a-f0-9]{24})(\/like|\/flag)?$/.exec(path);

    if (method === 'GET' && idMatch && !idMatch[2]) {
      const row = all('SELECT * FROM story_points WHERE id=?').get(idMatch[1]);
      if (!row || row.status !== 'approved') throw fail(404, '这个故事已经撤下了');
      all('UPDATE story_points SET views=views+1 WHERE id=?').run(row.id);
      const flags = all('SELECT count(*) as n FROM story_flags WHERE point=?').get(row.id).n;
      return json(res, 200, { point: { ...view(row), views: row.views + 1 }, flags });
    }

    if (method === 'POST' && idMatch && idMatch[2] === '/like') {
      const row = all('SELECT * FROM story_points WHERE id=?').get(idMatch[1]);
      if (!row || row.status !== 'approved') throw fail(404, '这个故事已经撤下了');
      all('UPDATE story_points SET likes=likes+1 WHERE id=?').run(row.id);
      return json(res, 200, { likes: row.likes + 1 });
    }

    if (method === 'POST' && idMatch && idMatch[2] === '/flag') {
      const row = all('SELECT * FROM story_points WHERE id=?').get(idMatch[1]);
      if (!row) throw fail(404, '这个故事不存在');
      const input = await readJson(req, 4000);
      const note = typeof input.note === 'string' ? input.note.slice(0, 80) : '';
      all('INSERT INTO story_flags VALUES (?,?,?,?,?)').run(randomBytes(12).toString('hex'), row.id, who.id, note, Date.now());
      const total = all('SELECT count(*) as n FROM story_flags WHERE point=?').get(row.id).n;
      // 三条举报自动打回待审，先下架再复核
      if (total >= 3 && row.status === 'approved') {
        all("UPDATE story_points SET status='pending', reason='被多位同学举报，等待复核', updated=? WHERE id=?").run(Date.now(), row.id);
      }
      return json(res, 200, { ok: true, flags: total });
    }

    // ---- 提交 ----
    if (method === 'POST' && (path === 'points' || path === '')) {
      const cfg = config();
      if (cfg.enabled !== '1') throw fail(403, '故事点暂时关闭了，等管理员打开');
      const input = await readJson(req, MAX_BODY);
      // 标题不再是必填项：不写标题就只发照片
      const title = clean(input.title ?? '', Math.min(40, number('maxTitle', 6) || 28), 0);
      const body = clean(input.body ?? '', Math.min(1200, number('maxBody', 0) || 600), 0);
      if (!input.image) throw fail(400, '至少放一张照片');
      const x = Number(input.x), z = Number(input.z), bearing = Number(input.bearing) || 0;
      if (!Number.isFinite(x) || !Number.isFinite(z)) throw fail(400, '不知道你站在哪儿，回到路上再试一次');
      if (Math.abs(x) > 900 || Math.abs(z) > 900) throw fail(400, '这个位置不在校园里');
      if (nearbyExists(x, z)) throw fail(409, '这里已经有一个故事点了，往旁边走十几米再放');

      const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0);
      const today = all('SELECT count(*) as n FROM story_points WHERE owner=? AND created>=?').get(who.id, dayStart.getTime()).n;
      if (today >= number('dailyLimit', 1)) throw fail(429, '今天放的故事已经够多了，明天再来');
      const pending = all("SELECT count(*) as n FROM story_points WHERE owner=? AND status='pending'").get(who.id).n;
      if (pending >= number('maxPending', 1)) throw fail(429, '还有故事在等审核，等它们过了再放新的');

      const saved = saveImage(input.image, mediaDir);
      const verdict = await review({ title, body });
      const status = verdict.pass === true ? 'approved' : verdict.pass === false ? 'rejected' : 'pending';
      const now = Date.now();
      const row = {
        id: randomBytes(12).toString('hex'), owner: who.id, place: typeof input.place === 'string' ? input.place.slice(0, 24) : '',
        x, z, bearing: ((bearing % 360) + 360) % 360,
        title, body, media: saved.name, status,
        reason: verdict.reason, ai_score: verdict.score, created: now, updated: now,
      };
      all(`INSERT INTO story_points (id,owner,place,x,z,bearing,title,body,media,status,reason,ai_score,created,updated)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
        row.id, row.owner, row.place, row.x, row.z, row.bearing, row.title, row.body,
        row.media, row.status, row.reason, row.ai_score, row.created, row.updated);
      return json(res, 201, { point: view(row), status, review: verdict.reason });
    }

    // ---- 管理端 ----
    if (parts[0] === 'admin') {
      requireAdmin(req, url);

      if (method === 'GET' && parts[1] === 'stats') {
        const one = sql => all(sql).get();
        const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0);
        const days = [];
        for (let i = 6; i >= 0; i--) {
          const from = dayStart.getTime() - i * 86400000;
          const to = from + 86400000;
          days.push({
            date: new Date(from).toISOString().slice(5, 10),
            count: all('SELECT count(*) as n FROM story_points WHERE created>=? AND created<?').get(from, to).n,
          });
        }
        return json(res, 200, {
          total: one('SELECT count(*) as n FROM story_points').n,
          approved: one("SELECT count(*) as n FROM story_points WHERE status='approved'").n,
          pending: one("SELECT count(*) as n FROM story_points WHERE status='pending'").n,
          rejected: one("SELECT count(*) as n FROM story_points WHERE status='rejected'").n,
          today: all('SELECT count(*) as n FROM story_points WHERE created>=?').get(dayStart.getTime()).n,
          views: one('SELECT coalesce(sum(views),0) as n FROM story_points').n,
          likes: one('SELECT coalesce(sum(likes),0) as n FROM story_points').n,
          flags: one('SELECT count(*) as n FROM story_flags').n,
          authors: one('SELECT count(DISTINCT owner) as n FROM story_points').n,
          days,
        });
      }

      if (method === 'GET' && parts[1] === 'list') {
        // 不传 status 时默认看待审；显式传空串表示全部
        const status = url.searchParams.has('status') ? String(url.searchParams.get('status')) : 'pending';
        const q = (url.searchParams.get('q') || '').trim();
        const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 30));
        const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
        const where = [];
        const args = [];
        if (['approved', 'pending', 'rejected'].includes(status)) { where.push('status=?'); args.push(status); }
        if (q) { where.push('(title LIKE ? OR body LIKE ?)'); args.push(`%${q}%`, `%${q}%`); }
        const clause = where.length ? 'WHERE ' + where.join(' AND ') : '';
        const rows = all(`SELECT * FROM story_points ${clause} ORDER BY created DESC LIMIT ? OFFSET ?`).all(...args, limit, offset);
        const total = all(`SELECT count(*) as n FROM story_points ${clause}`).get(...args).n;
        return json(res, 200, {
          total, limit, offset,
          points: rows.map(row => ({
            ...view(row), owner: row.owner, reason: row.reason, aiScore: row.ai_score,
            flags: all('SELECT count(*) as n FROM story_flags WHERE point=?').get(row.id).n,
          })),
        });
      }

      if (method === 'POST' && parts[1] === 'review') {
        const input = await readJson(req, 8000);
        const id = String(input.id || '');
        const action = String(input.action || '');
        if (!/^[a-f0-9]{24}$/.test(id)) throw fail(400, '缺少故事点');
        const row = all('SELECT * FROM story_points WHERE id=?').get(id);
        if (!row) throw fail(404, '故事点不存在');
        if (action === 'approve') {
          all("UPDATE story_points SET status='approved', reason=?, updated=? WHERE id=?").run(String(input.reason || '人工审核通过').slice(0, 60), Date.now(), id);
        } else if (action === 'reject') {
          all("UPDATE story_points SET status='rejected', reason=?, updated=? WHERE id=?").run(String(input.reason || '不符合公开展示要求').slice(0, 60), Date.now(), id);
        } else if (action === 'pending') {
          all("UPDATE story_points SET status='pending', reason=?, updated=? WHERE id=?").run(String(input.reason || '等待复核').slice(0, 60), Date.now(), id);
        } else throw fail(400, '未知审核动作');
        return json(res, 200, { point: view(all('SELECT * FROM story_points WHERE id=?').get(id)) });
      }

      if (method === 'POST' && parts[1] === 'update') {
        const input = await readJson(req, 20000);
        const id = String(input.id || '');
        const row = all('SELECT * FROM story_points WHERE id=?').get(id);
        if (!row) throw fail(404, '故事点不存在');
        const next = {
          title: input.title === undefined ? row.title : clean(input.title ?? '', 40, 0),
          body: input.body === undefined ? row.body : clean(input.body, 1200, 0),
          x: input.x === undefined ? row.x : Number(input.x),
          z: input.z === undefined ? row.z : Number(input.z),
          status: ['approved', 'pending', 'rejected'].includes(input.status) ? input.status : row.status,
          reason: input.reason === undefined ? row.reason : String(input.reason).slice(0, 60),
        };
        if (!Number.isFinite(next.x) || !Number.isFinite(next.z)) throw fail(400, '坐标不对');
        if (input.x !== undefined || input.z !== undefined) {
          if (nearbyExists(next.x, next.z, id)) throw fail(409, '移到的位置旁边已经有故事点了');
        }
        all('UPDATE story_points SET title=?,body=?,x=?,z=?,status=?,reason=?,updated=? WHERE id=?')
          .run(next.title, next.body, next.x, next.z, next.status, next.reason, Date.now(), id);
        return json(res, 200, { point: view(all('SELECT * FROM story_points WHERE id=?').get(id)) });
      }

      if (method === 'DELETE' && parts[1] === 'points' && parts[2]) {
        const row = all('SELECT * FROM story_points WHERE id=?').get(parts[2]);
        if (!row) throw fail(404, '故事点不存在');
        all('DELETE FROM story_flags WHERE point=?').run(row.id);
        all('DELETE FROM story_points WHERE id=?').run(row.id);
        try { unlinkSync(join(mediaDir, row.media)); } catch { /* 文件可能已经不在 */ }
        return json(res, 200, { ok: true });
      }

      if (method === 'GET' && parts[1] === 'config') {
        return json(res, 200, { config: config() });
      }

      if (method === 'POST' && parts[1] === 'config') {
        const input = await readJson(req, 8000);
        return json(res, 200, { config: setConfig(input) });
      }
    }

    throw fail(404, '没有这个入口');
  }

  return {
    handle,
    requireAdmin,
    adminToken: token,
    config,
    /** 供安装脚本/首次部署预置参数 */
    seed(patch) { setConfig(patch); },
  };
}
