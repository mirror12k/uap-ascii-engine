import { TestRunner, assert, assertEqual } from 'uap-game-engine/src/engine/TestRunner.js';
import { CP437, glyphIndex, LINE_BASE, maskFromArms, armsFromMask, TOFU_INDEX, charForIndex, GLYPH_COUNT } from '../src/ascii/font/cp437.js';
import { rasterizeGlyph, buildAtlas, CELL_W, CELL_H, FONT, ATLAS_W, ATLAS_H, drawLines } from '../src/ascii/font/atlas.js';

export const runner = new TestRunner();
const ink = (px) => px.reduce((a, b) => a + b, 0);
const at = (px, x, y) => px[y * CELL_W + x];

runner.test('CP437 table has 256 entries and ASCII lines up', () => {
  assertEqual(CP437.length, 256);
  assertEqual(glyphIndex('A'), 65);
  assertEqual(glyphIndex('~'), 126);
  assertEqual(glyphIndex('█'), 219);
  assertEqual(glyphIndex('é'), CP437.indexOf('é'));
  assertEqual(glyphIndex('░'), 176);
});

runner.test('box-drawing characters resolve to arm masks', () => {
  assertEqual(glyphIndex('┌'), LINE_BASE + maskFromArms(0, 1, 1, 0));
  assertEqual(glyphIndex('┘'), LINE_BASE + maskFromArms(1, 0, 0, 1));
  assertEqual(glyphIndex('╬'), LINE_BASE + maskFromArms(2, 2, 2, 2));
  assertEqual(glyphIndex('╞'), LINE_BASE + maskFromArms(1, 2, 1, 0));
  assertEqual(glyphIndex('╋'), LINE_BASE + maskFromArms(3, 3, 3, 3));
  assertEqual(glyphIndex('┬'), LINE_BASE + maskFromArms(0, 1, 1, 1));
  assertEqual(glyphIndex('╩'), LINE_BASE + maskFromArms(2, 2, 0, 2));
  const a = armsFromMask(maskFromArms(1, 2, 3, 0));
  assert(a.n === 1 && a.e === 2 && a.s === 3 && a.w === 0);
});

runner.test('every arm combination has a distinct slot and round-trips through charForIndex when named', () => {
  assertEqual(GLYPH_COUNT, 768);
  assertEqual(charForIndex(glyphIndex('┼')), '┼');
  assertEqual(charForIndex(glyphIndex('A')), 'A');
});

runner.test('unknown characters fold or become tofu', () => {
  assertEqual(glyphIndex('“'), glyphIndex('"'));
  assertEqual(glyphIndex('Ő'), glyphIndex('O')); // accent stripped
  assertEqual(glyphIndex('猫'), TOFU_INDEX);
});

runner.test('atlas has the expected size and ink for letters', () => {
  const a = buildAtlas();
  assertEqual(a.width, ATLAS_W);
  assertEqual(a.height, ATLAS_H);
  assertEqual(a.data.length, ATLAS_W * ATLAS_H);
  for (const font of [FONT.CODE, FONT.CODE_BOLD, FONT.METAL, FONT.METAL_BOLD]) {
    assert(ink(rasterizeGlyph(65, font)) > 20, 'A has ink in font ' + font);
    assertEqual(ink(rasterizeGlyph(32, font)), 0);
  }
});

runner.test('bold is thicker than regular, in both families', () => {
  for (const [reg, bold] of [[FONT.CODE, FONT.CODE_BOLD], [FONT.METAL, FONT.METAL_BOLD]]) {
    for (const g of ['H', 'e', 'o', 'T']) {
      assert(ink(rasterizeGlyph(glyphIndex(g), bold)) > ink(rasterizeGlyph(glyphIndex(g), reg)), `${g} bold>regular`);
    }
  }
});

runner.test('metal font is capitals-only; code font keeps lowercase', () => {
  const a = glyphIndex('a'), A = glyphIndex('A');
  assertEqual(rasterizeGlyph(a, FONT.METAL).join(''), rasterizeGlyph(A, FONT.METAL).join(''));
  assert(rasterizeGlyph(a, FONT.CODE).join('') !== rasterizeGlyph(A, FONT.CODE).join(''));
});

runner.test('descenders go below the baseline in the code font', () => {
  const g = rasterizeGlyph(glyphIndex('g'), FONT.CODE);
  let low = 0;
  for (let y = 16; y < CELL_H; y++) for (let x = 0; x < CELL_W; x++) low += at(g, x, y);
  assert(low > 0, 'g has descender ink');
  const o = rasterizeGlyph(glyphIndex('o'), FONT.CODE);
  low = 0;
  for (let y = 16; y < CELL_H; y++) for (let x = 0; x < CELL_W; x++) low += at(o, x, y);
  assertEqual(low, 0);
});

runner.test('line glyphs: straight lines are continuous edge to edge', () => {
  const h = drawLines(maskFromArms(0, 1, 0, 1));
  for (let x = 0; x < CELL_W; x++) assertEqual(at(h, x, 9), 1, 'row 9 x=' + x);
  const v = drawLines(maskFromArms(1, 0, 1, 0));
  for (let y = 0; y < CELL_H; y++) assertEqual(at(v, 5, y), 1, 'col 5 y=' + y);
});

runner.test('line glyphs: corners only extend toward their arms', () => {
  const c = drawLines(maskFromArms(0, 1, 1, 0)); // ┌
  assertEqual(at(c, 11, 9), 1); // reaches the right edge
  assertEqual(at(c, 5, 19), 1); // reaches the bottom edge
  assertEqual(at(c, 0, 9), 0); // nothing to the left
  assertEqual(at(c, 5, 0), 0); // nothing above
});

runner.test('double lines have a gap; double corner (╔) keeps both strokes', () => {
  const h = drawLines(maskFromArms(0, 2, 0, 2)); // ═
  assertEqual(at(h, 0, 7), 1); assertEqual(at(h, 0, 12), 1);
  assertEqual(at(h, 0, 9), 0); assertEqual(at(h, 0, 10), 0); // gap between strokes
  const c = drawLines(maskFromArms(0, 2, 2, 0)); // ╔
  assertEqual(at(c, 3, 7), 1); // outer corner
  assertEqual(at(c, 11, 7), 1); assertEqual(at(c, 11, 12), 1); // both horizontal strokes go east
  assertEqual(at(c, 3, 19), 1); assertEqual(at(c, 8, 19), 1); // both vertical strokes go south
  assertEqual(at(c, 5, 9), 0); // the channel between strokes is empty
  assertEqual(at(c, 8, 12), 1); // inner corner closes
});

runner.test('mixed single/double junction (╞) joins the vertical single line to both strokes', () => {
  const j = drawLines(maskFromArms(1, 2, 1, 0));
  assertEqual(at(j, 5, 0), 1); assertEqual(at(j, 5, 19), 1);
  assertEqual(at(j, 11, 7), 1); assertEqual(at(j, 11, 12), 1);
  assertEqual(at(j, 11, 9), 0); // gap
  assertEqual(at(j, 8, 9), 0);
  assertEqual(at(j, 5, 9), 1); // vertical line passes through the gap start
});

runner.test('rounded corners exist and are not square', () => {
  const tl = rasterizeGlyph(glyphIndex('╭'), FONT.CODE);
  assert(ink(tl) > 10);
  assertEqual(at(tl, 11, 9), 1);  // goes east
  assertEqual(at(tl, 5, 19), 1);  // goes south
  assertEqual(at(tl, 5, 9), 0);   // the square corner pixel is cut
});

runner.test('block glyphs cover the expected area', () => {
  assertEqual(ink(rasterizeGlyph(glyphIndex('█'), FONT.CODE)), CELL_W * CELL_H);
  assertEqual(ink(rasterizeGlyph(glyphIndex('▀'), FONT.CODE)), CELL_W * CELL_H / 2);
  assertEqual(ink(rasterizeGlyph(glyphIndex('▌'), FONT.CODE)), CELL_W * CELL_H / 2);
  const shade = ink(rasterizeGlyph(glyphIndex('▒'), FONT.CODE));
  assertEqual(shade, CELL_W * CELL_H / 2);
});

runner.test('accented latin letters are composed (é differs from e, keeps body)', () => {
  const e = rasterizeGlyph(glyphIndex('e'), FONT.CODE), eacute = rasterizeGlyph(glyphIndex('é'), FONT.CODE);
  assert(ink(eacute) > ink(e));
  const A = rasterizeGlyph(glyphIndex('A'), FONT.CODE), Aum = rasterizeGlyph(glyphIndex('Ä'), FONT.CODE);
  assert(ink(Aum) > ink(A));
});

runner.test('every printable ASCII char has ink in the code font', () => {
  for (let c = 33; c < 127; c++) assert(ink(rasterizeGlyph(c, FONT.CODE)) > 0, `char ${c} ${String.fromCharCode(c)}`);
});

// ------------------------------------------------------------------ the dedicated metal design
runner.test('metal: * is a tiny x of exactly five pixels, + a five-pixel plus', () => {
  assertEqual(ink(rasterizeGlyph(glyphIndex('*'), FONT.METAL)), 5);
  assertEqual(ink(rasterizeGlyph(glyphIndex('+'), FONT.METAL)), 5);
  const star = rasterizeGlyph(glyphIndex('*'), FONT.METAL);
  assertEqual(at(star, 6, 7), 1); // centre of the x
  assertEqual(at(star, 5, 6), 1); assertEqual(at(star, 7, 8), 1);
});

runner.test('metal: A is a diagonal plus a vertical stem (no symmetrical left stem)', () => {
  const A = rasterizeGlyph(glyphIndex('A'), FONT.METAL);
  assertEqual(at(A, 9, 14), 1);  // right stem reaches the baseline area
  assertEqual(at(A, 9, 3), 1);   // ... and the top
  assertEqual(at(A, 1, 15), 1);  // diagonal starts bottom-left
  assertEqual(at(A, 1, 5), 0);   // but there is no left stem higher up
});

runner.test('metal glyphs are designed, not derived: they differ from the scaled code glyphs', () => {
  for (const ch of ['A', 'E', 'O', 'S', '2', '7', 'W']) {
    assert(rasterizeGlyph(glyphIndex(ch), FONT.METAL).join('') !== rasterizeGlyph(glyphIndex(ch), FONT.CODE).join(''), ch);
  }
  // all printable ASCII has a metal design with ink
  for (let c = 33; c < 127; c++) assert(ink(rasterizeGlyph(c, FONT.METAL)) >= 4, 'metal char ' + String.fromCharCode(c));
});

runner.test('metal: stays inside its cell, keeps the code face baseline, and accents sit above the capitals', () => {
  for (const ch of ['H', 'W', 'Q', 'É', '_', '$']) {
    const g = rasterizeGlyph(glyphIndex(ch), FONT.METAL);
    assertEqual(g.length, CELL_W * CELL_H);
  }
  const H = rasterizeGlyph(glyphIndex('H'), FONT.METAL), h = rasterizeGlyph(glyphIndex('H'), FONT.CODE);
  const top = (px) => px.findIndex((v) => v) / CELL_W | 0;
  assertEqual(top(H), top(h));
  const E = rasterizeGlyph(glyphIndex('É'), FONT.METAL);
  let rowsAbove = 0; for (let x = 0; x < CELL_W; x++) rowsAbove += at(E, x, 0) + at(E, x, 1);
  assert(rowsAbove > 0, 'acute accent above the capital');
});

runner.test('metal-bold is heavier than metal', () => {
  for (const ch of ['A', 'M', '8']) assert(ink(rasterizeGlyph(glyphIndex(ch), FONT.METAL_BOLD)) > ink(rasterizeGlyph(glyphIndex(ch), FONT.METAL)));
});
