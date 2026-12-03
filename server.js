/* 鱼虾蟹 演示服务器：注册登录 + 单人局（下注→确认→拉绳放骰，服务端加密随机开奖、按用户结算）
 * 仅虚拟演示币，无任何充值 / 兑换 / 支付功能。 */
'use strict';
const path = require('path');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const { WebSocketServer } = require('ws');
const { settle } = require('./payout');

const PORT = +process.env.PORT || 8790;
const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const START_BAL = 10000;
const CHIPS = [10000, 20000, 50000, 100000, 200000, 500000, 1000000, 2000000, 5000000];
// 六种图案（壁画风，2×3 押注顺序）：孔雀、虎、天马 / 兔、鲤、象
const SYM_NAMES = ['孔雀', '虎', '天马', '兔', '鲤', '象'];
const SYM_VER = 2;

// ---------------- 存储（JSON 文件） ----------------
fs.mkdirSync(DATA_DIR, { recursive: true });
let db = { users: {}, sessions: {}, history: [], round: 1000 };
try { db = { ...db, ...JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) }; } catch (_) {}
let saveT;
function save() {
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    const tmp = DB_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, DB_FILE);
  }, 300);
}
function saveNow() { clearTimeout(saveT); fs.writeFileSync(DB_FILE, JSON.stringify(db)); }
process.on('SIGINT', () => { saveNow(); process.exit(0); });
process.on('SIGTERM', () => { saveNow(); process.exit(0); });

const keyOf = (u) => String(u).trim().toLowerCase();

// 固定测试账号：TEST_PASS 环境变量，TEST_USERS 为逗号分隔列表（默认 test01–test05）。
// Render 免费版磁盘会重置，启动时自动补建；每次启动将测试账号余额重置为 TEST_BALANCE；密码不匹配时更新哈希。
(function seedTestAccounts() {
  const pass = process.env.TEST_PASS;
  if (!pass) return;
  const names = (process.env.TEST_USERS || 'test01,test02,test03,test04,test05').split(/[,;\s]+/).filter(Boolean);
  // Render dashboard may still have the old 1,000,000 TEST_BALANCE; treat that as the new default.
  const DEFAULT_TEST_BAL = 100000000;
  let bal = +(process.env.TEST_BALANCE || DEFAULT_TEST_BAL);
  if (!Number.isFinite(bal) || bal <= 0 || bal === 1000000) bal = DEFAULT_TEST_BAL;
  const added = [];
  for (const name of names) {
    const k = keyOf(name), u = db.users[k];
    const needHash = !u || !bcrypt.compareSync(pass, u.hash);
    db.users[k] = {
      name, hash: needHash ? bcrypt.hashSync(pass, 10) : u.hash,
      balance: bal, created: u ? u.created : Date.now(),
    };
    if (!u) added.push(name);
  }
  if (added.length) console.log('seeded test accounts', added.join(', '));
  else console.log('refreshed test account balances to', bal);
  saveNow();
})();
// 图案编号已改为新顺序：旧的未结算局退款，旧历史清空（编号含义已变）
if (db.symVer !== SYM_VER) {
  for (const u of Object.values(db.users)) {
    if (u.cur) { u.balance += [u.cur.bets, u.cur.pair, u.cur.triple].reduce((a, arr) => a + (arr || []).reduce((x, y) => x + y, 0), 0); delete u.cur; }
    u.hist = [];
  }
  db.symVer = SYM_VER; saveNow();
}
const USER_RE = /^[A-Za-z0-9_\u4e00-\u9fa5]{3,16}$/;

// ---------------- HTTP ----------------
const app = express();
app.set('trust proxy', true);
app.use(require('compression')());
app.use(express.json({ limit: '10kb' }));

const regLog = new Map(); // ip -> [timestamps]
const loginFail = new Map();
function rate(map, ip, limit, windowMs) {
  const now = Date.now();
  const arr = (map.get(ip) || []).filter((t) => now - t < windowMs);
  map.set(ip, arr);
  return arr.length >= limit;
}

function newSession(name) {
  const token = crypto.randomBytes(24).toString('hex');
  db.sessions[token] = { user: keyOf(name), at: Date.now() };
  save();
  return token;
}
function userByToken(token) {
  const s = token && db.sessions[token];
  return s ? db.users[s.user] : null;
}
const pub = (u) => ({ name: u.name, balance: u.balance });

app.post('/api/register', async (req, res) => {
  const ip = req.ip;
  const { username, password } = req.body || {};
  if (!USER_RE.test(username || '')) return res.status(400).json({ error: '用户名需 3-16 位字母、数字、下划线或中文' });
  if (typeof password !== 'string' || password.length < 6 || password.length > 32) return res.status(400).json({ error: '密码需 6-32 位' });
  if (rate(regLog, ip, 20, 3600e3)) return res.status(429).json({ error: '注册太频繁，请稍后再试' });
  const k = keyOf(username);
  if (db.users[k]) return res.status(409).json({ error: '用户名已被注册' });
  db.users[k] = { name: username.trim(), hash: await bcrypt.hash(password, 10), balance: START_BAL, created: Date.now() };
  regLog.get(ip).push(Date.now());
  const token = newSession(username);
  res.json({ token, user: pub(db.users[k]) });
});

app.post('/api/login', async (req, res) => {
  const ip = req.ip;
  if (rate(loginFail, ip, 15, 600e3)) return res.status(429).json({ error: '尝试次数过多，请 10 分钟后再试' });
  const { username, password } = req.body || {};
  const u = db.users[keyOf(username || '')];
  if (!u || typeof password !== 'string' || !(await bcrypt.compare(password, u.hash))) {
    loginFail.get(ip).push(Date.now());
    return res.status(401).json({ error: '用户名或密码错误' });
  }
  res.json({ token: newSession(u.name), user: pub(u) });
});

app.get('/api/me', (req, res) => {
  const u = userByToken((req.headers.authorization || '').replace(/^Bearer /, ''));
  if (!u) return res.status(401).json({ error: '未登录' });
  res.json({ user: pub(u) });
});
app.post('/api/logout', (req, res) => {
  delete db.sessions[(req.headers.authorization || '').replace(/^Bearer /, '')]; save(); res.json({ ok: true });
});
app.get('/healthz', (_req, res) => res.json({ ok: true, round: db.round }));

// 只对外提供前端文件（不暴露 data/ 与服务端代码）
// 版本号：优先用 Render 的提交号，否则对前端文件内容做哈希；index 永不缓存，资源 URL 带 ?v=版本
const crypto2 = require('crypto');
const OL = path.join(__dirname, 'online');
const BUILD = (() => {
  if (process.env.RENDER_GIT_COMMIT) return process.env.RENDER_GIT_COMMIT.slice(0, 8);
  const h = crypto2.createHash('md5');
  ['index.html', 'app.js', 'app.css', 'scene.js', 'sound.js'].forEach((f) => { try { h.update(fs.readFileSync(path.join(OL, f))); } catch (_) {} });
  return h.digest('hex').slice(0, 8);
})();
const noStore = (res) => res.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
const INDEX_HTML = fs.readFileSync(path.join(OL, 'index.html'), 'utf8').replace(/__V__/g, BUILD);
app.get('/', (_req, res) => { noStore(res); res.type('html').send(INDEX_HTML); });
app.get('/version', (_req, res) => { noStore(res); res.json({ v: BUILD }); });
// 旧版客户端（被手机缓存的旧页面）会请求这个文件：返回一个“强制刷新”脚本
app.get('/online.js', (_req, res) => { noStore(res); res.type('js').send("(function(){var k='yxx_old_reload';if(sessionStorage.getItem(k))return;sessionStorage.setItem(k,'1');fetch('/',{cache:'reload'}).finally(function(){location.replace('/?r='+Date.now());});})();"); });
['online.css', 'style.css', 'symbols.js', 'audio.js'].forEach((f) => app.get('/' + f, (_req, res) => { noStore(res); res.sendFile(path.join(__dirname, f === 'online.css' ? 'online/online.css' : f)); }));
app.use('/o/img', express.static(path.join(OL, 'img'), { index: false, setHeaders: (res) => {
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
} }));
app.use('/o', express.static(OL, { maxAge: 0, index: false, setHeaders: (res, f) => {
  if (/\.(webp|woff2)$/.test(f) || /vendor/.test(f)) res.setHeader('Cache-Control', 'public, max-age=86400');
  else res.setHeader('Cache-Control', 'no-cache');
} }));
app.use('/audio', express.static(path.join(__dirname, 'audio'), { maxAge: '7d', index: false }));

const server = http.createServer(app);

// ---------------- 单人局 ----------------
// 每位玩家独立一局：确认下注时服务器用 crypto.randomInt 定下 3 颗骰子（不下发客户端），
// 每次拉绳只下发被放下的骰子；3 颗全部放下后按用户结算。未结算局存于用户记录，刷新/断线不丢。
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
const clients = new Set(); // {ws, user}
const ZERO = () => [0, 0, 0, 0, 0, 0];
// 旧版未结算局没有两连 / 三连下注数组：补齐
function norm(cur) { if (cur) { cur.pair = cur.pair || ZERO(); cur.triple = cur.triple || ZERO(); } return cur; }
const sumArr = (a) => a.reduce((x, y) => x + y, 0);
function send(ws, msg) { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); }
function sendUser(u, msg) { const s = JSON.stringify(msg); for (const c of clients) if (c.user === u && c.ws.readyState === 1) c.ws.send(s); }
function snapshot(u) {
  const cur = norm(u.cur);
  return { t: 'state', now: Date.now(), me: pub(u), history: (u.hist || []).slice(0, 30), rounds: u.rounds || 0,
    round: cur ? cur.id : db.round + 1, myBets: cur ? cur.bets : ZERO(), myPair: cur ? cur.pair : ZERO(), myTriple: cur ? cur.triple : ZERO(), released: cur ? cur.released : 0,
    landed: cur ? cur.result.slice(0, cur.released) : [], online: onlineN };
}

wss.on('connection', (ws, req) => {
  const token = new URL(req.url, 'http://x').searchParams.get('token');
  const user = userByToken(token);
  if (!user) { send(ws, { t: 'auth', error: '请重新登录' }); return ws.close(); }
  const c = { ws, user };
  clients.add(c);
  send(ws, snapshot(user));
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', (raw) => {
    let m; try { m = JSON.parse(raw); } catch (_) { return; }
    if (m.t === 'bet') return placeBet(c, m);
    if (m.t === 'pull') return pull(c);
    if (m.t === 'cancel') return cancelBets(c);
    if (m.t === 'ping') return send(ws, { t: 'pong', now: Date.now() });
  });
  ws.on('close', () => { clients.delete(c); });
});
setInterval(() => { for (const c of clients) { if (!c.ws.isAlive) { c.ws.terminate(); continue; } c.ws.isAlive = false; c.ws.ping(); } }, 25000);

// 全站同一在线人数：120–300，每分钟小幅随机走动，所有客户端看到相同数字
let onlineN = 160 + crypto.randomInt(101);
function tickOnline() {
  const step = crypto.randomInt(19) - 9; // -9..+9
  onlineN = Math.max(120, Math.min(300, onlineN + step));
}
function broadcastOnline() {
  const msg = JSON.stringify({ t: 'online', n: onlineN });
  for (const c of clients) if (c.ws.readyState === 1) c.ws.send(msg);
}
setInterval(() => { tickOnline(); broadcastOnline(); }, 60000);

function placeBet(c, m) {
  const u = c.user;
  const cur0 = norm(u.cur);
  const fail = (error) => send(c.ws, { t: 'betfail', error, balance: u.balance, myBets: cur0 ? cur0.bets : ZERO(), myPair: cur0 ? cur0.pair : ZERO(), myTriple: cur0 ? cur0.triple : ZERO() });
  if (cur0 && cur0.released > 0) return fail('骰子已放下，请等待开奖');
  // bets：普通押注；pair：两连；triple：三连（豹子）。格式均为 { 图案编号: 筹码面值 }
  const addOf = (src) => {
    const add = ZERO();
    if (src == null) return add;
    if (typeof src !== 'object') return null;
    for (const [k, v] of Object.entries(src)) {
      const i = Number(k);
      if (!Number.isInteger(i) || i < 0 || i > 5) return null;
      if (!Number.isInteger(v) || !CHIPS.includes(v)) return false;
      add[i] += v;
    }
    return add;
  };
  if (!m.bets && !m.pair && !m.triple) return fail('下注数据错误');
  const addB = addOf(m.bets), addP = addOf(m.pair), addT = addOf(m.triple);
  if (addB === null || addP === null || addT === null) return fail('下注数据错误');
  if (addB === false || addP === false || addT === false) return fail('下注金额错误');
  const total = sumArr(addB) + sumArr(addP) + sumArr(addT);
  if (!Number.isInteger(total) || total <= 0) return fail('请先下注');
  if (total > u.balance) return fail('余额不足');   // 只检查余额，不设单注 / 总额上限
  if (!u.cur) { db.round++; u.cur = { id: db.round, bets: ZERO(), pair: ZERO(), triple: ZERO(), result: [crypto.randomInt(6), crypto.randomInt(6), crypto.randomInt(6)], released: 0 }; }
  const cur = norm(u.cur);
  if ((cur.released || 0) > 0) return fail('骰子已放下，请等待开奖');
  u.balance -= total;
  if (u.balance < 0) { u.balance += total; return fail('余额不足'); }
  addB.forEach((v, i) => { cur.bets[i] += v; });
  addP.forEach((v, i) => { cur.pair[i] += v; });
  addT.forEach((v, i) => { cur.triple[i] += v; });
  save();
  sendUser(u, { t: 'betok', balance: u.balance, myBets: cur.bets, myPair: cur.pair, myTriple: cur.triple, total, round: cur.id });
}

// 单次拉绳：木板翻下，三颗骰子一起落下，立即结算。未下注时（倒计时自动拉绳）也开一局，仅展示结果。
function pull(c) {
  const u = c.user, now = Date.now();
  let cur = norm(u.cur);
  if (cur && (cur.released || 0) >= 3) return;                       // 本局已拉过，忽略重复拉绳
  if (!cur && u.settledAt && now - u.settledAt < 2000) return;        // 仅忽略结算后瞬间的重复拉绳；未下注的自动拉绳仍开新局
  if (u.lastPull && now - u.lastPull < 1500) return send(c.ws, { t: 'pullfail', error: '请稍候' });
  u.lastPull = now;
  if (!cur) { db.round++; cur = { id: db.round, bets: ZERO(), pair: ZERO(), triple: ZERO(), result: [crypto.randomInt(6), crypto.randomInt(6), crypto.randomInt(6)], released: 0 }; }
  const from = cur.released || 0, drops = [];
  for (let i = from; i < 3; i++) drops.push({ i, s: cur.result[i] });
  cur.released = 3;
  const r = cur.result;
  const st = settle(cur.bets, cur.pair, cur.triple, r);   // 普通 1:1 含本金；两连 ×10（恰好 2 次）；三连 ×20（3 次）
  const cnt = st.cnt, win = st.win, bet = st.bet;
  u.balance += win;
  u.hist = [r, ...(u.hist || [])].slice(0, 30);
  u.rounds = (u.rounds || 0) + 1;
  const id = cur.id; delete u.cur; u.settledAt = now; save();
  sendUser(u, { t: 'drop', drops, done: true, round: id, result: r, counts: cnt, myWin: win, myBet: bet, mainWin: st.mainWin, pairWin: st.pairWin, tripleWin: st.tripleWin, balance: u.balance, bets: cur.bets, pairBets: cur.pair, tripleBets: cur.triple });
}


function cancelBets(c) {
  const u = c.user, cur = norm(u.cur);
  const fail = (error) => send(c.ws, { t: 'cancelfail', error, balance: u.balance });
  if (!cur || !(cur.bets.some(Boolean) || cur.pair.some(Boolean) || cur.triple.some(Boolean))) return fail('没有可取消的下注');
  if (cur.released > 0) return fail('骰子已放下，无法取消');
  const refund = sumArr(cur.bets) + sumArr(cur.pair) + sumArr(cur.triple);   // 普通 + 两连 + 三连 全部退还
  u.balance += refund;
  delete u.cur;
  save();
  sendUser(u, { t: 'cancelok', balance: u.balance, refund, myBets: ZERO(), myPair: ZERO(), myTriple: ZERO() });
}

server.listen(PORT, () => { console.log(`鱼虾蟹 server on :${PORT}`); });
