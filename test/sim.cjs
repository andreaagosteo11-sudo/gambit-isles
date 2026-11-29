// Rule checks + AI-vs-AI games for src/core.js
const fs = require('fs'), path = require('path');
const Core = new Function(fs.readFileSync(path.join(__dirname, '../src/core.js'), 'utf8') + '\nreturn Core;')();
const { COLS, N, WATER, LAND } = Core;
let fail = 0;
const assert = (c, msg) => { if (!c) { fail++; console.log('FAIL:', msg); } };

function invariants(st, tag) {
  const seen = new Set();
  for (const p of st.pieces) {
    const i = p.y * COLS + p.x;
    assert(!seen.has(i), `${tag}: two pieces on ${i}`); seen.add(i);
    assert(st.players[p.owner].alive, `${tag}: dead player's piece`);
  }
  for (const pl of st.players) assert(pl.gold >= 0, `${tag}: negative gold`);
  for (const t of st.tiles) if (t.t !== LAND) assert(t.prov === -1 && !t.tower && !t.farm && !t.harbor, `${tag}: water with stuff`);
  for (const pv of st.provs) assert(st.tiles[pv.tower].tower && st.tiles[pv.tower].prov === pv.id, `${tag}: tower mismatch`);
}

// ---- maps
const sizes = [], counts = {}; let maps = 0;
for (let s = 1; s <= 200; s++) for (const n of [2, 3, 4]) {
  const st = Core.newGame({ players: n, seed: s, aiAll: true }); maps++;
  invariants(st, 'map ' + s);
  counts[st.provs.length] = (counts[st.provs.length] || 0) + 1;
  st.provs.forEach(p => sizes.push(p.size));
  assert(st.provs.filter(p => p.owner >= 0).length === n, 'one home province each');
  const land = st.tiles.filter(t => t.t === LAND).length;
  assert(st.provs.reduce((a, p) => a + p.size, 0) === land, 'every land square is in a province');
}
const a = Core.newGame({ players: 4, seed: 5, aiAll: true }), b = Core.newGame({ players: 4, seed: 6, aiAll: true });
assert(JSON.stringify(a.tiles) !== JSON.stringify(b.tiles), 'different seeds give different maps');
console.log('maps', maps, 'provinces per map', counts, 'province size', Math.min(...sizes), '-', Math.max(...sizes));

// ---- rules
{
  const st = Core.newGame({ players: 2, seed: 11, aiAll: true });
  const me = st.players[0], pv = st.provs.find(p => p.owner < 0);
  const p = st.pieces.find(q => q.owner === 0);
  [p.x, p.y] = Core.XY(pv.tower);
  const cap = Core.captureFor(st, p);
  assert(cap && cap.prov === pv.id, 'piece on a free tower can capture');
  const before = Core.stats(st, 0).land;
  Core.applyAction(st, cap);
  assert(pv.owner === 0 && Core.stats(st, 0).land === before + pv.size, 'capture takes the whole province');
  Core.endTurn(st); Core.endTurn(st);
  const inc = Core.incomeOf(st, 0);
  assert(inc.total === inc.land - inc.upkeep, 'income = squares - upkeep');
}
{
  const st = Core.newGame({ players: 2, seed: 12, aiAll: true });
  const home = st.provs.find(p => p.owner === 0);
  st.players[0].gold = 100;
  const spot = Core.placeSpots(st, 0, 'farm')[0];
  Core.applyAction(st, { kind: 'farm', at: spot });
  assert(st.tiles[spot].farm && st.players[0].gold === 80, 'farm costs 20');
  // red takes our only province: we are out, farm razed
  st.cur = 1;
  const rp = st.pieces.find(q => q.owner === 1); [rp.x, rp.y] = Core.XY(home.tower);
  st.pieces = st.pieces.filter(q => !(q.owner === 0 && q.x === rp.x && q.y === rp.y));
  const ev = Core.applyAction(st, Core.captureFor(st, rp));
  assert(!st.tiles[spot].farm, 'captured province loses its farms');
  assert(ev.eliminated.length === 1 && !st.players[0].alive && st.over && st.winner === 1, 'losing last province eliminates');
}
{
  const st = Core.newGame({ players: 2, seed: 13, aiAll: true });
  st.players[0].gold = 0;
  for (let k = 0; k < 6; k++) { const i = Core.placeSpots(st, 0, 'pawn'); }
  const spots = st.provs.find(p => p.owner === 0).cells.filter(c => !st.pieces.some(q => q.y * COLS + q.x === c));
  spots.slice(0, 5).forEach(c => st.pieces.push({ id: st.nextId++, type: 'rook', owner: 0, x: c % COLS, y: (c / COLS) | 0 }));
  st.cur = 0; const r = Core.startTurn(st);
  assert(r.deserted.length > 0 && st.players[0].gold >= 0, 'unpaid upkeep makes pieces desert');
}
{
  const st = Core.newGame({ players: 2, seed: 14, aiAll: true });
  const pv = st.provs.find(p => p.owner === 0);
  const shore = pv.cells.find(c => Core.nb4(c).some(j => st.tiles[j].t === WATER));
  if (shore != null) {
    st.players[0].gold = 50; st.pieces = st.pieces.filter(q => q.owner !== 0);
    Core.applyAction(st, { kind: 'harbor', at: shore });
    const k = { id: st.nextId++, type: 'knight', owner: 0, x: shore % COLS, y: (shore / COLS) | 0 }; st.pieces.push(k);
    const sails = Core.movesForPiece(st, k).filter(m => m.kind === 'sail');
    assert(sails.length > 0, 'harbour lets a piece sail');
  }
}

// ---- AI games
const results = {}; let rounds = [], worst = 0, games = 0; const bought = {};
for (const players of [2, 3, 4]) for (const difficulty of ['easy', 'normal', 'hard']) for (let s = 0; s < 6; s++) {
  const st = Core.newGame({ players, difficulty, seed: 1000 + s * 17 + players, aiAll: true });
  let guard = 0;
  while (!st.over && guard++ < 3000) {
    const t0 = Date.now();
    const act = Core.aiChooseAction(st, st.cur);
    worst = Math.max(worst, Date.now() - t0);
    assert(Core.isLegal(st, act), `illegal AI action ${act.kind}`);
    if (act.kind === 'buy') bought[act.unit] = (bought[act.unit] || 0) + 1;
    if (act.kind === 'farm' || act.kind === 'harbor') bought[act.kind] = (bought[act.kind] || 0) + 1;
    Core.applyAction(st, act);
    invariants(st, `p${players} ${difficulty} s${s} r${st.round}`);
    if (!st.over) Core.endTurn(st);
  }
  games++;
  const key = `${players}p ${difficulty}`;
  results[key] = results[key] || { rounds: [] };
  results[key][st.reason] = (results[key][st.reason] || 0) + 1; results[key].rounds.push(st.round);
  rounds.push(st.round);
}
for (const [k, v] of Object.entries(results)) console.log(k.padEnd(10), JSON.stringify(v));
console.log('bought', JSON.stringify(bought));
console.log('games', games, 'avg rounds', (rounds.reduce((a, b) => a + b, 0) / rounds.length).toFixed(1), 'slowest AI ms', worst);
console.log(fail ? `${fail} FAILURES` : 'all checks passed');
process.exit(fail ? 1 : 0);
