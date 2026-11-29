/* ===== Gambit Isles — rules, random map generator and AI (no DOM) ===== */
const Core = (() => {
'use strict';
const COLS = 11, ROWS = 13, N = COLS * ROWS;
const WATER = 0, LAND = 1;

const UNIT = {
  pawn:     { name: 'Pawn',     cost: 30,  upkeep: 3,  value: 1, rule: 'Steps 1 square straight. Captures 1 square diagonally.' },
  knight:   { name: 'Knight',   cost: 50,  upkeep: 5,  value: 3, rule: 'Jumps in an L, over pieces and water.' },
  bishop:   { name: 'Bishop',   cost: 60,  upkeep: 6,  value: 3, rule: 'Slides diagonally.' },
  rook:     { name: 'Rook',     cost: 100, upkeep: 10, value: 5, rule: 'Slides in straight lines.' },
  catapult: { name: 'Catapult', cost: 120, upkeep: 12, value: 4, rule: 'Steps 1 square straight. Or fires: knocks out an enemy 2 or 3 squares away in a straight line.' },
  queen:    { name: 'Queen',    cost: 200, upkeep: 20, value: 9, rule: 'Slides any direction, straight or diagonal.' },
};
const UNIT_ORDER = ['pawn', 'knight', 'bishop', 'rook', 'catapult', 'queen'];
const BUILD = {
  farm:   { name: 'Farm',    cost: 20, income: 4, rule: '+$4 every turn. Destroyed if the province is captured.' },
  harbor: { name: 'Harbour', cost: 15, income: 0, rule: 'Build on a shore. Pieces standing on it can sail.' },
};
const START_GOLD = 40, DOMINATION = 0.6;
const PLAYER_DEFS = [
  { name: 'You', color: 'yellow' },
  { name: 'Red', color: 'red' },
  { name: 'Blue', color: 'blue' },
  { name: 'Green', color: 'green' },
];
const ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const KING = ORTH.concat(DIAG);
const KNIGHT = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];

const PERSONAS = [
  { key: 'balanced', aggr: 1.0, farm: 1.0, army: 1.0, units: { pawn: 3, knight: 3, bishop: 2.5, rook: 2.2, catapult: 1, queen: 1.2 } },
  { key: 'swarm',    aggr: 1.2, farm: 0.8, army: 1.3, units: { pawn: 6, knight: 3, bishop: 1.5, rook: 1, catapult: 0.5, queen: 0.6 } },
  { key: 'builder',  aggr: 0.85, farm: 1.5, army: 0.9, units: { pawn: 2, knight: 2, bishop: 2, rook: 3, catapult: 2, queen: 2 } },
  { key: 'raider',   aggr: 1.35, farm: 0.7, army: 1.1, units: { pawn: 1.5, knight: 5, bishop: 3, rook: 2, catapult: 1, queen: 2 } },
];
const DIFF = {
  easy:   { noise: 18, risk: 0.45, look: 0,  lookW: 0,    bonus: 0 },
  normal: { noise: 6,  risk: 0.9,  look: 8,  lookW: 0.8,  bonus: 0 },
  hard:   { noise: 2,  risk: 1.0,  look: 14, lookW: 0.95, bonus: 3 },
};

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
const inb = (x, y) => x >= 0 && y >= 0 && x < COLS && y < ROWS;
const XY = i => [i % COLS, (i / COLS) | 0];
const nb4 = i => { const [x, y] = XY(i), o = []; for (const [dx, dy] of ORTH) if (inb(x + dx, y + dy)) o.push((y + dy) * COLS + x + dx); return o; };
const nb8 = i => { const [x, y] = XY(i), o = []; for (const [dx, dy] of KING) if (inb(x + dx, y + dy)) o.push((y + dy) * COLS + x + dx); return o; };

/* ---------- random map: an island cut into provinces, each with a tower ---------- */
function tryGen(rnd, players) {
  let land = new Uint8Array(N);
  for (let y = 1; y < ROWS - 1; y++) for (let x = 1; x < COLS - 1; x++) land[y * COLS + x] = rnd() < 0.64 ? 1 : 0;
  for (let pass = 0; pass < 4; pass++) {
    const nx = new Uint8Array(N);
    for (let y = 1; y < ROWS - 1; y++) for (let x = 1; x < COLS - 1; x++) {
      const i = y * COLS + x; let c = 0;
      for (const j of nb8(i)) c += land[j];
      nx[i] = c >= 5 ? 1 : c <= 2 ? 0 : land[i];
    }
    land = nx;
  }
  // keep the biggest landmass
  const comp = new Int16Array(N).fill(-1); let best = -1, bestN = 0;
  for (let i = 0; i < N; i++) {
    if (!land[i] || comp[i] >= 0) continue;
    const q = [i]; comp[i] = i; let n = 0;
    for (let h = 0; h < q.length; h++) { n++; for (const j of nb4(q[h])) if (land[j] && comp[j] < 0) { comp[j] = i; q.push(j); } }
    if (n > bestN) { bestN = n; best = i; }
  }
  for (let i = 0; i < N; i++) if (comp[i] !== best) land[i] = 0;
  // trim one-square spurs
  for (let i = 0; i < N; i++) if (land[i] && nb4(i).filter(j => land[j]).length < 1) land[i] = 0;
  const landN = land.reduce((a, b) => a + b, 0);
  if (landN < 58 || landN > 92) return null;
  // provinces: spread out seeds, then grow them evenly
  const K = Math.max(players * 2, Math.round(landN / 9));
  const cells = []; for (let i = 0; i < N; i++) if (land[i]) cells.push(i);
  const seeds = [];
  for (let tries = 0; tries < 600 && seeds.length < K; tries++) {
    const c = cells[Math.floor(rnd() * cells.length)];
    const [cx, cy] = XY(c);
    if (seeds.every(s => { const [sx, sy] = XY(s); return Math.max(Math.abs(sx - cx), Math.abs(sy - cy)) >= 3; })) seeds.push(c);
  }
  if (seeds.length < players * 2) return null;
  const prov = new Int16Array(N).fill(-1);
  const regs = seeds.map((s, k) => { prov[s] = k; return { cells: [s], front: nb4(s).filter(j => land[j]) }; });
  let left = landN - seeds.length;
  while (left > 0) {
    let grew = false;
    const order = regs.map((r, k) => k).sort((a, b) => regs[a].cells.length - regs[b].cells.length || rnd() - 0.5);
    for (const k of order) {
      const r = regs[k];
      r.front = r.front.filter(j => prov[j] < 0);
      if (!r.front.length) continue;
      const j = r.front[Math.floor(rnd() * r.front.length)];
      prov[j] = k; r.cells.push(j); left--; grew = true;
      for (const n of nb4(j)) if (land[n] && prov[n] < 0) r.front.push(n);
      break;
    }
    if (!grew) return null;
  }
  if (regs.some(r => r.cells.length < 4 || r.cells.length > 16)) return null;
  const tiles = [];
  for (let i = 0; i < N; i++) tiles.push({ t: land[i] ? LAND : WATER, prov: prov[i], tower: false, farm: false, harbor: false });
  const provs = regs.map((r, k) => {
    // tower on the most central square of the province
    let tower = r.cells[0], bestD = 1e9;
    for (const c of r.cells) {
      const [x, y] = XY(c); let d = 0;
      for (const o of r.cells) { const [ox, oy] = XY(o); d += Math.abs(ox - x) + Math.abs(oy - y); }
      if (d < bestD) { bestD = d; tower = c; }
    }
    tiles[tower].tower = true;
    return { id: k, tower, owner: -1, size: r.cells.length, cells: r.cells.slice() };
  });
  return { tiles, provs };
}

function towerDist(tiles, from) {
  const d = new Float32Array(N).fill(Infinity), q = [from]; d[from] = 0;
  for (let h = 0; h < q.length; h++) for (const j of nb8(q[h])) if (tiles[j].t === LAND && d[j] === Infinity) { d[j] = d[q[h]] + 1; q.push(j); }
  return d;
}

function genMap(seed, players = 4) {
  for (let attempt = 0; attempt < 600; attempt++) {
    const rnd = mulberry32((seed >>> 0) * 31 + attempt * 7919 + 1);
    const m = tryGen(rnd, players);
    if (!m) continue;
    // starting provinces: far apart and of similar size
    const okSize = m.provs.filter(p => p.size >= 7 && p.size <= 12);
    if (okSize.length < players) continue;
    const dists = new Map(okSize.map(p => [p.id, towerDist(m.tiles, p.tower)]));
    let pick = null, pickS = -1;
    for (let s = 0; s < 250; s++) {
      const set = okSize.slice().sort(() => rnd() - 0.5).slice(0, players);
      let mn = Infinity;
      for (let a = 0; a < set.length; a++) for (let b = a + 1; b < set.length; b++) mn = Math.min(mn, dists.get(set[a].id)[set[b].tower]);
      const spread = Math.max(...set.map(p => p.size)) - Math.min(...set.map(p => p.size));
      const sc = mn * 10 - spread * 3;
      if (mn !== Infinity && sc > pickS) { pickS = sc; pick = set; }
    }
    if (!pick || pickS < 40) continue;
    m.starts = pick.map(p => p.id);
    return m;
  }
  throw new Error('Could not build a map');
}

function addPiece(state, type, owner, i) {
  const [x, y] = XY(i);
  const p = { id: state.nextId++, type, owner, x, y, lastFrom: -1 };
  state.pieces.push(p);
  return p;
}

function newGame(opts = {}) {
  const n = Math.max(2, Math.min(4, opts.players || 4));
  const seed = opts.seed != null ? opts.seed >>> 0 : (Math.random() * 4294967296) >>> 0;
  const m = genMap(seed, n);
  const rnd = mulberry32(seed ^ 0x9e3779b9);
  const state = {
    v: 2, seed, tiles: m.tiles, provs: m.provs, pieces: [], players: [], cur: 0, round: 1, nextId: 1,
    winner: -1, over: false, difficulty: opts.difficulty || 'normal', maxRounds: 80, lastMove: null, aiAll: !!opts.aiAll,
  };
  const personas = PERSONAS.map((p, i) => i).sort(() => rnd() - 0.5);
  for (let i = 0; i < n; i++) {
    state.players.push({
      id: i, name: PLAYER_DEFS[i].name, color: PLAYER_DEFS[i].color, ai: i !== 0 || state.aiAll,
      gold: START_GOLD, alive: true, persona: personas[i % personas.length],
    });
    const pv = state.provs[m.starts[i]];
    pv.owner = i;
    const spot = pv.cells.filter(c => c !== pv.tower).sort((a, b) => dist2(a, pv.tower) - dist2(b, pv.tower))[0];
    addPiece(state, 'pawn', i, spot);
  }
  startTurn(state);
  return state;
}
const dist2 = (a, b) => { const [ax, ay] = XY(a), [bx, by] = XY(b); return (ax - bx) ** 2 + (ay - by) ** 2; };

const ownerOf = (state, i) => { const t = state.tiles[i]; return t.prov >= 0 ? state.provs[t.prov].owner : -1; };
function buildOcc(state) {
  const o = new Array(N).fill(null);
  for (const p of state.pieces) o[p.y * COLS + p.x] = p;
  return o;
}

/* ---------- movement ---------- */
function canSail(state, p, i) { const t = state.tiles[i]; return t.t === WATER || (t.harbor && ownerOf(state, i) === p.owner); }

function genMoves(state, p, occ, out = []) {
  const tiles = state.tiles, from = p.y * COLS + p.x, here = tiles[from];
  const onWater = here.t === WATER;
  const push = (kind, to, path, cap) => out.push({ kind, pid: p.id, from, to, path, cap: cap ? cap.id : 0 });
  const step = (dx, dy, canCap, canMove) => {
    const x = p.x + dx, y = p.y + dy; if (!inb(x, y)) return;
    const i = y * COLS + x; if (tiles[i].t !== LAND) return;
    const o = occ[i];
    if (o) { if (canCap && o.owner !== p.owner) push('move', i, [i], o); }
    else if (canMove) push('move', i, [i], null);
  };
  const slide = ([dx, dy]) => {
    const path = []; let x = p.x, y = p.y;
    for (;;) {
      x += dx; y += dy; if (!inb(x, y)) return;
      const i = y * COLS + x, t = tiles[i]; if (t.t !== LAND) return;
      path.push(i);
      const o = occ[i];
      if (o) { if (o.owner !== p.owner) push('move', i, path.slice(), o); return; }
      push('move', i, path.slice(), null);
      if (t.tower) return;
    }
  };
  if (!onWater) {
    switch (p.type) {
      case 'pawn': for (const [dx, dy] of ORTH) step(dx, dy, false, true); for (const [dx, dy] of DIAG) step(dx, dy, true, false); break;
      case 'knight': for (const [dx, dy] of KNIGHT) step(dx, dy, true, true); break;
      case 'catapult': for (const [dx, dy] of ORTH) step(dx, dy, false, true); break;
      case 'bishop': for (const d of DIAG) slide(d); break;
      case 'rook': for (const d of ORTH) slide(d); break;
      case 'queen': for (const d of KING) slide(d); break;
    }
  }
  if (p.type === 'catapult') {
    for (const [dx, dy] of ORTH) for (const d of [2, 3]) {
      const x = p.x + dx * d, y = p.y + dy * d; if (!inb(x, y)) continue;
      const o = occ[y * COLS + x];
      if (o && o.owner !== p.owner) push('shoot', y * COLS + x, [], o);
    }
  }
  if (canSail(state, p, from)) {
    for (const [dx, dy] of ORTH) {
      const path = []; let x = p.x, y = p.y;
      for (let k = 1; ; k++) {
        x += dx; y += dy; if (!inb(x, y)) break;
        const i = y * COLS + x, t = tiles[i], o = occ[i];
        path.push(i);
        if (t.t === WATER) {
          if (o) { if (o.owner !== p.owner) push('sail', i, path.slice(), o); break; }
          push('sail', i, path.slice(), null);
          continue;
        }
        if (k === 1 && !onWater) break;           // from a harbour you must head out to sea
        if (o) { if (o.owner !== p.owner) push('sail', i, path.slice(), o); break; }
        push('sail', i, path.slice(), null);
        break;
      }
    }
  }
  return out;
}

function genAttacks(state, p, occ, cb) {
  const tiles = state.tiles, from = p.y * COLS + p.x, onWater = tiles[from].t === WATER;
  const at = (x, y) => { if (inb(x, y) && tiles[y * COLS + x].t === LAND) cb(y * COLS + x); };
  const ray = ([dx, dy]) => {
    let x = p.x, y = p.y;
    for (;;) {
      x += dx; y += dy; if (!inb(x, y)) return;
      const i = y * COLS + x, t = tiles[i]; if (t.t !== LAND) return;
      cb(i); if (occ[i] || t.tower) return;
    }
  };
  if (!onWater) {
    switch (p.type) {
      case 'pawn': for (const [dx, dy] of DIAG) at(p.x + dx, p.y + dy); break;
      case 'knight': for (const [dx, dy] of KNIGHT) at(p.x + dx, p.y + dy); break;
      case 'bishop': DIAG.forEach(ray); break;
      case 'rook': ORTH.forEach(ray); break;
      case 'queen': KING.forEach(ray); break;
    }
  }
  if (p.type === 'catapult') for (const [dx, dy] of ORTH) for (const d of [2, 3]) { const x = p.x + dx * d, y = p.y + dy * d; if (inb(x, y)) cb(y * COLS + x); }
  if (canSail(state, p, from)) {
    for (const [dx, dy] of ORTH) {
      let x = p.x, y = p.y;
      for (let k = 1; ; k++) {
        x += dx; y += dy; if (!inb(x, y)) break;
        const i = y * COLS + x;
        if (tiles[i].t === WATER) { cb(i); if (occ[i]) break; continue; }
        if (!(k === 1 && !onWater)) cb(i);
        break;
      }
    }
  }
}
function movesForPiece(state, piece) { return genMoves(state, piece, buildOcc(state)); }
function attackMap(state, occ, filter) {
  const cnt = new Int16Array(N), minV = new Float32Array(N).fill(99);
  for (const p of state.pieces) {
    if (!filter(p)) continue;
    const v = UNIT[p.type].value;
    genAttacks(state, p, occ, i => { cnt[i]++; if (v < minV[i]) minV[i] = v; });
  }
  return { cnt, minV };
}

/* ---------- economy ---------- */
function stats(state, pid) {
  let land = 0, provinces = 0, farms = 0;
  for (const pv of state.provs) if (pv.owner === pid) { provinces++; land += pv.size; for (const c of pv.cells) if (state.tiles[c].farm) farms++; }
  let upkeep = 0, army = 0;
  for (const p of state.pieces) if (p.owner === pid) { upkeep += UNIT[p.type].upkeep; army++; }
  return { land, provinces, farms, upkeep, army };
}
function incomeOf(state, pid) {
  const s = stats(state, pid), pl = state.players[pid];
  const bonus = pl && pl.ai && !state.aiAll ? DIFF[state.difficulty].bonus : 0;
  return { ...s, bonus, gross: s.land + s.farms * BUILD.farm.income + bonus, total: s.land + s.farms * BUILD.farm.income + bonus - s.upkeep };
}
const landTotal = state => state.provs.reduce((n, p) => n + p.size, 0);

function canBuy(state, pid, type, i) {
  const pl = state.players[pid], t = state.tiles[i];
  if (state.over || state.cur !== pid) return 'Not your turn';
  if (t.t !== LAND || ownerOf(state, i) !== pid) return 'Place it on your own land';
  if (state.pieces.some(q => q.y * COLS + q.x === i)) return 'That square is taken';
  if (pl.gold < UNIT[type].cost) return 'Not enough money';
  return '';
}
function canBuild(state, pid, kind, i) {
  const pl = state.players[pid], t = state.tiles[i];
  if (state.over || state.cur !== pid) return 'Not your turn';
  if (t.t !== LAND || ownerOf(state, i) !== pid) return 'Build on your own land';
  if (t.tower || t.farm || t.harbor) return 'Square already has a building';
  if (state.pieces.some(q => q.y * COLS + q.x === i)) return 'Square is taken';
  if (kind === 'harbor' && !nb4(i).some(j => state.tiles[j].t === WATER)) return 'Harbours go on the shore';
  if (pl.gold < BUILD[kind].cost) return 'Not enough money';
  return '';
}
function placeSpots(state, pid, what) {
  const out = [];
  for (let i = 0; i < N; i++) if (!(UNIT[what] ? canBuy(state, pid, what, i) : canBuild(state, pid, what, i))) out.push(i);
  return out;
}
function captureFor(state, p) {
  const i = p.y * COLS + p.x, t = state.tiles[i];
  if (!t.tower) return null;
  const pv = state.provs[t.prov];
  return pv.owner === p.owner ? null : { kind: 'capture', pid: p.id, prov: pv.id, to: i, from: i };
}

/* ---------- turns ---------- */
function startTurn(state) {
  const p = state.players[state.cur];
  if (stats(state, p.id).land >= landTotal(state) * DOMINATION) { state.winner = p.id; state.over = true; state.reason = 'domination'; return null; }
  const inc = incomeOf(state, p.id);
  p.gold += inc.total;
  inc.deserted = [];
  // can't pay the troops: newest pieces leave until the books balance
  while (p.gold < 0) {
    const mine = state.pieces.filter(q => q.owner === p.id);
    if (!mine.length) { p.gold = 0; break; }
    const q = mine[mine.length - 1];
    state.pieces = state.pieces.filter(x => x !== q);
    p.gold += UNIT[q.type].upkeep; inc.deserted.push({ ...q });
  }
  state.moved = false;
  return inc;
}
function endTurn(state) {
  if (state.over) return null;
  const n = state.players.length;
  let i = state.cur, guard = 0;
  do { i = (i + 1) % n; if (i === 0) state.round++; } while (!state.players[i].alive && ++guard < 10);
  state.cur = i;
  if (state.round > state.maxRounds) { finishByScore(state); return null; }
  return startTurn(state);
}
function finishByScore(state) {
  const alive = state.players.filter(p => p.alive);
  alive.sort((a, b) => stats(state, b.id).land - stats(state, a.id).land || b.gold - a.gold);
  state.winner = alive[0].id; state.over = true; state.reason = 'time';
}
function checkWin(state) {
  const alive = state.players.filter(p => p.alive);
  if (alive.length === 1) { state.winner = alive[0].id; state.over = true; state.reason = 'last'; return; }
  if (!state.aiAll && !state.players[0].alive) {
    alive.sort((a, b) => stats(state, b.id).land - stats(state, a.id).land);
    state.winner = alive[0].id; state.over = true; state.reason = 'fallen';
  }
}
function eliminate(state, pid, ev) {
  const pl = state.players[pid]; pl.alive = false; pl.gold = 0;
  const gone = state.pieces.filter(q => q.owner === pid);
  state.pieces = state.pieces.filter(q => q.owner !== pid);
  ev.eliminated.push({ pid, pieces: gone });
}

// One action per turn: move, capture, buy, build or pass.
function applyAction(state, a) {
  const pid = state.cur, pl = state.players[pid];
  const ev = { kind: a.kind, owner: pid, eliminated: [], captured: null, flipped: null };
  if (a.kind === 'move' || a.kind === 'sail' || a.kind === 'shoot') {
    const p = state.pieces.find(q => q.id === a.pid);
    Object.assign(ev, { pid: p.id, type: p.type, from: a.from, to: a.to, path: a.path });
    if (a.cap) {
      const c = state.pieces.find(q => q.id === a.cap);
      if (c) { ev.captured = { ...c }; state.pieces = state.pieces.filter(q => q.id !== c.id); }
    }
    if (a.kind !== 'shoot') { p.lastFrom = a.from; [p.x, p.y] = XY(a.to); }
    state.lastMove = { from: a.from, to: a.to };
  } else if (a.kind === 'capture') {
    const p = state.pieces.find(q => q.id === a.pid), pv = state.provs[a.prov];
    const prev = pv.owner;
    const farms = pv.cells.filter(c => state.tiles[c].farm);
    if (prev >= 0) for (const c of farms) state.tiles[c].farm = false;
    pv.owner = pid;
    Object.assign(ev, { pid: p.id, type: p.type, to: pv.tower, from: pv.tower, flipped: { prov: pv.id, prev, razed: prev >= 0 ? farms : [] } });
    if (prev >= 0 && state.players[prev].alive && !state.provs.some(q => q.owner === prev)) eliminate(state, prev, ev);
    state.lastMove = { from: pv.tower, to: pv.tower };
  } else if (a.kind === 'buy') {
    pl.gold -= UNIT[a.unit].cost;
    const p = addPiece(state, a.unit, pid, a.at);
    Object.assign(ev, { pid: p.id, type: a.unit, to: a.at, unit: a.unit });
    state.lastMove = { from: a.at, to: a.at };
  } else if (a.kind === 'farm' || a.kind === 'harbor') {
    pl.gold -= BUILD[a.kind].cost;
    state.tiles[a.at][a.kind] = true;
    Object.assign(ev, { to: a.at });
    state.lastMove = { from: a.at, to: a.at };
  }
  state.moved = true;
  checkWin(state);
  ev.over = state.over;
  return ev;
}

function legalActions(state, pid) {
  const occ = buildOcc(state), out = [];
  for (const p of state.pieces) if (p.owner === pid) { genMoves(state, p, occ, out); const c = captureFor(state, p); if (c) out.push(c); }
  return out;
}
function isLegal(state, a) {
  if (a.kind === 'pass') return true;
  if (a.kind === 'buy') return !canBuy(state, state.cur, a.unit, a.at);
  if (a.kind === 'farm' || a.kind === 'harbor') return !canBuild(state, state.cur, a.kind, a.at);
  return legalActions(state, state.cur).some(m => m.kind === a.kind && m.pid === a.pid && m.to === a.to);
}

function clone(state) {
  return {
    ...state,
    tiles: state.tiles.map(t => ({ ...t })),
    provs: state.provs.map(p => ({ ...p })),
    pieces: state.pieces.map(p => ({ ...p })),
    players: state.players.map(p => ({ ...p })),
  };
}

/* ---------- AI ---------- */
function targetDistances(state, pid) {
  const dist = new Float32Array(N).fill(Infinity), q = [];
  for (const pv of state.provs) if (pv.owner !== pid) { dist[pv.tower] = 0; q.push(pv.tower); }
  for (let h = 0; h < q.length; h++) for (const j of nb8(q[h])) {
    if (dist[j] !== Infinity || state.tiles[j].t !== LAND) continue;
    dist[j] = dist[q[h]] + 1; q.push(j);
  }
  return dist;
}

// Biggest thing any rival can take from pid with their next action.
function bestReplyGain(st, pid) {
  const occ = buildOcc(st);
  let best = 0;
  const myProvs = st.provs.filter(p => p.owner === pid).length;
  for (const e of st.pieces) {
    if (e.owner === pid || !st.players[e.owner].alive) continue;
    const c = captureFor(st, e);
    if (c) { const pv = st.provs[c.prov]; if (pv.owner === pid) best = Math.max(best, pv.size * 6 + 60 + (myProvs <= 1 ? 600 : 0)); }
    for (const mv of genMoves(st, e, occ)) {
      let g = 0;
      if (mv.cap) { const v = occ[mv.to]; if (v && v.owner === pid) g += UNIT[v.type].value * 10; }
      const t = st.tiles[mv.to];
      if (mv.kind !== 'shoot' && t.tower && st.provs[t.prov].owner === pid && !occ[mv.to]) g += 25 + (myProvs <= 1 ? 40 : 0);
      if (g > best) best = g;
    }
  }
  return best;
}

function aiChooseAction(state, pid) {
  const pl = state.players[pid], persona = PERSONAS[pl.persona], diff = DIFF[state.difficulty] || DIFF.normal;
  const occ = buildOcc(state), cands = [];
  const enemy = attackMap(state, occ, q => q.owner !== pid);
  const mine = attackMap(state, occ, q => q.owner === pid);
  const dist = targetDistances(state, pid);
  const byId = new Map(state.pieces.map(p => [p.id, p]));
  const st = stats(state, pid), inc = incomeOf(state, pid);
  const provCount = {}; for (const pv of state.provs) if (pv.owner >= 0) provCount[pv.owner] = (provCount[pv.owner] || 0) + 1;
  const rnd = () => Math.random() * diff.noise;

  // enemy pieces sitting on my towers, or able to reach them
  const intruders = new Set(), threatened = new Set();
  for (const e of state.pieces) {
    if (e.owner === pid) continue;
    const i = e.y * COLS + e.x, t = state.tiles[i];
    if (t.tower && state.provs[t.prov].owner === pid) intruders.add(e.id);
    genAttacks(state, e, occ, j => { const tt = state.tiles[j]; if (tt.tower && state.provs[tt.prov].owner === pid) threatened.add(j); });
  }

  for (const p of state.pieces) {
    if (p.owner !== pid) continue;
    const c = captureFor(state, p);
    if (c) {
      const pv = state.provs[c.prov];
      let s = 140 + pv.size * 5;
      if (pv.owner >= 0 && provCount[pv.owner] === 1) s += 400;
      if (pv.owner >= 0) s += pv.cells.filter(x => state.tiles[x].farm).length * 8;
      cands.push({ ...c, score: s + rnd() });
    }
  }
  const selfAtk = new Map();
  const selfSet = p => { let s = selfAtk.get(p.id); if (!s) { s = new Set(); genAttacks(state, p, occ, i => s.add(i)); selfAtk.set(p.id, s); } return s; };
  const moves = [];
  for (const p of state.pieces) if (p.owner === pid) genMoves(state, p, occ, moves);
  for (const mv of moves) {
    const p = byId.get(mv.pid), val = UNIT[p.type].value;
    let s = 0;
    const cap = mv.cap ? byId.get(mv.cap) : null;
    if (cap) { s += UNIT[cap.type].value * 10; if (intruders.has(cap.id)) s += 150; }
    if (mv.kind !== 'shoot') {
      const t = state.tiles[mv.to];
      if (t.tower && state.provs[t.prov].owner !== pid) {
        const pv = state.provs[t.prov];
        s += 38 + pv.size * 2 + (pv.owner >= 0 && provCount[pv.owner] === 1 ? 40 : 0);
      }
      if (t.tower && state.provs[t.prov].owner === pid && threatened.has(mv.to)) s += 6;
      const atk = enemy.cnt[mv.to] > 0;
      if (atk) {
        let loss = val * 10;
        const defenders = mine.cnt[mv.to] - (selfSet(p).has(mv.to) ? 1 : 0);
        if (defenders > 0) loss = Math.max(loss * 0.25, loss - enemy.minV[mv.to] * 8);
        s -= loss * diff.risk;
      }
      if (enemy.cnt[mv.from] > 0 && !atk) s += val * 6 * diff.risk;
      const d0 = dist[mv.from], d1 = dist[mv.to];
      if (d0 !== Infinity && d1 !== Infinity) s += (d0 - d1) * (2.5 + Math.min(3, state.round / 25)) * persona.aggr;
      else if (d0 === Infinity && t.t === WATER) s += 3;
      if (mv.to === p.lastFrom) s -= 3;
      // leaving a tower that an intruder could otherwise walk onto
      const ft = state.tiles[mv.from];
      if (ft.tower && state.provs[ft.prov].owner === pid && threatened.has(mv.from)) s -= 12;
    } else s += 2;
    mv.score = s + rnd();
    cands.push(mv);
  }
  // buying a piece
  const want = Math.min(12, (1.5 + st.provinces * 1.1 + state.round / 20) * persona.army);
  const pawns = state.pieces.filter(q => q.owner === pid && q.type === 'pawn').length;
  const opts = UNIT_ORDER.filter(u => UNIT[u].cost <= pl.gold && inc.total - UNIT[u].upkeep >= 2);
  if (opts.length) {
    const spots = placeSpots(state, pid, 'pawn').filter(i => !enemy.cnt[i] || threatened.has(i));
    if (spots.length) {
      let total = 0;
      const w = opts.map(u => {
        let v = persona.units[u] * (1 + (pl.gold > 120 ? UNIT[u].cost / 60 : 0));
        if (u === 'pawn') v *= Math.max(0.15, 1 - pawns / 6);
        total += v; return v;
      });
      let r = Math.random() * total, unit = opts[opts.length - 1];
      for (let k = 0; k < opts.length; k++) { r -= w[k]; if (r <= 0) { unit = opts[k]; break; } }
      // place near the front, or on a tower in danger
      let at = spots[0], bs = -1e9;
      for (const i of spots) { const sc = -(dist[i] === Infinity ? 30 : dist[i]) + (threatened.has(i) ? 25 : 0) + Math.random(); if (sc > bs) { bs = sc; at = i; } }
      const deficit = want - st.army;
      let s = (deficit > 0 ? 6 + deficit * 12 : -10) + (threatened.size || intruders.size ? 25 : 0) + (pl.gold > 220 ? 15 : 0);
      cands.push({ kind: 'buy', unit, at, score: s + rnd() });
    }
  }
  // farms
  if (pl.gold >= BUILD.farm.cost + 5 && st.farms < Math.floor(st.land / 6)) {
    let at = -1, bs = -1e9;
    for (const i of placeSpots(state, pid, 'farm')) {
      if (enemy.cnt[i]) continue;
      let s = Math.random() + (dist[i] === Infinity ? 5 : Math.min(6, dist[i]));
      if (s > bs) { bs = s; at = i; }
    }
    if (at >= 0) cands.push({ kind: 'farm', at, score: (26 - st.farms * 2.5) * persona.farm + (state.round < 6 ? 8 : 0) + rnd() });
  }
  // harbour when the rest of the world is only reachable by sea
  const landReach = state.pieces.some(p => p.owner === pid && dist[p.y * COLS + p.x] !== Infinity);
  if (!landReach && pl.gold >= BUILD.harbor.cost && !state.tiles.some((t, i) => t.harbor && ownerOf(state, i) === pid)) {
    const hs = placeSpots(state, pid, 'harbor');
    if (hs.length) cands.push({ kind: 'harbor', at: hs[0], score: 60 });
  }
  if (!cands.length) return { kind: 'pass' };
  cands.sort((a, b) => b.score - a.score);
  if (diff.look > 0) {
    const top = cands.slice(0, diff.look);
    for (const a of top) {
      const sim = clone(state);
      applyAction(sim, a);
      if (sim.over && sim.winner === pid) { a.score += 2000; continue; }
      a.score -= bestReplyGain(sim, pid) * diff.lookW;
    }
    top.sort((a, b) => b.score - a.score);
    return top[0];
  }
  return cands[0];
}

return {
  COLS, ROWS, N, WATER, LAND, UNIT, UNIT_ORDER, BUILD, PLAYER_DEFS, DIFF, DOMINATION, XY, inb, nb4,
  newGame, genMap, buildOcc, movesForPiece, genAttacks, attackMap, ownerOf, captureFor, placeSpots,
  stats, incomeOf, landTotal, canBuy, canBuild, startTurn, endTurn, applyAction, legalActions, isLegal, aiChooseAction, clone,
};
})();
if (typeof module !== 'undefined') module.exports = Core;
