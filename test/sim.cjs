// AI-vs-AI simulations + rule checks for core.js
const fs = require('fs'), path = require('path');
const Core = new Function(fs.readFileSync(path.join(__dirname, '../src/core.js'), 'utf8') + '\nreturn Core;')();
const { COLS, N, WATER, LAND, DOCK } = Core;
let fail = 0;
const assert = (c, msg) => { if (!c) { fail++; console.log('FAIL:', msg); } };

function invariants(st, tag) {
  const seen = new Set();
  for (const p of st.pieces) {
    const i = p.y * COLS + p.x;
    assert(!seen.has(i), `${tag}: two pieces on ${i}`); seen.add(i);
    assert(Core.inb(p.x, p.y), `${tag}: piece off board`);
    assert(st.players[p.owner].alive, `${tag}: dead player's piece`);
  }
  for (const pl of st.players) assert(pl.gold >= 0, `${tag}: negative gold`);
  for (const t of st.tiles) if (t.t !== LAND) assert(t.owner === -1 && !t.castle && !t.farm, `${tag}: water owned/built`);
}

// ---- map generator: many seeds
let castleCounts = {}, landCounts = [];
for (let s = 1; s <= 300; s++) {
  const tiles = Core.genMap(s);
  const c = tiles.filter(t => t.castle).length; castleCounts[c] = (castleCounts[c] || 0) + 1;
  landCounts.push(tiles.filter(t => t.t === LAND).length);
  assert(tiles.filter(t => t.t === DOCK).length === 4, `seed ${s}: 4 docks`);
}
console.log('castles per map:', castleCounts, 'land min/max', Math.min(...landCounts), Math.max(...landCounts));

// ---- rule spot checks on a hand-made board
function blank() {
  const st = Core.newGame({ players: 2, seed: 7, aiAll: true });
  st.tiles.forEach(t => { t.t = LAND; t.owner = -1; t.castle = false; t.farm = false; });
  st.pieces = []; st.nextId = 1; st.cur = 0;
  return st;
}
const add = (st, type, owner, x, y) => { const p = { id: st.nextId++, type, owner, x, y, lastFrom: -1 }; st.pieces.push(p); return p; };
const tos = mv => mv.map(m => m.to).sort((a, b) => a - b);
{
  const st = blank();
  const pw = add(st, 'pawn', 0, 5, 6);
  add(st, 'pawn', 1, 6, 5); add(st, 'pawn', 1, 5, 5);
  const mv = Core.movesForPiece(st, pw);
  assert(mv.some(m => m.to === 5 * COLS + 6 && m.cap), 'pawn captures diagonally');
  assert(!mv.some(m => m.to === 5 * COLS + 5), 'pawn cannot capture straight');
  assert(mv.filter(m => !m.cap).length === 3, 'pawn steps 3 free ways');
}
{
  const st = blank();
  const r = add(st, 'rook', 0, 1, 1);
  st.tiles[1 * COLS + 4].castle = true;
  st.tiles[1 * COLS + 7].t = WATER;
  const mv = Core.movesForPiece(st, r).filter(m => m.to < 2 * COLS);
  assert(Math.max(...mv.map(m => m.to % COLS)) === 4, 'rook stops on castle');
  const ev = Core.applyMove(st, mv.find(m => m.to === 1 * COLS + 4));
  assert(ev.painted.length === 3 && ev.castle, 'rook paints path and takes castle');
}
{
  const st = blank();
  for (let x = 0; x < COLS; x++) st.tiles[3 * COLS + x].t = WATER;
  st.tiles[3 * COLS + 2].t = DOCK;
  const k = add(st, 'knight', 0, 2, 3);
  const mv = Core.movesForPiece(st, k);
  const sails = mv.filter(m => m.kind === 'sail');
  assert(sails.length > 0 && sails.every(m => st.tiles[m.to].t !== LAND || m.path.length > 1), 'dock lets a piece sail');
  const out = sails.find(m => m.to === 3 * COLS + 6);
  Core.applyMove(st, out);
  const again = Core.movesForPiece(st, k);
  assert(again.every(m => m.kind === 'sail'), 'boat only sails');
  assert(again.some(m => st.tiles[m.to].t === LAND), 'boat can land');
}
{
  const st = blank();
  const c = add(st, 'catapult', 0, 5, 5);
  const e = add(st, 'rook', 1, 5, 8); add(st, 'pawn', 1, 5, 6);
  const mv = Core.movesForPiece(st, c);
  assert(mv.some(m => m.kind === 'shoot' && m.cap === e.id), 'catapult fires over a piece at range 3');
  assert(!mv.some(m => m.kind === 'shoot' && m.to === 6 * COLS + 5), 'catapult cannot fire at range 1');
}
{
  const st = blank();
  const w = add(st, 'wizard', 0, 5, 5);
  st.tiles[4 * COLS + 7].castle = true;
  const ev = Core.applyMove(st, Core.movesForPiece(st, w).find(m => m.to === 5 * COLS + 6));
  assert(ev.aura.length === 7, 'wizard aura paints 8 neighbours minus castle (got ' + ev.aura.length + ')');
}
{
  const st = blank();
  st.tiles[2 * COLS + 2].castle = true; st.tiles[2 * COLS + 2].owner = 1; st.tiles[2 * COLS + 2].capital = 1;
  st.tiles[2 * COLS + 9].castle = true; st.tiles[2 * COLS + 9].owner = 1;
  st.tiles[8 * COLS + 8].castle = true; st.tiles[8 * COLS + 8].owner = 0;
  add(st, 'pawn', 1, 9, 9);
  const k = add(st, 'knight', 0, 3, 4);
  const ev = Core.applyMove(st, Core.movesForPiece(st, k).find(m => m.to === 2 * COLS + 2));
  assert(ev.eliminated.length === 1 && !st.players[1].alive, 'taking the capital eliminates even with castles left');
  assert(st.tiles[2 * COLS + 9].owner === -1, 'fallen player castles go neutral');
  assert(st.over && st.winner === 0, 'last player standing wins');
}

// ---- full AI games
const results = {}; let rounds = [], worst = 0, games = 0;
const unitsBought = {};
for (const players of [2, 3, 4]) for (const difficulty of ['easy', 'normal', 'hard']) for (let s = 0; s < 8; s++) {
  const st = Core.newGame({ players, difficulty, seed: 1000 + s * 17 + players, aiAll: true });
  let guard = 0;
  while (!st.over && guard++ < 2000) {
    const pid = st.cur;
    for (let k = 0; k < 8; k++) { const a = Core.aiEconomyAction(st, pid); if (!a) break; Core.applyEconomy(st, pid, a); if (a.kind === 'recruit') unitsBought[a.type] = (unitsBought[a.type] || 0) + 1; }
    const t0 = Date.now();
    const mv = Core.aiChooseMove(st, pid);
    worst = Math.max(worst, Date.now() - t0);
    if (mv) {
      const legal = Core.legalMoves(st, pid).some(m => m.pid === mv.pid && m.to === mv.to && m.kind === mv.kind);
      assert(legal, 'AI move is legal');
      Core.applyMove(st, mv);
    }
    invariants(st, `p${players} ${difficulty} s${s} r${st.round}`);
    if (!st.over) Core.endTurn(st);
  }
  games++;
  const key = `${players}p ${difficulty}`;
  results[key] = results[key] || { castles: 0, last: 0, time: 0, rounds: [] };
  results[key][st.reason]++; results[key].rounds.push(st.round);
  rounds.push(st.round);
}
for (const [k, v] of Object.entries(results)) console.log(k.padEnd(12), 'castles', v.castles || 0, 'last', v.last || 0, 'time', v.time || 0, 'rounds', v.rounds.join(','));
console.log('units bought', unitsBought);
console.log('games', games, 'avg rounds', (rounds.reduce((a, b) => a + b, 0) / rounds.length).toFixed(1), 'slowest AI move ms', worst);
console.log(fail ? `${fail} FAILURES` : 'all checks passed');
