// Writes dist/atlas-<font>.png for eyeballing the generated fonts: node scripts/dump-atlas.js
import fs from 'fs';
import { encodePNG } from './png.js';
import { buildAtlas, ATLAS_W, FONT_ATLAS_H, FONT_NAMES, CELL_W, CELL_H } from '../src/ascii/font/atlas.js';
import { CP437 } from '../src/ascii/font/cp437.js';

const atlas = buildAtlas();
fs.mkdirSync('dist', { recursive: true });
const scale = 2;
const only = process.argv[2]; // "ascii" => only the printable ascii rows
for (let f = 0; f < FONT_NAMES.length; f++) {
  // page 0 (256 glyphs) only: 32 x 8 cells, with a 1px gap grid
  const cols = 32, rows = only ? 3 : 8;
  const W = cols * (CELL_W + 1) * scale, H = rows * (CELL_H + 1) * scale;
  const out = new Uint8Array(W * H).fill(30);
  for (let i = 0; i < cols * rows; i++) {
    const cx = i % cols, cy = Math.floor(i / cols);
    const src = (only ? i + 32 : i);
    const sx = (src % 32) * CELL_W, sy = f * FONT_ATLAS_H + Math.floor(src / 32) * CELL_H;
    for (let y = 0; y < CELL_H; y++) for (let x = 0; x < CELL_W; x++) {
      const v = atlas.data[(sy + y) * ATLAS_W + sx + x] ? 235 : 12;
      for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++)
        out[((cy * (CELL_H + 1) + y) * scale + dy) * W + (cx * (CELL_W + 1) + x) * scale + dx] = v;
    }
  }
  fs.writeFileSync(`dist/atlas-${FONT_NAMES[f]}${only ? '-ascii' : ''}.png`, encodePNG(W, H, out, 1));
}
console.log('wrote dist/atlas-*.png; cp437 entries:', CP437.length);
