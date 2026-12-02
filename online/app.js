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
// 押注格在壁画底板图上的位置（%：left, top, width, height）
const CELLS = [[11.7, 8.6, 25.2, 39.6], [36.9, 8.6, 25.1, 39.6], [62, 8.6, 26.1, 39.6], [6.2, 48.4, 29.2, 41.8], [35.4, 48.4, 28.1, 41.8], [63.5, 48.4, 30.3, 41.8]];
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

const S = { round: 0, phase: 'bet', offset: 0, balance: 0, chip: 10000, me: '', pending: {}, mine: {}, pool: [0, 0, 0, 0, 0, 0], inflight: 0,
  lastBets: JSON.parse(localStorage.getItem('yxx_last') || '{}'), history: [], released: 0 };
let token = localStorage.getItem('yxx_token') || '';
let ws, sending = false, entered = false, pulling = false;

// 预取图片
const imgsPromise = Promise.all(SYMS.map((_, i) => new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(im); im.src = IMG(i); })));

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
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkVersion(); });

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
const board = $('#board');
board.innerHTML = SYMS.map((s, i) => { const c = CELLS[i]; return `
  <button class="ped" data-i="${i}" aria-label="${s.name}" style="left:${c[0]}%;top:${c[1]}%;width:${c[2]}%;height:${c[3]}%">
    <div class="pool" id="pool${i}"></div>
    <div class="mine" id="mine${i}"></div>
    <div class="stack" id="stack${i}"></div>
    <div class="badge" id="badge${i}"></div>
  </button>`; }).join('');
const peds = [...board.querySelectorAll('.ped')];
$('#chips').innerHTML = CHIPS.map((c) => `<button class="chip${c.v === S.chip ? ' sel' : ''}" data-v="${c.v}" style="--c:${c.c}">${fmt(c.v)}</button>`).join('');

function renderBalance(bump) { $('#balance').textContent = fmt(S.balance); if (bump) retrigger($('.bal'), 'bump'); }
function renderPed(i) {
  const m = S.mine[i] || 0, el = $('#mine' + i);
  el.classList.toggle('on', !!m);
  el.innerHTML = m ? fmt(m) : '';
  peds[i].classList.toggle('has', !!m);
  let left = m, k = 0, html = '';
  for (let c = CHIPS.length - 1; c >= 0 && k < 5; c--) while (left >= CHIPS[c].v && k < 5) {
    const col = CHIPS[c].c;
    html += `<i style="bottom:${k * 4}px;--cc:${col}"></i>`; left -= CHIPS[c].v; k++;
  }
  $('#stack' + i).innerHTML = html;
}
function renderPool(i) {
  const v = S.pool[i] || 0, el = $('#pool' + i);
  if (!el) return;
  el.textContent = v ? fmt(v) : '';
  el.classList.toggle('on', !!v);
}
function renderPools() { SYMS.forEach((_, i) => renderPool(i)); }
function renderAll() { SYMS.forEach((_, i) => renderPed(i)); renderPools(); renderBalance(); }
const histImgs = (r) => r.map((s) => `<img src="${IMG(s)}" alt="">`).join('');
function setRound(n) { S.round = n; $('#round').textContent = `第 ${n} 局`; }
function setOnline(n) { const el = $('#onlineN'); if (el && n) el.textContent = n; }
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 1600); }
function flyChip(from, to) {
  const a = from.getBoundingClientRect(), b = to.getBoundingClientRect(), el = document.createElement('div');
  const col = (from && getComputedStyle(from).getPropertyValue('--c').trim()) || '#4d72d6';
  el.className = 'fly-chip'; el.style.cssText = `left:${a.left + a.width / 2 - 12}px;top:${a.top + a.height / 2 - 12}px;background:radial-gradient(circle,#06121e 35%,${col} 36%);color:${col}`;
  document.body.appendChild(el);
  const dx = b.left + b.width / 2 - (a.left + a.width / 2) + (Math.random() * 30 - 15), dy = b.top + b.height * 0.45 - (a.top + a.height / 2);
  el.animate([{ transform: 'translate(0,0) scale(1)', opacity: 1 }, { transform: `translate(${dx * 0.5}px,${dy * 0.5 - 40}px) scale(1.1)`, opacity: 1, offset: 0.5 }, { transform: `translate(${dx}px,${dy}px) scale(.7)`, opacity: 0.2 }], { duration: 380, easing: 'cubic-bezier(.3,.7,.4,1)' }).onfinish = () => el.remove();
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
function placeChip(i) {
  if (!canBet()) return;
  if (S.chip > S.balance) return toast('余额不足');
  if (!ws || ws.readyState !== 1) return toast('网络连接中，请稍候');
  S.balance -= S.chip;
  S.mine[i] = (S.mine[i] || 0) + S.chip;
  S.inflight = (S.inflight || 0) + 1;
  flyChip(document.querySelector('.chip.sel'), peds[i]);
  SND.chip(); renderPed(i); renderBalance(true); hideHint(); armHint();
  if (navigator.vibrate) navigator.vibrate(8);
  ws.send(JSON.stringify({ t: 'bet', bets: { [i]: S.chip } }));
}
board.addEventListener('touchend', (e) => {
  const t = e.target.closest('.ped'); if (!t) return;
  e.preventDefault();
  placeChip(+t.dataset.i);
}, { passive: false });
board.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch') return;
  const t = e.target.closest('.ped'); if (!t) return;
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  e.preventDefault();
  placeChip(+t.dataset.i);
});
board.addEventListener('pointerenter', (e) => { if (e.target.closest && e.target.closest('.ped') && matchMedia('(hover:hover)').matches) SND.hover(); }, true);
$('#btnClear').addEventListener('click', () => {
  if (!canBet()) return;
  if (!sum(S.mine)) return toast('没有可取消的下注');
  if (!ws || ws.readyState !== 1) return toast('网络连接中，请稍候');
  ws.send(JSON.stringify({ t: 'cancel' }));
});

// 底部导航 / 弹层
function sheet(html) { $('#sheetBody').innerHTML = html; $('#sheet').hidden = false; SND.tap(); }
$('#sheetX').addEventListener('click', () => { $('#sheet').hidden = true; });
$('#sheet').addEventListener('click', (e) => { if (e.target.id === 'sheet') $('#sheet').hidden = true; });
$('#navHist').addEventListener('click', () => sheet(`<h3>开奖历史</h3>${S.history.slice(0, 30).map((r, k) => `<div class="hrow"><span style="width:56px">#${S.rounds - k}</span>${histImgs(r)}<span>${r.map((s) => SYMS[s].short).join(' · ')}</span></div>`).join('') || '<p>暂无记录</p>'}`));
$('#navFair').addEventListener('click', () => sheet(`<h3>规则说明</h3><ul>
  <li>选择筹码，点击图案即可下注，点一次下一注，可连续快速点击。</li>
  <li>每局 30 秒倒计时，到 0 自动拉绳；下注成功后可提前拉下右侧拉绳。拉一次，木板翻下，三颗骰子一起落下，本局下注锁定。</li>
  <li>「取消下注」可在拉绳前取消本局全部下注并退还金币。</li>
  <li>押中的图案每出现 1 次，赔付 1 倍下注额并退还本金（出现 2 次赔 2 倍，3 次赔 3 倍）。</li>
  <li>第一次点击下注时服务器用加密随机数（crypto.randomInt）定下结果，每位玩家独立一局。</li>
  <li>本游戏仅使用虚拟演示币，不可充值、提现或兑换。</li></ul>`));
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
const STY = [
  { base: ['#f6ecd2', '#d8c49a'], rim: '#b8862e', medal: ['#f1e2c0', '#d9c08e'] },
  { base: ['#b8362a', '#6e1810'], rim: '#e8c46a', medal: ['#f1e2c0', '#d9c08e'] },
  { base: ['#f0d58a', '#b8862e'], rim: '#7a4f16', medal: ['#f1e2c0', '#d9c08e'] },
];
const TILT = -22;
const PLANK_UP = 90, PLANK_DOWN = 20;                // 木板：平放（承托骰子）→ 前沿向观众一侧翻下约 70°
let G = {}, faceURL = [[], [], []];
const D = [0, 1, 2].map((i) => ({ i, state: 'held', face: 'ff', el: null, ghosts: [] }));

function faceImg(img, st) {
  const S2 = 256, k = S2 / 320, cv = document.createElement('canvas'); cv.width = cv.height = S2; const g = cv.getContext('2d');
  const bg = g.createRadialGradient(S2 * 0.35, S2 * 0.3, 10 * k, S2 / 2, S2 / 2, S2 * 0.75); bg.addColorStop(0, st.base[0]); bg.addColorStop(1, st.base[1]);
  g.fillStyle = bg; g.fillRect(0, 0, S2, S2);
  g.strokeStyle = st.rim; g.globalAlpha = 0.7; g.lineWidth = 4 * k; g.strokeRect(16 * k, 16 * k, S2 - 32 * k, S2 - 32 * k); g.globalAlpha = 1;
  const md = g.createRadialGradient(S2 / 2, S2 * 0.45, 20 * k, S2 / 2, S2 / 2, S2 * 0.42); md.addColorStop(0, st.medal[0]); md.addColorStop(1, st.medal[1]);
  g.beginPath(); g.arc(S2 / 2, S2 / 2, S2 * 0.4, 0, 7); g.fillStyle = md; g.fill();
  g.lineWidth = 6 * k; g.strokeStyle = '#c9a24e'; g.stroke();
  g.lineWidth = 2 * k; g.strokeStyle = '#6a4418'; g.beginPath(); g.arc(S2 / 2, S2 / 2, S2 * 0.37, 0, 7); g.stroke();
  g.save(); g.beginPath(); g.arc(S2 / 2, S2 / 2, S2 * 0.365, 0, 7); g.clip();
  const iw = img.naturalWidth || 1, ih = img.naturalHeight || 1, box = S2 * 0.64, sc = Math.min(box / iw, box / ih);
  try { g.drawImage(img, (S2 - iw * sc) / 2, (S2 - ih * sc) / 2, iw * sc, ih * sc); } catch (_) {}
  g.restore();
  return cv.toDataURL('image/png');
}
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
  drawRope(); D.forEach((d) => { if (d.state !== 'roll') place(d); });
}
function drawRope() {
  const top = G.barY, hy = G.handleY + G.drag;
  ropeEl.style.top = top + 'px'; ropeEl.style.height = (hy - top) + 'px';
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

// 骰子运动：自由落体（加速）→ 落入托盘 → 弹跳三次逐渐减弱并滚动 → 停稳（结果面朝上）
const BOUNCE = 0.36, NB = 3;
function plan(d) {
  const h = Math.max(40, d.ly - G.holdY), tFall = 0.52 + (Math.random() - 0.5) * 0.04, g = 2 * h / (tFall * tFall);
  let v = g * tFall * BOUNCE; const segs = [];
  let t = tFall;
  for (let k = 0; k < NB; k++) { const dur = 2 * v / g; segs.push({ t0: t, dur, v }); t += dur; v *= BOUNCE; }
  return { g, tFall, segs, T: t + 0.12 };
}
function motion(d, t) {
  const P = d.plan, p = Math.max(0, Math.min(1, t / P.T));
  let y, seg = 0, xs;
  if (t < P.tFall) { y = G.holdY + 0.5 * P.g * t * t; xs = 0.55 * (t / P.tFall); }
  else {
    y = d.ly; seg = 1;
    for (let k = 0; k < P.segs.length; k++) {
      const s = P.segs[k];
      if (t >= s.t0) seg = k + 1;
      if (t >= s.t0 && t < s.t0 + s.dur) { const u = t - s.t0; y = d.ly - (s.v * u - 0.5 * P.g * u * u); }
    }
    if (t >= P.T) seg = NB + 1;
    xs = 0.55 + 0.45 * (1 - Math.pow(1 - Math.min(1, (t - P.tFall) / (P.T - P.tFall)), 2));
  }
  const x = G.hx[d.i] + (d.lx - G.hx[d.i]) * xs;
  const e = 1 - Math.pow(1 - p, 2.1);
  const sc = 1 + 0.16 * Math.min(1, t / P.tFall);
  const q = qm(slerp(d.q0, d.q1, e), qa(d.sax[0], d.sax[1], d.sax[2], d.spin * e));
  return { tr: tq(x, y, sc, q), seg, x, y };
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
      d.seg = m.seg;
    }
    if (t >= d.plan.T) { d.state = 'landed'; place(d); dieDone(); }
  }
  if (any) requestAnimationFrame(loop); else rafOn = false;
}
function impact(x, y, st) {
  const r = document.createElement('i'); r.className = 'fx-ring'; r.style.cssText = `left:${x}px;top:${y}px;--s:${0.6 + st}`; fxBox.appendChild(r);
  for (let k = 0; k < Math.round(3 + st * 6); k++) {
    const sp = document.createElement('i'); sp.className = 'spark';
    const a = Math.PI * (1.05 + Math.random() * 0.9), v = (20 + Math.random() * 40) * (0.5 + st);
    sp.style.cssText = `left:${x}px;top:${y}px;--dx:${Math.cos(a) * v}px;--dy:${Math.sin(a) * v * 0.7}px`; fxBox.appendChild(sp);
  }
  setTimeout(() => { fxBox.innerHTML = ''; }, 800);
}
function rollDie(i, sym, delay) {
  const d = D[i], sg = Math.random() < 0.5 ? -1 : 1;
  const start = d.face;                                   // 当前朝前的面；结果面最终朝上
  d.face = FACES[PERM[i].indexOf(sym)];
  Object.assign(d, { state: 'roll', seg: 0, t0: performance.now() / 1000 + delay, sym, startFace: start,
    lx: G.lx[i] + (Math.random() - 0.5) * G.W * 0.05, ly: G.landY + (i === 1 ? 0.02 : -0.01) * G.H + (Math.random() - 0.5) * G.H * 0.02,
    yawF: sg * (12 + Math.random() * 22) });
  d.q0 = qOf(0, -90, 0, start); d.q1 = qOf(d.yawF, 0, 0, d.face);
  const ay = (Math.random() - 0.5) * 0.6, az = (Math.random() - 0.5) * 0.8, n = Math.hypot(1, ay, az);
  d.sax = [1 / n, ay / n, az / n]; d.spin = 720 * (Math.random() < 0.3 ? 2 : 1);
  d.plan = plan(d);
  setTimeout(() => SND.rollDie((G.hx[i] / G.W - 0.5) * 1.2), delay * 1000);
  if (!rafOn) { rafOn = true; requestAnimationFrame(loop); }
}
function landInstant(i, sym) {
  const d = D[i]; d.face = FACES[PERM[i].indexOf(sym)]; d.state = 'landed'; d.lx = G.lx[i]; d.ly = G.landY; d.yawF = 20; d.sym = sym; place(d);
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
const betReady = () => sum(S.mine) > 0 && !S.inflight;
function canPull(quiet) {
  if (pulling || S.phase !== 'bet') return false;
  if (!betReady()) { if (!quiet) toast(S.inflight ? '下注确认中…' : '请先下注，或等待倒计时自动拉绳'); return false; }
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
function ropeSpring() {
  const from = G.drag, t0 = performance.now();
  const f = (n) => { const k = Math.min(1, (n - t0) / 260); G.drag = from * Math.pow(1 - k, 3) * (1 + 0.15 * Math.sin(k * 9)); drawRope(); if (k < 1) requestAnimationFrame(f); else { G.drag = 0; drawRope(); } };
  requestAnimationFrame(f);
  SND.ropeBack();
}
function endDrag(e) {
  if (!drag || (e && e.pointerId !== drag.id)) return;
  const lv = drag.lv; drag = null;
  ropeSpring();
  if (lv && canPull()) doPull(); else armHint();
}
ropeEl.addEventListener('pointerup', endDrag); ropeEl.addEventListener('pointercancel', endDrag);
function doPull() {
  if (!ws || ws.readyState !== 1) { toast('网络连接中，请稍候'); return false; }
  pulling = true; stopCountdown(); ws.send(JSON.stringify({ t: 'pull' })); return true;
}
// 倒计时到 0：自动拉绳（未下注也开一局，只展示结果）
function autoPull() {
  if (pulling || S.phase !== 'bet' || drag || S.inflight) return;
  if (!ws || ws.readyState !== 1) return;
  hideHint();
  const t0 = performance.now(), to = Math.min(G.D, 60);
  const f = (n) => { const k = Math.min(1, (n - t0) / 180); G.drag = to * k * k; drawRope(); if (k < 1) requestAnimationFrame(f); else { ropeSpring(); doPull(); } };
  SND.notch(2); requestAnimationFrame(f);
}
window.__pull = () => { if (canPull()) { SND.ropeBack(); doPull(); } };   // 调试 / 自动化测试用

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

// 模拟其他玩家下注：仅展示在格子上的总额，不影响余额与结算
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
  if (reset) { S.pool = [0, 0, 0, 0, 0, 0]; renderPools(); }
  const next = () => {
    if (S.phase !== 'bet' || pulling) return;
    botTimer = setTimeout(() => {
      if (S.phase !== 'bet' || pulling) return;
      const n = 1 + (Math.random() < 0.28 ? 1 : 0);
      for (let k = 0; k < n; k++) {
        const i = Math.floor(Math.random() * 6);
        S.pool[i] = (S.pool[i] || 0) + botChip();
        renderPool(i);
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
  hideHint(); stopCountdown(); SND.release(); flipPlank();
  S.phase = 'drop'; board.classList.add('locked');
  m.drops.forEach((d, k) => { S.released = Math.max(S.released, d.i + 1); rollDie(d.i, d.s, 0.06 + k * 0.012); });
  if (m.done) pendingSettle = m;
}
function showResult(m) {
  const r = m.result, cnt = m.counts;
  S.phase = 'show'; pulling = false;
  SND.reveal();
  $('#win3d').innerHTML = r.map((s, k) => `<div class="mw" style="--k:${k}"><div class="medal"><i class="edge"></i><div class="face"><img src="${IMG(s)}" alt=""></div><i class="shine"></i></div><span class="nm">${SYMS[s].name}</span></div>`).join('');
  retrigger($('#win3d'), 'go'); $('#ring').classList.add('hot');
  peds.forEach((t, i) => { if (cnt[i]) { t.classList.add('win'); $('#badge' + i).textContent = '×' + cnt[i]; } else t.classList.add('dim'); });
  S.balance = m.balance; S.mine = toObj(m.bets);
  const win = m.myWin, bet = m.myBet, pop = $('#resultPop');
  if (win > 0) { renderBalance(true); pop.className = 'result-pop win'; pop.innerHTML = `+${fmt(win)}`; SND.win(win - bet >= bet * 2 || win >= 10000); }
  else if (bet > 0) { renderBalance(); pop.className = 'result-pop lose'; pop.innerHTML = '本局未中奖'; SND.lose(); }
  else { renderBalance(); pop.className = 'result-pop lose'; pop.innerHTML = '本局未下注'; }
  retrigger(pop, 'go');
  if (bet > 0) { S.lastBets = { ...S.mine }; localStorage.setItem('yxx_last', JSON.stringify(S.lastBets)); }
  S.history.unshift(r); S.rounds = (S.rounds || 0) + 1;
  clearTimeout(resetT); resetT = setTimeout(resetRound, 5200);
}
let resetT;
function resetRound() {
  clearTimeout(resetT);
  S.phase = 'bet'; S.released = 0; S.mine = {}; pulling = false; pendingSettle = null;
  peds.forEach((t) => t.classList.remove('win', 'dim')); board.classList.remove('locked');
  $('#win3d').classList.remove('go'); $('#win3d').innerHTML = ''; $('#ring').classList.remove('hot'); $('#resultPop').classList.remove('go');
  randomFaces(); raisePlank();
  D.forEach((d) => { d.state = 'held'; place(d); retrigger(d.el, 'back'); });
  setRound(S.round + 1); renderAll(); SND.start(); startCountdown();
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
      S.history = m.history || []; S.rounds = m.rounds || 0; setRound(m.round);
      if (S.phase !== 'show' && !D.some((d) => d.state === 'roll')) {
        if (!S.inflight) { S.balance = m.me.balance; S.mine = toObj(m.myBets); }
        S.released = m.released || 0;
        S.phase = S.released ? 'drop' : 'bet'; board.classList.toggle('locked', !!S.released);
        D.forEach((d, i) => { if (i < S.released) landInstant(i, m.landed[i]); else { d.state = 'held'; place(d); } });
        drawRope();
        if (S.phase === 'bet' && !cdTimer && !pulling) startCountdown();
      }
      renderAll(); armHint(); break;
    case 'betok':
      S.inflight = Math.max(0, (S.inflight || 0) - 1);
      setRound(m.round);
      if (!S.inflight) { S.balance = m.balance; S.mine = toObj(m.myBets); renderAll(); }
      armHint(); break;
    case 'betfail':
      S.inflight = Math.max(0, (S.inflight || 0) - 1);
      S.balance = m.balance; if (m.myBets) S.mine = toObj(m.myBets);
      renderAll(); toast(m.error); break;
    case 'cancelok':
      S.inflight = 0; S.balance = m.balance; S.mine = {}; S.pending = {};
      renderAll(); renderBalance(true); SND.clear(); toast('已取消下注，退还 ' + fmt(m.refund)); armHint(); break;
    case 'cancelfail': toast(m.error); break;
    case 'drop': onDrop(m); break;
    case 'pullfail': pulling = false; toast(m.error); armHint(); if (S.phase === 'bet') resumeCountdown(); break;
  }
}
let retry = 0;
function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}/ws?token=${encodeURIComponent(token)}`);
  ws.onopen = () => { retry = 0; };
  ws.onmessage = (e) => { try { onMsg(JSON.parse(e.data)); } catch (err) { console.warn(err); } };
  ws.onclose = () => { sending = false; pulling = false; if (!token || !entered) return; setTimeout(connect, Math.min(5000, 500 * 2 ** retry++)); };
}

async function enter() {
  if (entered) return; entered = true;
  $('#login').hidden = true; $('#lobby').hidden = false; syncMusicIcons();
  SND.music('lobby'); SND.tryResume();
  const imgs = await imgsPromise;
  faceURL = STY.map((st) => imgs.map((im) => faceImg(im, st)));
  buildDice(); layout(); renderAll();
  connect();
}
addEventListener('resize', () => { if (entered) layout(); });
function logout() {
  if (token) fetch('/api/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + token } }).catch(() => {});
  token = ''; localStorage.removeItem('yxx_token'); entered = false;
  if (ws) ws.close();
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
