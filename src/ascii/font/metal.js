// The "metal" presentation face – designed on its own, NOT derived from the code face.
//
// Design language: hard, mechanical, angular.  Only vertical stems, horizontal bars and straight diagonals;
// every curve is a 45-degree cut corner; strokes are 2px; capitals only.  Glyphs live on a 10 x 14 grid (1px
// pixels, so diagonals stay crisp) and are placed at (1,2) inside the 12 x 20 cell, sharing the code face's
// baseline.  Small symbols are bitmaps: '*' is a 5-pixel x, '+' a 5-pixel plus.
//
// Stroke DSL:  'x,y>x,y>x,y; t:x,y>x,y'
//   - ';' separates polylines, '>' joins points, 't:' prefix = 1px stroke instead of 2px
//   - a point is the TOP-LEFT pixel of the stroke: a vertical at x covers x..x+1, a horizontal at y covers y..y+1
// Bitmap form: [topRow, 'row/row/...']  ('#' ink, 10 columns)

import { CELL_W, CELL_H } from './cellmetrics.js';

const S = {
  A: '0,13>5,0>7,0; 8,0>8,13; 3,8>8,8',
  B: '0,0>0,13; 0,0>6,0>8,2>8,4>6,6>0,6; 6,6>8,8>8,10>6,12>0,12',
  C: '8,3>8,0>2,0>0,2>0,10>2,12>8,12>8,9',
  D: '0,0>5,0>8,3>8,9>5,12>0,12>0,0',
  E: '9,0>0,0>0,12>9,12; 0,6>6,6',
  F: '9,0>0,0>0,13; 0,6>6,6',
  G: '8,3>8,0>2,0>0,2>0,10>2,12>8,12>8,6>4,6',
  H: '0,0>0,13; 8,0>8,13; 0,6>8,6',
  I: '2,0>7,0; 2,12>7,12; 4,0>4,13',
  J: '3,0>9,0; 8,0>8,10>6,12>2,12>0,10>0,8',
  K: '0,0>0,13; 8,0>2,6; 2,6>8,13',
  L: '0,0>0,12>9,12',
  M: '0,0>0,13; 8,0>8,13; 0,0>4,7; 8,0>4,7',
  N: '0,0>0,13; 8,0>8,13; 1,0>8,12',
  O: '2,0>6,0>8,2>8,10>6,12>2,12>0,10>0,2>2,0',
  P: '0,0>0,13; 0,0>6,0>8,2>8,4>6,6>0,6',
  Q: '2,0>6,0>8,2>8,10>6,12>2,12>0,10>0,2>2,0; 5,9>9,13',
  R: '0,0>0,13; 0,0>6,0>8,2>8,4>6,6>0,6; 4,7>8,13',
  S: '8,2>6,0>2,0>0,2>0,4>2,6>6,6>8,8>8,10>6,12>2,12>0,10',
  T: '0,0>9,0; 4,0>4,13',
  U: '0,0>0,10>2,12>6,12>8,10>8,0',
  V: '0,0>4,12; 8,0>4,12',
  W: '0,0>2,13; 8,0>6,13; t:2,13>4,6; t:6,13>4,6',
  X: '0,0>8,13; 8,0>0,13',
  Y: '0,0>4,6; 8,0>4,6; 4,6>4,13',
  Z: '0,0>9,0; 8,1>1,11; 0,12>9,12',

  0: '2,0>6,0>8,2>8,10>6,12>2,12>0,10>0,2>2,0; t:3,9>6,4',
  1: '1,3>5,0>5,13; 1,12>9,12',
  2: '0,2>2,0>6,0>8,2>8,4>0,11; 0,12>9,12',
  3: '0,0>6,0>8,2>8,4>6,6>8,8>8,10>6,12>0,12; 2,6>6,6',
  4: '7,0>0,8>9,8; 7,0>7,13',
  5: '9,0>0,0>0,5>6,5>8,7>8,10>6,12>0,12',
  6: '8,0>3,0>0,3>0,10>2,12>6,12>8,10>8,8>6,6>0,6',
  7: '0,0>9,0; 8,1>3,13',
  8: '2,0>6,0>8,2>8,4>6,6>2,6>0,4>0,2>2,0; 2,6>6,6>8,8>8,10>6,12>2,12>0,10>0,8>2,6',
  9: '2,0>6,0>8,2>8,10>6,12>0,12; 2,0>0,2>0,4>2,6>8,6',

  '!': '4,0>4,9; 4,12>4,13',
  '"': '2,0>2,4; 6,0>6,4',
  '#': '2,0>2,13; 6,0>6,13; 0,4>9,4; 0,9>9,9',
  $: '8,2>6,0>2,0>0,2>0,4>2,6>6,6>8,8>8,10>6,12>2,12>0,10; t:4,-1>4,14',
  '%': 't:0,0>3,0>3,3>0,3>0,0; t:6,10>9,10>9,13>6,13>6,10; 8,0>1,13',
  '&': '9,13>1,5>1,2>3,0>5,0>7,2>7,4>0,10>0,11>2,13>5,13>9,9',
  "'": '4,0>4,4',
  '(': '6,0>3,3>3,10>6,13',
  ')': '3,0>6,3>6,10>3,13',
  '/': '8,0>1,13',
  '\\': '1,0>8,13',
  '<': '7,3>2,7>7,11',
  '>': '2,3>7,7>2,11',
  '?': '0,2>2,0>6,0>8,2>8,4>4,7>4,9; 4,12>4,13',
  '@': '2,0>6,0>8,2>8,10>6,12>2,12>0,10>0,2>2,0; t:3,4>5,4>5,8>3,8>3,4',
  '[': '6,0>2,0>2,12>6,12',
  ']': '3,0>7,0>7,12>3,12',
  '{': '6,0>4,0>3,2>3,5>1,6>3,7>3,10>4,12>6,12',
  '}': '3,0>5,0>6,2>6,5>8,6>6,7>6,10>5,12>3,12',
  '^': '1,4>4,0>7,4',
  _: '0,16>9,16',
  '`': '3,0>5,3',
  '|': '4,0>4,15',
  '~': '0,8>2,6>4,6>6,8>8,6',
  '°': 't:2,0>6,0>6,4>2,4>2,0',
  '×': 't:2,4>7,9; t:7,4>2,9',
  '÷': '3,6>7,6; 4,2>5,3; 4,10>5,11',
};

const B = {
  '*': [4, '....#.#.../.....#..../....#.#...'],      // a tiny x of five pixels
  '+': [5, '.....#..../....###.../.....#....'],       // a five-pixel plus
  '-': [6, '...####.../...####...'],
  '=': [4, '..######../..######../........../........../..######../..######..'],
  '.': [12, '....##..../....##....'],
  ',': [12, '....##..../....##..../...##...../..#.......'],
  ':': [3, '....##..../....##..../........../........../........../........../........../....##..../....##....'],
  ';': [3, '....##..../....##..../........../........../........../........../........../....##..../....##..../...##...../..#.......'],
  '·': [6, '....##..../....##....'],
  '•': [5, '....##..../...####.../...####.../....##....'],
  ' ': [0, ''],
};

// ---------------------------------------------------------------- rasteriser
const OX = 1, OY = 2;

function plot(px, x, y) {
  x += OX; y += OY;
  if (x >= 0 && y >= 0 && x < CELL_W && y < CELL_H) px[y * CELL_W + x] = 1;
}

function line(px, x0, y0, x1, y1, thin) {
  const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  const steep = dy >= dx; // vertical-ish strokes get a 2px width, horizontal-ish a 2px height
  let err = dx - dy;
  let x = x0, y = y0;
  for (;;) {
    plot(px, x, y);
    if (!thin) { if (steep) plot(px, x + 1, y); else plot(px, x, y + 1); }
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x += sx; }
    if (e2 < dx) { err += dx; y += sy; }
  }
}

function strokes(px, def) {
  for (let seg of def.split(';')) {
    seg = seg.trim();
    if (!seg) continue;
    let thin = false;
    if (seg.startsWith('t:')) { thin = true; seg = seg.slice(2); }
    const pts = seg.split('>').map((p) => p.split(',').map(Number));
    if (pts.length === 1) { plot(px, pts[0][0], pts[0][1]); continue; }
    for (let i = 0; i + 1 < pts.length; i++) line(px, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], thin);
  }
}

function bitmap(px, [top, rows]) {
  if (!rows) return;
  rows.split('/').forEach((row, r) => { for (let x = 0; x < row.length; x++) if (row[x] === '#') plot(px, x, top + r); });
}

// accent stamps, in glyph-grid coordinates (rows -2,-1 sit above the capitals)
const ACCENT = {
  '̀': [[3, -2], [4, -2], [4, -1], [5, -1]],
  '́': [[6, -2], [7, -2], [5, -1], [6, -1]],
  '̂': [[4, -2], [5, -2], [3, -1], [6, -1]],
  '̈': [[3, -2], [4, -2], [6, -2], [7, -2], [3, -1], [4, -1], [6, -1], [7, -1]],
  '̃': [[2, -1], [3, -2], [4, -2], [5, -1], [6, -1], [7, -2]],
  '̊': [[4, -2], [5, -2], [3, -1], [6, -1], [4, 0], [5, 0]],
  '̧': [[4, 14], [5, 15], [4, 16]],
};

const cache = new Map();

/** 12x20 0/1 pixels for `ch` in the metal face, or null when this face has no dedicated design for it. */
export function metalGlyph(ch) {
  if (cache.has(ch)) return cache.get(ch);
  const px = new Uint8Array(CELL_W * CELL_H);
  let ok = true;
  const up = ch.toUpperCase();
  const base = up.length === 1 ? up : ch;
  if (S[base] !== undefined) strokes(px, S[base]);
  else if (B[base] !== undefined) bitmap(px, B[base]);
  else if (base === '¡' || base === '¿') {
    const tmp = new Uint8Array(px.length);
    strokes(tmp, S[base === '¡' ? '!' : '?']);
    for (let y = 0; y < 14; y++) for (let x = 0; x < CELL_W; x++) px[(OY + 13 - y) * CELL_W + x] = tmp[(OY + y) * CELL_W + x];
  } else {
    const nfd = base.normalize('NFD');
    if (nfd.length === 2 && S[nfd[0]] !== undefined && ACCENT[nfd[1]]) {
      strokes(px, S[nfd[0]]);
      for (const [x, y] of ACCENT[nfd[1]]) plot(px, x, y);
    } else ok = false;
  }
  const out = ok ? px : null;
  cache.set(ch, out);
  return out;
}
