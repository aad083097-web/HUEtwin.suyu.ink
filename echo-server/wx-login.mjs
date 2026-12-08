import { accountPage } from './account-page.mjs';
import { ACCOUNT_SAVE_LIMIT } from './account-save.mjs';
// 校园回声 · 微信登录（公众号网页授权 · 兔子管家回调转发）
// 依赖环境变量：WX_APPID、WX_SECRET、PUBLIC_ORIGIN；可选 WX_RELAY（默认 https://open.yhuio.cn）、WX_DEV=1
// 流程：二维码里放的是授权页地址 -> 手机微信扫码打开 -> 授权 -> 回调带 code -> 服务端换 openid -> 电脑轮询拿 session
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { createWxUser, userByOpenid, getUser, saveUser } from './live-store.mjs';

const APPID = () => process.env.WX_APPID || '';
const SECRET = () => process.env.WX_SECRET || '';
const TOKEN = () => process.env.WX_TOKEN || '';
const DEV = () => process.env.WX_DEV === '1';
const RELAY = () => (process.env.WX_RELAY || 'https://open.yhuio.cn').replace(/\/$/, '');
const PUBLIC_ORIGIN = () => (process.env.PUBLIC_ORIGIN || 'https://twin.suyu.ink').replace(/\/$/, '');
const PREFIX = () => (process.env.ECHO_PREFIX || '/model-v2/').replace(/\/$/, '');
const BASE = () => `${PUBLIC_ORIGIN()}${PREFIX()}/echo-api/wx`;

const tickets = new Map();   // ticket -> { at, status, openid, session, redirect }
const handoffs = new Map();
const HANDOFF_TTL=5*60_000;
const SESSION_COOKIE='campus_account';
const SESSION_TTL = 1000 * 60 * 60 * 24 * 30;

const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

function sign(uid, exp) {
  const key = SECRET() || process.env.LIVE_SECRET || 'campus-echo-dev';
  return createHmac('sha256', key).update(`${uid}.${exp}`).digest('base64url').slice(0, 32);
}
export function issueSession(uid) {
  const exp = Date.now() + SESSION_TTL;
  return `${uid}.${exp}.${sign(uid, exp)}`;
}
export function verifySession(value) {
  const text = String(value || '');
  const [uid, exp, sig] = text.split('.');
  if (!uid || !exp || !sig) return null;
  if (Number(exp) < Date.now()) return null;
  const want = sign(uid, Number(exp));
  try {
    if (!timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
  } catch { return null; }
  return getUser(uid);
}

export function publicUser(user) {
  if (!user) return null;
  return {
    uid: user.uid, no: user.no, name: user.name, model: user.model,
    college: user.college || '', major: user.major || '', quote: user.quote || '',
    title: user.title || '', dorm: user.dorm || '', year:user.year||'', profileDone: !!user.profileDone
  };
}

// ---------- 票据 ----------
function cleanup() {
  const now = Date.now();
  for (const [key, value] of tickets) if (now - value.at > 6 * 60_000) tickets.delete(key);
}

function authorizeUrl(ticket) {
  const redirect = `${BASE()}/oauth/cb/${encodeURIComponent(ticket)}`;
  return `${RELAY()}/connect/oauth2/authorize?appid=${encodeURIComponent(APPID())}` +
    `&redirect_uri=${encodeURIComponent(redirect)}` +
    `&response_type=code&scope=snsapi_base&state=${encodeURIComponent(ticket)}#wechat_redirect`;
}

function makeTicket(extra = {}) {
  const ticket = randomBytes(9).toString('base64url');
  tickets.set(ticket, { at: Date.now(), status: 'wait', openid: '', session: '', redirect: '', ...extra });
  return ticket;
}

export function startTicket(extra) {
  cleanup();
  if (!APPID()) throw new Error('服务器还没配置 WX_APPID');
  const ticket = makeTicket(extra);
  if (DEV()) return { ok: true, ticket, url: '', dev: true };
  return { ok: true, ticket, url: authorizeUrl(ticket), dev: false };
}

// 只允许回跳到本站的页面，避免被当成开放重定向
function safeNext(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const parsed=new URL(raw,PUBLIC_ORIGIN());
    if(parsed.origin!==PUBLIC_ORIGIN()) return '';
    const roots=PREFIX()==='/model-v2'?['/model-v2/','/rotate-preview/']:[PREFIX()+'/'];
    if(!roots.some(root=>parsed.pathname.startsWith(root))) return '';
    return parsed.pathname+parsed.search;
  } catch { return ''; }
}

export function oauthStart(redirect) {
  const next = safeNext(redirect);
  const ticket = makeTicket({ redirect: next });
  return authorizeUrl(ticket);
}

export function pollTicket(ticket) {
  const record = tickets.get(String(ticket || ''));
  if (!record) return { status: 'expired' };
  if (Date.now() - record.at > 6 * 60_000) return { status: 'expired' };
  return { status: record.status, session: record.session, user: record.openid ? publicUser(userByOpenid(record.openid)) : null };
}

export function confirmScan(ticket, openid) {
  const record = tickets.get(String(ticket || ''));
  if (!record) return false;
  const user = createWxUser(openid);
  const session = issueSession(user.uid);
  record.openid = openid;
  record.session = session;
  record.status = 'ok';
  return { session, user: publicUser(user) };
}

// ---------- 网页授权换用户 ----------
async function exchangeCode(code) {
  const url = `https://api.weixin.qq.com/sns/oauth2/access_token?appid=${encodeURIComponent(APPID())}` +
    `&secret=${encodeURIComponent(SECRET())}&code=${encodeURIComponent(code)}&grant_type=authorization_code`;
  const data = await (await fetch(url,{signal:AbortSignal.timeout(8000)})).json();
  if (!data.openid) {
    const hints = {
      40029: '二维码过期了，刷新一下再扫',
      40163: '这个二维码已经用过了，刷新一下',
      40013: 'AppID 不对，检查 WX_APPID',
      40125: 'AppSecret 不对，去公众号后台重置后更新环境变量'
    };
    throw new Error(hints[data.errcode] || `授权失败：${data.errmsg || data.errcode || '未知错误'}`);
  }
  return createWxUser(data.openid);
}

async function completeTicket(ticket, code) {
  const record = tickets.get(String(ticket || ''));
  if (!record || record.status!=='wait' || Date.now()-record.at>6*60_000) throw new Error('登录信息已过期，请重新扫码');
  if (!code) throw new Error('没有拿到微信授权码，再扫一次');
  const user = await exchangeCode(code);
  const session = issueSession(user.uid);
  Object.assign(record, { openid: user.openid, session, status: 'ok' });
  return { record, user, session };
}

function page({ title, body, tone = 'ok', returnToGame = false, inGame=false, gameUrl='' }) {
  const color = tone === 'ok' ? '#0f7b4f' : '#b42318';
  const bg = tone === 'ok' ? '#e8f6ee' : '#fdecea';
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,maximum-scale=1,user-scalable=no">
<title>${esc(title)} · 校园回声</title>
<style>
  :root{color-scheme:light;touch-action:pan-x pan-y}
  *{box-sizing:border-box}
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f2f5f9;font:16px/1.7 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;color:#1b2430;padding:24px}
  .card{width:min(100%,420px);background:#fff;border:1px solid #e3e8ef;border-radius:18px;padding:28px 20px;text-align:center;box-shadow:0 18px 44px rgba(23,38,58,.08)}
  .dot{width:56px;height:56px;border-radius:50%;background:${bg};color:${color};display:grid;place-items:center;margin:0 auto 16px;font-size:26px}
  h1{font-size:19px;margin:0 0 8px}
  p{margin:0;color:#5b6777;font-size:14px}
  a{display:inline-block;margin-top:22px;background:#1f5fbf;color:#fff;text-decoration:none;padding:11px 22px;border-radius:10px;font-size:15px}
</style><script src="${esc(PREFIX()+'/js/disable-zoom.js')}"></script></head><body><div class="card">
<div class="dot">${tone === 'ok' ? '✓' : '!'}</div><h1>${esc(title)}</h1><p>${body}</p>
${returnToGame||inGame?'<a href="'+esc(gameUrl||PREFIX()+'/?echo=1&panel=mine')+'">返回游戏</a>':''}
${inGame?'<script>window.close()</script>':''}
</div></body></html>`;
}

// ---------- 公众号回调（保留：服务器配置模式时用） ----------
function checkSignature(query) {
  const token = TOKEN();
  if (!token) return true;
  const { signature, timestamp, nonce } = query;
  const sum = createHash('sha1').update([token, timestamp, nonce].sort().join('')).digest('hex');
  return sum === signature;
}

const tag = (xml, name) => {
  const hit = xml.match(new RegExp(`<${name}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${name}>`));
  return hit ? hit[1].trim() : '';
};

export function handleCallbackXml(xml, query) {
  if (!checkSignature(query || {})) return { ok: false, body: 'bad signature' };
  const event = tag(xml, 'Event').toLowerCase();
  const key = tag(xml, 'EventKey') || '';
  const openid = tag(xml, 'FromUserName');
  if ((event === 'scan' || event === 'subscribe') && key.startsWith('login_')) {
    confirmScan(key.slice(6), openid);
    return { ok: true, body: 'success' };
  }
  return { ok: true, body: 'success' };
}

// ---------- 资料 ----------
export function saveProfile(session, patch) {
  const user = verifySession(session);
  if (!user?.openid) return { ok: false, error: '登录已过期' };
  if(patch.initialize&&user.profileDone) return {ok:true,user:publicUser(user)};
  const name = String(patch.name || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 10);
  if (!name) return { ok: false, error: '昵称不能为空' };
  const college = String(patch.college || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 12) || '未填写';
  const major = String(patch.major || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 14) || '未填写';
  const quote = String(patch.quote || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 24);
  const model = /^(man|woman)-[a-z-]+$/.test(String(patch.model || '')) ? patch.model : user.model;
  const dorm=typeof patch.dorm==='string'?patch.dorm.replace(/[\u0000-\u001f<>]/g,'').trim().slice(0,32):user.dorm||'';
  const year=typeof patch.year==='string'?(/^\d{4}$/.test(patch.year)?patch.year:''):user.year||'';
  Object.assign(user, { name, college, major, quote, model, dorm, year, profileDone: true });
  saveUser(user);
  return { ok: true, user: publicUser(user) };
}

export function status() {
  return { enabled: !!(APPID() && SECRET()), dev: DEV(), relay: RELAY(), appid: APPID() ? `${APPID().slice(0, 6)}****` : '' };
}

export function routesPrefix() { return `${PREFIX()}/echo-api/wx`; }

// ---------- HTTP 路由（由 echo-server.mjs 调用） ----------
function sessionFrom(req) {
  const authorization=req.headers.authorization;
  if(authorization) return /^Bearer ([^ ]+)$/.exec(authorization)?.[1]||'';
  return new RegExp('(?:^|; *)'+SESSION_COOKIE+'=([^;]+)').exec(req.headers.cookie||'')?.[1]||'';
}
function setSessionCookie(res,session) {
  const secure=new URL(PUBLIC_ORIGIN()).protocol==='https:'?'; Secure':'';
  res.setHeader('set-cookie',SESSION_COOKIE+'='+session+'; Path='+routesPrefix()+'; HttpOnly; SameSite=Lax; Max-Age='+Math.floor(SESSION_TTL/1000)+secure);
}

export async function handleWx(req, res, url, accountSaves, isLiveSessionReplaced) {
  const path = url.pathname.slice(routesPrefix().length) || '/';
  const json = (code, body) => {
    res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  };
  const html = (code, body) => {
    res.writeHead(code, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(body);
  };
  try {
    if(['POST','PUT'].includes(req.method) && !['/callback','/dev/scan'].includes(path)) {
      const origin=req.headers.origin;
      if(origin && origin!==PUBLIC_ORIGIN() && !(DEV() && new URL(origin).host===req.headers.host))
        return json(403,{error:'请从校园页面操作'});
      if(!req.headers['content-type']?.startsWith('application/json')) return json(415,{error:'需要 JSON 请求'});
    }
    if (path === '/status' && req.method === 'GET') return json(200, status());

    if (path === '/start' && req.method === 'GET') {
      if (!status().enabled && !status().dev) return json(200, { ok: false, error: '服务器还没配置 WX_APPID / WX_SECRET' });
      const inGame=url.searchParams.get('in-game')==='1';
      const data = startTicket(inGame?{inGame,redirect:safeNext(url.searchParams.get('next'))}:undefined);
      return json(200, data);
    }

    if (path === '/poll' && req.method === 'GET') {
      return json(200, pollTicket(url.searchParams.get('ticket')));
    }

    if (path === '/dev/scan' && req.method === 'POST' && DEV()) {
      const body = await readBody(req, 4096);
      let data = {};
      try { data = JSON.parse(body || '{}'); } catch { /* ignore */ }
      const ticket = data.ticket || url.searchParams.get('ticket');
      const openid = data.openid || `dev_${randomBytes(4).toString('hex')}`;
      const done = confirmScan(ticket, openid);
      return json(done ? 200 : 404, done ? { ok: true, ...done } : { ok: false, error: '二维码过期' });
    }

    if (path === '/callback' && req.method === 'GET') {
      if (!checkSignature(Object.fromEntries(url.searchParams))) { res.writeHead(403); return res.end('bad signature'); }
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
      return res.end(url.searchParams.get('echostr') || 'success');
    }

    if (path === '/callback' && req.method === 'POST') {
      const xml = await readBody(req, 65536);
      const result = handleCallbackXml(xml, Object.fromEntries(url.searchParams));
      res.writeHead(result.ok ? 200 : 403, { 'content-type': 'text/plain; charset=utf-8' });
      return res.end(result.body);
    }

    if (path === '/oauth' && req.method === 'GET') {
      if (!status().enabled) return html(503,page({title:'微信登录暂不可用',body:'可以先返回校园，稍后再试。',tone:'bad',returnToGame:true}));
      res.writeHead(302, { location: oauthStart(url.searchParams.get('next') || ''), 'cache-control':'no-store' });
      return res.end();
    }

    const hit = path.match(/^\/oauth\/cb\/([A-Za-z0-9_-]+)$/);
    if (hit && req.method === 'GET') {
      try {
        const {record,session}=await completeTicket(hit[1],url.searchParams.get('code'));
        setSessionCookie(res,session);
        const next = safeNext(record.redirect);
        if(record.inGame) {
          res.setHeader('referrer-policy','no-referrer');
          return html(200,page({title:'微信登录成功',body:'已登录，可以继续游戏。',inGame:true,gameUrl:next}));
        }
        const target = next
          ? next + (next.includes('?') ? '&' : '?') + 'wx_session=' + encodeURIComponent(session)
          : routesPrefix()+'/home'+(!record.redirect?'?source=scan':'');
        res.writeHead(303,{location:target,'cache-control':'no-store','referrer-policy':'no-referrer'});
        return res.end();
      } catch (error) {
        const body=error.name==='TimeoutError'?'微信响应超时，回到游戏后可以重新登录。':error.message||'回到游戏后可以重新登录。';
        const resume=new URL(safeNext(tickets.get(hit[1])?.redirect)||PREFIX()+'/?echo=1&panel=mine',PUBLIC_ORIGIN());
        resume.searchParams.delete('online');
        resume.searchParams.delete('login');
        return html(400,page({title:'微信登录未完成',body:esc(body),tone:'bad',returnToGame:true,gameUrl:resume.pathname+resume.search}));
      }
    }

    const session=sessionFrom(req);
    const account=verifySession(session);
    if(path==='/home'&&req.method==='GET') {
      res.setHeader('referrer-policy','no-referrer');
      return account?.openid?html(200,accountPage(PREFIX(),publicUser(account),{desktop:url.searchParams.get('source')==='scan'})):
        html(401,page({title:'请先登录',tone:'bad',body:'请回游戏完成微信登录。 <a href="'+esc(PREFIX()+'/?echo=1&online=1')+'">进入校园</a>'}));
    }
    if(path==='/session'&&req.method==='GET') {
      return json(200,account?.openid?{ok:true,session,user:publicUser(account)}:{ok:false});
    }
    if(path==='/session'&&req.method==='DELETE') {
      res.setHeader('set-cookie',SESSION_COOKIE+'=; Path='+routesPrefix()+'; HttpOnly; SameSite=Lax; Max-Age=0');
      return json(200,{ok:true});
    }
    if(path==='/progress'&&['GET','PUT'].includes(req.method)) {
      if(!account?.openid) return json(401,{error:'请先登录微信账号'});
      const input=req.method==='PUT'?JSON.parse((await readBody(req,ACCOUNT_SAVE_LIMIT+1024))||'{}'):null;
      if(isLiveSessionReplaced(account.uid, req.headers['x-campus-play-instance']))
        return json(409,{replaced:true,error:'账号已在另一窗口进入公共世界'});
      if(!input) return json(200,{current:accountSaves.read(account.uid)});
      const {status,...result}=accountSaves.write(account.uid,input.revision,input.save);
      return json(status,result);
    }
    if(path==='/handoff'&&req.method==='POST') {
      if(!account?.openid) return json(401,{error:'请先登录微信账号'});
      for(const [key,value] of handoffs) {
        if(value.until<=Date.now()||value.uid===account.uid) handoffs.delete(key);
      }
      if(handoffs.size>=512) return json(503,{error:'请稍后再试'});
      const code=randomBytes(24).toString('base64url');
      handoffs.set(code,{uid:account.uid,until:Date.now()+HANDOFF_TTL});
      return json(200,{url:PUBLIC_ORIGIN()+PREFIX()+'/account-open.html#handoff='+code});
    }
    if(path==='/handoff/redeem'&&req.method==='POST') {
      const input=JSON.parse((await readBody(req,512))||'{}');
      const record=handoffs.get(input.code);
      if(!record||record.until<=Date.now()) return json(400,{error:'继续链接已使用或已过期'});
      handoffs.delete(input.code);
      const user=getUser(record.uid);
      if(!user?.openid) return json(401,{error:'账号已退出'});
      const issued=issueSession(user.uid);
      setSessionCookie(res,issued);
      return json(200,{ok:true,session:issued,user:publicUser(user)});
    }

    if (path === '/profile' && req.method === 'POST') {
      const body = JSON.parse((await readBody(req, 4096)) || '{}');
      return json(200, saveProfile(body.session||session, body));
    }

    if (path === '/me' && req.method === 'GET') {
      const user = verifySession(url.searchParams.get('session'));
      return json(200, { ok: !!user, user: publicUser(user) });
    }

    return json(404, { ok: false, error: '没有这个接口' });
  } catch (error) {
    return json(500, { ok: false, error: error.message || '微信接口出错' });
  }
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size > limit) { reject(new Error('内容太长')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
