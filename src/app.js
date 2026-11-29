/* ===== Gambit Isles — renderer, input and screens ===== */
{
'use strict';
const { COLS, ROWS, N, WATER, LAND, UNIT, UNIT_ORDER, BUILD, XY } = Core;
const { PAL, INK } = Art;
const $ = s => document.querySelector(s);
const now = () => performance.now();
const wait = ms => new Promise(r => setTimeout(r, ms));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const easeOut = t => 1 - Math.pow(1 - t, 3);
const easeBack = t => { const c = 1.7; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
const hash = (a, b) => { let h = (a * 374761393 + b * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- storage (one viewer's conveniences only) ---------- */
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { const j = JSON.stringify(v); try { localStorage.setItem(k, j); } catch (e) { /* storage unavailable */ } Platform.persist(k, j); },
  del(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } Platform.persist(k, null); },
};
const SAVE = 'gambit-isles-save-1', PREFS = 'gambit-isles-prefs-1';
const prefs = Object.assign({ players: 4, difficulty: 'normal', sound: true, fast: false }, store.get(PREFS, {}));
const savePrefs = () => store.set(PREFS, prefs);

/* ---------- sound: tiny synth, no files ---------- */
const Sfx = (() => {
  let ac = null;
  const get = () => {
    if (!prefs.sound || G.mode !== 'play') return null;
    try {
      if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state === 'suspended') ac.resume().catch(() => {});
    } catch (e) { ac = null; }
    return ac;
  };
  function tone(f, dur, o = {}) {
    const a = get(); if (!a) return;
    const t = a.currentTime + (o.at || 0), osc = a.createOscillator(), gn = a.createGain();
    osc.type = o.type || 'sine'; osc.frequency.setValueAtTime(f, t);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + dur);
    gn.gain.setValueAtTime(0.0001, t); gn.gain.exponentialRampToValueAtTime(o.vol || 0.1, t + 0.012);
    gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gn).connect(a.destination); osc.start(t); osc.stop(t + dur + 0.05);
  }
  function noise(dur, o = {}) {
    const a = get(); if (!a) return;
    const t = a.currentTime + (o.at || 0), len = Math.max(1, Math.floor(a.sampleRate * dur));
    const buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
    const s = a.createBufferSource(), f = a.createBiquadFilter(), gn = a.createGain();
    f.type = 'bandpass'; f.frequency.value = o.freq || 900; f.Q.value = 0.7; gn.gain.value = o.vol || 0.15;
    s.buffer = buf; s.connect(f).connect(gn).connect(a.destination); s.start(t);
  }
  return {
    unlock: () => { get(); },
    pause: hidden => { if (!ac) return; try { hidden ? ac.suspend() : ac.resume(); } catch (e) { /* ignore */ } },
    click: () => tone(880, 0.05, { type: 'triangle', vol: 0.04 }),
    move: () => tone(540, 0.09, { type: 'triangle', vol: 0.09, to: 380 }),
    hop: () => { tone(420, 0.09, { type: 'triangle', vol: 0.08, to: 660 }); tone(660, 0.09, { type: 'triangle', vol: 0.07, at: 0.13, to: 420 }); },
    paint: k => tone(560 * Math.pow(2, Math.min(k, 14) / 12), 0.07, { vol: 0.04 }),
    capture: () => { noise(0.18, { vol: 0.22, freq: 800 }); tone(170, 0.2, { type: 'square', vol: 0.05, to: 55 }); },
    castle: () => [523, 659, 784, 1047].forEach((f, k) => tone(f, 0.17, { type: 'triangle', vol: 0.08, at: k * 0.09 })),
    lost: () => [392, 311, 233].forEach((f, k) => tone(f, 0.22, { type: 'triangle', vol: 0.08, at: k * 0.13 })),
    coin: k => { tone(1319, 0.07, { vol: 0.04, at: k * 0.07 }); tone(1760, 0.11, { vol: 0.04, at: k * 0.07 + 0.05 }); },
    pop: () => tone(420, 0.1, { vol: 0.08, to: 900 }),
    shoot: () => noise(0.38, { vol: 0.13, freq: 420 }),
    win: () => [523, 659, 784, 1047, 1319].forEach((f, k) => tone(f, 0.24, { type: 'triangle', vol: 0.09, at: k * 0.12 })),
    lose: () => [440, 392, 349, 262].forEach((f, k) => tone(f, 0.32, { type: 'sawtooth', vol: 0.04, at: k * 0.18 })),
  };
})();

/* ---------- game controller state ---------- */
const G = {
  state: null, mode: 'title', busy: true, sel: null, token: 0, humanResolve: null,
  undo: [], threats: [], skipArm: 0, place: null,
};
const A = { paint: {}, move: null, shot: null, ghosts: [], spawn: {}, pop: {}, shake: null, parts: [], texts: [], rings: [] };
const speed = () => (prefs.fast ? 2.1 : 1) * (G.mode === 'title' ? 2.2 : 1);
const ck = o => (o < 0 || !G.state || !G.state.players[o]) ? 'neutral' : G.state.players[o].color;
const nameOf = o => G.state.players[o].name;

/* ---------- renderer ---------- */
const cv = $('#board'), g = cv.getContext('2d'), stageEl = $('#stage');
const R = { W: 1, H: 1, dpr: 1, t: 30, ox: 0, oy: 0, spr: new Map(), last: 0 };
function layout() {
  const r = stageEl.getBoundingClientRect();
  R.W = Math.max(1, r.width); R.H = Math.max(1, r.height);
  R.dpr = Math.min(2.5, window.devicePixelRatio || 1);
  cv.width = Math.round(R.W * R.dpr); cv.height = Math.round(R.H * R.dpr);
  R.t = Math.max(14, Math.floor(Math.min((R.W - 8) / (COLS + 0.3), (R.H - 8) / (ROWS + 0.3))));
  R.ox = Math.round((R.W - COLS * R.t) / 2); R.oy = Math.round((R.H - ROWS * R.t) / 2);
  R.spr.clear();
}
const sprite = (key, make) => {
  let s = R.spr.get(key);
  if (!s) { s = make(Math.ceil(R.t * R.dpr * 1.3)); R.spr.set(key, s); }
  return s;
};
const pieceSpr = (type, c) => sprite('p' + type + c, px => Art.sprite(Art.PIECES[type], PAL[c], px));
const castleSpr = c => sprite('c' + c, px => Art.sprite(null, PAL[c], px, { layers: [Art.CASTLE].concat(c !== 'neutral' ? [Art.FLAG] : []) }));
const houseSpr = c => sprite('h' + c, px => Art.sprite(Art.HOUSE, PAL[c], px));
const dockSpr = d => sprite('d' + d, px => Art.sprite(Art.DOCK, PAL.neutral, px, { rot: [0, Math.PI / 2, Math.PI, -Math.PI / 2][d] }));
const boatSpr = () => sprite('boat', px => Art.sprite(Art.BOAT, PAL.neutral, px));
const rockSpr = () => sprite('rock', px => Art.sprite(Art.ROCK, PAL.neutral, px));
const cx = i => R.ox + (i % COLS + 0.5) * R.t;
const cy = i => R.oy + (((i / COLS) | 0) + 0.5) * R.t;

function rrect(x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
function landCol(o, par) { const p = PAL[ck(o)]; return par ? p.light : p.dark; }
function dispOwner(i, t) {
  const a = A.paint[i];
  if (a && t < a.t0 + a.dur * 0.45) return a.prev;
  return Core.ownerOf(G.state, i);
}
// a harbour on land square i: its pier sits on the neighbouring water square
function pierOf(i) {
  const T = G.state.tiles, [x, y] = XY(i);
  if (x < COLS - 1 && T[i + 1].t === WATER) return [i + 1, 0];
  if (y < ROWS - 1 && T[i + COLS].t === WATER) return [i + COLS, 1];
  if (x > 0 && T[i - 1].t === WATER) return [i - 1, 2];
  if (y > 0 && T[i - COLS].t === WATER) return [i - COLS, 3];
  return null;
}

function drawBoard(t) {
  const st = G.state, T = R.t, bw = COLS * T, bh = ROWS * T;
  g.fillStyle = 'rgba(0,0,0,.35)'; rrect(R.ox - 1, R.oy + 6, bw + 2, bh, T * 0.45); g.fill();
  g.save(); rrect(R.ox, R.oy, bw, bh, T * 0.42); g.clip();
  for (let i = 0; i < N; i++) {
    const x = i % COLS, y = (i / COLS) | 0, px = R.ox + x * T, py = R.oy + y * T, tile = st.tiles[i], par = (x + y) & 1;
    if (tile.t !== LAND) { g.fillStyle = Art.WATER[par]; g.fillRect(px, py, T + 0.6, T + 0.6); continue; }
    const a = A.paint[i];
    if (a && t < a.t0 + a.dur) {
      g.fillStyle = landCol(a.prev, par); g.fillRect(px, py, T + 0.6, T + 0.6);
      if (t > a.t0) {
        const k = easeBack(clamp((t - a.t0) / a.dur, 0, 1)), s = T * Math.min(1.1, k);
        g.fillStyle = landCol(Core.ownerOf(st, i), par); rrect(px + (T - s) / 2, py + (T - s) / 2, s, s, T * 0.22 * (1 - Math.min(1, k)) + 0.01); g.fill();
        if (!a.fx) { a.fx = 1; confetti(i, Core.ownerOf(st, i)); }
      }
    } else { g.fillStyle = landCol(Core.ownerOf(st, i), par); g.fillRect(px, py, T + 0.6, T + 0.6); }
  }
  // little wave dashes on open water
  g.strokeStyle = 'rgba(255,255,255,.34)'; g.lineWidth = Math.max(1, T * 0.05); g.lineCap = 'round'; g.beginPath();
  for (let i = 0; i < N; i++) {
    if (st.tiles[i].t !== WATER) continue;
    const x = i % COLS, y = (i / COLS) | 0, h1 = hash(i, 1), h2 = hash(i, 2);
    const wx = R.ox + (x + 0.27 + h1 * 0.46) * T + Math.sin(t / 950 + h1 * 6.28) * T * 0.06, wy = R.oy + (y + 0.3 + h2 * 0.42) * T;
    g.moveTo(wx - T * 0.11, wy); g.lineTo(wx + T * 0.11, wy);
  }
  g.stroke();
  drawBorders(t);
  g.restore();
  g.strokeStyle = INK; g.lineWidth = Math.max(2, T * 0.09); rrect(R.ox, R.oy, bw, bh, T * 0.42); g.stroke();
}

function drawBorders(t) {
  const st = G.state, T = R.t, amp = T * 0.05, keys = new Array(N);
  // borders between provinces; provinces of the same player merge into one shape
  for (let i = 0; i < N; i++) { const o = st.tiles[i].t !== LAND ? -9 : dispOwner(i, t); keys[i] = o === -9 ? -9 : o >= 0 ? 1000 + o : st.tiles[i].prov; }
  g.beginPath();
  const edge = (x0, y0, x1, y1, id) => {
    const X0 = R.ox + x0 * T, Y0 = R.oy + y0 * T, X1 = R.ox + x1 * T, Y1 = R.oy + y1 * T, vert = x0 === x1;
    g.moveTo(X0, Y0);
    for (let k = 1; k < 4; k++) {
      const f = k / 4, j = (hash(id, k) - 0.5) * 2 * amp;
      g.lineTo(X0 + (X1 - X0) * f + (vert ? j : 0), Y0 + (Y1 - Y0) * f + (vert ? 0 : j));
    }
    g.lineTo(X1, Y1);
  };
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const i = y * COLS + x;
    if (x < COLS - 1 && keys[i] !== keys[i + 1]) edge(x + 1, y, x + 1, y + 1, i * 2);
    if (y < ROWS - 1 && keys[i] !== keys[i + COLS]) edge(x, y + 1, x + 1, y + 1, i * 2 + 1);
  }
  g.strokeStyle = INK; g.lineWidth = Math.max(1.6, T * 0.085); g.lineJoin = 'round'; g.lineCap = 'round'; g.stroke();
}

function popScale(t, t0) { const k = clamp((t - t0) / 380, 0, 1); return k >= 1 ? 1 : Math.max(0.01, easeBack(k)); }
function drawScaled(img, px, py, w, h, s) { const dw = w * s, dh = h * s; g.drawImage(img, px + (w - dw) / 2, py + (h - dh) * 0.85, dw, dh); }

function drawFeatures(t) {
  const st = G.state, T = R.t;
  for (let i = 0; i < N; i++) {
    const tile = st.tiles[i]; if (!tile.farm && !tile.harbor) continue;
    const px = R.ox + (i % COLS) * T, py = R.oy + ((i / COLS) | 0) * T;
    if (tile.harbor) {
      const pr = pierOf(i);
      if (pr) { const [w, d] = pr; drawScaled(dockSpr(d), R.ox + (w % COLS) * T, R.oy + ((w / COLS) | 0) * T, T, T, A.pop['h' + i] ? popScale(t, A.pop['h' + i]) : 1); }
    }
    if (tile.farm) drawScaled(houseSpr(ck(dispOwner(i, t))), px + T * 0.02, py + T * 0.02, T * 0.96, T * 0.96, A.pop[i] ? popScale(t, A.pop[i]) : 1);
  }
}

function drawMarks(t) {
  const st = G.state, T = R.t;
  const lm = st.lastMove;
  if (lm && !A.move) for (const i of [lm.from, lm.to]) { g.fillStyle = 'rgba(255,255,255,.17)'; g.fillRect(R.ox + (i % COLS) * T, R.oy + ((i / COLS) | 0) * T, T, T); }
  if (G.sel && G.sel.i != null) {
    const i = G.sel.i, px = R.ox + (i % COLS) * T, py = R.oy + ((i / COLS) | 0) * T;
    g.fillStyle = G.sel.enemy ? 'rgba(255,90,70,.28)' : 'rgba(255,255,255,.32)'; g.fillRect(px, py, T, T);
    g.strokeStyle = '#fff'; g.lineWidth = Math.max(2, T * 0.07); rrect(px + 2, py + 2, T - 4, T - 4, T * 0.18); g.stroke();
  }
  // castles of yours under attack
  for (const i of G.threats) {
    const k = (Math.sin(t / 160) + 1) / 2;
    g.strokeStyle = `rgba(255,59,48,${0.55 + k * 0.45})`; g.lineWidth = Math.max(2.5, T * 0.09);
    rrect(R.ox + (i % COLS) * T + 2, R.oy + ((i / COLS) | 0) * T + 2, T - 4, T - 4, T * 0.2); g.stroke();
  }
}

function piecePos(p, t) {
  if (A.move && A.move.pid === p.id) {
    const m = A.move, u = clamp((t - m.t0) / m.dur, 0, 1), e = m.hop ? u : easeOut(u);
    const seg = e * (m.pts.length - 1), k = Math.min(m.pts.length - 2, Math.floor(seg)), f = seg - k;
    const a = m.pts[k], b = m.pts[k + 1];
    let x = cx(a) + (cx(b) - cx(a)) * f, y = cy(a) + (cy(b) - cy(a)) * f;
    const lift = m.hop ? Math.sin(u * Math.PI) * R.t * 0.75 : 0;
    const at = f < 0.5 ? a : b;
    return { x, y, lift, water: G.state.tiles[at].t === WATER, moving: true };
  }
  const i = p.y * COLS + p.x;
  return { x: cx(i), y: cy(i), lift: 0, water: G.state.tiles[i].t === WATER };
}

function drawPiece(type, c, x, y, o = {}) {
  const T = R.t, s = T * 0.92 * (o.scale || 1), lift = o.lift || 0;
  g.globalAlpha = o.alpha == null ? 1 : o.alpha;
  g.fillStyle = 'rgba(0,0,0,.24)';
  g.beginPath(); g.ellipse(x, y + T * 0.37, s * 0.3 * (1 + lift / T * 0.5), s * 0.075, 0, 0, Math.PI * 2); g.fill();
  if (o.water) {
    const bs = s * 0.76;
    g.drawImage(pieceSpr(type, c), x - bs / 2, y - bs / 2 - T * 0.16 - lift, bs, bs);
    g.drawImage(boatSpr(), x - s / 2 - T * 0.02, y - s / 2 + T * 0.04 - lift * 0.3, s * 1.04, s);
  } else {
    g.drawImage(pieceSpr(type, c), x - s / 2, y - s / 2 - T * 0.04 - lift, s, s);
  }
  g.globalAlpha = 1;
}

function drawPieces(t) {
  const st = G.state, T = R.t, items = [];
  const occ = new Map();
  for (const p of st.pieces) {
    if (A.move && A.move.pid === p.id) continue;
    occ.set(p.y * COLS + p.x, p);
  }
  st.tiles.forEach((tile, i) => { if (tile.tower) items.push({ k: 'castle', i, y: cy(i) - 0.01 }); });
  for (const p of st.pieces) { const pos = piecePos(p, t); items.push({ k: 'piece', p, pos, y: pos.y + (pos.moving ? 0.02 : 0) }); }
  A.ghosts = A.ghosts.filter(gh => t < gh.until + 260);
  for (const gh of A.ghosts) { const i = gh.piece.y * COLS + gh.piece.x; items.push({ k: 'ghost', gh, y: cy(i) }); }
  items.sort((a, b) => a.y - b.y);
  for (const it of items) {
    if (it.k === 'castle') {
      const i = it.i, tile = st.tiles[i], o = dispOwner(i, t), busy = occ.has(i);
      const s = busy ? 0.78 : 1, px = R.ox + (i % COLS) * T - (busy ? T * 0.2 : 0), py = R.oy + ((i / COLS) | 0) * T - (busy ? T * 0.07 : 0);
      const pop = A.pop['c' + i] ? popScale(t, A.pop['c' + i]) : 1;
      drawScaled(castleSpr(ck(o)), px, py - T * 0.02, T, T, s * pop);
    } else if (it.k === 'piece') {
      const p = it.p, pos = it.pos, i = p.y * COLS + p.x;
      let x = pos.x, lift = pos.lift, scale = 1;
      let y = pos.y;
      if (!pos.moving && st.tiles[i].tower) { x += T * 0.15; y += T * 0.04; scale = 0.84; }
      else if (!pos.moving && st.tiles[i].farm) { x += T * 0.1; scale = 0.9; }
      if (G.sel && G.sel.piece === p.id && !G.sel.enemy) lift += T * 0.07 + Math.sin(t / 170) * T * 0.025;
      if (A.spawn[p.id]) scale *= popScale(t, A.spawn[p.id]);
      drawPiece(p.type, ck(p.owner), x, y, { lift, scale, water: pos.water });
    } else {
      const gh = it.gh, i = gh.piece.y * COLS + gh.piece.x;
      const k = clamp((t - gh.until) / 260, 0, 1);
      drawPiece(gh.piece.type, ck(gh.piece.owner), cx(i), cy(i), { scale: 1 + k * 0.35, alpha: 1 - k, water: st.tiles[i].t === WATER });
    }
  }
  if (A.shot) {
    const s = A.shot, u = clamp((t - s.t0) / s.dur, 0, 1);
    const x = cx(s.from) + (cx(s.to) - cx(s.from)) * u, y = cy(s.from) + (cy(s.to) - cy(s.from)) * u - Math.sin(u * Math.PI) * T * 1.6;
    const r = T * 0.36;
    g.drawImage(rockSpr(), x - r / 2, y - r / 2 - T * 0.2, r, r);
  }
}

// "Capture" bubbles over pieces standing on a tower they don't own yet
function drawBubbles(t) {
  const st = G.state, T = R.t;
  if (A.move) return;
  for (const p of st.pieces) {
    if (!Core.captureFor(st, p)) continue;
    const i = p.y * COLS + p.x, x = cx(i) + T * 0.05, y = cy(i) - T * 0.78 + Math.sin(t / 260 + i) * T * 0.04;
    const sz = Math.max(10, Math.round(T * 0.34));
    g.font = `${sz}px "Lilita One", ui-rounded, system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    const w = g.measureText('Capture').width + T * 0.3, h = sz * 1.35;
    g.fillStyle = p.owner === 0 ? '#f6efdc' : '#ffd8d2'; g.strokeStyle = INK; g.lineWidth = Math.max(2, T * 0.07);
    rrect(x - w / 2, y - h / 2, w, h, h * 0.35); g.fill(); g.stroke();
    g.fillStyle = INK; g.fillText('Capture', x, y + 1);
  }
}

function drawHints(t) {
  const T = R.t, pulse = (Math.sin(t / 200) + 1) / 2;
  if (G.place) {
    for (const i of G.place.spots) {
      g.fillStyle = `rgba(255,255,255,${0.35 + pulse * 0.25})`; g.strokeStyle = INK; g.lineWidth = Math.max(1.5, T * 0.05);
      g.beginPath(); g.arc(cx(i), cy(i), T * 0.17, 0, Math.PI * 2); g.fill(); g.stroke();
    }
    return;
  }
  if (!G.sel || !G.sel.moves) return;
  for (const mv of G.sel.moves) {
    const i = mv.to, x = cx(i), y = cy(i);
    if (G.sel.enemy) {
      g.fillStyle = 'rgba(255,70,55,.85)'; g.strokeStyle = INK; g.lineWidth = Math.max(1.5, T * 0.05);
      g.beginPath(); g.arc(x, y, T * 0.12, 0, Math.PI * 2); g.fill(); g.stroke();
      continue;
    }
    if (mv.kind === 'shoot') {
      g.strokeStyle = '#ff3b30'; g.lineWidth = Math.max(2, T * 0.08);
      g.beginPath(); g.arc(x, y, T * (0.32 + pulse * 0.05), 0, Math.PI * 2);
      g.moveTo(x - T * 0.46, y); g.lineTo(x - T * 0.2, y); g.moveTo(x + T * 0.2, y); g.lineTo(x + T * 0.46, y);
      g.moveTo(x, y - T * 0.46); g.lineTo(x, y - T * 0.2); g.moveTo(x, y + T * 0.2); g.lineTo(x, y + T * 0.46); g.stroke();
    } else if (mv.cap) {
      const px = R.ox + (i % COLS) * T, py = R.oy + ((i / COLS) | 0) * T, m = T * (0.06 + pulse * 0.03), L = T * 0.28;
      g.fillStyle = 'rgba(255,59,48,.22)'; g.fillRect(px, py, T, T);
      g.strokeStyle = '#ff3b30'; g.lineWidth = Math.max(2.5, T * 0.09); g.lineCap = 'round'; g.beginPath();
      for (const [sx, sy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const ex = px + (sx ? T - m : m), ey = py + (sy ? T - m : m);
        g.moveTo(ex + (sx ? -L : L), ey); g.lineTo(ex, ey); g.lineTo(ex, ey + (sy ? -L : L));
      }
      g.stroke();
    } else {
      const castle = G.state.tiles[i].tower && Core.ownerOf(G.state, i) !== 0;
      g.fillStyle = castle ? '#ffd447' : 'rgba(255,255,255,.92)'; g.strokeStyle = INK; g.lineWidth = Math.max(1.5, T * 0.055);
      g.beginPath(); g.arc(x, y + (castle ? T * 0.28 : 0), T * (castle ? 0.15 : 0.13), 0, Math.PI * 2); g.fill(); g.stroke();
    }
  }
}

/* clouds drifting over the corners, like the reference's sky edge */
const CLOUD = [[-0.95, 0.14, 0.5], [-0.45, -0.18, 0.62], [0.2, -0.3, 0.72], [0.85, -0.04, 0.55], [0.35, 0.22, 0.56], [-0.3, 0.26, 0.5]];
function cloud(x0, y0, s) {
  const p = new Path2D();
  for (const [x, y, r] of CLOUD) { p.moveTo(x0 + (x + r) * s, y0 + y * s); p.arc(x0 + x * s, y0 + y * s, r * s, 0, Math.PI * 2); }
  g.lineWidth = Math.max(2, s * 0.085) * 2; g.strokeStyle = '#13212e'; g.stroke(p);
  g.fillStyle = '#c4def2'; g.fill(p);
  g.save(); g.clip(p); g.fillStyle = '#fff';
  for (const [x, y, r] of CLOUD) { g.beginPath(); g.arc(x0 + (x - 0.07) * s, y0 + (y - 0.12) * s, r * s * 0.9, 0, Math.PI * 2); g.fill(); }
  g.restore();
}
function drawClouds(t) {
  const T = R.t, bw = COLS * T, bh = ROWS * T, d = k => Math.sin(t / 2600 + k) * T * 0.12;
  const top = R.oy, bot = R.H - R.oy - bh;
  if (top > T * 1.1) {
    const s = Math.min(T * 0.85, top * 0.42);
    cloud(R.ox + bw * 0.3 + d(4) * 2, top * 0.48, s);
    cloud(R.ox + bw * 0.86 + d(5) * 2, top * 0.3, s * 0.7);
  }
  if (bot > T * 1.1) {
    const s = Math.min(T * 0.85, bot * 0.42), y0 = R.oy + bh + bot * 0.55;
    cloud(R.ox + bw * 0.16 + d(6) * 2, y0, s * 0.75);
    cloud(R.ox + bw * 0.66 + d(7) * 2, y0 + bot * 0.08, s);
  }
  cloud(R.ox - T * 0.05 + d(0), R.oy + T * 0.2, T * 0.62);
  cloud(R.ox + bw + T * 0.05 + d(1), R.oy + T * 1.1, T * 0.52);
  cloud(R.ox - T * 0.1 + d(2), R.oy + bh - T * 1.4, T * 0.5);
  cloud(R.ox + bw + d(3), R.oy + bh - T * 0.25, T * 0.64);
}

/* particles and floating text */
function confetti(i, owner) {
  if (reduced) return;
  const c = PAL[ck(owner)];
  for (let k = 0; k < 3; k++) A.parts.push({ x: cx(i), y: cy(i), vx: (Math.random() - 0.5) * 2.2, vy: -1.5 - Math.random() * 1.8, life: 520, t0: now(), c: k ? c.light : '#fff', s: R.t * (0.08 + Math.random() * 0.05), sq: 1 });
}
function burst(i, piece) {
  const c = PAL[ck(piece ? piece.owner : -1)];
  for (let k = 0; k < (reduced ? 4 : 16); k++) {
    const a = Math.random() * Math.PI * 2, v = 1.5 + Math.random() * 3.2;
    A.parts.push({ x: cx(i), y: cy(i) - R.t * 0.1, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1.5, life: 650, t0: now(), c: k % 3 ? c.piece : INK, s: R.t * (0.07 + Math.random() * 0.08), sq: k % 2 });
  }
  for (let k = 0; k < 5; k++) A.parts.push({ x: cx(i) + (Math.random() - 0.5) * R.t * 0.5, y: cy(i), vx: (Math.random() - 0.5), vy: -0.6, life: 700, t0: now(), c: 'rgba(255,255,255,.8)', s: R.t * 0.2, smoke: 1 });
}
function floatText(i, text, color, delay = 0, big = false) {
  A.texts.push({ x: cx(i), y: cy(i) - R.t * 0.2, text, color, t0: now() + delay, dur: 1100, big });
}
function ring(i, color) { A.rings.push({ i, color, t0: now(), dur: 650 }); }
function shake(amp) { if (!reduced) A.shake = { t0: now(), dur: 260, amp: amp * R.t * 0.04 }; }
function drawFx(t, dt) {
  const T = R.t, f = dt / 16.7;
  A.rings = A.rings.filter(r => t < r.t0 + r.dur);
  for (const r of A.rings) {
    const k = clamp((t - r.t0) / r.dur, 0, 1);
    g.strokeStyle = r.color; g.globalAlpha = 1 - k; g.lineWidth = T * 0.12 * (1 - k) + 1;
    g.beginPath(); g.arc(cx(r.i), cy(r.i), T * (0.3 + k * 0.9), 0, Math.PI * 2); g.stroke(); g.globalAlpha = 1;
  }
  A.parts = A.parts.filter(p => t < p.t0 + p.life);
  for (const p of A.parts) {
    const k = (t - p.t0) / p.life;
    p.x += p.vx * f; p.y += p.vy * f; p.vy += (p.smoke ? -0.02 : 0.16) * f;
    g.globalAlpha = 1 - k;
    if (p.smoke) { g.fillStyle = p.c; g.beginPath(); g.arc(p.x, p.y, p.s * (1 + k), 0, Math.PI * 2); g.fill(); }
    else { g.fillStyle = p.c; g.strokeStyle = INK; g.lineWidth = 1.2; g.beginPath(); if (p.sq) g.rect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s); else g.arc(p.x, p.y, p.s / 2, 0, Math.PI * 2); g.fill(); g.stroke(); }
  }
  g.globalAlpha = 1;
  A.texts = A.texts.filter(x => t < x.t0 + x.dur);
  for (const x of A.texts) {
    if (t < x.t0) continue;
    const k = (t - x.t0) / x.dur, sz = Math.round(T * (x.big ? 0.62 : 0.46));
    g.font = `${sz}px "Lilita One", ui-rounded, system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : 1;
    const y = x.y - easeOut(Math.min(1, k * 1.5)) * T * 0.7;
    g.lineWidth = Math.max(3, sz * 0.22); g.strokeStyle = INK; g.lineJoin = 'round'; g.strokeText(x.text, x.x, y);
    g.fillStyle = x.color; g.fillText(x.text, x.x, y);
  }
  g.globalAlpha = 1;
}

function frame() {
  requestAnimationFrame(frame);
  if (!G.state || document.hidden) return;
  const t = now(), dt = Math.min(50, t - (R.last || t)); R.last = t;
  g.setTransform(R.dpr, 0, 0, R.dpr, 0, 0);
  g.clearRect(0, 0, R.W, R.H);
  let sx = 0, sy = 0;
  if (A.shake && t < A.shake.t0 + A.shake.dur) {
    const k = 1 - (t - A.shake.t0) / A.shake.dur; sx = (Math.random() - 0.5) * A.shake.amp * k; sy = (Math.random() - 0.5) * A.shake.amp * k;
  }
  g.save(); g.translate(sx, sy);
  drawBoard(t); drawFeatures(t); drawMarks(t); drawClouds(t); drawPieces(t); drawHints(t); drawBubbles(t); drawFx(t, dt);
  g.restore();
}

/* ---------- DOM icons (drawn with the same art) ---------- */
const iconCache = new Map();
function icon(kind, c = 'neutral', px = 96) {
  const key = kind + c + px;
  if (!iconCache.has(key)) {
    let cnv;
    if (kind === 'tower') cnv = Art.sprite(null, PAL[c], px, { layers: [Art.CASTLE].concat(c !== 'neutral' ? [Art.FLAG] : []) });
    else if (kind === 'farm') cnv = Art.sprite(Art.HOUSE, PAL[c], px);
    else if (kind === 'harbor') cnv = Art.sprite(Art.DOCK, PAL.neutral, px, { inset: 0.8, rot: -Math.PI / 2 });
    else cnv = Art.sprite(Art.PIECES[kind], PAL[c], px, { inset: 0.92 });
    iconCache.set(key, cnv.toDataURL());
  }
  return iconCache.get(key);
}
const money = v => (v < 0 ? '−$' : '$') + Math.abs(v);
const signed = v => (v < 0 ? '−' : '+') + Math.abs(v);

/* ---------- HUD, shop and messages ---------- */
const SHOP = UNIT_ORDER.map(u => ({ key: u, name: UNIT[u].name, cost: UNIT[u].cost, note: '−' + UNIT[u].upkeep }))
  .concat([{ key: 'farm', name: 'Farm', cost: BUILD.farm.cost, note: '+' + BUILD.farm.income, build: 1 }, { key: 'harbor', name: 'Harbour', cost: BUILD.harbor.cost, note: 'sail', build: 1 }]);
function myTurn() { const st = G.state; return st && G.mode === 'play' && !st.over && !st.players[st.cur].ai && !G.busy; }
function capturable() {
  const st = G.state; if (!myTurn()) return null;
  if (G.sel && G.sel.piece) { const p = st.pieces.find(q => q.id === G.sel.piece); const c = p && p.owner === 0 && Core.captureFor(st, p); if (c) return c; }
  for (const p of st.pieces) if (p.owner === 0) { const c = Core.captureFor(st, p); if (c) return c; }
  return null;
}
function updateHUD() {
  const st = G.state; if (!st) return;
  if (G.mode === 'play') computeThreats(); else G.threats = [];
  $('#chips').innerHTML = st.players.map(p => {
    const inc = Core.incomeOf(st, p.id).total;
    return `<div class="chip ${p.id === st.cur ? 'cur' : ''} ${p.alive ? '' : 'dead'} ${p.ai ? '' : 'you'}" style="--c:${PAL[p.color].css}" aria-label="${esc(p.name)}: ${money(p.gold)}, ${signed(inc)} per turn">`
      + `<span class="cc">${p.gold > 9999 ? '$' + Math.floor(p.gold / 1000) + 'k' : money(p.gold)}</span><span class="gg">${p.alive ? signed(inc) : 'out'}</span></div>`;
  }).join('');
  const me = st.players[0], inc = Core.incomeOf(st, 0);
  $('#gold').textContent = money(me.gold);
  $('#inc').textContent = signed(inc.total) + '/turn';
  $('#round').textContent = `Round ${Math.min(st.round, st.maxRounds)} of ${st.maxRounds}`;
  const mine = myTurn();
  $('#shop').innerHTML = SHOP.map(s => `<button class="card-item ${G.place && G.place.what === s.key ? 'on' : ''}" data-k="${s.key}" ${!mine || me.gold < s.cost ? 'disabled' : ''} aria-label="${s.name}, ${money(s.cost)}">`
    + `<b>${s.name}</b><span class="ic"><img src="${icon(s.key === 'farm' || s.key === 'harbor' ? s.key : s.key, s.build ? 'yellow' : 'neutral')}" alt=""></span>`
    + `<span class="pr">${money(s.cost)}<i class="${s.note[0] === '+' ? 'up' : ''}">${s.note}</i></span></button>`).join('');
  const cap = capturable();
  $('#capBtn').classList.toggle('hidden', !cap);
  $('#skipBtn').disabled = !mine;
  $('#skipBtn').textContent = G.skipArm > now() ? 'Pass turn?' : 'Pass';
  $('#skipBtn').classList.toggle('warn', G.skipArm > now());
}
function setMsg(title, text) { $('#msgTitle').textContent = title; $('#msgText').textContent = text; }
let toastTimer = 0;
function toast(text, kind = '') {
  const el = $('#toast'); el.textContent = text; el.className = 'show ' + kind;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.className = kind; }, 2400);
}
let bannerTimer = 0;
function banner(text, color, ms = 1300) {
  const el = $('#banner'); el.textContent = text; el.style.setProperty('--c', color);
  el.classList.add('show'); clearTimeout(bannerTimer); bannerTimer = setTimeout(() => el.classList.remove('show'), ms);
}
function defaultMsg() {
  const st = G.state, occ = Core.buildOcc(st);
  const intruder = st.provs.find(p => p.owner === 0 && occ[p.tower] && occ[p.tower].owner !== 0);
  if (intruder) { setMsg('Enemy on your tower!', 'Knock that piece off this turn or it captures the whole province.'); return; }
  if (G.threats.length) { setMsg('Tower in danger', 'A rival piece can reach the tower ringed in red. Guard it or strike first.'); return; }
  if (capturable()) { setMsg('Ready to capture', 'Your piece stands on a tower. Press Capture to take the whole province.'); return; }
  const pct = Math.round(100 * Core.stats(st, 0).land / Core.landTotal(st));
  const tips = [
    'One action per turn: move a piece, capture a tower, buy a piece or build.',
    'Move onto a tower, then press Capture next turn to take its province.',
    'Every square you own pays $1 a turn. Each piece costs upkeep.',
    `You hold ${pct}% of the land. Rule ${Math.round(Core.DOMINATION * 100)}% at the start of your turn to win.`,
  ];
  setMsg('Your turn', tips[st.round % tips.length]);
}

/* ---------- overlays ---------- */
const layer = $('#layer');
function closeSheet() { layer.innerHTML = ''; }
function sheet(html, cls = '', center = false) {
  layer.innerHTML = `<div class="overlay ${center ? 'center' : ''}" data-close="1"><div class="card ${cls}" role="dialog" aria-modal="true">${html}</div></div>`;
  return layer.firstElementChild;
}
layer.addEventListener('click', e => { if (e.target.dataset && e.target.dataset.close) { Sfx.click(); closeSheet(); } });
// Back: Android back button and Escape on desktop
function goBack() {
  if (G.mode === 'title') {
    if (document.getElementById('hBack')) { titleCard(); return; }
    if (Platform.native) Platform.exit();
    return;
  }
  if (layer.innerHTML) { if (!document.getElementById('oAgain')) closeSheet(); return; }
  if (G.place || G.sel) { G.place = null; clearSel(); defaultMsg(); return; }
  openMenu();
}
Platform.onBack(goBack);
Platform.onPause(hidden => Sfx.pause(hidden));
document.addEventListener('keydown', e => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 'escape') { e.preventDefault(); goBack(); return; }
  if (k === 'f11') { e.preventDefault(); Platform.toggleFullscreen(); return; }
  if (G.mode !== 'play' || layer.innerHTML) return;
  if (k === 'c' && capturable()) $('#capBtn').click();
  else if (k === 'u') undo();
  else if (k === 'h') openHelp();
});

function helpHTML() {
  const c = 'yellow';
  return `<h2>How to play</h2><p class="sub">Chess pieces at war over a new island every game. You play yellow.</p><ul class="help">
    <li><img src="${icon('knight', c)}" alt=""><span><b>One action per turn:</b> move a piece, capture a tower, buy a piece or build. Pieces move like chess pieces.</span></li>
    <li><img src="${icon('tower', c)}" alt=""><span><b>Provinces:</b> the island is split into provinces, each with a tower. Move a piece onto a tower, then press <b>Capture</b> on a later turn to take the whole province.</span></li>
    <li><img src="${icon('pawn', c)}" alt=""><span><b>Money:</b> every square you own pays $1 each turn. Pieces cost money to buy and upkeep every turn. If you can't pay, your newest pieces leave.</span></li>
    <li><img src="${icon('farm', c)}" alt=""><span><b>Farms</b> cost $20 and pay +$4 a turn, but they're destroyed if someone captures the province.</span></li>
    <li><img src="${icon('harbor')}" alt=""><span><b>Harbours</b> go on the shore. A piece standing on one can sail across water and land on any coast.</span></li>
    <li><img src="${icon('catapult', c)}" alt=""><span><b>Win:</b> rule ${Math.round(Core.DOMINATION * 100)}% of the land at the start of your turn, or knock everyone out. Lose your last province and you're out.</span></li>
  </ul>`;
}
function openHelp() { sheet(helpHTML() + '<div class="row"><button class="btn primary" data-close="1">Got it</button></div>'); }

function openMenu() {
  const canUndo = G.undo.length > 0 && myTurn();
  const el = sheet(`<h2>Menu</h2><p class="sub">${esc(`Round ${G.state.round}. ${G.state.difficulty[0].toUpperCase() + G.state.difficulty.slice(1)} AI.`)}</p>
    <div class="menu">
      <button class="btn primary" data-close="1">Resume</button>
      <button class="btn" id="mUndo" ${canUndo ? '' : 'disabled'}>Undo turn</button>
      <button class="btn" id="mHelp">How to play</button>
      <button class="btn" id="mSound">Sound: ${prefs.sound ? 'on' : 'off'}</button>
      <button class="btn" id="mFast">Rival speed: ${prefs.fast ? 'fast' : 'normal'}</button>
      <button class="btn" id="mFull">Fullscreen</button>
      <button class="btn warn" id="mQuit">Quit to title</button>
      ${Platform.native ? '<button class="btn warn" id="mExit">Exit game</button>' : ''}
    </div><p class="sub" style="margin:12px 0 0;text-align:center">Gambit Isles v${esc(Platform.version)}${Platform.kind === 'desktop' ? ' · Esc menu · C capture · U undo · F11 fullscreen' : ''}</p>`, '', true);
  el.querySelector('#mFull').onclick = () => { closeSheet(); Platform.toggleFullscreen(); };
  const ex = el.querySelector('#mExit'); if (ex) ex.onclick = () => Platform.exit();
  if (Platform.kind === 'android') el.querySelector('#mFull').remove();
  el.querySelector('#mUndo').onclick = () => { closeSheet(); undo(); };
  el.querySelector('#mHelp').onclick = openHelp;
  el.querySelector('#mSound').onclick = () => { prefs.sound = !prefs.sound; savePrefs(); Sfx.click(); openMenu(); };
  el.querySelector('#mFast').onclick = () => { prefs.fast = !prefs.fast; savePrefs(); Sfx.click(); openMenu(); };
  el.querySelector('#mQuit').onclick = () => { closeSheet(); toTitle(); };
}
$('#menuBtn').onclick = () => { Sfx.click(); if (G.mode === 'play') openMenu(); };
$('#skipBtn').onclick = () => {
  if (!myTurn()) return;
  if (G.skipArm > now()) { G.skipArm = 0; humanAction({ kind: 'pass' }); return; }
  G.skipArm = now() + 2500; Sfx.click(); updateHUD(); setTimeout(updateHUD, 2600);
};
$('#capBtn').onclick = () => { const c = capturable(); if (c) humanAction(c); };
$('#shop').addEventListener('click', e => {
  const b = e.target.closest('.card-item'); if (!b || !myTurn()) return;
  const k = b.dataset.k, item = SHOP.find(s => s.key === k), st = G.state;
  if (G.place && G.place.what === k) { G.place = null; Sfx.click(); defaultMsg(); updateHUD(); return; }
  if (st.players[0].gold < item.cost) { toast(`${item.name} costs ${money(item.cost)}`, 'bad'); return; }
  const spots = Core.placeSpots(st, 0, k);
  if (!spots.length) { toast(k === 'harbor' ? 'You need a free shore square on your land' : 'No free square on your land', 'bad'); return; }
  G.sel = null; G.place = { what: k, spots }; Sfx.click();
  const rule = UNIT[k] ? `${UNIT[k].rule} Upkeep ${money(UNIT[k].upkeep)} a turn.` : BUILD[k].rule;
  setMsg(`Place your ${item.name.toLowerCase()} · ${money(item.cost)}`, 'Tap a glowing square on your land. ' + rule);
  updateHUD();
});

/* ---------- selection & input ---------- */
function clearSel() { G.sel = null; updateHUD(); }
function dedupe(moves) {
  const by = new Map();
  for (const m of moves) { const o = by.get(m.to); if (!o || (o.kind === 'sail' && m.kind !== 'sail')) by.set(m.to, m); }
  return [...by.values()];
}
function selectPiece(p) {
  const st = G.state, i = p.y * COLS + p.x, tile = st.tiles[i];
  const moves = dedupe(Core.movesForPiece(st, p));
  G.sel = { piece: p.id, i, moves };
  const where = tile.t === WATER ? ' At sea: sails in straight lines and can land on any shore.' : tile.harbor ? ' On a harbour: can also set sail.' : '';
  const cap = Core.captureFor(st, p) ? ' Press Capture to take this province.' : '';
  setMsg(`${UNIT[p.type].name} · upkeep ${money(UNIT[p.type].upkeep)}`, (moves.length ? UNIT[p.type].rule : 'No moves from here right now.') + where + cap);
  Sfx.click(); updateHUD();
}
function inspectEnemy(p) {
  const st = G.state, occ = Core.buildOcc(st), set = new Set();
  Core.genAttacks(st, p, occ, i => set.add(i));
  G.sel = { piece: p.id, i: p.y * COLS + p.x, enemy: true, moves: [...set].map(to => ({ to })) };
  setMsg(`${nameOf(p.owner)}'s ${UNIT[p.type].name.toLowerCase()}`, 'Red dots show where it can strike next turn. ' + UNIT[p.type].rule);
  Sfx.click(); updateHUD();
}
function describeTile(i) {
  const st = G.state, t = st.tiles[i];
  if (t.t === WATER) return ['Open water', 'Build a harbour on your shore to sail. Knights can jump over water.'];
  const pv = st.provs[t.prov], o = pv.owner, who = o < 0 ? null : nameOf(o);
  const head = o === 0 ? 'Your province' : o < 0 ? 'Free province' : `${who}'s province`;
  const bits = [`${pv.size} squares, worth ${money(pv.size)} a turn.`];
  if (t.tower) bits.push(o === 0 ? 'Keep enemies off this tower.' : 'Stand a piece on this tower, then press Capture.');
  else if (t.farm) bits.push('Farm: +$4 a turn, lost if the province falls.');
  else if (t.harbor) bits.push('Harbour: pieces here can sail.');
  else if (o === 0) bits.push('Buy pieces or build here from the shop below.');
  return [head, bits.join(' ')];
}
function onTap(x, y) {
  const st = G.state;
  if (G.mode !== 'play' || !st || st.over) return;
  const mine = myTurn();
  const inside = x >= 0 && y >= 0 && x < COLS && y < ROWS, i = y * COLS + x;
  if (G.place) {
    if (mine && inside && G.place.spots.includes(i)) {
      const k = G.place.what; G.place = null;
      humanAction(UNIT[k] ? { kind: 'buy', unit: k, at: i } : { kind: k, at: i });
    } else { G.place = null; Sfx.click(); defaultMsg(); updateHUD(); }
    return;
  }
  if (!inside) { clearSel(); if (mine) defaultMsg(); return; }
  const occ = Core.buildOcc(st), o = occ[i];
  if (mine && G.sel && !G.sel.enemy && G.sel.moves) {
    const mv = G.sel.moves.find(m => m.to === i);
    if (mv) { humanAction(mv); return; }
  }
  if (o && o.owner === 0) {
    if (G.sel && G.sel.piece === o.id) { clearSel(); defaultMsg(); return; }
    if (mine) selectPiece(o); else { G.sel = { i }; setMsg(UNIT[o.type].name, UNIT[o.type].rule); updateHUD(); }
    return;
  }
  if (o) { inspectEnemy(o); return; }
  G.sel = { i }; const [a, b] = describeTile(i); setMsg(a, b); Sfx.click(); updateHUD();
}
let down = null;
cv.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY }; });
cv.addEventListener('pointerup', e => {
  if (!down) return;
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y); down = null;
  if (moved > 14) return;
  const r = cv.getBoundingClientRect();
  onTap(Math.floor((e.clientX - r.left - R.ox) / R.t), Math.floor((e.clientY - r.top - R.oy) / R.t));
});

/* ---------- turn flow ---------- */
function computeThreats() {
  const st = G.state; G.threats = [];
  if (!st || st.over || !st.players[0].alive) return;
  const occ = Core.buildOcc(st), atk = Core.attackMap(st, occ, q => q.owner !== 0);
  for (const pv of st.provs) {
    if (pv.owner !== 0) continue;
    const o = occ[pv.tower];
    if (atk.cnt[pv.tower] > 0 || (o && o.owner !== 0)) G.threats.push(pv.tower);
  }
}
async function animateEvent(ev, token) {
  const st = G.state, sp = speed() * (st.players[ev.owner].ai ? 1.25 : 1), t0 = now();
  const live = G.mode === 'play' && !st.aiAll, col = PAL[ck(ev.owner)];
  if (ev.kind === 'pass') { if (live && ev.owner !== 0) toast(`${nameOf(ev.owner)} waits`); await wait(200 / sp); return; }
  if (ev.kind === 'shoot') {
    const dur = 460 / sp;
    A.shot = { from: ev.from, to: ev.to, t0, dur };
    if (ev.captured) A.ghosts.push({ piece: ev.captured, until: t0 + dur });
    Sfx.shoot(); await wait(dur); A.shot = null;
    burst(ev.to, ev.captured); Sfx.capture(); shake(5);
    await wait(220 / sp); return;
  }
  if (ev.kind === 'move' || ev.kind === 'sail') {
    const hop = ev.type === 'knight' && ev.kind === 'move';
    const pts = hop ? [ev.from, ev.to] : [ev.from, ...ev.path];
    const dur = (hop ? 360 : Math.min(760, 150 + (pts.length - 1) * 105)) / sp;
    A.move = { pid: ev.pid, pts, t0, dur, hop };
    if (ev.captured) A.ghosts.push({ piece: ev.captured, until: t0 + dur });
    hop ? Sfx.hop() : Sfx.move();
    await wait(dur);
    if (A.move && A.move.pid === ev.pid) A.move = null;
    if (ev.captured) { burst(ev.to, ev.captured); Sfx.capture(); shake(ev.owner === 0 || ev.captured.owner === 0 ? 5 : 3); }
    const t = st.tiles[ev.to];
    if (live && t.tower && st.provs[t.prov].owner === 0 && ev.owner !== 0) { toast(`${nameOf(ev.owner)} is on your tower! Knock it off now.`, 'bad'); Sfx.lost(); }
    await wait(110 / sp); return;
  }
  if (ev.kind === 'capture') {
    const pv = st.provs[ev.flipped.prov], [tx, ty] = XY(pv.tower);
    for (const c of pv.cells) { const [x, y] = XY(c); A.paint[c] = { prev: ev.flipped.prev, t0: t0 + Math.max(Math.abs(x - tx), Math.abs(y - ty)) * 70 / sp, dur: 300 }; }
    for (const f of ev.flipped.razed) { burst(f, null); }
    A.pop['c' + pv.tower] = t0; ring(pv.tower, col.light);
    floatText(pv.tower, `+${pv.size}`, '#ffd447', 120, true);
    if (live && ev.owner === 0) { Sfx.castle(); toast(`Province taken! +${money(pv.size)} a turn${ev.flipped.razed.length ? `, ${ev.flipped.razed.length} farm${ev.flipped.razed.length > 1 ? 's' : ''} razed` : ''}`, 'good'); }
    else if (live && ev.flipped.prev === 0) { Sfx.lost(); toast(`${nameOf(ev.owner)} captured one of your provinces!`, 'bad'); shake(5); }
    else if (live) Sfx.pop();
    for (const el of ev.eliminated) {
      el.pieces.forEach(p => A.ghosts.push({ piece: p, until: t0 + 400 }));
      if (live && el.pid !== 0) banner(`${nameOf(el.pid)} is out!`, col.css, 1800);
      shake(6);
    }
    await wait((450 + 6 * 70) / sp); return;
  }
  if (ev.kind === 'buy') {
    A.spawn[ev.pid] = t0; ring(ev.to, col.piece);
    if (live) { Sfx.pop(); if (ev.owner !== 0) toast(`${nameOf(ev.owner)} bought a ${UNIT[ev.unit].name.toLowerCase()}`); }
    await wait(320 / sp); return;
  }
  if (ev.kind === 'farm' || ev.kind === 'harbor') {
    A.pop[ev.kind === 'farm' ? ev.to : 'h' + ev.to] = t0;
    if (ev.kind === 'farm') floatText(ev.to, '+$4', '#ffd447', 150);
    if (live) Sfx.pop();
    await wait(320 / sp);
  }
}

function snapshot() { return JSON.stringify(G.state); }
function pushUndo() {
  const s = snapshot();
  if (G.undo[G.undo.length - 1] !== s) G.undo.push(s);
  if (G.undo.length > 12) G.undo.shift();
}
function saveGame() { if (G.mode === 'play' && G.state && !G.state.over && !G.state.aiAll) store.set(SAVE, G.state); }

function humanTurn(token) {
  return new Promise(res => {
    G.humanResolve = () => { G.humanResolve = null; res(); };
    if (token !== G.token) { res(); return; }
    pushUndo(); saveGame();
    G.busy = false; G.sel = null; G.place = null;
    computeThreats();
    banner('Your turn', PAL.yellow.css, 1000);
    defaultMsg(); updateHUD();
  });
}
function finishHumanTurn() { G.busy = true; updateHUD(); if (G.humanResolve) G.humanResolve(); }
async function humanAction(a) {
  const token = G.token;
  if (!myTurn()) return;
  G.busy = true; G.sel = null; G.place = null; G.skipArm = 0; updateHUD();
  const ev = Core.applyAction(G.state, a);
  await animateEvent(ev, token);
  if (token !== G.token) return;
  finishHumanTurn();
}
const humanMove = humanAction;
async function aiTurn(pid, token) {
  const st = G.state, pl = st.players[pid], sp = speed();
  G.busy = true; updateHUD();
  if (G.mode === 'play') { banner(`${pl.name}'s turn`, PAL[pl.color].css, 800); setMsg(`${pl.name} is thinking…`, 'Tap a rival piece any time to see where it can strike.'); }
  await wait(280 / sp);
  if (token !== G.token) return;
  const a = Core.aiChooseAction(st, pid);
  const ev = Core.applyAction(st, a); updateHUD();
  await animateEvent(ev, token);
  await wait(120 / sp);
}
async function onTurnStart(inc) {
  const st = G.state, pid = st.cur, live = G.mode === 'play' && !st.aiAll;
  if (inc && inc.deserted && inc.deserted.length) {
    inc.deserted.forEach(p => A.ghosts.push({ piece: p, until: now() + 200 }));
    if (live && pid === 0) toast(`You couldn't pay upkeep: ${inc.deserted.length} piece${inc.deserted.length > 1 ? 's' : ''} left`, 'bad');
  }
  if (!live || pid !== 0 || !inc) return;
  let k = 0;
  for (const pv of st.provs) if (pv.owner === 0) {
    const farms = pv.cells.filter(c => st.tiles[c].farm).length;
    floatText(pv.tower, `+$${pv.size + farms * BUILD.farm.income}`, '#ffd447', k++ * 80);
  }
  for (let n = 0; n < Math.min(k, 5); n++) Sfx.coin(n);
  updateHUD();
  await wait(Math.min(500, 150 + k * 40));
}
async function loop(token) {
  while (token === G.token) {
    const st = G.state;
    if (st.over) break;
    const pl = st.players[st.cur];
    if (pl.ai) await aiTurn(pl.id, token); else await humanTurn(token);
    if (token !== G.token) return;
    if (st.over) break;
    const inc = Core.endTurn(st);
    updateHUD();
    if (st.over) break;
    await onTurnStart(inc);
  }
  if (token !== G.token) return;
  if (G.mode === 'title') { await wait(1500); if (token === G.token) startDemo(); return; }
  gameOver();
}

function resetFx() {
  A.paint = {}; A.move = null; A.shot = null; A.ghosts = []; A.spawn = {}; A.pop = {}; A.parts = []; A.texts = []; A.rings = [];
}
function startGame(state) {
  G.token++; G.mode = 'play'; G.state = state; G.sel = null; G.place = null; G.busy = true; G.skipArm = 0;
  resetFx(); closeSheet();
  $('#app').classList.remove('titlemode');
  layout(); updateHUD();
  loop(G.token);
}
function newGame(seed) {
  G.undo = [];
  const st = Core.newGame({ players: prefs.players, difficulty: prefs.difficulty, seed });
  startGame(st);
  onTurnStart({});
  if (!prefs.seenHelp2) { prefs.seenHelp2 = true; savePrefs(); openHelp(); }
}
function undo() {
  if (!myTurn() || !G.undo.length) return;
  const cur = snapshot();
  let target = G.undo[G.undo.length - 1];
  if (target === cur) { if (G.undo.length < 2) { toast('Nothing to undo yet'); return; } G.undo.pop(); target = G.undo[G.undo.length - 1]; }
  if (G.humanResolve) { const r = G.humanResolve; G.token++; r(); }
  startGame(JSON.parse(target));
  toast('Turn undone');
}
function gameOver() {
  const st = G.state, won = st.winner === 0;
  $('#toast').className = '';
  store.del(SAVE);
  G.busy = true; updateHUD();
  won ? Sfx.win() : Sfx.lose();
  const s = Core.stats(st, 0), w = st.players[st.winner], pct = p => Math.round(100 * Core.stats(st, p).land / Core.landTotal(st));
  const why = won
    ? (st.reason === 'domination' ? `You rule ${pct(0)}% of the island.` : st.reason === 'time' ? 'Time ran out and you held the most land.' : 'Every rival has been knocked out.')
    : (!st.players[0].alive ? `Your last province fell. ${w.name} rules the island.` : st.reason === 'domination' ? `${w.name} rules ${pct(w.id)}% of the island.` : `Time ran out. ${w.name} held the most land.`);
  setMsg(won ? 'Victory!' : 'Game over', why);
  setTimeout(() => {
    const el = sheet(`<div style="text-align:center"><h2 class="over-title" style="color:${won ? 'var(--lime)' : 'var(--coral)'}">${won ? 'Victory!' : 'Defeat'}</h2>
      <p class="sub" style="margin-top:10px">${esc(why)}</p></div>
      <div class="stats"><div><b>${s.provinces}</b><small>provinces</small></div><div><b>${s.land}</b><small>squares</small></div><div><b>${Math.min(st.round, st.maxRounds)}</b><small>rounds</small></div></div>
      <div class="row"><button class="btn primary" id="oAgain">New map</button><button class="btn" id="oSame">Rematch</button></div>
      <div class="row"><button class="btn" id="oTitle">Title screen</button></div>`, '', true);
    el.querySelector('#oAgain').onclick = () => newGame();
    el.querySelector('#oSame').onclick = () => newGame(st.seed);
    el.querySelector('#oTitle').onclick = () => { closeSheet(); toTitle(); };
  }, 900);
}

/* ---------- title screen with a live rival-only game behind it ---------- */
function startDemo() {
  G.token++; G.mode = 'title';
  G.state = Core.newGame({ players: 4, difficulty: 'normal', aiAll: true });
  G.sel = null; G.place = null; G.threats = []; resetFx(); layout();
  loop(G.token);
}
function toTitle() {
  $('#app').classList.add('titlemode');
  if (G.humanResolve) { const r = G.humanResolve; G.token++; r(); }
  startDemo();
  titleCard();
}
function titleCard() {
  let saved = store.get(SAVE, null);
  if (saved && saved.v !== 2) { store.del(SAVE); saved = null; }
  const seg = (id, val, opts) => `<div class="seg" id="${id}">${opts.map(([v, l]) => `<button data-v="${v}" class="${String(prefs[val]) === String(v) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  layer.innerHTML = `<div class="overlay" id="title"><div class="title-card">
    <h1 class="logo"><span>Gambit</span><span>Isles</span></h1>
    <p class="tag">Chess pieces at war over a new island every game. Take towers, rule provinces, conquer the map.</p>
    <div class="opt"><span>Rivals</span>${seg('oP', 'players', [[2, '1'], [3, '2'], [4, '3']])}</div>
    <div class="opt"><span>AI</span>${seg('oD', 'difficulty', [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']])}</div>
    <button class="btn primary big" id="tPlay">${saved ? 'New game' : 'Play'}</button>
    ${saved && saved.players ? '<button class="btn big" id="tCont">Continue</button>' : ''}
    <button class="btn" id="tHow">How to play</button>
    ${Platform.native ? '<button class="btn" id="tExit">Exit</button>' : ''}
  </div></div>`;
  const tx = $('#tExit'); if (tx) tx.onclick = () => Platform.exit();
  const bind = (id, key, num) => layer.querySelectorAll(`#${id} button`).forEach(b => b.onclick = () => {
    prefs[key] = num ? +b.dataset.v : b.dataset.v; savePrefs();
    layer.querySelectorAll(`#${id} button`).forEach(x => x.classList.toggle('on', x === b));
  });
  bind('oP', 'players', true); bind('oD', 'difficulty', false);
  $('#tPlay').onclick = () => { G.mode = 'play'; Sfx.unlock(); Sfx.click(); newGame(); };
  const cont = $('#tCont');
  if (cont) cont.onclick = () => { G.mode = 'play'; Sfx.unlock(); G.undo = []; startGame(saved); };
  $('#tHow').onclick = () => { Sfx.click(); openHelpFromTitle(); };
}
function openHelpFromTitle() {
  const el = sheet(helpHTML() + '<div class="row"><button class="btn primary" id="hBack">Back</button></div>');
  el.querySelector('#hBack').onclick = () => titleCard();
  el.dataset.close = '';
}

/* ---------- boot ---------- */
new ResizeObserver(() => layout()).observe(stageEl);
layout();
toTitle();
requestAnimationFrame(frame);
window.__gi = { G, A, Core, layout, onTap, R, humanMove, humanAction, finishHumanTurn, updateHUD };
}
