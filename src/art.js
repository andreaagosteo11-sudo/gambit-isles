/* ===== Gambit Isles — art: palettes, vector sprites drawn in a 100×100 box ===== */
const Art = (() => {
'use strict';
const INK = '#141a21';
const PAL = {
  green:   { name: 'Green',  light: '#a6d936', dark: '#8fc32d', piece: '#c3ea6c', shade: '#79ad22', css: '#a6d936' },
  red:     { name: 'Red',    light: '#fc6a57', dark: '#e35b49', piece: '#ff8e7b', shade: '#c9473a', css: '#fc6a57' },
  purple:  { name: 'Purple', light: '#a730c7', dark: '#9223b0', piece: '#cd6ceb', shade: '#741a8f', css: '#c45ce3' },
  yellow:  { name: 'Yellow', light: '#fcd24d', dark: '#f2b93b', piece: '#ffe14d', shade: '#d4a52c', css: '#fcd24d' },
  blue:    { name: 'Blue',   light: '#2f6fe4', dark: '#245ccc', piece: '#3f86ff', shade: '#1b46a6', css: '#4f8bff' },
  neutral: { name: 'Neutral', light: '#9e9f99', dark: '#888c86', piece: '#ece8d3', shade: '#bdb9a5', css: '#9e9f99' },
};
const WATER = ['#3fadde', '#309fd6'];

const circ = (cx, cy, r) => `M${cx - r} ${cy} A${r} ${r} 0 1 0 ${cx + r} ${cy} A${r} ${r} 0 1 0 ${cx - r} ${cy} Z`;
const rr = (x, y, w, h, r) => `M${x + r} ${y} L${x + w - r} ${y} Q${x + w} ${y} ${x + w} ${y + r} L${x + w} ${y + h - r} Q${x + w} ${y + h} ${x + w - r} ${y + h} L${x + r} ${y + h} Q${x} ${y + h} ${x} ${y + h - r} L${x} ${y + r} Q${x} ${y} ${x + r} ${y} Z`;
const star = (cx, cy, R, r) => {
  let d = '';
  for (let k = 0; k < 10; k++) {
    const a = -Math.PI / 2 + k * Math.PI / 5, q = k % 2 ? r : R;
    d += (k ? 'L' : 'M') + (cx + Math.cos(a) * q).toFixed(1) + ' ' + (cy + Math.sin(a) * q).toFixed(1) + ' ';
  }
  return d + 'Z';
};

const PIECES = {
  pawn: [
    { d: 'M31 84 C31 70 40 62 43 52 L57 52 C60 62 69 70 69 84 Z' },
    { d: rr(24, 79, 52, 12, 4) },
    { d: rr(35, 44, 30, 9, 3) },
    { d: circ(50, 30, 13) },
  ],
  rook: [
    { d: rr(22, 78, 56, 13, 4) },
    { d: 'M31 78 L34 44 L66 44 L69 78 Z' },
    { d: 'M39 61 L61 61', line: 1 },
    { d: rr(27, 37, 46, 9, 2) },
    { d: 'M27 38 L27 14 L37 14 L37 21 L45 21 L45 14 L55 14 L55 21 L63 21 L63 14 L73 14 L73 38 Z' },
  ],
  bishop: [
    { d: 'M19 91 Q19 82 30 82 L70 82 Q81 82 81 91 Z' },
    { d: 'M38 82 Q43 72 43 63 L57 63 Q57 72 62 82 Z' },
    { d: rr(35, 55, 30, 9, 3) },
    { d: 'M50 19 C35 28 30 44 37 55 L63 55 C70 44 65 28 50 19 Z' },
    { d: circ(50, 15, 6) },
    { d: 'M50 30 L50 46 M42 38 L58 38', line: 1 },
  ],
  knight: [
    { d: rr(24, 78, 56, 13, 4) },
    { d: 'M33 78 C31 69 37 62 45 57 C38 59 30 62 24 62 C18 62 14 57 17 51 L33 31 C37 25 43 21 49 20 L53 9 L60 19 C74 25 81 46 76 78 Z' },
    { d: 'M45 57 C52 57 57 62 58 70', line: 1 },
    { d: 'M62 24 C70 31 74 42 74 52', line: 1, lw: 3 },
    { d: circ(39, 35, 3.4), fill: 'ink', nostroke: 1 },
    { d: circ(21.5, 54.5, 2.1), fill: 'ink', nostroke: 1 },
  ],
  queen: [
    { d: rr(22, 78, 56, 13, 4) },
    { d: 'M32 78 L38 50 L62 50 L68 78 Z' },
    { d: rr(32, 44, 36, 9, 3) },
    { d: 'M31 46 L23 22 L36 33 L42 15 L50 30 L58 15 L64 33 L77 22 L69 46 Z' },
    { d: circ(23, 20, 4.5) }, { d: circ(42, 13, 4.5) }, { d: circ(58, 13, 4.5) }, { d: circ(77, 20, 4.5) },
  ],
  wizard: [
    { d: 'M13 80 A37 10 0 1 0 87 80 A37 10 0 1 0 13 80 Z' },
    { d: 'M30 79 C35 60 43 38 52 14 L71 27 L59 28 C61 46 65 63 70 79 Z' },
    { d: 'M32 69 C44 73 56 73 68 69 L69.6 77 C56 81 44 81 30.4 77 Z', fill: 'shade' },
    { d: star(48, 50, 8, 3.6), fill: '#fff4b8', lw: 3.5 },
  ],
  catapult: [
    { d: 'M41 66 L74 27', line: 1, lw: 14 },
    { d: 'M41 66 L74 27', line: 1, lw: 6.5, color: 'main' },
    { d: 'M45 64 L47 39 L55 39 L57 64 Z' },
    { d: rr(19, 61, 62, 12, 4) },
    { d: circ(77, 23, 9) },
    { d: circ(77, 21.5, 4.6), fill: '#7d7f86', lw: 3 },
    { d: circ(31, 80, 10.5) }, { d: circ(31, 80, 3.2), fill: 'ink', nostroke: 1 },
    { d: circ(69, 80, 10.5) }, { d: circ(69, 80, 3.2), fill: 'ink', nostroke: 1 },
  ],
};

const CASTLE = [
  { d: 'M34 90 Q32.5 66 36 44 L64 44 Q67.5 66 66 90 Q50 93 34 90 Z', fill: 'stone', lw: 5 },
  { d: 'M34.2 74 Q50 77.5 65.8 74', line: 1, lw: 2.6, color: '#6f716c' },
  { d: 'M34.4 80.5 Q50 84 65.6 80.5', line: 1, lw: 2.6, color: '#6f716c' },
  { d: 'M28 46 L28 24 Q28 19 33 19 L36 19 Q39 19 39 23 L39 27 L45 27 L45 23 Q45 19 48 19 L52 19 Q55 19 55 23 L55 27 L61 27 L61 23 Q61 19 64 19 L67 19 Q72 19 72 24 L72 46 Q50 50 28 46 Z', fill: 'stone', lw: 5 },
  { d: 'M33 31 Q50 34 67 31', line: 1, lw: 2.4, color: '#8d8f8a' },
  { d: 'M44.5 91 L44.5 85 Q50 78 55.5 85 L55.5 91.5 Z', fill: 'ink', nostroke: 1 },
  { d: rr(48, 55, 4.4, 10, 2.2), fill: 'ink', nostroke: 1 },
];
const FLAG = [
  { d: 'M69 19 L69 1', line: 1, lw: 4 },
  { d: 'M69 1.5 L90 7 L69 13 Z', fill: 'main', lw: 3.5 },
];
const CROWN = [{ d: 'M35 16 L33 3 L42 9 L50 0.5 L58 9 L67 3 L65 16 Z', fill: '#ffd447', lw: 3.6 }];
const HOUSE = [
  { d: rr(9, 55, 82, 39, 5), fill: '#6d421a', lw: 5.5 },
  ...[61, 69, 77, 85].map(y => ({ d: rr(16, y, 68, 4.8, 2.2), fill: '#f6ac3c', nostroke: 1 })),
  { d: 'M59 13 L66 13 L66 28 L59 28 Z', fill: '#cfccbb', lw: 5 },
  { d: 'M30 34 L70 34 L70 61 L30 61 Z', fill: '#f6efdc', lw: 5.5 },
  { d: 'M21 39 L50 11 L79 39 Z', fill: 'main', lw: 5.5 },
  { d: 'M38 61 L38 49 Q43 43 48 49 L48 61 Z', fill: '#8b5a2b', lw: 4 },
  { d: rr(55, 44, 9.5, 9.5, 1.5), fill: '#a6dcf7', lw: 3.6 },
];
const DOCK = [
  { d: rr(-8, 26, 92, 48, 4), fill: '#a8723f', lw: 5.5 },
  { d: 'M9 26 L9 74 M23 26 L23 74 M37 26 L37 74 M51 26 L51 74 M65 26 L65 74', line: 1, lw: 3, color: '#5f3c1c' },
  { d: circ(82, 25, 7.5), fill: '#6b4523', lw: 4 },
  { d: circ(82, 75, 7.5), fill: '#6b4523', lw: 4 },
];
const BOAT = [
  { d: 'M8 64 L92 64 L82 89 Q50 96 18 89 Z', fill: '#90592a', lw: 6 },
  { d: 'M14 69.5 L86 69.5', line: 1, lw: 3.4, color: '#c58d55' },
];
const ROCK = [{ d: circ(50, 50, 30), fill: '#8a8c92', lw: 9 }, { d: circ(42, 42, 9), fill: '#b5b7bc', nostroke: 1 }];

const cache = new Map();
const P = d => { let p = cache.get(d); if (!p) { p = new Path2D(d); cache.set(d, p); } return p; };

function paint(g, parts, col) {
  g.lineJoin = 'round'; g.lineCap = 'round';
  for (const part of parts) {
    const path = P(part.d);
    if (part.line) { g.strokeStyle = colour(g, part.color || 'ink', col); g.lineWidth = part.lw || 5; g.stroke(path); continue; }
    g.fillStyle = colour(g, part.fill || 'main', col); g.fill(path);
    if (!part.nostroke) { g.strokeStyle = INK; g.lineWidth = part.lw || 7; g.stroke(path); }
  }
}
function colour(g, k, col) {
  if (k === 'main') return col.piece;
  if (k === 'shade') return col.shade;
  if (k === 'ink') return INK;
  if (k === 'stone' || k === 'stone2') {
    const gr = g.createLinearGradient(27, 0, 73, 0);
    if (k === 'stone') { gr.addColorStop(0, '#f6f6f3'); gr.addColorStop(0.5, '#d3d4cf'); gr.addColorStop(1, '#8f918c'); }
    else { gr.addColorStop(0, '#dedfda'); gr.addColorStop(1, '#7c7e7a'); }
    return gr;
  }
  return k;
}

// Render a part list into an offscreen canvas of size px (square), with optional rotation.
function sprite(parts, col, px, opts = {}) {
  const c = document.createElement('canvas');
  c.width = c.height = Math.max(8, Math.round(px));
  const g = c.getContext('2d');
  const s = c.width / 100;
  g.setTransform(s, 0, 0, s, 0, 0);
  if (opts.rot) { g.translate(50, 50); g.rotate(opts.rot); g.translate(-50, -50); }
  if (opts.inset) { g.translate(50, 50); g.scale(opts.inset, opts.inset); g.translate(-50, -50); }
  for (const layer of [].concat(opts.layers || [parts])) paint(g, layer, col);
  return c;
}

return { INK, PAL, WATER, PIECES, CASTLE, FLAG, CROWN, HOUSE, DOCK, BOAT, ROCK, paint, sprite, circ, rr };
})();
