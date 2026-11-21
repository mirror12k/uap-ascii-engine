// node scripts/dump-text.js <fontIndex> <scale> <text...>  -> dist/text-<font>.png  (zoomed font specimen)
import fs from 'fs';
import { encodePNG } from './png.js';
import { rasterizeGlyph, CELL_W, CELL_H } from '../src/ascii/font/atlas.js';
import { glyphIndex } from '../src/ascii/font/cp437.js';

const font = +process.argv[2], scale = +process.argv[3], text = Array.from(process.argv.slice(4).join(' '));
const perRow = 16, rows = Math.ceil(text.length / perRow);
const W = perRow * (CELL_W + 1) * scale, H = rows * (CELL_H + 1) * scale;
const out = new Uint8Array(W * H).fill(30);
text.forEach((ch, i) => {
  const px = rasterizeGlyph(glyphIndex(ch), font);
  const cx = i % perRow, cy = Math.floor(i / perRow);
  for (let y = 0; y < CELL_H; y++) for (let x = 0; x < CELL_W; x++) {
    const v = px[y * CELL_W + x] ? 235 : 10;
    for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) out[((cy * (CELL_H + 1) + y) * scale + dy) * W + (cx * (CELL_W + 1) + x) * scale + dx] = v;
  }
});
fs.mkdirSync('dist', { recursive: true });
fs.writeFileSync(`dist/text-${font}.png`, encodePNG(W, H, out, 1));
