/* v2 音频引擎：登录页寺庙氛围曲 / 大厅科幻电子曲 + 科幻音效（全部预加载，Web Audio 混音）
 * 资源许可见 LICENSES/AUDIO-CREDITS.md */
window.SND = (function () {
  const V2 = ['login', 'lobby', 'chip', 'tap', 'confirm', 'tick', 'riser', 'lock', 'spin', 'hit', 'land', 'reveal', 'win', 'bigwin', 'lose', 'start', 'hover'];
  const KEN = ['dieShuffle1', 'dieShuffle2', 'diceThrow1', 'diceThrow2', 'dieThrow1', 'dieThrow2', 'dieThrow3', 'chipLay1', 'chipLay2', 'chipLay3', 'chipsStack1', 'chipsStack3', 'chipsCollide1', 'chipsCollide2', 'chipsHandle1', 'handleCoins', 'handleCoins2'];
  const URLS = {}; V2.forEach((n) => (URLS[n] = '/audio/v2/' + n + '.mp3')); KEN.forEach((n) => (URLS[n] = '/audio/kenney/' + n + '.mp3'));
  const PRIORITY = ['login', 'tap', 'hover'];
  let muted = localStorage.getItem('yxx_mute') === '1';
  let ctx, master, musicBus, duckG, sfx, track = null, want = null, onState = () => {};
  const bufs = {}, raw = {};
  const rnd = (a, b) => a + Math.random() * (b - a), pick = (a) => a[Math.floor(Math.random() * a.length)];

  const load = (k) => fetch(URLS[k]).then((r) => (r.ok ? r.arrayBuffer() : null)).then((b) => { raw[k] = b; if (ctx) return dec(k); }).catch(() => {});
  const first = Promise.all(PRIORITY.map(load));
  first.then(() => Promise.all(Object.keys(URLS).filter((k) => !PRIORITY.includes(k)).map(load)));
  function dec(k) {
    if (!raw[k] || bufs[k] !== undefined) return Promise.resolve();
    bufs[k] = null;
    return new Promise((res) => { try { const p = ctx.decodeAudioData(raw[k].slice(0), (b) => { bufs[k] = b; res(); if (want && want.name === k) startTrack(); }, () => res()); if (p && p.catch) p.catch(() => res()); } catch (_) { res(); } });
  }
  function init() {
    if (ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    ctx = new AC({ latencyHint: 'interactive' });
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -10; comp.ratio.value = 3; comp.attack.value = 0.004; comp.release.value = 0.2;
    master = ctx.createGain(); master.gain.value = muted ? 0 : 0.95; master.connect(comp); comp.connect(ctx.destination);
    duckG = ctx.createGain(); duckG.connect(master); musicBus = ctx.createGain(); musicBus.connect(duckG);
    sfx = ctx.createGain(); sfx.gain.value = 0.9; sfx.connect(master);
    ctx.onstatechange = () => onState(ctx.state);
    Object.keys(raw).forEach(dec);
  }
  let unlocked = false, duckLevel = 1;

  function makeBgm(name) {
    const a = new Audio(URLS[name]);
    a.preload = 'auto';
    a.loop = true;
    a.playsInline = true;
    a.setAttribute('playsinline', '');
    a.setAttribute('webkit-playsinline', '');
    a.crossOrigin = 'anonymous';
    a.volume = 0;
    try { a.load(); } catch (_) {}
    return a;
  }
  const bgmEl = { login: makeBgm('login'), lobby: makeBgm('lobby') };
  Object.keys(bgmEl).forEach((n) => {
    const a = bgmEl[n];
    const retry = () => { if (!muted && want && want.name === n && unlocked) kickEl(a, volFor(n)); };
    a.addEventListener('canplay', retry);
    a.addEventListener('loadeddata', retry);
  });

  function volFor(name) { return muted ? 0 : (name === 'login' ? 0.6 : 0.34) * duckLevel; }
  function currentEl() { return (want && bgmEl[want.name]) || bgmEl.login; }
  function applyVol() { Object.keys(bgmEl).forEach((n) => { bgmEl[n].volume = (want && want.name === n) ? volFor(n) : 0; }); }
  function kickEl(a, vol) {
    if (!a) return;
    try { a.muted = false; a.volume = vol; } catch (_) {}
    const p = a.play();
    if (p && p.catch) p.catch(() => {});
  }
  function elementPlaying() { const a = currentEl(); return !!(a && !a.paused && !a.ended); }
  function isPlaying() { return elementPlaying() || (!!ctx && ctx.state === 'running' && !!track); }

  // Prime every BGM element during a gesture so later track switches need no second unlock.
  function primeAll() {
    Object.keys(bgmEl).forEach((n) => {
      const a = bgmEl[n];
      if (want && want.name === n && !muted) { kickEl(a, volFor(n)); return; }
      const prev = a.volume;
      a.volume = 0;
      const p = a.play();
      if (p && p.then) p.then(() => { try { a.pause(); a.currentTime = 0; } catch (_) {} a.volume = prev; }).catch(() => {});
      else { try { a.pause(); } catch (_) {} a.volume = prev; }
    });
  }

  function unlock() {
    init();
    if (ctx) {
      const p = ctx.resume();
      if (p && p.then) p.then(() => { unlocked = ctx.state === 'running'; if (unlocked && !elementPlaying() && want) startTrack(); }).catch(() => {});
      if (ctx.state === 'running') unlocked = true;
    }
    if (!want) want = { name: 'login', vol: 0.6 };
    primeAll();
    if (!muted) kickEl(currentEl(), volFor(want.name));
    if (elementPlaying() || (ctx && ctx.state === 'running')) unlocked = true;
    return isPlaying();
  }
  function tryResume() {
    const ok = unlock();
    return Promise.resolve(ok);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { if (ctx) ctx.suspend(); return; }
    if (unlocked && !muted) { if (ctx) ctx.resume(); kickEl(currentEl(), volFor(want ? want.name : 'login')); }
  });

  const GESTURES = ['touchstart', 'touchend', 'pointerdown', 'click', 'keydown'];
  const onGesture = () => { if (!muted && !isPlaying()) unlock(); };
  GESTURES.forEach((ev) => {
    document.addEventListener(ev, onGesture, { capture: true, passive: true });
    window.addEventListener(ev, onGesture, { capture: true, passive: true });
  });
  // Page-load autoplay attempt (may succeed on Android/Chrome with media engagement).
  setTimeout(() => { if (!muted) unlock(); }, 0);

  function startTrack() {
    if (elementPlaying()) return;
    if (!ctx || !want || !bufs[want.name]) return;
    if (track && track.name === want.name) return;
    const now = ctx.currentTime;
    if (track) { const old = track; old.g.gain.setTargetAtTime(0.0001, now, 0.4); setTimeout(() => { try { old.src.stop(); } catch (_) {} }, 2500); }
    const src = ctx.createBufferSource(); src.buffer = bufs[want.name]; src.loop = true;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, now); g.gain.linearRampToValueAtTime(want.vol, now + 1.6);
    src.connect(g); g.connect(musicBus); src.start();
    track = { name: want.name, src, g };
  }
  function play(n, o = {}) {
    if (!ctx || !bufs[n] || ctx.state !== 'running') return;
    const s = ctx.createBufferSource(); s.buffer = bufs[n]; s.playbackRate.value = o.rate || 1;
    const g = ctx.createGain(); g.gain.value = o.v == null ? 1 : o.v; s.connect(g);
    if (o.pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = o.pan; g.connect(p); p.connect(sfx); } else g.connect(sfx);
    s.start(ctx.currentTime + (o.at || 0), o.offset || 0);
  }
  const duck = (l, tc = 0.2) => { duckLevel = l; if (duckG && ctx) duckG.gain.setTargetAtTime(l, ctx.currentTime, tc); applyVol(); };

  return {
    init, tryResume, unlock,
    get muted() { return muted; }, get running() { return isPlaying(); },
    get el() { return currentEl(); }, get ctx() { return ctx; },
    onState(fn) { onState = fn; },
    music(name) {
      const prev = want && want.name;
      want = { name, vol: name === 'login' ? 0.6 : 0.34 };
      init(); dec(name);
      const next = bgmEl[name], old = prev && prev !== name ? bgmEl[prev] : null;
      applyVol();
      if (!muted) kickEl(next, 0);
      if (old && next && old !== next) {
        const from = old.volume, to = volFor(name), t0 = performance.now();
        (function fade() {
          const k = Math.min(1, (performance.now() - t0) / 700);
          try { next.volume = to * k; if (old) old.volume = from * (1 - k); } catch (_) {}
          if (k < 1) requestAnimationFrame(fade);
          else if (old) { try { old.pause(); old.currentTime = 0; } catch (_) {} }
        })();
      } else applyVol();
      // Buffer-source BGM only as fallback if the element is not playing after unlock
      if (unlocked && !elementPlaying()) startTrack();
    },
    toggle() {
      muted = !muted; localStorage.setItem('yxx_mute', muted ? '1' : '0');
      if (master && ctx) master.gain.setTargetAtTime(muted ? 0 : 0.95, ctx.currentTime, 0.06);
      applyVol();
      if (!muted) unlock();
      else { try { currentEl().pause(); } catch (_) {} }
      return muted;
    },
    phase(p) { if (ctx) duck({ bet: 1, lock: 0.35, roll: 0.22, show: 0.32 }[p] || 1, p === 'bet' ? 1 : 0.12); },
    tap() { play('tap', { v: 0.7 }); }, hover() { play('hover', { v: 0.35 }); },
    chip() { play('chip', { v: 0.7, rate: rnd(0.95, 1.08) }); play(pick(['chipLay1', 'chipLay2', 'chipLay3']), { v: 0.6, rate: rnd(1, 1.15) }); this.coin(0.6); },
    // 金币叮当：每次下注成功（玩家 / 机器人）都响一下，音高每次略有不同
    coin(v, pitch) {
      if (v == null) v = 0.6;
      init(); if (!ctx) return;
      if (ctx.state !== 'running') { try { ctx.resume(); } catch (_) {} }
      if (muted || ctx.state !== 'running') return;
      const now = ctx.currentTime, k = pitch || rnd(0.9, 1.13);
      const ring = (f, vol, dec, at, typ) => {
        const o = ctx.createOscillator(); o.type = typ || 'sine'; o.frequency.value = f;
        const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, now + at); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), now + at + 0.003);
        g.gain.exponentialRampToValueAtTime(0.0001, now + at + dec);
        o.connect(g); g.connect(sfx); o.start(now + at); o.stop(now + at + dec + 0.03);
      };
      ring(2350 * k, 0.2 * v, 0.17, 0); ring(3180 * k, 0.15 * v, 0.12, 0.003); ring(5260 * k, 0.07 * v, 0.07, 0.002);
      ring(2800 * k * 1.06, 0.13 * v, 0.13, 0.055); ring(4100 * k, 0.07 * v, 0.08, 0.058);
    },
    // 开出两连 / 豹子后的特效音：两连 = 清脆一声叮；三连 = 低音鼓点 + 上行音阶 + 镲声 + 和弦 + 金币雨（更有气势）
    feature(kind) {
      init(); if (!ctx) return;
      if (ctx.state !== 'running') { try { ctx.resume(); } catch (_) {} }
      if (muted || ctx.state !== 'running') return;
      const t0 = ctx.currentTime + 0.35;
      const bell = (f, at, vol, dec) => {
        [[1, 1], [2.01, 0.42], [2.76, 0.22], [5.4, 0.1]].forEach(([m, a], j) => {
          const o = ctx.createOscillator(); o.type = j ? 'sine' : 'triangle'; o.frequency.value = f * m;
          const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0 + at); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol * a), t0 + at + 0.006);
          g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + dec / (1 + j * 0.6));
          o.connect(g); g.connect(sfx); o.start(t0 + at); o.stop(t0 + at + dec + 0.05);
        });
      };
      const noise = (at, dur, hp, vol) => {
        const sr = ctx.sampleRate, buf = ctx.createBuffer(1, Math.floor(sr * dur), sr), d = buf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2.2);
        const src = ctx.createBufferSource(); src.buffer = buf;
        const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp;
        const g = ctx.createGain(); g.gain.value = vol; src.connect(f); f.connect(g); g.connect(sfx); src.start(t0 + at);
      };
      if (kind === 'pair') {
        bell(1046.5, 0, 0.34, 1.1); bell(1318.5, 0.16, 0.26, 1.0);
        setTimeout(() => { this.coin(0.5, 1.0); this.coin(0.4, 1.12); }, 520);
        return;
      }
      // 三连：低音鼓点 + 上行音阶 + 镲声 + 和弦 + 金币雨
      const boom = ctx.createOscillator(); boom.type = 'sine'; boom.frequency.setValueAtTime(120, t0); boom.frequency.exponentialRampToValueAtTime(42, t0 + 0.5);
      const bg = ctx.createGain(); bg.gain.setValueAtTime(0.9, t0); bg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.7);
      boom.connect(bg); bg.connect(sfx); boom.start(t0); boom.stop(t0 + 0.75);
      noise(0, 1.3, 5200, 0.22);
      [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, j) => bell(f, 0.1 + j * 0.085, 0.3, 0.9));
      [523.25, 783.99, 1046.5, 1568].forEach((f) => bell(f, 0.62, 0.32, 1.9));
      const sw = ctx.createOscillator(); sw.type = 'sawtooth'; sw.frequency.setValueAtTime(220, t0); sw.frequency.exponentialRampToValueAtTime(880, t0 + 0.6);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(500, t0); lp.frequency.exponentialRampToValueAtTime(5200, t0 + 0.6);
      const sg = ctx.createGain(); sg.gain.setValueAtTime(0.0001, t0); sg.gain.exponentialRampToValueAtTime(0.14, t0 + 0.5); sg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.95);
      sw.connect(lp); lp.connect(sg); sg.connect(sfx); sw.start(t0); sw.stop(t0 + 1);
      for (let i = 0; i < 12; i++) setTimeout(() => this.coin(0.42, rnd(0.95, 1.25)), 750 + i * 85 + rnd(0, 40));
    },
    confirm() { play('confirm', { v: 0.8 }); play(pick(['chipsStack1', 'chipsStack3']), { v: 0.75 }); },
    clear() { play('chipsHandle1', { v: 0.6, rate: 1.1 }); play('tap', { v: 0.5, rate: 0.8 }); },
    repeat() { play(pick(['chipsCollide1', 'chipsCollide2']), { v: 0.7 }); play('tap', { v: 0.5, rate: 1.2 }); },
    start() { play('start', { v: 0.7 }); },
    countdown(left) {
      if (!ctx) return; const el = Math.max(0, 3 - left); duck(0.55, 0.3);
      play('riser', { v: 0.75, offset: el });
      [0, 0.5, 1, 1.5, 2, 2.25, 2.5, 2.65, 2.8, 2.9].forEach((t) => { if (t >= el - 0.02) play('tick', { v: 0.5 + t / 6, rate: 0.9 + t / 3 * 0.8, at: Math.max(0, t - el) }); });
    },
    lock() { play('lock', { v: 1 }); play(pick(['dieShuffle1', 'dieShuffle2']), { v: 0.55, at: 0.15, rate: 1.1 }); },
    roll() {
      play('spin', { v: 0.55 }); play('diceThrow1', { v: 0.5, at: 0.02 });
      // 摇骰“哗啦哗啦”：约 4 秒的密集骰子碰撞声
      for (let k = 0; k < 11; k++) play(pick(['dieShuffle1', 'dieShuffle2', 'diceThrow1', 'diceThrow2', 'dieThrow1']), { v: rnd(0.3, 0.6), at: 0.25 + k * 0.33 + rnd(0, 0.12), rate: rnd(0.9, 1.25), pan: rnd(-0.7, 0.7) });
    },
    hit(strength, pan) { play('hit', { v: Math.min(1, 0.25 + strength * 0.75), pan, rate: rnd(0.9, 1.15) }); play(pick(['dieThrow1', 'dieThrow2', 'dieThrow3']), { v: Math.min(0.8, 0.2 + strength * 0.6), pan, rate: rnd(0.95, 1.1) }); },
    cycle(i, k) { const n = performance.now(); if (n - (this._ct || 0) < 70) return; this._ct = n; play('tick', { v: 0.28, rate: 1.25 + i * 0.22 + (k % 3) * 0.05, pan: (i - 1) * 0.5 }); },
    stop(i, pan) {
      play('hit', { v: 1, pan, rate: 0.78 + i * 0.07 });
      play(pick(['dieThrow1', 'dieThrow2', 'dieThrow3']), { v: 1, pan, rate: 0.9 + i * 0.05 });
      play('diceThrow2', { v: 0.55, at: 0.03, pan, rate: 1.1 });
    },
    land() { play('land', { v: 1 }); play('dieThrow1', { v: 0.9, rate: 0.8 }); play('diceThrow1', { v: 0.7, at: 0.04, rate: 0.9 }); },
    reveal() { duck(0.3, 0.1); play('reveal', { v: 0.9 }); setTimeout(() => duck(1, 1.2), 4500); },
    win(big) {
      if (big) { play('bigwin', { v: 1, at: 0.5 }); for (let i = 0; i < 30; i++) play(pick(['handleCoins', 'handleCoins2', 'chipsCollide1', 'chipsCollide2']), { v: rnd(0.3, 0.65), at: 1 + Math.pow(Math.random(), 0.8) * 3.4, rate: rnd(0.95, 1.45), pan: rnd(-0.8, 0.8) }); }
      else { play('win', { v: 1, at: 0.45 }); for (let i = 0; i < 6; i++) play(pick(['handleCoins2', 'chipsCollide1']), { v: rnd(0.35, 0.6), at: 0.8 + i * 0.12, rate: rnd(1, 1.4) }); }
    },
    lose() { play('lose', { v: 0.8, at: 0.55 }); },
    // —— 拉绳放骰 ——
    grab() { play('tap', { v: 0.45, rate: 0.7 }); },
    notch(lv) { play('tick', { v: lv === 2 ? 0.8 : 0.5, rate: lv === 2 ? 0.75 : 1.1 }); if (lv === 2) play('chipsHandle1', { v: 0.4, rate: 0.7 }); },
    beep(n) { play('tick', { v: 1, rate: n <= 1 ? 0.72 : 0.95 }); play('hit', { v: 0.22, rate: 1.9 }); },   // 最后 5 秒倒数
    ropeBack() { play('chipsCollide1', { v: 0.3, rate: 0.6 }); },
    ropePull() {   // 拉绳吱呀 + 木板翻落闷响（自动/手动共用）
      init(); if (!ctx) return;
      if (ctx.state !== 'running') { try { ctx.resume(); } catch (_) {} }
      if (muted || ctx.state !== 'running') return;
      const now = ctx.currentTime, sr = ctx.sampleRate, dur = 0.42;
      const buf = ctx.createBuffer(1, Math.floor(sr * dur), sr), d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) {
        const t = i / sr, env = Math.pow(Math.sin(Math.PI * t / dur), 0.7);
        d[i] = (Math.random() * 2 - 1) * env * 0.9;
      }
      const src = ctx.createBufferSource(); src.buffer = buf;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.4;
      bp.frequency.setValueAtTime(820, now); bp.frequency.exponentialRampToValueAtTime(160, now + dur);
      const g = ctx.createGain(); g.gain.value = 0.85;
      src.connect(bp); bp.connect(g); g.connect(sfx); src.start(now);
      // 低沉纤维摩擦
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(140, now); o.frequency.exponentialRampToValueAtTime(55, now + 0.35);
      const og = ctx.createGain(); og.gain.setValueAtTime(0.18, now); og.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
      o.connect(og); og.connect(sfx); o.start(now); o.stop(now + 0.4);
    },
    plankThunk() {
      init(); if (!ctx) return;
      if (ctx.state !== 'running') { try { ctx.resume(); } catch (_) {} }
      if (muted || ctx.state !== 'running') return;
      const now = ctx.currentTime;
      const hit = (at, f, v, typ, dec) => {
        const o = ctx.createOscillator(); o.type = typ; o.frequency.setValueAtTime(f, now + at);
        o.frequency.exponentialRampToValueAtTime(Math.max(30, f * 0.45), now + at + dec);
        const g = ctx.createGain(); g.gain.setValueAtTime(v, now + at); g.gain.exponentialRampToValueAtTime(0.001, now + at + dec);
        o.connect(g); g.connect(sfx); o.start(now + at); o.stop(now + at + dec + 0.02);
      };
      hit(0, 110, 0.95, 'triangle', 0.22);
      hit(0.02, 62, 0.8, 'sine', 0.28);
      hit(0.05, 190, 0.3, 'triangle', 0.12);
    },
    release() { duck(0.45, 0.15); this.plankThunk(); play('lock', { v: 0.55, rate: 1.05, at: 0.04 }); play('hit', { v: 0.28, rate: 1.4, at: 0.02 }); },
    rollDie(pan) { play(pick(['dieShuffle1', 'dieShuffle2']), { v: 0.6, pan, rate: rnd(1, 1.2) }); play(pick(['diceThrow1', 'diceThrow2']), { v: 0.45, pan, at: 0.35, rate: rnd(0.95, 1.15) }); },
    bounce(st, pan) {
      play('hit', { v: Math.min(1, 0.3 + st * 0.7), pan, rate: rnd(0.85, 1.1) });
      play(pick(['dieThrow1', 'dieThrow2', 'dieThrow3']), { v: Math.min(1, 0.25 + st * 0.75), pan, rate: rnd(0.9, 1.1) });
      if (st >= 1) play('land', { v: 0.55, pan });
    },
  };
})();
