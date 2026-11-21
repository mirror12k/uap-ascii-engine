// Rasterises the pixel glyph data into a single R8 atlas texture image.
//
// Cell = 12 x 20 atlas pixels. Fonts are stacked vertically; inside a font the 768 glyph slots are
// laid out 32 per row (see cp437.js).

import G, { ACCENTS, GLYPH_W, GLYPH_H } from './glyphs.js';
import {
  CP437, EXTRA_CHARS, LINE_CHAR_MASKS, LINE_BASE, GLYPH_COUNT, ATLAS_COLS, ATLAS_ROWS, PAGE_EXTRA,
  armsFromMask, TOFU_INDEX,
} from './cp437.js';

import { metalGlyph } from './metal.js';
import { CELL_W, CELL_H } from './cellmetrics.js';
export { CELL_W, CELL_H };
export const FONT = { CODE: 0, CODE_BOLD: 1, METAL: 2, METAL_BOLD: 3 };
export const FONT_NAMES = ['code', 'code-bold', 'metal', 'metal-bold'];
export const FONT_COUNT = 4;
export const ATLAS_W = ATLAS_COLS * CELL_W;
export const FONT_ATLAS_H = ATLAS_ROWS * CELL_H;
export const ATLAS_H = FONT_ATLAS_H * FONT_COUNT;

// --------------------------------------------------------------- 5x10 bitmaps
function parseDef(def) {
  const bm = new Uint8Array(GLYPH_W * GLYPH_H);
  const [top, rows] = def;
  rows.split('/').forEach((row, r) => {
    for (let x = 0; x < GLYPH_W; x++) if (row[x] === '#') bm[(top + r) * GLYPH_W + x] = 1;
  });
  return bm;
}

const bitmapCache = new Map();
/** 5x10 bitmap for a character (accents composed on the fly) or null if the font has no ink for it. */
export function glyphBitmap(ch) {
  if (bitmapCache.has(ch)) return bitmapCache.get(ch);
  let bm = null;
  if (G[ch]) bm = parseDef(G[ch]);
  else if (ch === '¡' || ch === '¿') {
    const src = parseDef(G[ch === '¡' ? '!' : '?']);
    bm = new Uint8Array(src.length);
    for (let y = 1; y <= 7; y++) for (let x = 0; x < GLYPH_W; x++) bm[y * GLYPH_W + x] = src[(8 - y) * GLYPH_W + x];
  } else {
    const nfd = ch.normalize('NFD');
    if (nfd.length === 2 && G[nfd[0]]) {
      bm = parseDef(G[nfd[0]]);
      const upper = nfd[0] !== nfd[0].toLowerCase();
      const mark = nfd[1];
      if (mark === '̧') { // cedilla
        bm[8 * GLYPH_W + 2] = 1; bm[9 * GLYPH_W + 1] = 1;
      } else if (ACCENTS[mark]) {
        const rows = ACCENTS[mark][upper ? 0 : 1].split('/');
        if (!upper && nfd[0] === 'i') for (let y = 0; y < 4; y++) for (let x = 0; x < GLYPH_W; x++) bm[y * GLYPH_W + x] = 0;
        const use = upper ? 1 : 2;
        for (let r = 0; r < use; r++) {
          const y = upper ? 0 : 1 + r;
          for (let x = 0; x < GLYPH_W; x++) bm[y * GLYPH_W + x] = rows[r][x] === '#' ? 1 : 0;
        }
      } else bm = null;
    }
  }
  bitmapCache.set(ch, bm);
  return bm;
}

// --------------------------------------------------------------- raster helpers
const newCell = () => new Uint8Array(CELL_W * CELL_H);
function rect(px, x0, y0, x1, y1) {
  for (let y = Math.max(0, y0); y < Math.min(CELL_H, y1); y++) {
    for (let x = Math.max(0, x0); x < Math.min(CELL_W, x1); x++) px[y * CELL_W + x] = 1;
  }
}
function clear(px, x0, y0, x1, y1) {
  for (let y = Math.max(0, y0); y < Math.min(CELL_H, y1); y++) {
    for (let x = Math.max(0, x0); x < Math.min(CELL_W, x1); x++) px[y * CELL_W + x] = 0;
  }
}
function shape(px, fn) {
  for (let y = 0; y < CELL_H; y++) for (let x = 0; x < CELL_W; x++) if (fn(x + 0.5, y + 0.5)) px[y * CELL_W + x] = 1;
}

// --------------------------------------------------------------- text fonts
function paintCode(bm, bold) {
  const px = newCell();
  for (let y = 0; y < GLYPH_H; y++) for (let x = 0; x < GLYPH_W; x++) if (bm[y * GLYPH_W + x]) rect(px, 1 + x * 2, y * 2, 3 + x * 2, y * 2 + 2);
  return bold ? dilate(px) : px;
}

/** Thicken by one pixel to the right and downwards. */
function dilate(px, down = true) {
  const out = px.slice();
  for (let y = 0; y < CELL_H; y++) {
    for (let x = 0; x < CELL_W; x++) {
      if (!px[y * CELL_W + x]) continue;
      if (x + 1 < CELL_W) out[y * CELL_W + x + 1] = 1;
      if (down && y + 1 < CELL_H) out[(y + 1) * CELL_W + x] = 1;
    }
  }
  return out;
}

// The "dead metal planet" face: capitals only, 45-degree cut corners on every convex corner.
function paintMetal(bm, bold) {
  const px = newCell();
  const on = (x, y) => x >= 0 && y >= 0 && x < GLYPH_W && y < GLYPH_H && bm[y * GLYPH_W + x] === 1;
  for (let y = 0; y < GLYPH_H; y++) {
    for (let x = 0; x < GLYPH_W; x++) {
      if (!on(x, y)) continue;
      const X = 1 + x * 2;
      const Y = y * 2;
      rect(px, X, Y, X + 2, Y + 2);
      const up = on(x, y - 1), dn = on(x, y + 1), lf = on(x - 1, y), rt = on(x + 1, y);
      if (!(up || dn || lf || rt)) continue; // diagonal-only connection: keep the full block
      if (!up && !lf && !on(x - 1, y - 1)) px[Y * CELL_W + X] = 0;
      if (!up && !rt && !on(x + 1, y - 1)) px[Y * CELL_W + X + 1] = 0;
      if (!dn && !lf && !on(x - 1, y + 1)) px[(Y + 1) * CELL_W + X] = 0;
      if (!dn && !rt && !on(x + 1, y + 1)) px[(Y + 1) * CELL_W + X + 1] = 0;
    }
  }
  // regular metal keeps hard 2px plates; bold adds a pixel to the right and below (3px plates)
  return bold ? dilate(px, true) : px;
}

function metalSource(ch) {
  const up = ch.toUpperCase();
  return up.length === 1 && glyphBitmap(up) ? up : ch;
}

// --------------------------------------------------------------- line art
const BAND_X = { 1: [5, 7], 2: [3, 9], 3: [4, 8] };
const BAND_Y = { 1: [9, 11], 2: [7, 13], 3: [8, 12] };

export function drawLines(mask) {
  const px = newCell();
  const { n, e, s, w } = armsFromMask(mask);
  const pv = [n, s].filter(Boolean); // perpendicular to horizontal arms
  const ph = [e, w].filter(Boolean); // perpendicular to vertical arms
  const loX = pv.length ? Math.min(...pv.map((t) => BAND_X[t][0])) : 6;
  const hiX = pv.length ? Math.max(...pv.map((t) => BAND_X[t][1])) : 6;
  const loY = ph.length ? Math.min(...ph.map((t) => BAND_Y[t][0])) : 10;
  const hiY = ph.length ? Math.max(...ph.map((t) => BAND_Y[t][1])) : 10;
  if (e) rect(px, loX, BAND_Y[e][0], CELL_W, BAND_Y[e][1]);
  if (w) rect(px, 0, BAND_Y[w][0], hiX, BAND_Y[w][1]);
  if (n) rect(px, BAND_X[n][0], 0, BAND_X[n][1], hiY);
  if (s) rect(px, BAND_X[s][0], loY, BAND_X[s][1], CELL_H);

  // carve the channel between the two strokes of every double arm
  const pvDouble = pv.includes(2);
  const phDouble = ph.includes(2);
  const hThrough = e === 2 && w === 2 && !pv.length;
  const vThrough = n === 2 && s === 2 && !ph.length;
  if (e === 2) clear(px, hThrough ? 0 : pvDouble ? 5 : pv.length ? hiX : 6, 9, CELL_W, 11);
  if (w === 2) clear(px, 0, 9, hThrough ? CELL_W : pvDouble ? 7 : pv.length ? loX : 6, 11);
  if (n === 2) clear(px, 5, 0, 7, vThrough ? CELL_H : phDouble ? 11 : ph.length ? loY : 10);
  if (s === 2) clear(px, 5, vThrough ? 0 : phDouble ? 9 : ph.length ? hiY : 10, 7, CELL_H);
  return px;
}

function drawRounded(which) {
  // which: 0 ╭ (E,S)  1 ╮ (W,S)  2 ╯ (W,N)  3 ╰ (E,N)
  const px = newCell();
  const R = 5;
  const east = which === 0 || which === 3;
  const south = which === 0 || which === 1;
  const cx = east ? 6 + R : 6 - R;      // arc centre x
  const cy = south ? 10 + R : 10 - R;   // arc centre y
  shape(px, (x, y) => {
    const insideX = east ? x <= cx : x >= cx;
    const insideY = south ? y <= cy : y >= cy;
    if (insideX && insideY) {
      const d = Math.hypot(x - cx, y - cy);
      return Math.abs(d - R) <= 1.0;
    }
    return false;
  });
  // straight stubs
  if (south) rect(px, 5, cy, 7, CELL_H); else rect(px, 5, 0, 7, cy);
  if (east) rect(px, cx, 9, CELL_W, 11); else rect(px, 0, 9, cx, 11);
  return px;
}

// --------------------------------------------------------------- blocks & shapes
const QUAD = { // [UL, UR, LL, LR]
  '▖': [0, 0, 1, 0], '▗': [0, 0, 0, 1], '▘': [1, 0, 0, 0], '▙': [1, 0, 1, 1], '▚': [1, 0, 0, 1],
  '▛': [1, 1, 1, 0], '▜': [1, 1, 0, 1], '▝': [0, 1, 0, 0], '▞': [0, 1, 1, 0], '▟': [0, 1, 1, 1],
};
const VEIGHT = { '▁': 3, '▂': 5, '▃': 8, '▅': 13, '▆': 15, '▇': 18 };
const HEIGHT = { '▏': 2, '▎': 3, '▍': 5, '▋': 8, '▊': 9, '▉': 11 };

const tri = (x, y, ax, ay, bx, by, cx, cy) => {
  const d1 = (x - bx) * (ay - by) - (ax - bx) * (y - by);
  const d2 = (x - cx) * (by - cy) - (bx - cx) * (y - cy);
  const d3 = (x - ax) * (cy - ay) - (cx - ax) * (y - ay);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
};

function drawSpecial(ch) {
  const px = newCell();
  switch (ch) {
    case '█': rect(px, 0, 0, 12, 20); return px;
    case '▀': rect(px, 0, 0, 12, 10); return px;
    case '▄': rect(px, 0, 10, 12, 20); return px;
    case '▌': rect(px, 0, 0, 6, 20); return px;
    case '▐': rect(px, 6, 0, 12, 20); return px;
    case '░':
      for (let y = 0; y < CELL_H; y++) for (let x = 0; x < CELL_W; x++) if ((x % 4 === 0 && y % 4 === 0) || (x % 4 === 2 && y % 4 === 2)) px[y * CELL_W + x] = 1;
      return px;
    case '▒': for (let y = 0; y < CELL_H; y++) for (let x = 0; x < CELL_W; x++) if ((x + y) % 2 === 0) px[y * CELL_W + x] = 1; return px;
    case '▓': for (let y = 0; y < CELL_H; y++) for (let x = 0; x < CELL_W; x++) if (!((x % 4 === 1 && y % 4 === 1) || (x % 4 === 3 && y % 4 === 3))) px[y * CELL_W + x] = 1; return px;
    case '●': shape(px, (x, y) => ((x - 6) / 4.6) ** 2 + ((y - 10) / 5.6) ** 2 <= 1); return px;
    case '○': case '◦': shape(px, (x, y) => { const d = ((x - 6) / 4.8) ** 2 + ((y - 10) / 5.8) ** 2; return d <= 1 && d >= 0.45; }); return px;
    case '◘':
      rect(px, 0, 0, 12, 20);
      for (let y = 0; y < CELL_H; y++) for (let x = 0; x < CELL_W; x++) if (((x + 0.5 - 6) / 3) ** 2 + ((y + 0.5 - 10) / 4) ** 2 <= 1) px[y * CELL_W + x] = 0;
      return px;
    case '◙': rect(px, 0, 0, 12, 20); clear(px, 4, 6, 8, 14); return px;
    case '◆': shape(px, (x, y) => Math.abs(x - 6) / 5.2 + Math.abs(y - 10) / 7 <= 1); return px;
    case '◇': shape(px, (x, y) => { const d = Math.abs(x - 6) / 5.2 + Math.abs(y - 10) / 7; return d <= 1 && d >= 0.62; }); return px;
    case '□': rect(px, 2, 5, 10, 15); clear(px, 4, 7, 8, 13); return px;
    case '■': rect(px, 2, 5, 10, 15); return px;
    case '▪': rect(px, 3, 7, 9, 13); return px;
    case '▫': rect(px, 3, 7, 9, 13); clear(px, 5, 9, 7, 11); return px;
    case '▶': case '►': shape(px, (x, y) => tri(x, y, 2, 3, 2, 17, 10, 10)); return px;
    case '◀': case '◄': shape(px, (x, y) => tri(x, y, 10, 3, 10, 17, 2, 10)); return px;
    case '▲': shape(px, (x, y) => tri(x, y, 6, 3, 1, 15, 11, 15)); return px;
    case '▼': shape(px, (x, y) => tri(x, y, 1, 5, 11, 5, 6, 17)); return px;
    case '◢': shape(px, (x, y) => tri(x, y, 12, 0, 12, 20, 0, 20)); return px;
    case '◣': shape(px, (x, y) => tri(x, y, 0, 0, 12, 20, 0, 20)); return px;
    case '◤': shape(px, (x, y) => tri(x, y, 0, 0, 12, 0, 0, 20)); return px;
    case '◥': shape(px, (x, y) => tri(x, y, 0, 0, 12, 0, 12, 20)); return px;
    case '▬': rect(px, 1, 9, 11, 13); return px;
    case '∟': rect(px, 3, 4, 5, 14); rect(px, 3, 12, 10, 14); return px;
    case '⌠': rect(px, 6, 3, 8, 12); rect(px, 5, 2, 8, 4); rect(px, 3, 12, 5, 14); return px;
    case '⌡': rect(px, 4, 8, 6, 17); rect(px, 4, 16, 7, 18); rect(px, 7, 6, 9, 8); return px;
    case '↨': rect(px, 5, 4, 7, 16); rect(px, 3, 4, 9, 6); rect(px, 3, 14, 9, 16); rect(px, 2, 17, 10, 19); return px;
    default: break;
  }
  if (QUAD[ch]) {
    const [ul, ur, ll, lr] = QUAD[ch];
    if (ul) rect(px, 0, 0, 6, 10);
    if (ur) rect(px, 6, 0, 12, 10);
    if (ll) rect(px, 0, 10, 6, 20);
    if (lr) rect(px, 6, 10, 12, 20);
    return px;
  }
  if (VEIGHT[ch]) { rect(px, 0, 20 - VEIGHT[ch], 12, 20); return px; }
  if (HEIGHT[ch]) { rect(px, 0, 0, HEIGHT[ch], 20); return px; }
  return null;
}

function drawTofu() {
  const px = newCell();
  rect(px, 1, 2, 11, 18);
  clear(px, 2, 3, 10, 17);
  return px;
}

// --------------------------------------------------------------- per-slot dispatch
function charForSlot(idx) {
  if (idx < 256) return CP437[idx];
  return EXTRA_CHARS[idx - PAGE_EXTRA];
}

/** Returns a 12x20 0/1 pixel array for glyph slot `idx` in font `font`. */
export function rasterizeGlyph(idx, font) {
  if (idx >= LINE_BASE) return drawLines(idx - LINE_BASE);
  if (idx === TOFU_INDEX) return drawTofu();
  const ch = charForSlot(idx);
  if (ch === undefined || idx === 0 || ch === ' ' || ch === ' ') return newCell();
  if (LINE_CHAR_MASKS.has(ch)) return drawLines(LINE_CHAR_MASKS.get(ch));
  if (idx >= PAGE_EXTRA && idx < PAGE_EXTRA + 4) return drawRounded(idx - PAGE_EXTRA);
  const special = drawSpecial(ch);
  if (special) return special;
  const metal = font === FONT.METAL || font === FONT.METAL_BOLD;
  const bold = font === FONT.CODE_BOLD || font === FONT.METAL_BOLD;
  if (metal) {
    const mg = metalGlyph(ch);
    if (mg) return bold ? dilate(mg, true) : mg;
  }
  const bm = glyphBitmap(metal ? metalSource(ch) : ch);
  if (!bm) return idx < 256 && idx >= 0x20 ? drawTofu() : newCell();
  return metal ? paintMetal(bm, bold) : paintCode(bm, bold);
}

/** Builds the full atlas image: Uint8Array(ATLAS_W * ATLAS_H), 255 = ink. */
export function buildAtlas() {
  const data = new Uint8Array(ATLAS_W * ATLAS_H);
  for (let font = 0; font < FONT_COUNT; font++) {
    for (let idx = 0; idx < GLYPH_COUNT; idx++) {
      const px = rasterizeGlyph(idx, font);
      const ox = (idx % ATLAS_COLS) * CELL_W;
      const oy = font * FONT_ATLAS_H + Math.floor(idx / ATLAS_COLS) * CELL_H;
      for (let y = 0; y < CELL_H; y++) {
        const row = (oy + y) * ATLAS_W + ox;
        for (let x = 0; x < CELL_W; x++) if (px[y * CELL_W + x]) data[row + x] = 255;
      }
    }
  }
  return { width: ATLAS_W, height: ATLAS_H, data };
}
