import { TestRunner, assert, assertEqual } from 'uap-game-engine/src/engine/TestRunner.js';
import { parseColor, rgba, blend, scale, redOf, greenOf, blueOf, alphaOf } from '../src/ascii/core/color.js';
import { Surface, Style, FLAG } from '../src/ascii/core/Surface.js';
import { Theme } from '../src/ascii/core/theme.js';
import { glyphIndex } from '../src/ascii/font/cp437.js';

export const runner = new TestRunner();

runner.test('parseColor: hex, short hex, alpha, names, rgb(), arrays', () => {
  assertEqual(parseColor('#ff0000'), rgba(255, 0, 0));
  assertEqual(parseColor('#f00'), rgba(255, 0, 0));
  assertEqual(parseColor('#f008'), rgba(255, 0, 0, 0x88));
  assertEqual(parseColor('#11223344'), rgba(0x11, 0x22, 0x33, 0x44));
  assertEqual(parseColor('rgb(1, 2, 3)'), rgba(1, 2, 3));
  assertEqual(parseColor('rgba(1,2,3,0.5)'), rgba(1, 2, 3, 128));
  assertEqual(parseColor([9, 8, 7]), rgba(9, 8, 7));
  assertEqual(parseColor('transparent'), 0);
  assertEqual(parseColor('nonsense'), undefined);
  assertEqual(parseColor('__proto__'), undefined);
});

runner.test('parseColor resolves theme names and $refs', () => {
  const t = new Theme({ colors: { brand: '#102030' } });
  assertEqual(parseColor('brand', t), rgba(0x10, 0x20, 0x30));
  assertEqual(parseColor('$accent', t), parseColor(t.colors.accent));
  assertEqual(t.color('red'), parseColor('red'));
  assertEqual(t.color('wat', 7), 7);
  const v = t.version; t.setColor('brand', '#fff'); assert(t.version > v);
});

runner.test('colour math', () => {
  assertEqual(blend(rgba(0, 0, 0), rgba(255, 255, 255, 0)), rgba(0, 0, 0));
  const m = blend(rgba(0, 0, 0), rgba(200, 100, 50, 128));
  assert(redOf(m) > 90 && redOf(m) < 110 && greenOf(m) > 45 && blueOf(m) > 20 && alphaOf(m) === 255);
  assertEqual(redOf(scale(rgba(100, 100, 100), 0.5)), 50);
});

runner.test('Surface.put keeps bg when the style has none, replaces when opaque', () => {
  const s = new Surface(4, 2);
  s.clear(rgba(10, 20, 30), rgba(200, 200, 200));
  s.put(0, 0, 'A', new Style({ fg: rgba(255, 0, 0) }));
  let c = s.getCell(0, 0);
  assertEqual(c.glyph, 65); assertEqual(c.bg, rgba(10, 20, 30)); assertEqual(c.fg, rgba(255, 0, 0));
  s.put(0, 0, 'B', new Style({ bg: rgba(1, 1, 1) }));
  c = s.getCell(0, 0);
  assertEqual(c.bg, rgba(1, 1, 1)); assertEqual(c.fg, rgba(255, 0, 0)); // fg inherited
});

runner.test('Surface.text clips to bounds and returns end x', () => {
  const s = new Surface(5, 1);
  assertEqual(s.text(3, 0, 'hello', new Style({ fg: 1 })), 5);
  assertEqual(s.getCell(4, 0).glyph, glyphIndex('e'));
  s.text(-2, 0, 'xyz', new Style({ fg: 1 })); // partially off-screen must not throw
  assertEqual(s.getCell(0, 0).glyph, glyphIndex('z'));
  s.text(0, 7, 'oops', new Style({ fg: 1 })); // off-screen row
});

runner.test('Surface.blit: transparent cells let the destination show through', () => {
  const dst = new Surface(3, 1); dst.clear(rgba(5, 5, 5), rgba(9, 9, 9));
  dst.text(0, 0, 'abc', new Style({ fg: rgba(9, 9, 9) }));
  const src = new Surface(3, 1);
  src.put(1, 0, 'X', new Style({ fg: rgba(255, 0, 0) }));  // transparent bg, one glyph
  dst.blit(src, 0, 0);
  assertEqual(dst.getCell(0, 0).glyph, glyphIndex('a'));
  assertEqual(dst.getCell(1, 0).glyph, glyphIndex('X'));
  assertEqual(dst.getCell(1, 0).bg, rgba(5, 5, 5)); // bg kept
  const opaque = new Surface(1, 1); opaque.put(0, 0, ' ', new Style({ bg: rgba(7, 7, 7) }));
  dst.blit(opaque, 2, 0);
  assertEqual(dst.getCell(2, 0).glyph, 32); // opaque blank replaces the glyph
});

runner.test('Surface.blit respects clip rectangles', () => {
  const dst = new Surface(6, 1); const src = new Surface(6, 1);
  src.fillRect(0, 0, 6, 1, new Style({ fg: 1, bg: rgba(1, 2, 3) }), '#');
  dst.blit(src, 0, 0, { x: 2, y: 0, w: 2, h: 1 });
  assertEqual(dst.getCell(1, 0).glyph, 0);
  assertEqual(dst.getCell(2, 0).glyph, 35);
  assertEqual(dst.getCell(3, 0).glyph, 35);
  assertEqual(dst.getCell(4, 0).glyph, 0);
});

runner.test('shadeRect darkens fg and bg', () => {
  const s = new Surface(2, 1); s.clear(rgba(100, 100, 100), rgba(200, 200, 200));
  s.shadeRect(1, 0, 1, 1, 0.5);
  assertEqual(redOf(s.getCell(0, 0).bg), 100);
  assertEqual(redOf(s.getCell(1, 0).bg), 50);
  assertEqual(redOf(s.getCell(1, 0).fg), 100);
});

runner.test('style flags and effects survive put', () => {
  const s = new Surface(1, 1);
  s.put(0, 0, 'x', new Style({ fg: 1, flags: FLAG.UNDERLINE | FLAG.STRIKE, font: 3, fx: 7, fxParam: 0x030201, shadow: rgba(0, 0, 0) }));
  const c = s.getCell(0, 0);
  assertEqual(c.font, 3);
  assert((c.flags & FLAG.UNDERLINE) && (c.flags & FLAG.STRIKE) && (c.flags & FLAG.SHADOW));
  assertEqual(c.fx, 7); assertEqual(c.fxParam, 0x030201); assertEqual(c.shadow, rgba(0, 0, 0));
});
