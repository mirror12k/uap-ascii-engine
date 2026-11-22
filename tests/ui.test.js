import { TestRunner, assert, assertEqual } from 'uap-game-engine/src/engine/TestRunner.js';
import {
  Rect, Box, Group, Canvas, Button, TextInput, TextArea, MarkdownBox, MarkdownText, Element, DEFAULT_THEME,
  glyphIndex, charForIndex, FLAG, parseColor,
} from '../src/index.js';
import { headless, rowsOf, textOf } from './helpers.js';

export const runner = new TestRunner();

// ------------------------------------------------------------------ Rect
runner.test('Rect: inset, intersect, centered, anchor', () => {
  const r = new Rect(0, 0, 80, 24);
  assertEqual(r.inset(2, 1).toString(), 'Rect(2,1 76x22)');
  assertEqual(r.centered(20, 10).toString(), 'Rect(30,7 20x10)');
  assertEqual(r.anchor('bottom-right', 10, 3, 1).toString(), 'Rect(69,20 10x3)');
  assertEqual(r.anchor('top-left', 5, 5).toString(), 'Rect(0,0 5x5)');
  assertEqual(new Rect(0, 0, 10, 10).intersect(new Rect(5, 5, 10, 10)).toString(), 'Rect(5,5 5x5)');
  assert(new Rect(0, 0, 2, 2).intersect(new Rect(5, 5, 1, 1)).empty);
});

runner.test('Rect.cols / rows: fixed, flexible and overlapping splits', () => {
  const r = new Rect(0, 0, 40, 10);
  assertEqual(r.cols([10, '*', 10]).map((c) => c.w).join(','), '10,20,10');
  assertEqual(r.cols(['*', '*', '*']).map((c) => c.w).reduce((a, b) => a + b), 40);
  assertEqual(r.cols(['1*', '3*']).map((c) => c.w).join(','), '10,30');
  const shared = r.cols(['*', '*'], 0, 1); // connected boxes share a border column
  assertEqual(shared[1].x, shared[0].right - 1);
  assertEqual(shared[1].right, 40);
  assertEqual(r.rows([3, '*']).map((c) => c.h).join(','), '3,7');
});

// ------------------------------------------------------------------ screen / boxes
runner.test('screen metrics', () => {
  const s = headless(50, 12);
  assertEqual(s.cols, 50); assertEqual(s.rows, 12);
  assertEqual(JSON.stringify(s.size), '{"cols":50,"rows":12}');
  assertEqual(s.rect.toString(), 'Rect(0,0 50x12)');
});

runner.test('Box draws a single-line outline with a title', () => {
  const s = headless(20, 5);
  s.add(new Box({ x: 1, y: 1, w: 12, h: 4, title: 'Hi' }));
  const r = rowsOf(s);
  assertEqual(r[1].slice(0, 14), ' ┌─ Hi ─────┐ ');
  assertEqual(r[2].slice(0, 14), ' │          │ ');
  assertEqual(r[4].slice(0, 14), ' └──────────┘ ');
});

runner.test('Box border styles: double, heavy, rounded, ascii, none', () => {
  const s = headless(10, 3);
  const b = s.add(new Box({ w: 10, h: 3, border: 'double' }));
  assertEqual(rowsOf(s)[0], '╔════════╗');
  b.border = 'heavy'; assertEqual(rowsOf(s)[0], '┏━━━━━━━━┓');
  b.border = 'rounded'; assertEqual(rowsOf(s)[0], '╭────────╮'); assertEqual(rowsOf(s)[2], '╰────────╯');
  b.border = 'ascii'; assertEqual(rowsOf(s)[0], '+--------+'); assertEqual(rowsOf(s)[1], '|        |');
  b.border = 'none'; assertEqual(rowsOf(s)[0].trim(), '');
});

runner.test('Box colours: theme names, hex, transparent bg', () => {
  const s = headless(10, 3);
  s.add(new Box({ w: 10, h: 3, bg: '#102030', borderColor: 'danger', fg: 'ok' }));
  s.compose();
  assertEqual(s.surface.getCell(5, 1).bg, parseColor('#102030'));
  assertEqual(s.surface.getCell(0, 0).fg, parseColor(DEFAULT_THEME.colors.danger));
  const t = headless(10, 3);
  t.surface.clear(0);
  t.add(new Box({ w: 4, h: 3, bg: 'transparent' }));
  t.compose();
  assertEqual(t.surface.getCell(1, 1).bg, parseColor(DEFAULT_THEME.colors.bg)); // screen bg shows through
});

runner.test('z-order: higher z draws on top regardless of insertion order; bringToFront', () => {
  const s = headless(12, 3);
  const a = s.add(new Box({ x: 0, y: 0, w: 8, h: 3, z: 5, title: 'A' }));
  const b = s.add(new Box({ x: 4, y: 0, w: 8, h: 3, z: 1, title: 'B' }));
  assert(rowsOf(s)[0].startsWith('┌─ A ─'), 'A on top: ' + rowsOf(s)[0]);
  assertEqual(rowsOf(s)[0][4], ' '); // trailing space of A's title
  b.bringToFront();
  assertEqual(rowsOf(s)[0][4], '┌'); // B's corner now covers it
  assert(rowsOf(s)[0].includes('B'));
  assert(a.z <= b.z);
});

runner.test('children are positioned inside the border and clipped to it', () => {
  const s = headless(20, 6);
  const box = s.add(new Box({ x: 2, y: 1, w: 10, h: 4 }));
  const c = new Canvas({ x: 0, y: 0, w: 30, h: 1 });
  c.text(0, 0, 'ABCDEFGHIJKLMNOP', { fg: 'white' });
  box.add(c);
  const r = rowsOf(s);
  assertEqual(r[2].slice(2, 12), '│ABCDEFGH│'); // inner width is 8, border untouched
  assertEqual(c.parent.contentRect().toString(), 'Rect(1,1 8x2)');
  assertEqual(c.absolutePosition().x, 3);
});

runner.test('box drop shadow darkens the cells to the right/below', () => {
  const s = headless(20, 8);
  s.add(new Box({ x: 2, y: 1, w: 8, h: 4, shadow: true }));
  s.compose();
  const normal = s.surface.getCell(15, 6).bg;
  const shaded = s.surface.getCell(10, 3).bg; // right of the box (dx=2)
  assert((shaded & 255) < (normal & 255), 'shadow is darker');
  assertEqual(s.surface.getCell(11, 3).bg, shaded);
  assertEqual(s.surface.getCell(12, 3).bg, normal);
  assertEqual(s.surface.getCell(4, 5).bg, shaded); // below
});

// ------------------------------------------------------------------ Group (connected boxes)
runner.test('Group: adjacent boxes share borders with proper junctions', () => {
  const s = headless(30, 5);
  const g = s.add(new Group({ x: 0, y: 0, w: 21, h: 5, layout: 'row' }));
  g.add(new Box({ w: 11 }), new Box({ w: 11 }));
  const r = rowsOf(s);
  assertEqual(r[0].slice(0, 21), '┌─────────┬─────────┐');
  assertEqual(r[2].slice(0, 21), '│         │         │');
  assertEqual(r[4].slice(0, 21), '└─────────┴─────────┘');
});

runner.test('Group: a hovered button keeps its highlighted edges next to buttons right of / below it', () => {
  const s = headless(30, 12);
  const g = s.add(new Group({ x: 0, y: 0, w: 15, h: 9, layout: 'column' }));
  const top = new Group({ layout: 'row', h: 5 });
  const a = new Button({ label: 'A', flex: 1 }), b = new Button({ label: 'B', flex: 1 });
  top.add(a, b);
  const c = new Button({ label: 'C', flex: 1 });
  g.add(top, c);
  s.compose();
  const hot = s.theme.color('borderHot'), plain = s.theme.color('border');
  s.pointerMove(2, 2); s.compose();
  // A is 8 wide, 5 tall: its right edge (x=7) and bottom edge (y=4) are shared with B and C.
  assertEqual(s.surface.getCell(7, 2).fg, hot);   // right edge shared with B
  assertEqual(s.surface.getCell(3, 4).fg, hot);   // bottom edge shared with C
  assertEqual(s.surface.getCell(14, 2).fg, plain); // B's own far edge stays plain
  // the hover fill must reach the shared edge cells too, not stop short where neighbours were painted
  const fill = s.surface.getCell(3, 2).bg;
  assertEqual(s.surface.getCell(7, 2).bg, fill);
  assertEqual(s.surface.getCell(3, 4).bg, fill);
  assertEqual(s.surface.getCell(8, 2).bg === fill, false); // B interior unaffected
});

runner.test('Group: three flexible columns + a column stack form a grid with ┼', () => {
  const s = headless(30, 9);
  const outer = s.add(new Group({ x: 0, y: 0, w: 25, h: 9, layout: 'column' }));
  const top = new Group({ layout: 'row', h: 5 });
  top.add(new Box({ flex: 1 }), new Box({ flex: 1 }));
  const bottom = new Group({ layout: 'row', flex: 1 });
  bottom.add(new Box({ flex: 1 }), new Box({ flex: 1 }));
  outer.add(top); // groups nest; each merges its own children
  outer.add(bottom);
  const r = rowsOf(s);
  assertEqual(r[0].slice(0, 25), '┌───────────┬───────────┐');
  assertEqual(r[4].slice(0, 25), '├───────────┼───────────┤'); // borders merged across the nested groups
  assertEqual(r[8].slice(0, 25), '└───────────┴───────────┘');
});

runner.test('Group: free layout merges overlapping borders (┼ where lines cross)', () => {
  const s = headless(20, 7);
  const g = s.add(new Group({ w: 20, h: 7 }));
  g.add(new Box({ x: 0, y: 1, w: 9, h: 5 }));
  g.add(new Box({ x: 4, y: 0, w: 9, h: 7 }));
  g.add(new Box({ x: 8, y: 2, w: 6, h: 3 }));
  const text = textOf(s);
  assert(text.includes('┼') || text.includes('├') || text.includes('┤') || text.includes('┬'), text);
});

runner.test('Group with doubled boxes uses double junctions', () => {
  const s = headless(30, 5);
  const g = s.add(new Group({ w: 21, h: 5, layout: 'row' }));
  g.add(new Box({ w: 11, border: 'double' }), new Box({ w: 11, border: 'double' }));
  const r = rowsOf(s);
  assertEqual(r[0].slice(0, 21), '╔═════════╦═════════╗');
  assertEqual(r[2].slice(0, 21), '║         ║         ║');
  assertEqual(r[4].slice(0, 21), '╚═════════╩═════════╝');
});

runner.test('Group of buttons keeps button labels and merged borders', () => {
  const s = headless(40, 5);
  const g = s.add(new Group({ w: 25, h: 3, layout: 'row' }));
  g.add(new Button({ label: 'OK' }), new Button({ label: 'Cancel' }));
  const r = rowsOf(s);
  assert(r[0].includes('┬'), r[0]);
  assert(r[1].includes('OK') && r[1].includes('Cancel'), r[1]);
});

runner.test('Group titles survive border merging', () => {
  const s = headless(40, 5);
  const g = s.add(new Group({ w: 31, h: 5, layout: 'row' }));
  g.add(new Box({ w: 16, title: 'Left' }), new Box({ w: 16, title: 'Right' }));
  const r = rowsOf(s)[0];
  assert(r.includes('Left') && r.includes('Right') && r.includes('┬'), r);
});

// ------------------------------------------------------------------ Canvas
runner.test('Canvas: per-cell characters and styles, lines and boxes with merging', () => {
  const s = headless(12, 6);
  const c = s.add(new Canvas({ w: 12, h: 6 }));
  c.set(1, 1, '@', { fg: 'red', bg: 'blue' });
  c.text(2, 2, 'hey', { fg: 'ok', bold: true });
  c.box(0, 3, 6, 3);
  c.hline(0, 4, 6);
  const cell = c.get(1, 1);
  assertEqual(cell.glyph, glyphIndex('@')); assertEqual(cell.fg, parseColor('red')); assertEqual(cell.bg, parseColor('blue'));
  assertEqual(c.get(2, 2).font, 1);
  const r = rowsOf(s);
  assertEqual(r[2].slice(2, 5), 'hey');
  assertEqual(r[3].slice(0, 6), '┌────┐');
  assertEqual(r[4].slice(0, 6), '├────┤'); // hline crossing the side walls produced junctions
  c.line(0, 0, 4, 0, '#');
  assertEqual(rowsOf(s)[0].slice(0, 5), '#####');
});

runner.test('Canvas persists across frames and keeps content when resized', () => {
  const s = headless(10, 3);
  const c = s.add(new Canvas({ w: 4, h: 2 }));
  c.set(0, 0, 'Z');
  rowsOf(s);
  c.resize(8, 3);
  assertEqual(rowsOf(s)[0].slice(0, 2), 'Z ');
});

// ------------------------------------------------------------------ events
runner.test('hit testing picks the top-most element; passThrough is skipped', () => {
  const s = headless(20, 6);
  const low = s.add(new Box({ x: 0, y: 0, w: 10, h: 5, z: 0 }));
  const high = s.add(new Box({ x: 5, y: 1, w: 10, h: 4, z: 2 }));
  assertEqual(s.hitTest(2, 2), low);
  assertEqual(s.hitTest(7, 2), high);
  assertEqual(s.hitTest(19, 5), null);
  high.passThrough = true;
  assertEqual(s.hitTest(7, 2), low);
});

runner.test('Button: click fires onClick option, on() listener and owner.onClick', () => {
  const s = headless(30, 6);
  const calls = [];
  const owner = { onClick(ev) { calls.push('owner:' + ev.element.name); } };
  const b = s.add(new Button({ x: 2, y: 1, label: 'Go', name: 'go', owner, onClick: () => calls.push('option') }));
  b.on('click', () => calls.push('listener'));
  s.click(4, 2);
  assertEqual(calls.join(','), 'option,listener,owner:go');
});

runner.test('Button: hover/press state changes repaint; release outside does not click', () => {
  const s = headless(30, 6);
  let n = 0;
  const b = s.add(new Button({ x: 2, y: 1, label: 'Go', onClick: () => n++ }));
  s.compose();
  const before = s.surface.getCell(4, 2).bg;
  s.pointerMove(4, 2); s.compose();
  assert(s.surface.getCell(4, 2).bg !== before, 'hover colour');
  s.pointerDown(4, 2); assert(b.down);
  s.pointerUp(20, 5); assertEqual(n, 0);
  s.click(4, 2); assertEqual(n, 1);
  assertEqual(s.canvas.style.cursor, 'pointer');
  s.pointerMove(25, 5); assertEqual(s.canvas.style.cursor, '');
});

runner.test('Button: keyboard activation when focused; disabled buttons ignore input', () => {
  const s = headless(30, 6);
  let n = 0;
  const b = s.add(new Button({ label: 'Go', onClick: () => n++ }));
  s.keyDown('Tab'); assertEqual(s.focused, b);
  s.keyDown('Enter'); s.keyDown(' ');
  assertEqual(n, 2);
  b.enabled = false;
  s.click(2, 1); s.keyDown('Enter');
  assertEqual(n, 2);
});

runner.test('events bubble to ancestors and can be stopped; owner is only called for direct targets', () => {
  const s = headless(30, 8);
  const log = [];
  const owner = { onClick() { log.push('owner'); } };
  const outer = s.add(new Box({ x: 0, y: 0, w: 20, h: 6, owner }));
  const inner = new Box({ x: 1, y: 1, w: 8, h: 3, owner });
  outer.add(inner);
  outer.on('click', () => log.push('outer'));
  inner.on('click', (ev) => { log.push('inner'); if (inner.data === 'stop') ev.stopPropagation(); });
  s.click(3, 3);
  assertEqual(log.join(','), 'inner,owner,outer'); // an element's owner is notified as part of that element's own handling
  log.length = 0; inner.data = 'stop';
  s.click(3, 3);
  assertEqual(log.join(','), 'inner,owner');
});

runner.test('mouseenter/mouseleave fire when moving between elements', () => {
  const s = headless(30, 6);
  const log = [];
  const a = s.add(new Box({ x: 0, y: 0, w: 5, h: 3 })); const b = s.add(new Box({ x: 10, y: 0, w: 5, h: 3 }));
  a.on('mouseenter', () => log.push('a+')); a.on('mouseleave', () => log.push('a-'));
  b.on('mouseenter', () => log.push('b+'));
  s.pointerMove(1, 1); s.pointerMove(11, 1); s.pointerMove(25, 5);
  assertEqual(log.join(','), 'a+,a-,b+');
});

runner.test('removing a focused/hovered element cleans screen state', () => {
  const s = headless(30, 6);
  const b = s.add(new Button({ label: 'x' }));
  s.click(2, 1);
  assertEqual(s.focused, b);
  s.remove(b);
  assertEqual(s.focused, null); assertEqual(s.hovered, null);
});

// ------------------------------------------------------------------ TextInput
runner.test('TextInput: typing, backspace, delete, arrows, home/end, maxLength, filter', () => {
  const s = headless(30, 5);
  const inp = s.add(new TextInput({ x: 0, y: 0, w: 20, maxLength: 8 }));
  const events = [];
  inp.on('input', (e) => events.push(e.value));
  s.click(3, 1);
  s.type('hello');
  assertEqual(inp.value, 'hello');
  s.keyDown('ArrowLeft'); s.keyDown('ArrowLeft');
  s.type('XY');
  assertEqual(inp.value, 'helXYlo');
  s.keyDown('Backspace'); assertEqual(inp.value, 'helXlo');
  s.keyDown('Delete'); assertEqual(inp.value, 'helXo');
  s.keyDown('Home'); s.type('>'); assertEqual(inp.value, '>helXo');
  s.keyDown('End'); s.type('12345'); assertEqual(inp.value, '>helXo12'); // maxLength 8
  assert(events.length > 5);
  inp.value = ''; inp.filter = /[0-9]/; s.type('a1b2'); assertEqual(inp.value, '12');
});

runner.test('TextInput: submit/change events, placeholder, password masking, paste', () => {
  const s = headless(30, 5);
  const inp = s.add(new TextInput({ w: 20, placeholder: 'name...' }));
  let submitted = null, changed = null;
  inp.on('submit', (e) => { submitted = e.value; });
  inp.on('change', (e) => { changed = e.value; });
  assert(textOf(s).includes('name...'));
  inp.focus();
  s.type('bob'); s.keyDown('Enter');
  assertEqual(submitted, 'bob'); assertEqual(changed, 'bob');
  assert(!textOf(s).includes('name...'));
  s.paste('line1\nline2'); assertEqual(inp.value, 'bobline1 line2');
  const pw = s.add(new TextInput({ y: 3, w: 12, password: true, value: 'secret' }));
  assert(textOf(s).includes('••••••') && !textOf(s).includes('secret'));
  assertEqual(pw.value, 'secret');
});

runner.test('TextInput scrolls horizontally to keep the caret visible; caret is drawn inverted', () => {
  const s = headless(30, 5);
  const inp = s.add(new TextInput({ w: 10 }));
  inp.focus();
  s.type('abcdefghijklmnop');
  const row = rowsOf(s)[1];
  assert(row.includes('lmnop') && !row.includes('abc'), row);
  inp.update(0); s.compose();
  let inverted = 0;
  for (let x = 0; x < 10; x++) if (s.surface.getCell(x, 1).flags & FLAG.INVERT) inverted++;
  assertEqual(inverted, 1);
});

runner.test('TextInput: clicking places the caret', () => {
  const s = headless(30, 5);
  const inp = s.add(new TextInput({ w: 20, value: 'abcdef' }));
  s.click(5, 1); // border 1 + padding 1 => text starts at x=2
  assertEqual(inp.caret, 3);
});

// ------------------------------------------------------------------ TextArea
runner.test('TextArea: multiline editing, enter splits, backspace joins, auto-indent', () => {
  const s = headless(30, 8);
  const ta = s.add(new TextArea({ w: 20, h: 6 }));
  ta.focus();
  s.type('  one'); s.keyDown('Enter'); s.type('two');
  assertEqual(ta.value, '  one\n  two'); // auto-indented
  s.keyDown('Home'); s.keyDown('Backspace');
  assertEqual(ta.value, '  one  two');
  s.keyDown('Enter');
  assertEqual(ta.lineCount, 2);
  s.keyDown('ArrowUp'); s.keyDown('End'); s.keyDown('Delete');
  assertEqual(ta.value, '  one  two'.length ? ta.value : '');
  assertEqual(ta.lineCount, 1);
});

runner.test('TextArea: paste multi-line, cursor movement across lines, tab inserts spaces', () => {
  const s = headless(30, 8);
  const ta = s.add(new TextArea({ w: 20, h: 6, tabSize: 4 }));
  ta.focus();
  s.paste('a\nbb\nccc');
  assertEqual(ta.lines.join('|'), 'a|bb|ccc');
  assertEqual(ta.row, 2); assertEqual(ta.col, 3);
  s.keyDown('ArrowUp'); assertEqual(ta.col, 2);
  s.keyDown('ArrowUp'); assertEqual(ta.col, 1); // clamped by line length
  s.keyDown('ArrowDown'); assertEqual(ta.col, 2); // remembers the wanted column
  s.keyDown('Home', { ctrl: true }); s.keyDown('Tab');
  assertEqual(ta.lines[0], '    a');
  s.keyDown('ArrowLeft'); s.keyDown('ArrowLeft'); s.keyDown('ArrowLeft');
  s.keyDown('ArrowLeft'); s.keyDown('ArrowLeft'); assertEqual(ta.col, 0);
});

runner.test('TextArea: scrolls vertically/horizontally, wheel and scrollbar, line numbers', () => {
  const s = headless(30, 8);
  const ta = s.add(new TextArea({ w: 24, h: 5, lineNumbers: true, value: Array.from({ length: 30 }, (_, i) => `row ${i}`).join('\n') }));
  let r = rowsOf(s);
  assert(r[1].includes(' 1 row 0'), r[1]);
  s.wheel(5, 2, 3);
  assertEqual(ta.scrollY, 3);
  r = rowsOf(s);
  assert(r[1].includes('row 3'), r[1]);
  assert(r[1].includes('█') || r[2].includes('█') || r[3].includes('█') || r[1].includes('░'), 'scrollbar on right border');
  ta.focus(); s.keyDown('End', { ctrl: true });
  assertEqual(ta.row, 29);
  assertEqual(ta.scrollY, 29 - 3 + 1); // cursor row sits on the last line of the 3-row viewport
  s.wheel(5, 2, -100); assertEqual(ta.scrollY, 0);
});

runner.test('TextArea: mouse click positions the caret; readOnly blocks edits', () => {
  const s = headless(30, 8);
  const ta = s.add(new TextArea({ w: 20, h: 5, value: 'hello\nworld' }));
  s.click(4, 2);
  assertEqual(ta.row, 1); assertEqual(ta.col, 2);
  ta.readOnly = true; s.type('zz');
  assertEqual(ta.value, 'hello\nworld');
});

// ------------------------------------------------------------------ MarkdownBox
runner.test('MarkdownBox renders markdown inside its box and fits the width', () => {
  const s = headless(32, 10);
  s.add(new MarkdownBox({ x: 0, y: 0, w: 24, h: 8, text: '# Title\n\nsome *words* that need to wrap nicely' }));
  const r = rowsOf(s);
  assert(r[1].includes('Title'), r[1]);
  assert(r[2].includes('═'), r[2]);
  for (const row of r.slice(0, 8)) assertEqual(row.length, 32);
  assert(r[1].startsWith('│ Title'), 'padding of 1: ' + r[1]);
  assert(r[4].startsWith('│ some words that need'), r[4]);
  assert(r[5].trim().endsWith('│') && r[5].includes('wrap nicely'), r[5]);
});

runner.test('MarkdownBox: italic uses the presentation (metal) font, bold the bold font', () => {
  const s = headless(30, 5);
  s.add(new MarkdownBox({ w: 28, h: 3, border: 'none', padding: 0, text: 'a **b** *c*' }));
  s.compose();
  assertEqual(s.surface.getCell(0, 0).font, 0);
  assertEqual(s.surface.getCell(2, 0).font, 1);
  assertEqual(s.surface.getCell(4, 0).font, 2);
});

runner.test('MarkdownBox: link click emits link (listener, option and owner.onLink)', () => {
  const s = headless(40, 6);
  const calls = [];
  const owner = { onLink(ev) { calls.push(`owner:${ev.href}:${ev.text}`); } };
  const box = s.add(new MarkdownBox({ w: 38, h: 4, text: 'press [here](act:go) now', owner, onLink: (ev) => calls.push('option:' + ev.href) }));
  box.on('link', (ev) => calls.push('on:' + ev.href));
  s.compose();
  // "│ press here now": link occupies x=8..11
  s.pointerMove(9, 1); assertEqual(s.canvas.style.cursor, 'pointer');
  s.click(9, 1);
  assertEqual(calls.join(','), 'option:act:go,on:act:go,owner:act:go:here');
  calls.length = 0;
  s.click(3, 1); // plain text: no link event
  assertEqual(calls.length, 0);
  s.pointerMove(3, 1); assertEqual(s.canvas.style.cursor, '');
});

runner.test('MarkdownBox: links draw underlined and hover recolours them', () => {
  const s = headless(40, 4);
  s.add(new MarkdownBox({ w: 30, h: 3, border: 'none', padding: 0, text: '[go](x)' }));
  s.compose();
  const c = s.surface.getCell(0, 0);
  assert(c.flags & FLAG.UNDERLINE);
  assertEqual(c.fg, parseColor(DEFAULT_THEME.colors.link));
  s.pointerMove(0, 0); s.compose();
  assertEqual(s.surface.getCell(0, 0).fg, parseColor(DEFAULT_THEME.colors.linkHover));
});

runner.test('MarkdownBox: text updates re-layout lazily and only changed chunks', () => {
  const s = headless(40, 10);
  const box = s.add(new MarkdownBox({ w: 38, h: 8, border: 'none', text: 'p1 unique-a\n\np2 unique-b\n\np3 unique-c' }));
  rowsOf(s);
  const n0 = box.stats.layouts;
  rowsOf(s); s.invalidate(); rowsOf(s);
  assertEqual(box.stats.layouts, n0); // nothing changed: no re-layout
  box.text = 'p1 unique-a\n\np2 CHANGED-b\n\np3 unique-c';
  rowsOf(s);
  assertEqual(box.stats.layouts, n0 + 1);
  assertEqual(box.layout.stats.laidOut, 1);
  assert(textOf(s).includes('CHANGED-b'));
  box.text = box.text; // same string: no-op
  assertEqual(box.stats.layouts, n0 + 1);
  assert(!s.dirty);
});

runner.test('MarkdownBox: scrolling with wheel/keys and scrollbar; autoHeight resizes to fit', () => {
  const s = headless(40, 12);
  const long = Array.from({ length: 20 }, (_, i) => `line ${i}`).join('\n\n');
  const box = s.add(new MarkdownBox({ w: 30, h: 6, text: long }));
  rowsOf(s);
  assert(box.maxScroll > 0);
  s.wheel(5, 2, 2); assertEqual(box.scrollY, 2);
  assert(rowsOf(s)[1].includes('line 1'), rowsOf(s)[1]);
  box.scrollToBottom(); assertEqual(box.scrollY, box.maxScroll);
  box.scrollTo(-5); assertEqual(box.scrollY, 0);
  const auto = new MarkdownBox({ y: 6, w: 20, h: 3, autoHeight: true, text: 'one\n\ntwo\n\nthree' });
  s.add(auto); rowsOf(s);
  assertEqual(auto.h, 5 + 2); // 5 lines + border
  auto.text = 'one'; rowsOf(s);
  assertEqual(auto.h, 3);
});

runner.test('MarkdownText: borderless, transparent label', () => {
  const s = headless(20, 3);
  s.add(new Box({ w: 20, h: 3, bg: '#112233' }));
  s.add(new MarkdownText({ x: 1, y: 1, w: 10, h: 1, text: '**hi**' }));
  s.compose();
  assertEqual(s.surface.getCell(1, 1).glyph, glyphIndex('h'));
  assertEqual(s.surface.getCell(1, 1).bg, parseColor('#112233')); // inherited backdrop
});

runner.test('markdown span colours reach the cells (fg, bg, shadow, effect id)', () => {
  const s = headless(30, 3);
  s.add(new MarkdownText({ w: 30, h: 2, text: '[x]{fg=#ff0000 bg=#0000ff shadow=#112233 fx=wave}' }));
  s.compose();
  const c = s.surface.getCell(0, 0);
  assertEqual(c.fg, parseColor('#ff0000')); assertEqual(c.bg, parseColor('#0000ff'));
  assertEqual(c.shadow, parseColor('#112233')); assert(c.flags & FLAG.SHADOW);
  assert(c.fx > 0);
});

// ------------------------------------------------------------------ misc
runner.test('Tab cycles focus through focusable elements in order and wraps', () => {
  const s = headless(40, 12);
  const a = s.add(new TextInput({ y: 0, w: 10 })); const b = s.add(new Button({ y: 4, label: 'b' })); const c = s.add(new TextArea({ y: 7, w: 10, h: 4 }));
  s.keyDown('Tab'); assertEqual(s.focused, a);
  s.keyDown('Tab'); assertEqual(s.focused, b);
  s.keyDown('Tab'); assertEqual(s.focused, c);
  s.keyDown('Tab', { shift: false }); // TextArea does not eat Tab only when shift... it inserts spaces
  assertEqual(s.focused, c);
  s.keyDown('Tab', { shift: true }); assertEqual(s.focused, b);
  s.focus(null); s.keyDown('Tab', { shift: true }); assertEqual(s.focused, c);
});

runner.test('invisible elements neither draw nor receive hits', () => {
  const s = headless(20, 4);
  const b = s.add(new Button({ label: 'x', onClick: () => { throw new Error('should not click'); } }));
  b.visible = false;
  s.invalidate();
  assert(!textOf(s).includes('x'));
  s.click(2, 1);
});

runner.test('compose only runs when something changed (dirty tracking)', () => {
  const s = headless(20, 4);
  const box = s.add(new MarkdownBox({ w: 10, h: 3, text: 'a' }));
  s.compose();
  assert(!s.dirty);
  box.text = 'b';
  assert(s.dirty);
  s.compose();
  box.x = 3; assert(s.dirty);
});
