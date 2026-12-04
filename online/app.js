// 鱼虾蟹 · 骰运星河  客户端（登录 + 单人局：下注 → 确认 → 拉绳放骰）
const $ = (s) => document.querySelector(s);
const SND = window.SND;
// 壁画风六图案，押注顺序 2×3：孔雀 / 虎 / 天马，兔 / 鲤 / 象（与服务器编号一致）
const SYMS = [
  { id: 'peacock', short: '孔雀', name: '孔雀开屏' },
  { id: 'tiger', short: '虎', name: '威武虎' },
  { id: 'pegasus', short: '天马', name: '天马飞腾' },
  { id: 'rabbit', short: '兔', name: '瑞祥兔' },
  { id: 'carp', short: '鲤', name: '鸿运锦鲤' },
  { id: 'elephant', short: '象', name: '吉祥象' },
];
const IMG = (i) => `/o/img/m-${SYMS[i].id}.webp?v=${window.__V}`;
const ICON = (i) => `/o/img/icon-${SYMS[i].id}.webp?v=${window.__V}`;                 // 两连 / 三连 牌面上的小动物
const FACEIMG = (d, i) => `/o/img/face-${d}-${SYMS[i].id}.webp?v=${window.__V}`;       // 三种骰面样式 × 六图案（完整动物，已内切入圆章）
const PAIR_MUL = 10, TRIPLE_MUL = 20;
// 押注格改为 CSS 2×3 等分矩形，不再用壁画底板图定位
const CHIPS = [
  { v: 10000, c: '#4d72d6' },
  { v: 20000, c: '#9a7a3c' },
  { v: 50000, c: '#9a48c0' },
  { v: 100000, c: '#1f9a78' },
  { v: 200000, c: '#1a7a4c' },
  { v: 500000, c: '#b8446a' },
  { v: 1000000, c: '#d4a24a' },
  { v: 2000000, c: '#c4693a' },
  { v: 5000000, c: '#c43c44' },
];
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const toObj = (arr) => { const o = {}; (arr || []).forEach((v, i) => { if (v) o[i] = v; }); return o; };
const hhmm = (t) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`; };
const retrigger = (el, c) => { el.classList.remove(c); void el.offsetWidth; el.classList.add(c); };

const S = { round: 0, phase: 'bet', offset: 0, balance: 0, chip: 10000, me: '', pending: {}, mine: {}, minePair: {}, mineTriple: {},
  pool: [0, 0, 0, 0, 0, 0], poolPair: [0, 0, 0, 0, 0, 0], poolTriple: [0, 0, 0, 0, 0, 0], inflight: 0,
  lastBets: JSON.parse(localStorage.getItem('yxx_last') || '{}'), history: [], released: 0 };
let token = localStorage.getItem('yxx_token') || '';
let ws, sending = false, entered = false, pulling = false;

// 预取图片
const preload = (src) => new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(im); im.src = src; });
const imgsPromise = Promise.all([
  ...SYMS.map((_, i) => preload(IMG(i))), ...SYMS.map((_, i) => preload(ICON(i))),
  ...[0, 1, 2].flatMap((d) => SYMS.map((_, i) => preload(FACEIMG(d, i)))),
  ...[1, 2, 3, 4, 5, 6, 7].map((n) => preload(`/o/img/stack-m-${n}.webp`)), ...[1, 2, 3, 4, 5].map((n) => preload(`/o/img/stack-s-${n}.webp`)), preload('/o/img/coin.webp'),
]);

// ================= 防 iOS 缩放 / 版本检查 =================
['gesturestart', 'gesturechange', 'gestureend'].forEach((ev) => document.addEventListener(ev, (e) => e.preventDefault(), { passive: false }));
document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
document.addEventListener('touchmove', (e) => { if (e.touches.length > 1 || (e.scale && e.scale !== 1)) e.preventDefault(); }, { passive: false });
async function checkVersion() {
  try {
    const r = await fetch('/version', { cache: 'no-store' }); const j = await r.json();
    if (window.__V && j.v && j.v !== window.__V) {
      if (sessionStorage.getItem('yxx_ver') === j.v) return;       // 只重载一次，避免死循环
      sessionStorage.setItem('yxx_ver', j.v); location.replace('/?v=' + j.v);
    }
  } catch (_) {}
}
checkVersion();
function onForeground() {
  checkVersion();
  if (SND && SND.tryResume) SND.tryResume();
  if (!entered) return;
  if (S.phase === 'bet' && cdTimer) tickCd();
  if (D.some((d) => d.state === 'roll')) {
    const now = performance.now() / 1000;
    D.forEach((d) => { if (d.state === 'roll' && d.plan && now - d.t0 >= d.plan.T) { d.state = 'landed'; place(d); } });
    dieDone();
  }
  if (S.phase === 'show' && resetAt && Date.now() >= resetAt) resetRound();
  if (token && entered && (!ws || ws.readyState === 2 || ws.readyState === 3)) connect();
  else if (ws && ws.readyState === 1) { try { ws.send(JSON.stringify({ t: 'ping' })); } catch (_) {} }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) onForeground(); });
window.addEventListener('pageshow', onForeground);
window.addEventListener('focus', () => { if (!document.hidden) onForeground(); });

// ================= 音乐（登录即播放） =================
function syncMusicIcons() {
  ['#loginMusic', '#lobbyMusic'].forEach((s) => { const el = $(s); if (el) el.classList.toggle('off', SND.muted); });
}
SND.onState(syncMusicIcons);
SND.music('login');
SND.unlock();
syncMusicIcons();
const unlock = () => { if (!SND.muted) SND.unlock(); syncMusicIcons(); };
['touchstart', 'touchend', 'pointerdown', 'click', 'keydown'].forEach((ev) => {
  document.addEventListener(ev, unlock, { capture: true, passive: true });
  window.addEventListener(ev, unlock, { capture: true, passive: true });
});
function musicBtn(e) {
  e.stopPropagation();
  SND.toggle(); setTimeout(syncMusicIcons, 50);
}
$('#loginMusic').addEventListener('click', musicBtn);
$('#lobbyMusic').addEventListener('click', musicBtn);

// ================= 登录页金尘 =================
(function dust() {
  const c = $('#dust'), g = c.getContext('2d');
  const login = $('#login');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let W, H, dpr = 1, last = 0;
  const size = () => {
    dpr = Math.min(devicePixelRatio || 1, 2);
    W = c.clientWidth; H = c.clientHeight;
    c.width = W * dpr; c.height = H * dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  size(); addEventListener('resize', size);

  function bodhiPath(ctx, tw, th) {
    ctx.beginPath();
    ctx.moveTo(0, th * 0.68);
    ctx.bezierCurveTo(-tw * 1.15, th * 0.78, -tw * 1.2, th * 0.12, -tw * 0.62, -th * 0.1);
    ctx.bezierCurveTo(-tw * 0.32, -th * 0.46, -tw * 0.13, -th * 0.76, 0, -th);
    ctx.bezierCurveTo(tw * 0.13, -th * 0.76, tw * 0.32, -th * 0.46, tw * 0.62, -th * 0.1);
    ctx.bezierCurveTo(tw * 1.2, th * 0.12, tw * 1.15, th * 0.78, 0, th * 0.68);
    ctx.closePath();
  }
  function makeLeaf(w, h, blur, back) {
    const pad = Math.ceil((blur || 0) * 2) + 8;
    const sc = document.createElement('canvas');
    sc.width = Math.ceil(w + pad * 2); sc.height = Math.ceil(h + pad * 2);
    const s = sc.getContext('2d');
    const draw = (ctx) => {
      ctx.save();
      ctx.translate(pad + w / 2, pad + h / 2);
      bodhiPath(ctx, w / 2, h / 2);
      const gr = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
      if (back) {
        gr.addColorStop(0, '#5a340c'); gr.addColorStop(0.45, '#c48a2c'); gr.addColorStop(1, '#6a4010');
      } else {
        gr.addColorStop(0, '#7a4a12'); gr.addColorStop(0.28, '#e8b44a'); gr.addColorStop(0.5, '#fff4c4');
        gr.addColorStop(0.72, '#d4a03a'); gr.addColorStop(1, '#8a5010');
      }
      ctx.fillStyle = gr; ctx.fill();
      ctx.strokeStyle = back ? 'rgba(90,50,12,.45)' : 'rgba(255,220,140,.35)';
      ctx.lineWidth = Math.max(0.7, w * 0.03); ctx.stroke();
      ctx.strokeStyle = back ? 'rgba(255,210,130,.28)' : 'rgba(255,236,180,.7)';
      ctx.lineWidth = Math.max(0.9, w * 0.04);
      ctx.beginPath(); ctx.moveTo(0, h * 0.32); ctx.quadraticCurveTo(0, 0, 0, -h * 0.42); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,220,150,.32)'; ctx.lineWidth = Math.max(0.5, w * 0.018);
      for (const side of [-1, 1]) {
        ctx.beginPath(); ctx.moveTo(0, h * 0.12); ctx.quadraticCurveTo(side * w * 0.12, h * 0.02, side * w * 0.22, -h * 0.02); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, -h * 0.06); ctx.quadraticCurveTo(side * w * 0.1, -h * 0.14, side * w * 0.16, -h * 0.2); ctx.stroke();
      }
      if (!back) {
        bodhiPath(ctx, w / 2, h / 2); ctx.save(); ctx.clip();
        const hi = ctx.createLinearGradient(-w * 0.4, -h * 0.5, w * 0.5, h * 0.3);
        hi.addColorStop(0, 'rgba(255,255,230,0)'); hi.addColorStop(0.45, 'rgba(255,250,210,.55)'); hi.addColorStop(0.55, 'rgba(255,255,240,0)');
        ctx.fillStyle = hi; ctx.fillRect(-w, -h, w * 2, h * 2);
        ctx.restore();
      }
      ctx.restore();
    };
    if (blur) {
      const tmp = document.createElement('canvas'); tmp.width = sc.width; tmp.height = sc.height;
      const t = tmp.getContext('2d'); draw(t);
      s.filter = `blur(${blur}px)`; s.drawImage(tmp, 0, 0); s.filter = 'none';
    } else draw(s);
    return sc;
  }
  // depth layers: far (small, soft), mid (sharp), near (large, slight blur)
  const sprites = {
    far:  { f: makeLeaf(22, 34, 0.9, false), b: makeLeaf(22, 34, 0.9, true) },
    mid:  { f: makeLeaf(36, 56, 0, false),   b: makeLeaf(36, 56, 0, true) },
    near: { f: makeLeaf(56, 88, 0.8, false), b: makeLeaf(56, 88, 0.8, true) },
  };

  const dustN = reduce ? 20 : 130;
  const leafN = reduce ? 4 : 22;
  const D = [], L = [];
  for (let i = 0; i < dustN; i++) {
    const glow = !reduce && Math.random() < 0.22;
    D.push({
      x: Math.random(), y: Math.random(),
      r: glow ? 1.6 + Math.random() * 2.4 : 0.7 + Math.random() * 1.8,
      s: 0.00005 + Math.random() * 0.00014, // per ms, fall a screen in ~5–14s
      ph: Math.random() * 6, sway: 6 + Math.random() * 18,
      glow, a: 0.35 + Math.random() * 0.5,
    });
  }
  const kinds = ['far','far','far','far','far','far','mid','mid','mid','mid','mid','mid','mid','mid','near','near','near','near','mid','near','far','near'];
  for (let i = 0; i < leafN; i++) {
    const kind = kinds[i % kinds.length];
    const size = kind === 'near' ? 0.85 + Math.random() * 0.45 : kind === 'mid' ? 0.7 + Math.random() * 0.5 : 0.55 + Math.random() * 0.45;
    L.push({
      kind, size,
      x: Math.random(), y: Math.random() * 1.2 - 0.1,
      s: (kind === 'near' ? 0.00007 : kind === 'mid' ? 0.00005 : 0.000035) + Math.random() * 0.00005,
      rot: Math.random() * 6, spin: (Math.random() * 0.002 - 0.001),
      flip: Math.random() * 6, flipS: 0.0007 + Math.random() * 0.0018,
      ph: Math.random() * 6, sway: (kind === 'near' ? 22 : 14) + Math.random() * 24,
      swayT: 1800 + Math.random() * 1800,
    });
  }

  const drawDust = (p, t, moving) => {
    const ox = moving ? Math.sin(t / 900 + p.ph) * p.sway : 0;
    const a = p.a * (0.72 + 0.28 * Math.sin((moving ? t / 700 : 0) + p.ph));
    const x = p.x * W + ox, y = p.y * H;
    if (p.glow) {
      const rad = g.createRadialGradient(x, y, 0, x, y, p.r * 4);
      rad.addColorStop(0, `rgba(255,236,180,${a})`);
      rad.addColorStop(0.35, `rgba(240,196,110,${a * 0.55})`);
      rad.addColorStop(1, 'rgba(240,180,80,0)');
      g.fillStyle = rad; g.beginPath(); g.arc(x, y, p.r * 4, 0, 7); g.fill();
    }
    g.fillStyle = `rgba(255,220,140,${Math.min(1, a + 0.15)})`;
    g.beginPath(); g.arc(x, y, p.r, 0, 7); g.fill();
  };

  const drawLeaf = (lf, t, moving) => {
    const ox = moving ? Math.sin(t / lf.swayT + lf.ph) * lf.sway : 0;
    const flip = moving ? Math.cos(t * lf.flipS + lf.flip) : Math.cos(lf.flip);
    const back = flip < 0;
    const sx = Math.max(0.12, Math.abs(flip));
    const spr = sprites[lf.kind][back ? 'b' : 'f'];
    const sh = 0.45 + 0.55 * Math.abs(Math.sin((moving ? t / 500 : 0) + lf.ph)); // shimmer
    g.save();
    g.translate(lf.x * W + ox, lf.y * H);
    g.rotate(lf.rot);
    g.scale(sx * lf.size, lf.size);
    g.globalAlpha = (lf.kind === 'far' ? 0.72 : lf.kind === 'near' ? 0.96 : 0.88) * (0.75 + 0.25 * sh);
    g.drawImage(spr, -spr.width / 2, -spr.height / 2);
    g.restore();
  };

  const step = (dt) => {
    for (const p of D) {
      p.y += p.s * dt;
      if (p.y > 1.06) { p.y = -0.06; p.x = Math.random(); }
    }
    for (const lf of L) {
      lf.y += lf.s * dt;
      lf.rot += lf.spin * dt;
      if (lf.y > 1.15) { lf.y = -0.12; lf.x = Math.random(); }
    }
  };

  const draw = (t) => {
    g.clearRect(0, 0, W, H);
    // far dust, far leaves, mid dust, mid+near leaves — depth
    for (const p of D) if (!p.glow) drawDust(p, t, !reduce);
    for (const lf of L) if (lf.kind === 'far') drawLeaf(lf, t, !reduce);
    for (const p of D) if (p.glow) drawDust(p, t, !reduce);
    for (const lf of L) if (lf.kind !== 'far') drawLeaf(lf, t, !reduce);
  };

  if (reduce) { draw(0); return; }
  const loop = (t) => {
    if (login.hidden) { last = 0; setTimeout(() => requestAnimationFrame(loop), 400); return; }
    if (!last) last = t;
    const dt = Math.min(33, t - last); last = t;
    step(dt); draw(t);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
})();

// ================= 登录 / 注册 =================
let mode = 'login';
const api = async (url, body) => {
  const r = await fetch(url, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || '网络错误');
  return j;
};
document.querySelectorAll('#authSwitch button').forEach((b) => b.addEventListener('click', () => {
  mode = b.dataset.m; SND.tap();
  document.querySelectorAll('#authSwitch button').forEach((x) => x.classList.toggle('on', x === b));
  $('#pass2Row').hidden = mode !== 'register';
  $('#authBtn span').textContent = mode === 'register' ? '注册并进入' : '登录并进入';
  $('#fPass').autocomplete = mode === 'register' ? 'new-password' : 'current-password';
  $('#authErr').textContent = '';
}));
$('#eye').addEventListener('click', () => { const p = $('#fPass'); p.type = p.type === 'password' ? 'text' : 'password'; $('#eye').style.opacity = p.type === 'text' ? 1 : 0.6; });
$('#authForm').addEventListener('submit', async (e) => {
  e.preventDefault(); SND.tap();
  const username = $('#fUser').value.trim(), password = $('#fPass').value;
  if (mode === 'register' && password !== $('#fPass2').value) { $('#authErr').textContent = '两次密码不一致'; return; }
  $('#authBtn').disabled = true; $('#authErr').textContent = '';
  try {
    const j = await api('/api/' + mode, { username, password });
    token = j.token; localStorage.setItem('yxx_token', token);
    enter();
  } catch (err) { $('#authErr').textContent = err.message; }
  $('#authBtn').disabled = false;
});
$('#enterBtn').addEventListener('click', () => { SND.tap(); enter(); });
$('#switchUser').addEventListener('click', () => logout());

// ================= 大厅构建 =================
// 每格：左上「两连」牌（2 只小动物 ×10）、右上「三连」牌（3 只小动物 ×20）、中间主图案、底部金币堆 + 金额。三处都是独立点按目标。
const board = $('#board');
const spotRow = (i, n, mul) => `<span class="spot-row">${`<img class="si" src="${ICON(i)}" alt="">`.repeat(n)}</span><span class="spot-under"><em class="mul">×${mul}</em></span>`;
board.innerHTML = SYMS.map((s, i) => `
  <div class="ped" data-i="${i}">
    <button class="spot pair" type="button" data-k="pair" aria-label="${s.short}两连，${PAIR_MUL}倍">${spotRow(i, 2, PAIR_MUL)}</button>
    <button class="spot triple" type="button" data-k="triple" aria-label="${s.short}三连，${TRIPLE_MUL}倍">${spotRow(i, 3, TRIPLE_MUL)}</button>
    <button class="main" type="button" data-k="main" aria-label="${s.name}"><img class="fig" src="${IMG(i)}" alt=""></button>
    <div class="foot"></div>
  </div>`).join('');
const peds = [...board.querySelectorAll('.ped')];
$('#chips').innerHTML = CHIPS.map((c) => `<button class="chip${c.v === S.chip ? ' sel' : ''}" data-v="${c.v}" style="--c:${c.c}">${fmt(c.v)}</button>`).join('');

function renderBalance(bump) { $('#balance').textContent = fmt(S.balance); if (bump) retrigger($('.bal'), 'bump'); }
// 金币堆：真实金币（扁圆币面 + 币边）叠成一摞，数量随金额增加；金额一律完整阿拉伯数字（千分位）
const stackN = (total, kind) => kind === 'side' ? (total < 30000 ? 2 : 3) : (total < 20000 ? 2 : total < 50000 ? 3 : total < 150000 ? 4 : 5);
const pilesHTML = (total, kind) => `<img src="/o/img/stack-${kind === 'side' ? 's' : 'm'}-${stackN(total, kind)}.webp" alt="">`;
const bagHTML = (kind, v) => v ? `<div class="bag ${kind} on"><span class="piles">${pilesHTML(v, 'main')}</span><span class="amt">${fmt(v)}</span></div>` : `<div class="bag ${kind}"></div>`;
const sideMap = { pair: ['minePair', 'poolPair'], triple: ['mineTriple', 'poolTriple'] };
function renderCell(i) {
  const ped = peds[i], m = S.mine[i] || 0, p = S.pool[i] || 0;
  let any = m || p;
  ped.querySelector('.foot').innerHTML = bagHTML('pool', p) + bagHTML('mine', m);
  ['pair', 'triple'].forEach((k) => {
    const mi = S[sideMap[k][0]][i] || 0, po = S[sideMap[k][1]][i] || 0, t = mi + po, sp = ped.querySelector('.spot.' + k);
    sp.classList.toggle('on', !!t); sp.classList.toggle('mine', !!mi);
    const under = sp.querySelector('.spot-under');
    const mul = under.querySelector('.mul');
    under.innerHTML = '';
    under.appendChild(mul);
    if (t) under.insertAdjacentHTML('beforeend', `<span class="piles">${pilesHTML(t, 'side')}</span><span class="spot-amt">${fmt(t)}</span>`);
    any = any || t;
  });
  ped.classList.toggle('has', !!any);
}
function renderPools() { SYMS.forEach((_, i) => renderCell(i)); }
function renderAll() { SYMS.forEach((_, i) => renderCell(i)); renderBalance(); }
const mineTotal = () => sum(S.mine) + sum(S.minePair) + sum(S.mineTriple);
const histImgs = (r) => r.map((s) => `<img src="${IMG(s)}" alt="">`).join('');
function setRound(n) { S.round = n; $('#round').textContent = `第 ${n} 局`; }
function setOnline(n) { const el = $('#onlineN'); if (el && n) el.textContent = n; }
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 1600); }
let flyN = 0;
// 筹码飞入：from 为筹码按钮（玩家）或 null（机器人，从上方飞入）；to 为目标元素，fx/fy 为目标内的位置比例
function flyChip(from, to, col, fx, fy) {
  if (!to || flyN >= 8) return;
  const box = to.getBoundingClientRect();
  if (!box.width) return;
  const tx = box.left + box.width * (fx == null ? 0.5 : fx), ty = box.top + box.height * (fy == null ? 0.5 : fy);
  let sx, sy;
  if (from && from.getBoundingClientRect) {
    const a = from.getBoundingClientRect();
    sx = a.left + a.width / 2; sy = a.top + a.height / 2;
    col = col || getComputedStyle(from).getPropertyValue('--c').trim() || '#d4a24a';
  } else {
    sx = tx + (Math.random() * 140 - 70);
    sy = Math.max(-20, box.top - 70 - Math.random() * 50);
    col = col || '#d4a24a';
  }
  const el = document.createElement('div');
  el.className = 'fly-chip';
  el.style.cssText = `left:${sx - 13}px;top:${sy - 13}px;--c:${col}`;
  document.body.appendChild(el);
  flyN++;
  const dx = tx - sx, dy = ty - sy;
  el.animate([
    { transform: 'translate(0,0) scale(.8)', opacity: 1 },
    { transform: `translate(${dx * 0.42}px,${dy * 0.35 - 26}px) scale(1.2) rotate(70deg)`, opacity: 1, offset: 0.38 },
    { transform: `translate(${dx}px,${dy}px) scale(.4)`, opacity: 0.9 }
  ], { duration: 280, easing: 'cubic-bezier(.12,.75,.2,1)' }).onfinish = () => { el.remove(); flyN--; };
}
function flyChipXY(sx, sy, tx, ty, col, ms) {
  if (flyN >= 8) return;
  const el = document.createElement('div');
  el.className = 'fly-chip'; el.style.cssText = `left:${sx - 13}px;top:${sy - 13}px;--c:${col || '#d4a24a'}`;
  document.body.appendChild(el); flyN++;
  const dx = tx - sx, dy = ty - sy;
  el.animate([
    { transform: 'translate(0,0) scale(.9)', opacity: 1 },
    { transform: `translate(${dx * 0.4}px,${dy * 0.38 - 18}px) scale(1.15) rotate(-55deg)`, opacity: 1, offset: 0.4 },
    { transform: `translate(${dx}px,${dy}px) scale(.35)`, opacity: 0.65 }
  ], { duration: ms || 420, easing: 'cubic-bezier(.2,.7,.2,1)' }).onfinish = () => { el.remove(); flyN--; };
}
function rollNum(el, from, to, ms, prefix) {
  if (!el) return;
  const t0 = performance.now(), pre = prefix || '';
  const step = (n) => {
    const k = Math.min(1, (n - t0) / ms), e = 1 - Math.pow(1 - k, 3);
    el.textContent = pre + fmt(Math.round(from + (to - from) * e));
    if (k < 1) requestAnimationFrame(step); else el.textContent = pre + fmt(to);
  };
  requestAnimationFrame(step);
}
function popPayout(cell, amount, kind) {
  const b = cell.getBoundingClientRect(), el = document.createElement('div');
  el.className = 'pay-float' + (kind === 'me' ? ' me' : '');
  el.textContent = '+0';
  el.style.cssText = `left:${b.left + b.width / 2 + (kind === 'me' ? 14 : -14)}px;top:${b.top + 6}px`;
  document.body.appendChild(el);
  rollNum(el, 0, amount, 680, '+');
  el.animate([
    { transform: 'translate(-50%,0) scale(.5)', opacity: 0 },
    { transform: 'translate(-50%,-12px) scale(1.16)', opacity: 1, offset: 0.16 },
    { transform: 'translate(-50%,-32px) scale(1)', opacity: 1, offset: 0.36 },
    { transform: 'translate(-50%,-70px) scale(1)', opacity: 1, offset: 0.78 },
    { transform: 'translate(-50%,-92px) scale(.9)', opacity: 0 }
  ], { duration: 1450, easing: 'cubic-bezier(.2,.7,.2,1)' }).onfinish = () => el.remove();
}
let winToastT = 0, revealT = 0;
function showWinToast(amount) {
  if (!(amount > 0)) return;
  const el = $('#winToast');
  if (!el) return;
  clearTimeout(winToastT);
  el.hidden = false;
  el.className = 'win-toast on';
  el.textContent = '+0';
  rollNum(el, 0, amount, 800, '+');   // 一秒内加完
  winToastT = setTimeout(() => {
    el.textContent = '+' + fmt(amount);
    el.classList.add('out');
    winToastT = setTimeout(() => { el.hidden = true; el.className = 'win-toast'; }, 400);
  }, 1600);   // 加完后短暂停留再淡出
}
function chipColor(v) {
  for (let c = CHIPS.length - 1; c >= 0; c--) if (v >= CHIPS[c].v) return CHIPS[c].c;
  return CHIPS[0].c;
}
// 中奖派彩：金币从格子飞向机器人（上方离屏）或玩家余额，并弹出滚动的 +金额（quiet：特写层已有金额连跳时不再弹出）
function payoutAnim(snap, cnt, prevBal, newBal, playerWin, quiet) {
  const balEl = $('#balance');
  const g = (o, i) => o[i] || 0;
  (cnt || []).forEach((c, i) => {
    if (!c) return;
    const cell = peds[i], box = cell.getBoundingClientRect();
    const sx = box.left + box.width * 0.72, sy = box.top + box.height * 0.55;
    const botWin = g(snap.pool, i) * 2 + (c === 2 ? g(snap.poolPair, i) * PAIR_MUL : 0) + (c === 3 ? g(snap.poolTriple, i) * TRIPLE_MUL : 0);
    const myWinC = g(snap.mine, i) * 2 + (c === 2 ? g(snap.pair, i) * PAIR_MUL : 0) + (c === 3 ? g(snap.triple, i) * TRIPLE_MUL : 0);
    const botBase = g(snap.pool, i) || g(snap.poolPair, i) || g(snap.poolTriple, i), myBase = g(snap.mine, i) || g(snap.pair, i) || g(snap.triple, i);
    if (botWin > 0) {
      if (!quiet) popPayout(cell, botWin, 'bot');
      const n = Math.min(4, 2 + (c > 1 ? 1 : 0));
      for (let k = 0; k < n; k++) setTimeout(() => flyChipXY(sx + Math.random() * 16 - 8, sy + Math.random() * 8 - 4, sx + Math.random() * 90 - 45, -28 - Math.random() * 36, chipColor(botBase), 400 + k * 20), k * 45);
    }
    if (myWinC > 0 && balEl) {
      if (!quiet) popPayout(cell, myWinC, 'me');
      const dest = balEl.getBoundingClientRect();
      const n = Math.min(4, 2 + (c > 1 ? 1 : 0));
      for (let k = 0; k < n; k++) setTimeout(() => flyChipXY(sx + Math.random() * 16 - 8, sy, dest.left + dest.width / 2, dest.top + dest.height / 2, chipColor(myBase), 500), 30 + k * 50);
    }
  });
  if (playerWin > 0 && balEl) {
    balEl.textContent = fmt(prevBal);
    rollNum(balEl, prevBal, newBal, 820);
    retrigger($('.bal'), 'bump');
    $('.bal').classList.add('win-glow');
    setTimeout(() => { const b = $('.bal'); if (b) b.classList.remove('win-glow'); }, 1300);
  }
}

// ================= 下注操作 =================
function selectChip(b) {
  if (!b) return;
  S.chip = +b.dataset.v;
  document.querySelectorAll('.chip').forEach((c) => c.classList.toggle('sel', c === b));
  SND.tap();
}
const chipsEl = $('#chips');
let chipTouch = null;   // 筹码一行可左右滑动：滑动时不当作点击
chipsEl.addEventListener('touchstart', (e) => { const t = e.touches[0]; chipTouch = { x: t.clientX, y: t.clientY, sl: chipsEl.scrollLeft }; }, { passive: true });
chipsEl.addEventListener('touchend', (e) => {
  const b = e.target.closest('.chip'); if (!b) return;
  const t = e.changedTouches[0], ct = chipTouch; chipTouch = null;
  if (ct && (Math.abs(t.clientX - ct.x) > 8 || Math.abs(chipsEl.scrollLeft - ct.sl) > 4)) return;
  e.preventDefault();
  selectChip(b);
}, { passive: false });
chipsEl.addEventListener('click', (e) => {
  const b = e.target.closest('.chip'); if (!b) return;
  selectChip(b);
});
const canBet = () => { if (S.phase === 'show') resetRound(); if (S.phase !== 'bet') { toast('骰子已放下，请等待开奖'); return false; } return true; };
const SIDE_FIELD = { main: 'bets', pair: 'pair', triple: 'triple' }, SIDE_KEY = { main: 'mine', pair: 'minePair', triple: 'mineTriple' };
let canceling = false, autoPullTok = 0;
const outbox = [];   // 尚未发出的下注，重连后补发
function flushOutbox() {
  if (!ws || ws.readyState !== 1 || canceling) return;
  while (outbox.length) {
    const b = outbox.shift();
    S.inflight = (S.inflight || 0) + 1;
    try { ws.send(JSON.stringify({ t: 'bet', [SIDE_FIELD[b.kind]]: { [b.i]: b.chip } })); }
    catch (_) { outbox.unshift(b); S.inflight = Math.max(0, S.inflight - 1); break; }
  }
  if (canceling && !S.inflight && !outbox.length) sendCancel();
}
function replayOutbox() {
  const q = outbox.splice(0, outbox.length);
  for (const b of q) {
    if (b.chip > S.balance) continue;
    S.balance -= b.chip;
    const key = SIDE_KEY[b.kind];
    S[key][b.i] = (S[key][b.i] || 0) + b.chip;
    outbox.push(b);
  }
  renderAll(); renderBalance();
  flushOutbox();
}
// kind：main 普通押注 / pair 两连 / triple 三连（豹子）；各自独立点按，放下当前选中的筹码
function placeChip(i, kind) {
  kind = kind || 'main';
  if (canceling) return;
  if (!canBet()) return;
  if (SND && SND.tryResume) SND.tryResume();
  if (S.chip > S.balance) return toast('余额不足');
  const key = SIDE_KEY[kind];
  S.balance -= S.chip;
  S[key][i] = (S[key][i] || 0) + S.chip;
  const ped = peds[i];
  if (kind === 'main') flyChip(document.querySelector('.chip.sel'), ped.querySelector('.foot'), null, 0.78, 0.55);
  else flyChip(document.querySelector('.chip.sel'), ped.querySelector('.spot.' + kind), null, 0.5, 0.5);
  SND.chip(); renderCell(i); renderBalance(true); hideHint(); armHint();
  if (navigator.vibrate) navigator.vibrate(8);
  outbox.push({ kind, i, chip: S.chip });
  if (!ws || ws.readyState !== 1) { if (!entered) toast('网络连接中，请稍候'); return; }
  flushOutbox();
}
function betTarget(e) {
  const t = e.target.closest && e.target.closest('.ped'); if (!t) return null;
  const sp = e.target.closest('.spot');
  return { i: +t.dataset.i, kind: sp ? (sp.classList.contains('pair') ? 'pair' : 'triple') : 'main' };
}
board.addEventListener('touchend', (e) => {
  const t = betTarget(e); if (!t) return;
  e.preventDefault();
  placeChip(t.i, t.kind);
}, { passive: false });
board.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch') return;
  const t = betTarget(e); if (!t) return;
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  e.preventDefault();
  placeChip(t.i, t.kind);
});
board.addEventListener('pointerenter', (e) => { if (e.target.closest && e.target.closest('.ped') && matchMedia('(hover:hover)').matches) SND.hover(); }, true);
function sendCancel() {
  if (!ws || ws.readyState !== 1) return toast('网络连接中，请稍候');
  if (S._cancelSent) return;
  S._cancelSent = true;
  outbox.length = 0;
  try { ws.send(JSON.stringify({ t: 'cancel' })); } catch (_) { S._cancelSent = false; }
}
$('#btnClear').addEventListener('click', () => {
  if (!canBet()) return;
  if (canceling) return;
  if (!mineTotal() && !outbox.length && !S.inflight) return toast('没有可取消的下注');
  canceling = true;
  autoPullTok++;
  // 撤回尚未发出的乐观下注，只取消服务器已确认的部分，避免取消后又被 outbox 补发
  const unsent = outbox.splice(0);
  for (const b of unsent) {
    S.balance += b.chip;
    const key = SIDE_KEY[b.kind];
    S[key][b.i] = (S[key][b.i] || 0) - b.chip;
    if ((S[key][b.i] || 0) <= 0) delete S[key][b.i];
  }
  if (unsent.length) { renderAll(); renderBalance(); }
  if (S.inflight) return;   // 等在途下注确认后再取消
  if (mineTotal() > 0) sendCancel();
  else canceling = false;
});
// 底部导航 / 弹层
function sheet(html) { $('#sheetBody').innerHTML = html; $('#sheet').hidden = false; SND.tap(); }
$('#sheetX').addEventListener('click', () => { $('#sheet').hidden = true; });
$('#sheet').addEventListener('click', (e) => { if (e.target.id === 'sheet') $('#sheet').hidden = true; });
$('#navHist').addEventListener('click', () => sheet(`<h3>开奖历史</h3>${S.history.slice(0, 30).map((r, k) => `<div class="hrow"><span style="width:56px">#${S.rounds - k}</span>${histImgs(r)}<span>${r.map((s) => SYMS[s].short).join(' · ')}</span></div>`).join('') || '<p>暂无记录</p>'}`));
const RULES_HTML = `<h3>规则说明</h3><ul>
  <li>选择筹码，点击图案即可下注，点一次下一注，可连续快速点击。点击左上角两只图案为押两连，点击右上角三只图案为押三连（豹子）。</li>
  <li>每局 30 秒倒计时，到 0 自动拉绳；下注成功后可提前拉下右侧拉绳。拉一次，木板翻下，三颗骰子一起落下，本局下注锁定。</li>
  <li>「取消下注」可在拉绳前取消本局全部下注（含两连、三连）并退还金币。</li>
  <li class="new-rule">普通押注：该图案在三颗骰子中只要出现 1 次或以上即中奖，一律赔付 1 倍并退还本金（合计返还下注额的 2 倍）。出现 2 次或 3 次不再额外加倍。</li>
  <li class="new-rule">两连：该图案在三颗骰子中恰好出现 2 次即中奖，赔付 ${PAIR_MUL} 倍（含本金）。开出三连（3 次）时，两连注不中奖。</li>
  <li class="new-rule">三连（豹子）：三颗骰子均为该图案即中奖，赔付 ${TRIPLE_MUL} 倍（含本金）。</li>
  <li>第一次点击下注时服务器用加密随机数（crypto.randomInt）定下结果，每位玩家独立一局。</li>
  <li>本游戏仅使用虚拟演示币，不可充值、提现或兑换。</li></ul>`;
$('#navFair').addEventListener('click', () => sheet(RULES_HTML));
$('#navMenu').addEventListener('click', () => {
  sheet(`<h3>菜单</h3><p>当前账号：<b>${esc(S.me)}</b></p><button class="menu-btn" id="mMusic">${SND.muted ? '开启音乐' : '关闭音乐'}</button><button class="menu-btn" id="mOut">退出登录</button>`);
  $('#mMusic').onclick = (e) => { musicBtn(e); $('#sheet').hidden = true; };
  $('#mOut').onclick = () => { $('#sheet').hidden = true; logout(); };
});

// ================= 古风舞台（横杠 + 全长木板，CSS 3D 骰子） =================
const stageEl = $('#stage'), diceBox = $('#dice'), fxBox = $('#fx'), barEl = $('#bar'), plankEl = $('#plank'), ropeEl = $('#rope'), handleEl = $('#handle'), hintEl = $('#pullHint');
const cdBox = $('#cdBox'), cdNum = $('#cdNum'), cdBig = $('#cdBig');
const FACES = ['ft', 'ff', 'fr', 'fl', 'fb', 'fk'];
const RF = { ft: [0, 0], ff: [90, 0], fb: [-90, 0], fk: [180, 0], fr: [0, -90], fl: [0, 90] };   // 把该面转到正上方
const PERM = [[0, 2, 5, 1, 4, 3], [1, 3, 4, 2, 5, 0], [5, 0, 2, 3, 1, 4]];                      // 每颗骰子 6 面的图案
const TILT = -22;
const PLANK_UP = 90, PLANK_DOWN = 20;                // 木板：平放（承托骰子）→ 前沿向观众一侧翻下约 70°
let G = {}, faceURL = [[], [], []];
const D = [0, 1, 2].map((i) => ({ i, state: 'held', face: 'ff', el: null, ghosts: [] }));

function cubeHTML(i) { return '<i class="die-sh"></i><div class="die">' + FACES.map((f, k) => `<i class="f ${f}" style="background-image:url(${faceURL[i][PERM[i][k]]})"></i>`).join('') + '</div>'; }
function buildDice() {
  diceBox.innerHTML = '';
  D.forEach((d) => {
    d.ghosts = [0, 1].map((k) => { const g = document.createElement('div'); g.className = 'die-wrap ghost g' + k; g.innerHTML = cubeHTML(d.i); diceBox.appendChild(g); return g; });
    d.el = document.createElement('div'); d.el.className = 'die-wrap'; d.el.innerHTML = cubeHTML(d.i); diceBox.appendChild(d.el);
  });
  randomFaces();
}
// 每局开始：三颗骰子正面朝向观众，随机三种不同图案
function randomFaces() {
  const pool = [0, 1, 2, 3, 4, 5];
  for (let k = pool.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [pool[k], pool[j]] = [pool[j], pool[k]]; }
  D.forEach((d, i) => { d.face = FACES[PERM[i].indexOf(pool[i])]; });
}
function layout() {
  const W = stageEl.clientWidth, H = stageEl.clientHeight; if (!W || !H) return;
  const ds = Math.round(Math.max(34, Math.min(50, W * 0.125, H * 0.12)));
  const barY = Math.round(Math.max(H * 0.25, 66 + ds));
  const trayY = Math.round(H * 0.84);
  const handleY = Math.round(Math.min(barY + H * 0.36, H - 70));
  G = { W, H, ds, barY, holdY: barY + 12 - ds * 0.5, landY: trayY - ds * 0.18, trayY,
    hx: [-1, 0, 1].map((k) => W / 2 + k * ds * 1.42), lx: [0.33, 0.5, 0.67].map((f) => W * f), handleY,
    D: Math.max(50, Math.min(H * 0.3, H - handleY - 24)), drag: 0 };
  stageEl.style.setProperty('--ds', ds + 'px'); stageEl.style.setProperty('--barY', barY + 'px'); stageEl.style.setProperty('--trayY', trayY + 'px');
  hintEl.style.top = (handleY + 26) + 'px';
  ropeEl.style.top = barY + 'px'; ropeEl.style.height = (handleY - barY) + 'px';
  drawRope(); D.forEach((d) => { if (d.state !== 'roll') place(d); });
}
function drawRope() {
  if (!G.handleY) return;
  const rest = Math.max(1, G.handleY - G.barY), d = G.drag || 0;
  const line = ropeEl.querySelector('.rope-line');
  if (line) line.style.transform = 'scaleY(' + ((rest + d) / rest) + ')';
  handleEl.style.transform = 'translateY(' + d + 'px)';
}
// 四元数：骰子从「正面朝前」连续翻滚到「结果面朝上」，中途不跳面
const qa = (x, y, z, deg) => { const h = deg * Math.PI / 360, s2 = Math.sin(h); return [Math.cos(h), x * s2, y * s2, z * s2]; };
const qm = (a, b) => [a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3], a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
  a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1], a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0]];
function qOf(yaw, ax, az, face) { const [rx, rz] = RF[face]; return [qa(0, 1, 0, yaw), qa(1, 0, 0, ax), qa(0, 0, 1, az), qa(1, 0, 0, rx), qa(0, 0, 1, rz)].reduce(qm); }
function slerp(a, b, t) {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]; if (d < 0) { b = b.map((v) => -v); d = -d; }
  if (d > 0.9995) { const r = a.map((v, k) => v + (b[k] - v) * t), n = Math.hypot(...r); return r.map((v) => v / n); }
  const th = Math.acos(d), s0 = Math.sin((1 - t) * th) / Math.sin(th), s1 = Math.sin(t * th) / Math.sin(th);
  return a.map((v, k) => v * s0 + b[k] * s1);
}
function qCSS(q) { const w = Math.max(-1, Math.min(1, q[0])), ang = 2 * Math.acos(w) * 180 / Math.PI, n = Math.hypot(q[1], q[2], q[3]); return n < 1e-6 ? 'rotateX(0deg)' : `rotate3d(${q[1] / n},${q[2] / n},${q[3] / n},${ang}deg)`; }
function tq(x, y, sc, q) { return [`translate3d(${x - G.ds / 2}px,${y - G.ds / 2}px,0) scale(${sc})`, `rotateX(${TILT}deg) ${qCSS(q)}`]; }
function tf(x, y, sc, yaw, ax, az, face) { return tq(x, y, sc, qOf(yaw, ax, az, face)); }
function apply(el, t) { el.style.transform = t[0]; el.firstChild.nextSibling.style.transform = t[1]; }
function place(d) {
  if (d.state === 'landed') apply(d.el, tf(d.lx, d.ly, 1.16, d.yawF, 0, 0, d.face));
  else apply(d.el, tf(G.hx[d.i], G.holdY, 1, 0, -90, 0, d.face));   // 正立，正面朝向观众
  d.ghosts.forEach((g) => { g.style.opacity = 0; });
  d.el.style.opacity = 1;
}
function setPlank(a) { plankEl.style.transform = `rotateX(${a}deg)`; }
let plankAnim = 0;
function animPlank(from, to, ms, ease, done) {
  cancelAnimationFrame(plankAnim); const t0 = performance.now();
  const f = (n) => { const k = Math.min(1, (n - t0) / ms); setPlank(from + (to - from) * ease(k)); if (k < 1) plankAnim = requestAnimationFrame(f); else if (done) done(); };
  plankAnim = requestAnimationFrame(f);
}
// 拉绳：木板在后沿铰链处翻下（重力加速），到位后轻微回弹
function flipPlank() {
  animPlank(PLANK_UP, PLANK_DOWN - 6, 190, (k) => k * k, () => animPlank(PLANK_DOWN - 6, PLANK_DOWN, 260, (k) => 1 - Math.pow(1 - k, 2) + Math.sin(k * Math.PI) * 0.35));
}
function raisePlank() { animPlank(PLANK_DOWN, PLANK_UP, 420, (k) => 1 - Math.pow(1 - k, 3)); }

// 骰子运动：下落与弹跳时已朝最终朝向翻滚；落地后沿棱翻滚（转动与平移耦合，摩擦减速），
// 最后一翻停在结果面。落地后绝不原地自旋，也不在停稳后再纠正朝向。
const BOUNCE = 0.36, NB = 3;
function plan(d) {
  const h = Math.max(40, d.ly - G.holdY), tFall = 0.52 + (Math.random() - 0.5) * 0.04, g = 2 * h / (tFall * tFall);
  let v = g * tFall * BOUNCE; const segs = [];
  let t = tFall;
  for (let k = 0; k < NB; k++) { const dur = 2 * v / g; segs.push({ t0: t, dur, v }); t += dur; v *= BOUNCE; }
  const remDeg = d.tumbles * 90 - (d.edgeLead || 0);
  const tTumble = 0.30 + d.tumbles * 0.14 + Math.random() * 0.04;   // N=1 约 0.44s，N=2 约 0.58s，匀减速至静止
  return { g, tFall, segs, tStop: t, tTumble, remDeg, T: t + tTumble };
}
function airE(t, tStop) {
  const u = Math.min(1, Math.max(0, t / tStop));
  return 1 - Math.pow(1 - u, 1.15);   // 落地时仍有角速度，接入沿棱翻滚，不先刹停
}
function tumbleDeg(d, u) {
  // 匀减速：θ(u) = rem · (2u − u²)，u=1 时 ω=0
  const P = d.plan;
  return (d.edgeLead || 0) + P.remDeg * (2 * u - u * u);
}
function motion(d, t) {
  const P = d.plan;
  const size = G.ds * 1.16;
  let y, seg = 0, x, sc, q;
  if (t < P.tStop) {
    if (t < P.tFall) { y = G.holdY + 0.5 * P.g * t * t; }
    else {
      y = d.ly; seg = 1;
      for (let k = 0; k < P.segs.length; k++) {
        const s = P.segs[k];
        if (t >= s.t0) seg = k + 1;
        if (t >= s.t0 && t < s.t0 + s.dur) { const u = t - s.t0; y = d.ly - (s.v * u - 0.5 * P.g * u * u); }
      }
    }
    const xs = t < P.tFall
      ? 0.55 * (t / P.tFall)
      : 0.55 + 0.45 * (1 - Math.pow(1 - Math.min(1, (t - P.tFall) / Math.max(0.01, P.tStop - P.tFall)), 2));
    x = G.hx[d.i] + (d.lx - G.hx[d.i]) * xs;
    sc = 1 + 0.16 * Math.min(1, t / P.tFall);
    const e = airE(t, P.tStop);
    q = qm(qa(d.tAxis[0], d.tAxis[1], d.tAxis[2], d.edgeLead * e),
           qm(slerp(d.q0, d.qPre, e), qa(d.sax[0], d.sax[1], d.sax[2], d.spin * e)));
  } else {
    const u = Math.min(1, (t - P.tStop) / P.tTumble);
    const deg = t >= P.T ? d.tumbles * 90 : tumbleDeg(d, u);
    const k = Math.min(d.tumbles - 1, Math.floor((deg + 1e-9) / 90));
    const phi = (deg - k * 90) * Math.PI / 180;
    const lift = (size / 2) * (Math.sin(phi) + Math.cos(phi) - 1);
    const faces = k + (1 - Math.cos(phi) + Math.sin(phi)) / 2;
    x = d.lx + d.tAxis[2] * size * 0.15 * (faces - d.tumbles);
    y = d.ly - lift;
    q = qm(qa(d.tAxis[0], d.tAxis[1], d.tAxis[2], deg), d.qPre);
    sc = 1.16;
    seg = NB + 1 + k;
    if (t >= P.T) { seg = NB + 1 + d.tumbles; x = d.lx; y = d.ly; q = d.q1; }
  }
  return { tr: tq(x, y, sc, q), seg, x, y, q };
}
// 托盘内随机落点：按旋转后的实际占位保证间距 ≥ 0.3 倍骰宽，不贴齐、不相交
function placeLandings() {
  const size = G.ds * 1.16, mid = G.W / 2;
  const yaw = [0, 1, 2].map(() => (Math.random() < 0.5 ? -1 : 1) * (8 + Math.random() * 18));
  const half = yaw.map((y) => (Math.abs(Math.cos(y * Math.PI / 180)) + Math.abs(Math.sin(y * Math.PI / 180))) * size / 2);
  const g1 = half[0] + half[1] + size * (0.32 + Math.random() * 0.2);
  const g2 = half[1] + half[2] + size * (0.32 + Math.random() * 0.2);
  let left = mid - (g1 + g2) / 2 + (Math.random() - 0.5) * size * 0.3;
  left = Math.max(half[0] + 8, Math.min(G.W - half[2] - 8 - g1 - g2, left));
  const xs = [left, left + g1, left + g1 + g2];
  return [0, 1, 2].map((i) => [xs[i], G.landY + (Math.random() - 0.5) * 14, yaw[i]]);
}
let rafOn = false;
function loop() {
  const now = performance.now() / 1000; let any = false;
  for (const d of D) {
    if (d.state !== 'roll') continue; any = true;
    const t = now - d.t0; if (t < 0) continue;
    const m = motion(d, t); apply(d.el, m.tr);
    d.ghosts.forEach((g, k) => { const lag = 0.035 * (k + 1), mg = motion(d, t - lag); apply(g, mg.tr); g.style.opacity = t > d.plan.tFall || t < lag ? 0 : (k ? 0.14 : 0.28); });
    if (m.seg > d.seg) {
      if (m.seg >= 1 && m.seg <= NB) { const st = [1, 0.5, 0.25][m.seg - 1]; SND.bounce(st, (m.x / G.W - 0.5) * 1.4); impact(m.x, m.y + G.ds * 0.5, st); if (m.seg === 1 && navigator.vibrate) navigator.vibrate(15); }
      else if (m.seg > NB && m.seg <= NB + d.tumbles) { SND.bounce(0.28, (m.x / G.W - 0.5) * 1.2); }
      d.seg = m.seg;
    }
    if (t >= d.plan.T) { d.state = 'landed'; place(d); dieDone(); }
  }
  if (any) requestAnimationFrame(loop); else rafOn = false;
}
function impact(x, y, st) {
  const r = document.createElement('i'); r.className = 'fx-ring'; r.style.cssText = `left:${x}px;top:${y}px;--s:${0.6 + st}`; fxBox.appendChild(r);
  const sparks = [];
  for (let k = 0; k < Math.round(3 + st * 6); k++) {
    const sp = document.createElement('i'); sp.className = 'spark';
    const a = Math.PI * (1.05 + Math.random() * 0.9), v = (20 + Math.random() * 40) * (0.5 + st);
    sp.style.cssText = `left:${x}px;top:${y}px;--dx:${Math.cos(a) * v}px;--dy:${Math.sin(a) * v * 0.7}px`; fxBox.appendChild(sp);
    sparks.push(sp);
  }
  setTimeout(() => { r.remove(); sparks.forEach((n) => n.remove()); }, 800);
}
function rollDie(i, sym, delay) {
  const d = D[i], sg = Math.random() < 0.5 ? -1 : 1;
  const start = d.face;                                   // 当前朝前的面；结果面最终朝上
  d.face = FACES[PERM[i].indexOf(sym)];
  const lx = d.lx, ly = d.ly;
  Object.assign(d, { state: 'roll', seg: 0, t0: performance.now() / 1000 + delay, sym, startFace: start,
    lx, ly, yawF: d.yawP != null ? d.yawP : sg * (8 + Math.random() * 18) });
  d.q0 = qOf(0, -90, 0, start); d.q1 = qOf(d.yawF, 0, 0, d.face);   // 停稳：结果面朝上、底面平贴，仅保留落地偏转角
  // 落地后沿棱翻 1～2 个面；轴向以朝向镜头的 X 为主（可略带左右），避免绕竖直轴原地自转
  const N = Math.random() < 0.32 ? 2 : 1;
  const side = (Math.random() - 0.5) * 0.35, tn = Math.hypot(1, 0, side);
  d.tumbles = N; d.tAxis = [1 / tn, 0, side / tn];
  d.edgeLead = 10 + Math.random() * 10;   // 最后一跳接触时已在棱上，接着翻过去
  d.qPre = qm(qa(d.tAxis[0], d.tAxis[1], d.tAxis[2], -N * 90), d.q1);
  const ay = (Math.random() - 0.5) * 0.35, az = 0.35 + Math.random() * 0.5, n = Math.hypot(1, ay, az);
  d.sax = [1 / n, ay / n, az / n];
  d.spin = 360 * (2 + (Math.random() < 0.35 ? 1 : 0));   // 整数圈，落到 qPre 时不剩纠正角
  d.plan = plan(d);
  setTimeout(() => SND.rollDie((G.hx[i] / G.W - 0.5) * 1.2), delay * 1000);
  if (!rafOn) { rafOn = true; requestAnimationFrame(loop); }
}
function landInstant(i, sym) {
  const d = D[i]; d.face = FACES[PERM[i].indexOf(sym)]; d.state = 'landed'; d.sym = sym;
  if (d.lx == null) { const p = placeLandings(); D.forEach((x, k) => { x.lx = p[k][0]; x.ly = p[k][1]; x.yawF = p[k][2]; }); }
  if (d.yawF == null) d.yawF = (i ? 1 : -1) * (18 + i * 16);
  place(d);
}
let pendingSettle = null;
function dieDone() {
  if (D.some((d) => d.state === 'roll')) return;
  if (pendingSettle) { const m = pendingSettle; pendingSettle = null; setTimeout(() => showResult(m), 300); }
  else pulling = false;
}

// ================= 拉绳（触屏 / 鼠标拖动把手，拉一次即放下三颗骰子） =================
let drag = null;
const LIGHT = 22;
const betReady = () => mineTotal() > 0 && !S.inflight && !outbox.length && !canceling;
function canPull(quiet) {
  if (pulling || S.phase !== 'bet' || canceling) return false;
  if (!betReady()) { if (!quiet) toast(S.inflight || outbox.length ? '下注确认中…' : '请先下注，或等待倒计时自动拉绳'); return false; }
  return true;
}
ropeEl.addEventListener('pointerdown', (e) => {
  if (drag) return; e.preventDefault();
  drag = { y0: e.clientY, lv: 0, id: e.pointerId }; ropeEl.setPointerCapture(e.pointerId); hideHint(); SND.grab(); SND.tryResume();
});
ropeEl.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const d = Math.max(0, Math.min(G.D, e.clientY - drag.y0)); G.drag = d;
  const lv = d >= LIGHT ? 1 : 0;
  if (lv > drag.lv) { SND.notch(2); if (navigator.vibrate) navigator.vibrate(15); }
  drag.lv = lv; drawRope();
});
let autoPulling = false, ropeRaf = 0;
const easeInOut = (k) => k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
function ropeAbort() { return pulling || S.phase !== 'bet' || canceling; }
function ropeMotion(from, to, ms, at, done, tok) {
  cancelAnimationFrame(ropeRaf);
  const t0 = performance.now();
  const f = (n) => {
    if (tok != null && (tok !== autoPullTok || ropeAbort())) { ropeRaf = 0; autoPulling = false; G.drag = 0; drawRope(); return; }
    const k = Math.min(1, (n - t0) / ms);
    G.drag = at(k, from, to); drawRope();
    if (k < 1) ropeRaf = requestAnimationFrame(f);
    else { ropeRaf = 0; if (done) done(); }
  };
  ropeRaf = requestAnimationFrame(f);
}
// 自然下拉：加速拉满 → 轻微过冲 → 回弹，全程只用 transform
function pullCurve(k, from, to) {
  if (k < 0.68) return from + (to - from) * easeInOut(k / 0.68);
  if (k < 0.80) { const u = (k - 0.68) / 0.12; return to + (to * 0.07) * Math.sin(u * Math.PI / 2); }
  const u = (k - 0.80) / 0.20;
  return to * 1.07 + (to * 0.90 - to * 1.07) * (1 - Math.pow(1 - u, 2));
}
function ropeSpring() {
  const from = G.drag || 0;
  if (SND.ropeBack) SND.ropeBack();
  ropeMotion(from, 0, 280, (k, a) => a * Math.pow(1 - k, 3) * (1 + 0.15 * Math.sin(k * 9)), () => { G.drag = 0; drawRope(); });
}
function releaseAndPull(fromAuto, tok) {
  if (tok != null && (tok !== autoPullTok || ropeAbort())) { autoPulling = false; G.drag = 0; drawRope(); return; }
  autoPulling = false;
  ropeSpring();
  doPull(fromAuto);
}
function endDrag(e) {
  if (!drag || (e && e.pointerId !== drag.id)) return;
  const lv = drag.lv; drag = null;
  if (lv && canPull()) {
    autoPulling = true;
    const from = G.drag || 0, to = Math.min(G.D, Math.max(from, from + 16)), tok = ++autoPullTok;
    if (SND.ropePull) SND.ropePull();
    ropeMotion(from, to, 340, pullCurve, () => releaseAndPull(false, tok), tok);
  } else { ropeSpring(); armHint(); }
}
ropeEl.addEventListener('pointerup', endDrag); ropeEl.addEventListener('pointercancel', endDrag);
function doPull(fromAuto) {
  if (pulling || S.phase !== 'bet' || canceling) return false;
  if (!ws || ws.readyState !== 1) { toast('网络连接中，请稍候'); return false; }
  autoPullTok++;
  autoPulling = false;
  pulling = true; stopCountdown();
  clearTimeout(pullWait);
  pullWait = setTimeout(() => { if (pulling && S.phase === 'bet') { pulling = false; resumeCountdown(); } }, 3500);
  try { ws.send(JSON.stringify({ t: 'pull' })); } catch (_) { pulling = false; clearTimeout(pullWait); resumeCountdown(); return false; }
  return true;
}
let pullWait = 0;

// 倒计时到 0：自动拉绳（未下注也开一局，只展示结果）。进行中不得被 tickCd 重入打断。
function autoPull() {
  if (pulling || autoPulling || S.phase !== 'bet' || drag || S.inflight || outbox.length || canceling) return;
  if (!ws || ws.readyState !== 1) return;
  autoPulling = true;
  hideHint();
  const from = G.drag || 0, to = Math.max(G.D * 0.92, Math.min(G.D, 160)), tok = ++autoPullTok;
  if (SND.ropePull) SND.ropePull();
  SND.notch(2);
  ropeMotion(from, to, 720, pullCurve, () => releaseAndPull(true, tok), tok);
}
window.__pull = () => { if (canPull()) { SND.ropeBack(); doPull(); } };   // 调试 / 自动化测试用
window.__autoPull = () => autoPull();
window.__endCd = () => { cdEnd = Date.now(); tickCd(); };

// 拉绳提示箭头：下注后一段时间没拉才出现
let hintT;
function hideHint() { clearTimeout(hintT); hintEl.classList.remove('on'); }
function armHint() { hideHint(); if (!canPull(true)) return; hintT = setTimeout(() => { if (canPull(true) && !drag) hintEl.classList.add('on'); }, 4000); }

// ================= 30 秒倒计时（最后 5 秒大字 + 提示音） =================
const CD_MS = 30000;
let cdEnd = 0, cdTimer = 0, cdLast = -1;
function startCountdown() {
  clearInterval(cdTimer); cdEnd = Date.now() + CD_MS; cdLast = -1;
  cdBox.hidden = false; cdBig.className = 'cd-big'; tickCd(); cdTimer = setInterval(tickCd, 200);
  startBots(true);
}
function resumeCountdown() {   // 拉绳失败：继续原倒计时（至少留 3 秒）
  clearInterval(cdTimer); cdEnd = Math.max(cdEnd, Date.now() + 3000); cdLast = -1; cdBox.hidden = false; tickCd(); cdTimer = setInterval(tickCd, 200);
  startBots(false);
}
function stopCountdown() { clearInterval(cdTimer); cdTimer = 0; cdBox.hidden = true; cdBox.classList.remove('urgent'); cdBig.className = 'cd-big'; stopBots(); }

// 模拟其他玩家下注：仅展示在格子上的总额（普通 / 两连 / 三连），不影响余额与结算
const BOT_W = [8, 7, 6, 5, 4, 3, 2, 1, 1];
let botTimer = 0;
function botChip() {
  let r = Math.random() * BOT_W.reduce((a, b) => a + b, 0);
  for (let i = 0; i < CHIPS.length; i++) { r -= BOT_W[i]; if (r < 0) return CHIPS[i].v; }
  return CHIPS[0].v;
}
function stopBots() { clearTimeout(botTimer); botTimer = 0; }
function startBots(reset) {
  stopBots();
  if (reset) { S.pool = [0, 0, 0, 0, 0, 0]; S.poolPair = [0, 0, 0, 0, 0, 0]; S.poolTriple = [0, 0, 0, 0, 0, 0]; renderPools(); }
  const next = () => {
    if (S.phase !== 'bet' || pulling) return;
    botTimer = setTimeout(() => {
      if (S.phase !== 'bet' || pulling) return;
      const n = 1 + (Math.random() < 0.28 ? 1 : 0);
      for (let k = 0; k < n; k++) {
        const i = Math.floor(Math.random() * 6), r = Math.random();
        const kind = r < 0.68 ? 'main' : r < 0.86 ? 'pair' : 'triple';
        const v = botChip(), ch = CHIPS.find((c) => c.v === v);
        const arr = kind === 'main' ? S.pool : kind === 'pair' ? S.poolPair : S.poolTriple;
        arr[i] = (arr[i] || 0) + v;
        const ped = peds[i];
        if (kind === 'main') flyChip(null, ped.querySelector('.foot'), ch ? ch.c : '#d4a24a', 0.22, 0.55);
        else flyChip(null, ped.querySelector('.spot.' + kind), ch ? ch.c : '#d4a24a', 0.5, 0.5);
        SND.coin(0.5);
        renderCell(i);
      }
      next();
    }, 380 + Math.random() * 1400);
  };
  next();
}
function tickCd() {
  if (S.phase !== 'bet' || pulling) return;
  const sec = Math.max(0, Math.ceil((cdEnd - Date.now()) / 1000));
  if (sec !== cdLast) {
    cdLast = sec; cdNum.textContent = sec; cdBox.classList.toggle('urgent', sec <= 5);
    if (sec >= 1 && sec <= 5) { cdBig.textContent = sec; cdBig.className = 'cd-big'; void cdBig.offsetWidth; cdBig.className = 'cd-big go'; SND.beep(sec); }
    else cdBig.className = 'cd-big';
  }
  if (sec <= 0) autoPull();
}

// ================= 回合流程 =================
function onDrop(m) {
  clearTimeout(pullWait);
  hideHint(); stopCountdown(); SND.release(); flipPlank();
  S.phase = 'drop'; board.classList.add('locked');
  placeLandings().forEach((p, i) => { D[i].lx = p[0]; D[i].ly = p[1]; D[i].yawP = p[2]; });
  m.drops.forEach((d, k) => { S.released = Math.max(S.released, d.i + 1); rollDie(d.i, d.s, 0.06 + k * 0.012); });
  if (m.done) pendingSettle = m;
}
function showResultReveal(r) {
  const ov = $('#resultOverlay'), w3 = $('#win3d');
  if (!ov || !w3) return;
  clearTimeout(revealT);
  ov.hidden = false;
  ov.classList.remove('feature', 'out');
  w3.innerHTML = (r || []).map((s, k) => `<div class="mw" style="--k:${k}"><div class="medal"><i class="edge"></i><div class="face"><img src="${IMG(s)}" alt=""></div><i class="shine"></i></div><span class="nm">${SYMS[s].name}</span></div>`).join('');
  retrigger(w3, 'go');
}
function fadeResultReveal() {
  const ov = $('#resultOverlay');
  if (ov && !ov.hidden) ov.classList.add('out');
}
function hideResultReveal() {
  clearTimeout(revealT); revealT = 0;
  const ov = $('#resultOverlay'), w3 = $('#win3d');
  if (ov) { ov.hidden = true; ov.classList.remove('feature', 'out'); }
  if (w3) { w3.classList.remove('go'); w3.innerHTML = ''; }
}
function showResult(m) {

  const r = m.result, cnt = m.counts;
  const prevBal = S.balance;
  const snap = { mine: { ...S.mine }, pair: { ...S.minePair }, triple: { ...S.mineTriple }, pool: S.pool.slice(), poolPair: S.poolPair.slice(), poolTriple: S.poolTriple.slice() };
  S.phase = 'show'; pulling = false;
  SND.reveal();
  stageEl.classList.add('showing');
  S.balance = m.balance; S.mine = toObj(m.bets); S.minePair = toObj(m.pairBets); S.mineTriple = toObj(m.tripleBets);
  const win = m.myWin, bet = m.myBet, sideWin = (m.pairWin || 0) + (m.tripleWin || 0);
  // 本局是否开出 豹子（某图案 3 次）/ 两连（某图案恰好 2 次）
  const ti = cnt.indexOf(3), pi = cnt.indexOf(2);
  const kind = ti >= 0 ? 'triple' : pi >= 0 ? 'pair' : null, fi = kind === 'triple' ? ti : pi;
  peds.forEach((t, i) => {
    if (cnt[i]) t.classList.add('win'); else t.classList.add('dim');
    if (kind && i === fi) t.querySelector('.spot.' + kind).classList.add('hit');
  });
  const ov = $('#resultOverlay'), pop = $('#resultPop'), bao = $('#bao');
  let resetMs = 5200;
  if (kind && sideWin > 0) {
    // 两连 / 三连中奖：只走大特写（金额连跳），不叠普通开奖层
    hideResultReveal();
    if (ov) ov.hidden = true;
    if (bao) bao.hidden = true;
    if (pop) { pop.className = 'result-pop'; pop.innerHTML = ''; }
    showBigWin(kind, fi, win, m);
    SND.feature(kind); SND.win(true);
    payoutAnim(snap, cnt, prevBal, m.balance, win, true);
    resetMs = 7600;
  } else {
    // 每局开奖后都居中展示三只开出的动物（含未下注），约 1.8s 后淡出；
    // 普通中奖金额在特写淡出后再弹出，避免与奖章重叠。
    if (bao) bao.hidden = true;
    if (pop) { pop.className = 'result-pop'; pop.innerHTML = ''; }
    showResultReveal(r);
    clearTimeout(revealT);
    revealT = setTimeout(() => {
      fadeResultReveal();
      revealT = setTimeout(() => {
        hideResultReveal();
        if (win > 0) showWinToast(win);
      }, 400);
    }, 1800);
    if (win > 0) SND.win(win - bet >= bet * 2 || win >= 10000);
    else if (bet > 0) { renderBalance(); SND.lose(); }
    else renderBalance();
    payoutAnim(snap, cnt, prevBal, m.balance, win, false);
  }
  if (bet > 0) { S.lastBets = { ...S.mine }; localStorage.setItem('yxx_last', JSON.stringify(S.lastBets)); }
  S.history.unshift(r); S.rounds = (S.rounds || 0) + 1;
  clearTimeout(resetT); resetAt = Date.now() + resetMs; resetT = setTimeout(resetRound, resetMs);
}

// 中奖大特写：两连 / 三连中奖。大号金额连续跳动（个位乱跳）累加到完整赢得金额，金光 + 飞舞金币
const BIGWIN_COINS = [[8, 18, 32, 0], [18, 70, 22, 0.4], [78, 16, 26, 0.8], [88, 62, 30, 0.2], [12, 42, 20, 1.1], [70, 78, 24, 0.6], [42, 8, 18, 1.4], [50, 82, 28, 0.3], [28, 12, 16, 0.9], [86, 40, 22, 1.2], [6, 58, 18, 0.5], [92, 22, 20, 1.6]];
let bwRaf = 0, bwTick = 0;
function showBigWin(kind, fi, total, m) {
  const ov = $('#bigwin'); if (!ov) return;
  const n = kind === 'triple' ? 3 : 2;
  ov.className = 'bigwin ' + kind;
  $('#bwCoins').innerHTML = BIGWIN_COINS.map((c) => `<img src="/o/img/coin.webp" alt="" style="left:${c[0]}%;top:${c[1]}%;width:${c[2]}px;animation-delay:${c[3]}s">`).join('');
  $('#bwMedals').innerHTML = `<i style="background-image:url(${IMG(fi)})"></i>`.repeat(n);
  const ti = $('#bwTitle');
  ti.querySelector('i').textContent = kind === 'triple' ? '三连' : '同图两只';
  ti.querySelector('b').textContent = kind === 'triple' ? '豹子' : '两连';
  ti.querySelector('em').textContent = '×' + (kind === 'triple' ? TRIPLE_MUL : PAIR_MUL);
  const parts = [];
  if (m.tripleWin) parts.push(`三连 +${fmt(m.tripleWin)}`);
  if (m.pairWin) parts.push(`两连 +${fmt(m.pairWin)}`);
  if (m.mainWin) parts.push(`普通 +${fmt(m.mainWin)}`);
  $('#bwSub').textContent = '奖金连跳中…';
  ov.hidden = false;
  retrigger(ov, 'in');
  const el = $('#bwNum'), t0 = performance.now(), dur = Math.min(3600, 2200 + Math.log10(Math.max(10, total)) * 130);
  el.classList.add('jitter'); el.textContent = '0';
  cancelAnimationFrame(bwRaf); clearInterval(bwTick);
  bwTick = setInterval(() => SND.coin(0.3), 120);
  const tick = (now) => {
    const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
    let v = Math.round(total * e);
    if (k < 0.94) v += Math.floor((Math.random() - 0.5) * Math.max(8, total * 0.002) * (1 - k));   // 低位数字乱跳
    v = Math.max(0, Math.min(total, v));
    el.textContent = fmt(v);
    if (k < 1) bwRaf = requestAnimationFrame(tick);
    else {
      el.textContent = fmt(total); el.classList.remove('jitter'); clearInterval(bwTick);
      $('#bwSub').textContent = parts.join(' · ') + '（含本金）';
      ov.classList.add('done');
    }
  };
  bwRaf = requestAnimationFrame(tick);
}
let resetT, resetAt = 0;
function resetRound(nextRound) {
  if (S.phase === 'bet' && !pendingSettle && !D.some((d) => d.state === 'roll') && !board.classList.contains('locked')) return;
  clearTimeout(resetT); clearTimeout(pullWait); resetAt = 0;
  S.phase = 'bet'; S.released = 0; S.mine = {}; S.minePair = {}; S.mineTriple = {}; pulling = false; pendingSettle = null;
  canceling = false; S._cancelSent = false; outbox.length = 0; autoPullTok++; autoPulling = false;
  cancelAnimationFrame(ropeRaf); ropeRaf = 0; G.drag = 0; drawRope();
  document.querySelectorAll('.pay-float, .fly-chip').forEach((n) => n.remove()); flyN = 0;
  clearTimeout(winToastT); const wt = $('#winToast'); if (wt) { wt.hidden = true; wt.className = 'win-toast'; }
  hideResultReveal();
  peds.forEach((t) => { t.classList.remove('win', 'dim'); t.querySelectorAll('.spot.hit').forEach((x) => x.classList.remove('hit')); }); board.classList.remove('locked');
  stageEl.classList.remove('showing');
  const bw = $('#bigwin'); if (bw) { bw.hidden = true; bw.className = 'bigwin'; } cancelAnimationFrame(bwRaf); clearInterval(bwTick);
  const bao = $('#bao'); if (bao) bao.hidden = true;
  $('#ring').classList.remove('hot'); $('#resultPop').classList.remove('go');
  randomFaces(); raisePlank();
  D.forEach((d) => { d.state = 'held'; place(d); retrigger(d.el, 'back'); });
  setRound(nextRound != null ? nextRound : S.round + 1); renderAll(); SND.start(); startCountdown();
}

// ================= WebSocket =================
function onMsg(m) {
  if (m.now) S.offset = m.now - Date.now();
  switch (m.t) {
    case 'auth': toast(m.error); logout(); break;
    case 'online':
      if (m.n) setOnline(m.n); break;
    case 'state':
      if (m.online) setOnline(m.online);
      S.me = m.me.name; $('#meName').textContent = S.me;
      if (S.phase === 'show' || S.phase === 'drop' || D.some((d) => d.state === 'roll')) {
        // 开奖动画进行中：若重连时服务器已结算且本地已错过 drop，则恢复到下一局，避免卡死
        if (S._resync && !(m.released || 0) && !D.some((d) => d.state === 'roll')) {
          S._resync = false; S.inflight = 0;
          S.balance = m.me.balance; S.history = m.history || S.history; S.rounds = m.rounds || S.rounds;
          if (pendingSettle && S.phase === 'drop') { const drop = pendingSettle; pendingSettle = null; showResult(drop); }
          else if (S.phase !== 'show') resetRound(m.round);
        }
      } else {
        S.history = m.history || []; S.rounds = m.rounds || 0; setRound(m.round);
        // 重连后以服务器为准，避免 inflight 卡住或乐观下注与服务器不一致
        if (S._resync || !S.inflight) {
          S.balance = m.me.balance; S.mine = toObj(m.myBets); S.minePair = toObj(m.myPair); S.mineTriple = toObj(m.myTriple);
          S.inflight = 0; S._resync = false;
        }
        S.released = m.released || 0;
        S.phase = S.released ? 'drop' : 'bet'; board.classList.toggle('locked', !!S.released);
        if (S.phase === 'bet') pulling = false;
        D.forEach((d, i) => { if (i < S.released) landInstant(i, m.landed[i]); else { d.state = 'held'; place(d); } });
        drawRope();
        if (S.phase === 'bet' && !cdTimer && !pulling) startCountdown();
        if (outbox.length) replayOutbox();
      }
      renderAll(); armHint(); break;
    case 'betok':
      S.inflight = Math.max(0, (S.inflight || 0) - 1);
      setRound(m.round);
      if (!S.inflight && !outbox.length) { S.balance = m.balance; S.mine = toObj(m.myBets); S.minePair = toObj(m.myPair); S.mineTriple = toObj(m.myTriple); renderAll(); }
      if (canceling && !S.inflight && !outbox.length) sendCancel();
      armHint(); break;
    case 'betfail':
      S.inflight = Math.max(0, (S.inflight || 0) - 1);
      S.balance = m.balance; if (m.myBets) { S.mine = toObj(m.myBets); S.minePair = toObj(m.myPair); S.mineTriple = toObj(m.myTriple); }
      renderAll(); toast(m.error);
      if (canceling && !S.inflight && !outbox.length) sendCancel();
      break;
    case 'cancelok':
      canceling = false; S._cancelSent = false; S.inflight = 0; outbox.length = 0;
      S.balance = m.balance; S.mine = {}; S.minePair = {}; S.mineTriple = {}; S.pending = {};
      renderAll(); renderBalance(true); SND.clear(); toast('已取消下注，退还 ' + fmt(m.refund)); armHint(); break;
    case 'cancelfail':
      canceling = false; S._cancelSent = false; toast(m.error);
      if (m.balance != null) { S.balance = m.balance; renderBalance(); }
      break;
    case 'drop': onDrop(m); break;
    case 'pullfail': pulling = false; toast(m.error); armHint(); if (S.phase === 'bet') resumeCountdown(); break;
  }
}
let retry = 0, connecting = false, reconnectT = 0;
function connect() {
  if (!token || !entered) return;
  if (connecting || (ws && (ws.readyState === 0 || ws.readyState === 1))) return;
  connecting = true;
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const sock = new WebSocket(`${proto}://${location.host}/ws?token=${encodeURIComponent(token)}`);
  ws = sock;
  sock.onopen = () => { if (ws !== sock) return; connecting = false; retry = 0; S._resync = true; };
  sock.onmessage = (e) => { if (ws !== sock) return; try { onMsg(JSON.parse(e.data)); } catch (err) { console.warn(err); } };
  sock.onerror = () => {};
  sock.onclose = () => {
    if (ws !== sock) return;
    connecting = false; sending = false;
    if (S.phase === 'bet') pulling = false;
    if (!token || !entered) return;
    clearTimeout(reconnectT);
    reconnectT = setTimeout(connect, Math.min(5000, 500 * 2 ** retry++));
  };
}

async function enter() {
  if (entered) return; entered = true;
  $('#login').hidden = true; $('#lobby').hidden = false; syncMusicIcons();
  SND.music('lobby'); SND.tryResume();
  const imgs = await imgsPromise;
  faceURL = [0, 1, 2].map((d) => SYMS.map((_, i) => FACEIMG(d, i)));
  buildDice(); layout(); renderAll();
  connect();
}
addEventListener('resize', () => { if (entered) layout(); });
function logout() {
  if (token) fetch('/api/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + token } }).catch(() => {});
  token = ''; localStorage.removeItem('yxx_token'); entered = false;
  stopCountdown(); stopBots(); clearTimeout(reconnectT); clearTimeout(resetT);
  canceling = false; outbox.length = 0; pulling = false;
  if (ws) { try { ws.close(); } catch (_) {} ws = null; }
  $('#lobby').hidden = true; $('#login').hidden = false; $('#welcome').hidden = true; $('#authForm').hidden = false;
  SND.music('login'); syncMusicIcons();
}

(async () => {
  if (token) {
    try { const j = await api('/api/me'); $('#wName').textContent = j.user.name; $('#authForm').hidden = true; $('#welcome').hidden = false; return; }
    catch (_) { token = ''; localStorage.removeItem('yxx_token'); }
  }
})();
window.__yxx = S;
window.__D = D;   // 调试 / 自动化测试用
window.__onMsg = onMsg;   // 调试 / 自动化测试用
window.__ws = () => ws;   // 调试 / 自动化测试用
