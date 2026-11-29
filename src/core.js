/* ===== Gambit Isles — rules, map generator and AI (no DOM) ===== */
const Core = (() => {
'use strict';
const COLS = 11, ROWS = 13, N = COLS * ROWS;
const WATER = 0, LAND = 1, DOCK = 2;

const UNIT = {
  pawn:     { name: 'Pawn',     cost: 2, value: 1, rule: 'Steps 1 square straight. Captures 1 square diagonally.' },
  knight:   { name: 'Knight',   cost: 4, value: 3, rule: 'Jumps in an L. Leaps over pieces and water.' },
  bishop:   { name: 'Bishop',   cost: 4, value: 3, rule: 'Slides diagonally, painting every square it crosses.' },
  rook:     { name: 'Rook',     cost: 5, value: 5, rule: 'Slides in straight lines, painting every square it crosses.' },
  wizard:   { name: 'Wizard',   cost: 6, value: 4, rule: 'Steps 1 square any way. Wherever it lands, the 8 squares around it turn your colour.' },
  catapult: { name: 'Catapult', cost: 6, value: 4, rule: 'Steps 1 square straight. Or fires: knocks out an enemy 2 or 3 squares away in a straight line.' },
  queen:    { name: 'Queen',    cost: 9, value: 9, rule: 'Slides any direction, straight or diagonal.' },
};
const UNIT_ORDER = ['pawn', 'knight', 'bishop', 'rook', 'wizard', 'catapult', 'queen'];
const TECH = {
  bishop:   { cost: 5,  req: [] },
  rook:     { cost: 6,  req: [] },
  wizard:   { cost: 8,  req: ['bishop'] },
  catapult: { cost: 8,  req: ['rook'] },
  queen:    { cost: 12, req: ['bishop', 'rook'] },
};
const START_UNLOCKED = ['pawn', 'knight'];
const PLAYER_DEFS = [
  { name: 'You', color: 'green' },
  { name: 'Red', color: 'red' },
  { name: 'Purple', color: 'purple' },
  { name: 'Yellow', color: 'yellow' },
];
const STARTS = [[2, 10], [8, 2], [2, 2], [8, 10]];
const ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const KING = ORTH.concat(DIAG);
const KNIGHT = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];

const PERSONAS = [
  { key: 'balanced', aggr: 1.0, paint: 1.0, farm: 1.0, tech: ['bishop', 'rook', 'queen', 'catapult', 'wizard'],
    units: { pawn: 3, knight: 3, bishop: 2.5, rook: 2.5, wizard: 1.5, catapult: 1.5, queen: 2 } },
  { key: 'swarm', aggr: 1.15, paint: 1.3, farm: 0.8, tech: ['bishop', 'wizard', 'rook', 'queen', 'catapult'],
    units: { pawn: 6, knight: 4, bishop: 1.5, rook: 1, wizard: 2.5, catapult: 0.5, queen: 1 } },
  { key: 'builder', aggr: 0.85, paint: 1.0, farm: 1.4, tech: ['rook', 'catapult', 'bishop', 'queen', 'wizard'],
    units: { pawn: 2, knight: 2, bishop: 2, rook: 3, wizard: 1, catapult: 3, queen: 3 } },
  { key: 'raider', aggr: 1.3, paint: 0.9, farm: 0.8, tech: ['bishop', 'rook', 'queen', 'wizard', 'catapult'],
    units: { pawn: 1.5, knight: 5, bishop: 3, rook: 2, wizard: 1, catapult: 1, queen: 3 } },
];
const DIFF = {
  easy:   { noise: 16, risk: 0.45, look: 0,  lookW: 0,    bonus: 0 },
  normal: { noise: 5,  risk: 0.9,  look: 6,  lookW: 0.8,  bonus: 0 },
  hard:   { noise: 1.5, risk: 1.0, look: 12, lookW: 0.95, bonus: 1 },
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

function mirrorPts(x, y) {
  const pts = [[x, y], [COLS - 1 - x, y], [x, ROWS - 1 - y], [COLS - 1 - x, ROWS - 1 - y]];
  const seen = new Set(), out = [];
  for (const [a, b] of pts) { const k = b * COLS + a; if (!seen.has(k)) { seen.add(k); out.push([a, b]); } }
  return out;
}

function landConnected(tiles) {
  let start = -1, total = 0;
  for (let i = 0; i < N; i++) if (tiles[i].t === LAND) { total++; if (start < 0) start = i; }
  if (start < 0) return false;
  const seen = new Uint8Array(N), q = [start]; seen[start] = 1; let c = 1;
  while (q.length) {
    const [x, y] = XY(q.pop());
    for (const [dx, dy] of ORTH) {
      const nx = x + dx, ny = y + dy; if (!inb(nx, ny)) continue;
      const j = ny * COLS + nx;
      if (!seen[j] && tiles[j].t === LAND) { seen[j] = 1; c++; q.push(j); }
    }
  }
  return c === total;
}

function tryGen(rnd) {
  const tiles = [];
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const border = x === 0 || y === 0 || x === COLS - 1 || y === ROWS - 1;
    tiles.push({ t: border ? WATER : LAND, owner: -1, castle: false, farm: false });
  }
  const reserved = new Set();
  const reserve = (x, y) => { for (const [a, b] of mirrorPts(x, y)) reserved.add(b * COLS + a); };
  for (let y = 1; y <= 3; y++) for (let x = 1; x <= 3; x++) reserve(x, y);
  reserve(5, 6);
  // lakes and channels, mirrored into all four quarters
  const blobs = 2 + Math.floor(rnd() * 2);
  for (let b = 0; b < blobs; b++) {
    let x = 1 + Math.floor(rnd() * 5), y = 1 + Math.floor(rnd() * 6);
    const len = 2 + Math.floor(rnd() * 3), cells = [];
    for (let k = 0; k < len * 4 && cells.length < len; k++) {
      if (!reserved.has(y * COLS + x) && !cells.some(c => c[0] === x && c[1] === y)) cells.push([x, y]);
      const [dx, dy] = ORTH[Math.floor(rnd() * 4)];
      x = Math.min(5, Math.max(1, x + dx)); y = Math.min(6, Math.max(1, y + dy));
    }
    const changed = [];
    for (const [cx, cy] of cells) for (const [a, b2] of mirrorPts(cx, cy)) {
      const i = b2 * COLS + a; if (tiles[i].t === LAND) { tiles[i].t = WATER; changed.push(i); }
    }
    if (!landConnected(tiles)) for (const i of changed) tiles[i].t = LAND;
  }
  let land = 0; for (const t of tiles) if (t.t === LAND) land++;
  if (land < 60 || land > 86) return null;
  // castles: one per start, one per quarter, one in the middle
  const castleAt = (x, y) => { for (const [a, b] of mirrorPts(x, y)) tiles[b * COLS + a].castle = true; };
  castleAt(2, 2); tiles[6 * COLS + 5].castle = true;
  const cands = [];
  for (let y = 1; y <= 5; y++) for (let x = 1; x <= 4; x++) {
    const i = y * COLS + x;
    if (tiles[i].t !== LAND || reserved.has(i)) continue;
    if (Math.abs(x - 2) + Math.abs(y - 2) < 3) continue;
    if (Math.max(Math.abs(x - 5), Math.abs(y - 6)) < 2) continue;
    let ln = 0; for (const [dx, dy] of ORTH) if (tiles[(y + dy) * COLS + x + dx].t === LAND) ln++;
    if (ln < 2) continue;
    cands.push([x, y]);
  }
  if (!cands.length) return null;
  const [qx, qy] = cands[Math.floor(rnd() * cands.length)];
  castleAt(qx, qy);
  // harbour near each home, on water that reaches the open sea
  const sea = new Uint8Array(N), q = [0]; sea[0] = 1;
  while (q.length) {
    const [x, y] = XY(q.pop());
    for (const [dx, dy] of ORTH) {
      const nx = x + dx, ny = y + dy; if (!inb(nx, ny)) continue;
      const j = ny * COLS + nx; if (!sea[j] && tiles[j].t === WATER) { sea[j] = 1; q.push(j); }
    }
  }
  const docks = [];
  for (let y = 0; y <= 5; y++) for (let x = 0; x <= 4; x++) {
    const i = y * COLS + x; if (tiles[i].t !== WATER || !sea[i]) continue;
    let landN = 0;
    for (const [dx, dy] of ORTH) { const nx = x + dx, ny = y + dy; if (inb(nx, ny) && tiles[ny * COLS + nx].t === LAND) landN++; }
    if (landN !== 1) continue;
    const d = Math.max(Math.abs(x - 2), Math.abs(y - 2));
    if (d < 2 || d > 4) continue;
    if ((x === 0 && y === 0)) continue;
    docks.push([x, y]);
  }
  if (!docks.length) return null;
  const [hx, hy] = docks[Math.floor(rnd() * docks.length)];
  for (const [a, b] of mirrorPts(hx, hy)) tiles[b * COLS + a].t = DOCK;
  return tiles;
}

function genMap(seed) {
  for (let attempt = 0; attempt < 400; attempt++) {
    const tiles = tryGen(mulberry32((seed >>> 0) * 31 + attempt * 7919 + 1));
    if (tiles) return tiles;
  }
  throw new Error('Could not build a map');
}

function addPiece(state, type, owner, x, y) {
  const p = { id: state.nextId++, type, owner, x, y, lastFrom: -1 };
  state.pieces.push(p);
  return p;
}

function newGame(opts = {}) {
  const n = Math.max(2, Math.min(4, opts.players || 4));
  const seed = opts.seed != null ? opts.seed >>> 0 : (Math.random() * 4294967296) >>> 0;
  const rnd = mulberry32(seed ^ 0x9e3779b9);
  const state = {
    v: 1, seed, tiles: genMap(seed), pieces: [], players: [], cur: 0, round: 1, nextId: 1,
    moved: false, winner: -1, over: false, difficulty: opts.difficulty || 'normal', maxRounds: 60,
    lastMove: null, aiAll: !!opts.aiAll,
  };
  const personas = PERSONAS.map((p, i) => i).sort(() => rnd() - 0.5);
  for (let i = 0; i < n; i++) {
    const [cx, cy] = STARTS[i];
    state.players.push({
      id: i, name: PLAYER_DEFS[i].name, color: PLAYER_DEFS[i].color, ai: i !== 0 || state.aiAll,
      gold: 4, alive: true, unlocked: START_UNLOCKED.slice(), recruited: [], home: cy * COLS + cx,
      persona: personas[i % personas.length],
    });
    for (let y = cy - 1; y <= cy + 1; y++) for (let x = cx - 1; x <= cx + 1; x++) {
      const t = state.tiles[y * COLS + x]; if (t.t === LAND) t.owner = i;
    }
    state.tiles[cy * COLS + cx].capital = i;
    const sx = Math.sign(5 - cx), sy = Math.sign(6 - cy);
    state.tiles[(cy - sy) * COLS + (cx - sx)].farm = true;
    addPiece(state, 'knight', i, cx + sx, cy + sy);
    addPiece(state, 'pawn', i, cx + sx, cy);
    addPiece(state, 'pawn', i, cx, cy + sy);
  }
  startTurn(state);
  return state;
}

function buildOcc(state) {
  const o = new Array(N).fill(null);
  for (const p of state.pieces) o[p.y * COLS + p.x] = p;
  return o;
}
const walkable = t => t.t !== WATER;

/* ---------- movement ---------- */
function genMoves(state, p, occ, out = []) {
  const tiles = state.tiles, from = p.y * COLS + p.x, here = tiles[from];
  const onWater = here.t === WATER, onDock = here.t === DOCK;
  const push = (kind, to, path, cap) => out.push({ pid: p.id, kind, from, to, path, cap: cap ? cap.id : 0 });
  const step = (dx, dy, canCap, canMove) => {
    const x = p.x + dx, y = p.y + dy; if (!inb(x, y)) return;
    const i = y * COLS + x; if (!walkable(tiles[i])) return;
    const o = occ[i];
    if (o) { if (canCap && o.owner !== p.owner) push('move', i, [i], o); }
    else if (canMove) push('move', i, [i], null);
  };
  const slide = ([dx, dy]) => {
    const path = []; let x = p.x, y = p.y;
    for (;;) {
      x += dx; y += dy; if (!inb(x, y)) return;
      const i = y * COLS + x, t = tiles[i]; if (!walkable(t)) return;
      path.push(i);
      const o = occ[i];
      if (o) { if (o.owner !== p.owner) push('move', i, path.slice(), o); return; }
      push('move', i, path.slice(), null);
      if (t.castle || t.t === DOCK) return;
    }
  };
  if (!onWater) {
    switch (p.type) {
      case 'pawn': for (const [dx, dy] of ORTH) step(dx, dy, false, true); for (const [dx, dy] of DIAG) step(dx, dy, true, false); break;
      case 'knight': for (const [dx, dy] of KNIGHT) step(dx, dy, true, true); break;
      case 'wizard': for (const [dx, dy] of KING) step(dx, dy, true, true); break;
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
  if (onWater || onDock) {
    for (const [dx, dy] of ORTH) {
      const path = []; let x = p.x, y = p.y;
      for (let k = 1; ; k++) {
        x += dx; y += dy; if (!inb(x, y)) break;
        const i = y * COLS + x, t = tiles[i], o = occ[i];
        if (t.t === WATER) {
          path.push(i);
          if (o) { if (o.owner !== p.owner) push('sail', i, path.slice(), o); break; }
          push('sail', i, path.slice(), null);
          continue;
        }
        if (k === 1 && onDock) break;
        path.push(i);
        if (o) { if (o.owner !== p.owner) push('sail', i, path.slice(), o); break; }
        push('sail', i, path.slice(), null);
        break;
      }
    }
  }
  return out;
}

// Squares a piece could capture on next turn (for threat maps).
function genAttacks(state, p, occ, cb) {
  const tiles = state.tiles, here = tiles[p.y * COLS + p.x];
  const onWater = here.t === WATER, onDock = here.t === DOCK;
  const at = (x, y) => { if (inb(x, y) && walkable(tiles[y * COLS + x])) cb(y * COLS + x); };
  const ray = ([dx, dy]) => {
    let x = p.x, y = p.y;
    for (;;) {
      x += dx; y += dy; if (!inb(x, y)) return;
      const i = y * COLS + x, t = tiles[i]; if (!walkable(t)) return;
      cb(i);
      if (occ[i] || t.castle || t.t === DOCK) return;
    }
  };
  if (!onWater) {
    switch (p.type) {
      case 'pawn': for (const [dx, dy] of DIAG) at(p.x + dx, p.y + dy); break;
      case 'knight': for (const [dx, dy] of KNIGHT) at(p.x + dx, p.y + dy); break;
      case 'wizard': for (const [dx, dy] of KING) at(p.x + dx, p.y + dy); break;
      case 'bishop': DIAG.forEach(ray); break;
      case 'rook': ORTH.forEach(ray); break;
      case 'queen': KING.forEach(ray); break;
    }
  }
  if (p.type === 'catapult') for (const [dx, dy] of ORTH) for (const d of [2, 3]) { const x = p.x + dx * d, y = p.y + dy * d; if (inb(x, y)) cb(y * COLS + x); }
  if (onWater || onDock) {
    for (const [dx, dy] of ORTH) {
      let x = p.x, y = p.y;
      for (let k = 1; ; k++) {
        x += dx; y += dy; if (!inb(x, y)) break;
        const i = y * COLS + x, t = tiles[i];
        if (t.t === WATER) { cb(i); if (occ[i]) break; continue; }
        if (!(k === 1 && onDock)) cb(i);
        break;
      }
    }
  }
}

function legalMoves(state, pid) {
  const occ = buildOcc(state), out = [];
  for (const p of state.pieces) if (p.owner === pid) genMoves(state, p, occ, out);
  return out;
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
  let castles = 0, farms = 0, land = 0;
  for (const t of state.tiles) if (t.t === LAND && t.owner === pid) { land++; if (t.castle) castles++; if (t.farm) farms++; }
  return { castles, farms, land };
}
function incomeOf(state, pid) {
  const s = stats(state, pid);
  const p = state.players[pid];
  const bonus = p.ai && !state.aiAll ? DIFF[state.difficulty].bonus : 0;
  return { ...s, landGold: Math.floor(s.land / 8), bonus, total: s.castles * 2 + s.farms + Math.floor(s.land / 8) + bonus };
}
const castleTotal = state => state.tiles.reduce((n, t) => n + (t.castle ? 1 : 0), 0);
const castlesNeeded = () => HOLD_TO_WIN;
function farmCost(state, pid) { return 3 + stats(state, pid).farms; }

function canRecruit(state, pid, type, i) {
  const p = state.players[pid], t = state.tiles[i];
  if (!p || state.cur !== pid || state.over) return 'Not your turn';
  if (!p.unlocked.includes(type)) return 'Research it first';
  if (!t.castle || t.owner !== pid) return 'Recruit at your own castle';
  if (state.pieces.some(q => q.y * COLS + q.x === i)) return 'Castle is occupied';
  if (p.recruited.includes(i)) return 'This castle already recruited this turn';
  if (p.gold < UNIT[type].cost) return 'Not enough gold';
  return '';
}
function recruit(state, pid, type, i) {
  if (canRecruit(state, pid, type, i)) return null;
  const pl = state.players[pid];
  pl.gold -= UNIT[type].cost; pl.recruited.push(i);
  const [x, y] = XY(i);
  return addPiece(state, type, pid, x, y);
}
function canBuildFarm(state, pid, i) {
  const t = state.tiles[i], p = state.players[pid];
  if (state.cur !== pid || state.over) return 'Not your turn';
  if (t.t !== LAND || t.owner !== pid) return 'Build on your own land';
  if (t.castle || t.farm) return 'Square already has a building';
  if (state.pieces.some(q => q.y * COLS + q.x === i)) return 'Move the piece off first';
  if (p.gold < farmCost(state, pid)) return 'Not enough gold';
  return '';
}
function buildFarm(state, pid, i) {
  if (canBuildFarm(state, pid, i)) return false;
  state.players[pid].gold -= farmCost(state, pid);
  state.tiles[i].farm = true;
  return true;
}
function techState(state, pid, tech) {
  const p = state.players[pid];
  if (p.unlocked.includes(tech)) return 'done';
  if (!TECH[tech].req.every(r => p.unlocked.includes(r))) return 'locked';
  return p.gold >= TECH[tech].cost ? 'ready' : 'poor';
}
function research(state, pid, tech) {
  if (state.cur !== pid || techState(state, pid, tech) !== 'ready') return false;
  state.players[pid].gold -= TECH[tech].cost;
  state.players[pid].unlocked.push(tech);
  return true;
}

/* ---------- turns ---------- */
const HOLD_TO_WIN = 6;
function startTurn(state) {
  const p = state.players[state.cur];
  if (stats(state, p.id).castles >= HOLD_TO_WIN) {
    state.winner = p.id; state.over = true; state.reason = 'castles';
    return null;
  }
  const inc = incomeOf(state, p.id);
  p.gold += inc.total; p.recruited = []; state.moved = false;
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
function score(state, pid) { const s = stats(state, pid); return s.castles * 1000 + s.land; }
function finishByScore(state) {
  const alive = state.players.filter(p => p.alive);
  alive.sort((a, b) => score(state, b.id) - score(state, a.id));
  state.winner = alive[0].id; state.over = true; state.reason = 'time';
}
function checkWin(state) {
  const alive = state.players.filter(p => p.alive);
  if (alive.length === 1) { state.winner = alive[0].id; state.over = true; state.reason = 'last'; return; }
  if (!state.aiAll && !state.players[0].alive) {
    alive.sort((a, b) => score(state, b.id) - score(state, a.id));
    state.winner = alive[0].id; state.over = true; state.reason = 'fallen';
  }
}
function eliminate(state, pid, ev) {
  const pl = state.players[pid]; pl.alive = false; pl.gold = 0;
  const gone = state.pieces.filter(q => q.owner === pid);
  state.pieces = state.pieces.filter(q => q.owner !== pid);
  const tiles = [];
  state.tiles.forEach((t, i) => { if (t.owner === pid) { t.owner = -1; tiles.push(i); } });
  ev.eliminated.push({ pid, pieces: gone, tiles });
}

function applyMove(state, mv) {
  const occ = buildOcc(state);
  const p = state.pieces.find(q => q.id === mv.pid);
  const ev = { kind: mv.kind, pid: p.id, owner: p.owner, type: p.type, from: mv.from, to: mv.to, path: mv.path,
    captured: null, painted: [], aura: [], castle: null, eliminated: [] };
  if (mv.cap) {
    const c = state.pieces.find(q => q.id === mv.cap);
    if (c) { ev.captured = { ...c }; state.pieces = state.pieces.filter(q => q.id !== c.id); }
  }
  if (mv.kind !== 'shoot') {
    p.lastFrom = mv.from;
    [p.x, p.y] = XY(mv.to);
    const destT = state.tiles[mv.to], prevDest = destT.owner;
    for (const i of mv.path) {
      const t = state.tiles[i];
      if (t.t !== LAND || t.owner === p.owner) continue;
      ev.painted.push({ i, prev: t.owner }); t.owner = p.owner;
    }
    if (p.type === 'wizard' && mv.kind === 'move') {
      const [x0, y0] = XY(mv.to);
      for (const [dx, dy] of KING) {
        const x = x0 + dx, y = y0 + dy; if (!inb(x, y)) continue;
        const j = y * COLS + x, t = state.tiles[j], o = occ[j];
        if (t.t !== LAND || t.castle || t.owner === p.owner) continue;
        if (o && o.owner !== p.owner && o.id !== mv.cap) continue;
        ev.aura.push({ i: j, prev: t.owner }); t.owner = p.owner;
      }
    }
    if (destT.castle && destT.t === LAND && prevDest !== p.owner) {
      ev.castle = { i: mv.to, prev: prevDest, capital: destT.capital != null ? destT.capital : -1 };
      const fallen = destT.capital;
      if (fallen != null && fallen !== p.owner && state.players[fallen] && state.players[fallen].alive) {
        delete destT.capital;
        ev.plunder = state.players[fallen].gold;
        state.players[p.owner].gold += ev.plunder;
        eliminate(state, fallen, ev);
      }
    }
  }
  state.moved = true;
  state.lastMove = { from: mv.from, to: mv.to, owner: p.owner, kind: mv.kind };
  checkWin(state);
  ev.over = state.over;
  return ev;
}

function clone(state) {
  return {
    ...state,
    tiles: state.tiles.map(t => ({ ...t })),
    pieces: state.pieces.map(p => ({ ...p })),
    players: state.players.map(p => ({ ...p, unlocked: p.unlocked.slice(), recruited: p.recruited.slice() })),
  };
}

/* ---------- AI ---------- */
function castleDistances(state, pid) {
  // BFS (8-way) over walkable squares from every castle this player does not own
  const dist = new Float32Array(N).fill(Infinity), q = [];
  state.tiles.forEach((t, i) => { if (t.castle && t.owner !== pid) { dist[i] = 0; q.push(i); } });
  for (let h = 0; h < q.length; h++) {
    const i = q[h], [x, y] = XY(i);
    for (const [dx, dy] of KING) {
      const nx = x + dx, ny = y + dy; if (!inb(nx, ny)) continue;
      const j = ny * COLS + nx;
      if (dist[j] !== Infinity || !walkable(state.tiles[j])) continue;
      dist[j] = dist[i] + 1; q.push(j);
    }
  }
  return dist;
}

function bestReplyGain(st, pid) {
  // biggest thing any rival can take from pid on their next move
  const occ = buildOcc(st);
  let best = 0;
  const myCastles = st.tiles.reduce((n, t) => n + (t.castle && t.owner === pid ? 1 : 0), 0);
  const holding = myCastles >= HOLD_TO_WIN;
  for (const e of st.pieces) {
    if (e.owner === pid || !st.players[e.owner].alive) continue;
    for (const mv of genMoves(st, e, occ)) {
      let g = 0;
      if (mv.cap) { const c = occ[mv.to]; if (c && c.owner === pid) g += UNIT[c.type].value * 10; }
      const t = st.tiles[mv.to];
      if (mv.kind !== 'shoot' && t.castle && t.owner === pid) g += t.capital === pid ? 500 : holding ? 120 : 55;
      if (g > best) best = g;
    }
  }
  return best;
}

function aiChooseMove(state, pid) {
  const pl = state.players[pid], persona = PERSONAS[pl.persona], diff = DIFF[state.difficulty] || DIFF.normal;
  const occ = buildOcc(state);
  const moves = [];
  for (const p of state.pieces) if (p.owner === pid) genMoves(state, p, occ, moves);
  if (!moves.length) return null;
  const enemy = attackMap(state, occ, q => q.owner !== pid);
  const mine = attackMap(state, occ, q => q.owner === pid);
  const dist = castleDistances(state, pid);
  const byId = new Map(state.pieces.map(p => [p.id, p]));
  const castleCount = {};
  state.tiles.forEach(t => { if (t.castle && t.owner >= 0) castleCount[t.owner] = (castleCount[t.owner] || 0) + 1; });
  // enemy pieces that threaten one of my castles
  const threats = new Set(), threatsCapital = new Set();
  for (const e of state.pieces) {
    if (e.owner === pid) continue;
    genAttacks(state, e, occ, i => {
      const t = state.tiles[i];
      if (t.castle && t.owner === pid) { threats.add(e.id); if (t.capital === pid) threatsCapital.add(e.id); }
    });
  }
  const capIdx = state.tiles.findIndex(t => t.capital === pid);
  const guardZone = new Set();
  if (capIdx >= 0) {
    const [cx, cy] = XY(capIdx);
    for (let y = cy - 2; y <= cy + 2; y++) for (let x = cx - 2; x <= cx + 2; x++) if (inb(x, y)) guardZone.add(y * COLS + x);
  }
  const guards = state.pieces.filter(q => q.owner === pid && guardZone.has(q.y * COLS + q.x)).length;
  const selfAtk = new Map();
  const selfSet = p => {
    let s = selfAtk.get(p.id);
    if (!s) { s = new Set(); genAttacks(state, p, occ, i => s.add(i)); selfAtk.set(p.id, s); }
    return s;
  };
  for (const mv of moves) {
    const p = byId.get(mv.pid), val = UNIT[p.type].value;
    let s = 0;
    const cap = mv.cap ? byId.get(mv.cap) : null;
    if (cap) { s += UNIT[cap.type].value * 10; if (threats.has(cap.id)) s += threatsCapital.has(cap.id) ? 120 : 45; }
    if (mv.kind === 'shoot') { mv.score = s + 2 + Math.random() * diff.noise; continue; }
    const t = state.tiles[mv.to];
    if (t.castle && t.owner !== pid) {
      if (t.capital != null && t.capital !== pid && state.players[t.capital] && state.players[t.capital].alive) s += 160;
      else if (t.owner < 0) s += 42;
      else { s += 62; if ((castleCount[t.owner] || 0) >= HOLD_TO_WIN) s += 200; }
      if ((castleCount[pid] || 0) + 1 >= HOLD_TO_WIN) s += 30;
    }
    if (guardZone.has(mv.from) && !guardZone.has(mv.to) && guards <= 1 && state.round > 2) s -= 6;
    if (!guardZone.has(mv.from) && guardZone.has(mv.to) && guards === 0) s += 4;
    let paint = 0;
    for (const i of mv.path) {
      const ti = state.tiles[i]; if (ti.t !== LAND || ti.owner === pid) continue;
      paint += (ti.owner < 0 ? 1 : 1.7) + (ti.farm ? 4 : 0);
    }
    if (p.type === 'wizard' && mv.kind === 'move') {
      const [x0, y0] = XY(mv.to);
      for (const [dx, dy] of KING) {
        const x = x0 + dx, y = y0 + dy; if (!inb(x, y)) continue;
        const ti = state.tiles[y * COLS + x];
        if (ti.t === LAND && !ti.castle && ti.owner !== pid) paint += (ti.owner < 0 ? 0.8 : 1.4) + (ti.farm ? 4 : 0);
      }
    }
    s += paint * persona.paint;
    const atk = enemy.cnt[mv.to] > 0;
    if (atk) {
      let loss = val * 10;
      const defenders = mine.cnt[mv.to] - (selfSet(p).has(mv.to) ? 1 : 0);
      if (defenders > 0) loss = Math.max(loss * 0.25, loss - enemy.minV[mv.to] * 8);
      s -= loss * diff.risk;
    }
    if (enemy.cnt[mv.from] > 0 && !atk) s += val * 6 * diff.risk;
    const d0 = dist[mv.from], d1 = dist[mv.to];
    if (d0 !== Infinity && d1 !== Infinity) s += (d0 - d1) * 2.2 * persona.aggr;
    if (mv.to === p.lastFrom) s -= 3;
    if (state.tiles[mv.to].t === WATER) s -= 1.5;
    s += Math.random() * diff.noise;
    mv.score = s;
  }
  moves.sort((a, b) => b.score - a.score);
  if (diff.look > 0) {
    const top = moves.slice(0, diff.look);
    for (const mv of top) {
      const st = clone(state);
      const ev = applyMove(st, mv);
      if (st.over && st.winner === pid) { mv.score += 1000; continue; }
      if (st.players[pid] && !st.players[pid].alive) { mv.score -= 1000; continue; }
      mv.score -= bestReplyGain(st, pid) * diff.lookW;
      if (ev.eliminated.length) mv.score += 40;
    }
    top.sort((a, b) => b.score - a.score);
    return top[0];
  }
  return moves[0];
}

function pickUnit(state, pid) {
  const pl = state.players[pid], persona = PERSONAS[pl.persona];
  const opts = pl.unlocked.filter(u => UNIT[u].cost <= pl.gold);
  if (!opts.length) return null;
  // late game: prefer stronger units when rich
  let total = 0; const w = opts.map(u => { const v = persona.units[u] * (1 + (pl.gold > 10 ? UNIT[u].cost / 6 : 0)); total += v; return v; });
  let r = Math.random() * total;
  for (let k = 0; k < opts.length; k++) { r -= w[k]; if (r <= 0) return opts[k]; }
  return opts[opts.length - 1];
}

function aiEconomyAction(state, pid) {
  const pl = state.players[pid], persona = PERSONAS[pl.persona];
  const occ = buildOcc(state);
  const st = stats(state, pid);
  const army = state.pieces.filter(p => p.owner === pid).length;
  const wantArmy = 3 + Math.min(10, state.round * 0.3) + st.castles;
  const enemy = attackMap(state, occ, q => q.owner !== pid);
  const underThreat = state.tiles.some((t, i) => t.castle && t.owner === pid && enemy.cnt[i] > 0);
  // research
  const next = PERSONAS[pl.persona].tech.find(t => !pl.unlocked.includes(t) && TECH[t].req.every(r => pl.unlocked.includes(r)));
  if (next && !underThreat && state.round >= 3 && army >= 3 && pl.gold >= TECH[next].cost + 2 && Math.random() < 0.75)
    return { kind: 'research', tech: next };
  // farm
  const fc = farmCost(state, pid);
  if (!underThreat && pl.gold >= fc && st.farms < 2 + st.castles * 2 && (army >= wantArmy * 0.6 || st.farms < 2) && Math.random() < 0.6 * persona.farm) {
    let best = -1, bestS = -1e9;
    state.tiles.forEach((t, i) => {
      if (t.t !== LAND || t.owner !== pid || t.castle || t.farm || occ[i] || enemy.cnt[i]) return;
      const [x, y] = XY(i); let s = Math.random();
      for (const [dx, dy] of KING) { const nx = x + dx, ny = y + dy; if (!inb(nx, ny)) continue; const n = state.tiles[ny * COLS + nx]; if (n.owner === pid) s += 1; if (n.castle && n.owner === pid) s += 1.5; if (n.owner >= 0 && n.owner !== pid) s -= 3; }
      if (s > bestS) { bestS = s; best = i; }
    });
    if (best >= 0) return { kind: 'farm', i: best };
  }
  // recruit
  if (army < 16 || underThreat) {
    const castles = [];
    state.tiles.forEach((t, i) => { if (t.castle && t.owner === pid && !occ[i] && !pl.recruited.includes(i)) castles.push(i); });
    castles.sort((a, b) => enemy.cnt[b] - enemy.cnt[a]);
    if (castles.length && (army < wantArmy || pl.gold >= 9 || underThreat)) {
      const type = pickUnit(state, pid);
      if (type) return { kind: 'recruit', i: castles[0], type };
    }
  }
  return null;
}

function applyEconomy(state, pid, a) {
  if (a.kind === 'research') return research(state, pid, a.tech);
  if (a.kind === 'farm') return buildFarm(state, pid, a.i);
  if (a.kind === 'recruit') return recruit(state, pid, a.type, a.i);
  return false;
}

return {
  COLS, ROWS, N, WATER, LAND, DOCK, UNIT, UNIT_ORDER, TECH, PLAYER_DEFS, DIFF, XY, inb,
  newGame, genMap, buildOcc, legalMoves, movesForPiece, genAttacks, attackMap, applyMove,
  stats, incomeOf, castleTotal, castlesNeeded, farmCost, canRecruit, recruit, canBuildFarm, buildFarm,
  HOLD_TO_WIN, techState, research, startTurn, endTurn, aiChooseMove, aiEconomyAction, applyEconomy, clone,
};
})();
if (typeof module !== 'undefined') module.exports = Core;
