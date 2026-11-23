import { TestRunner, assert, assertEqual } from 'uap-game-engine/src/engine/TestRunner.js';
import { TextArea, TextInput, TextModel, clipboard, FLAG, parseColor, DEFAULT_THEME, glyphIndex } from '../src/index.js';
import { headless } from './helpers.js';

export const runner = new TestRunner();
const ctrl = { ctrl: true }, meta = { meta: true }, alt = { alt: true }, shift = { shift: true };

function area(value, opts = {}) {
  const s = headless(50, 14);
  const ta = s.add(new TextArea({ x: 0, y: 0, w: 40, h: 8, value, ...opts }));
  ta.focus();
  return { s, ta };
}
const sel = (ta) => ta.selectedText;

// ------------------------------------------------------------------ model
runner.test('TextModel: word ranges and word jumps use word / space / punctuation classes', () => {
  const m = new TextModel('foo.bar  baz_1');
  assertEqual(m.wordRange(0, 1).join(), '0,3');
  assertEqual(m.wordRange(0, 3).join(), '3,4');      // the dot
  assertEqual(m.wordRange(0, 9).join(), '9,14');     // snake_case counts as one word
  assertEqual(m.wordRightPos(0, 0).col, 3);
  assertEqual(m.wordRightPos(0, 3).col, 4);
  assertEqual(m.wordRightPos(0, 7).col, 14);
  assertEqual(m.wordLeftPos(0, 14).col, 9);
  assertEqual(m.wordLeftPos(0, 8).col, 4);
});

runner.test('TextModel: selection normalises, collapses on plain arrows, deletes and replaces', () => {
  const m = new TextModel('hello\nworld');
  m.select(1, 3, 0, 2);
  assertEqual(m.selectedText(), 'llo\nwor');
  m.left(false); assertEqual(`${m.row},${m.col}`, '0,2');
  m.select(0, 1, 1, 2); m.right(false); assertEqual(`${m.row},${m.col}`, '1,2');
  m.select(0, 1, 1, 2);
  assert(m.insert('XY'));
  assertEqual(m.text, 'hXYrld');
  m.selectAll(); m.backspace(); assertEqual(m.text, '');
});

runner.test('TextModel: single-line mode strips newlines and maps up/down to start/end', () => {
  const m = new TextModel('', { multiline: false });
  m.insert('a\nb'); assertEqual(m.text, 'a b');
  m.up(false); assertEqual(m.col, 0); m.down(false); assertEqual(m.col, 3);
  assertEqual(m.newline(), false);
});

// ------------------------------------------------------------------ keyboard selection
runner.test('shift+arrows extend the selection; plain arrows collapse it', () => {
  const { s, ta } = area('hello world\nsecond line');
  s.keyDown('Home', ctrl);
  s.keyDown('ArrowRight', shift); s.keyDown('ArrowRight', shift); s.keyDown('ArrowRight', shift);
  assertEqual(sel(ta), 'hel');
  s.keyDown('ArrowDown', shift);
  assertEqual(sel(ta), 'hello world\nsec');
  s.keyDown('ArrowLeft', shift); assertEqual(sel(ta), 'hello world\nse');
  s.keyDown('ArrowLeft'); assertEqual(ta.selection, null); assertEqual(`${ta.row},${ta.col}`, '0,0'); // collapses to the selection start
});

runner.test('typing replaces the selection; backspace/delete remove it', () => {
  const { s, ta } = area('abcdef');
  s.keyDown('Home', ctrl); s.keyDown('ArrowRight'); s.keyDown('ArrowRight', shift); s.keyDown('ArrowRight', shift);
  s.type('Z'); assertEqual(ta.value, 'aZdef');
  s.keyDown('ArrowLeft', shift); s.keyDown('Backspace'); assertEqual(ta.value, 'adef');
  s.keyDown('ArrowRight', shift); s.keyDown('Delete'); assertEqual(ta.value, 'aef');
});

runner.test('ctrl/cmd+A selects everything', () => {
  const { s, ta } = area('one\ntwo\nthree');
  s.keyDown('a', ctrl); assertEqual(sel(ta), 'one\ntwo\nthree');
  s.keyDown('ArrowLeft'); s.keyDown('a', meta); assertEqual(sel(ta), 'one\ntwo\nthree');
});

runner.test('ctrl+C / ctrl+V / ctrl+X use the shared clipboard (also across widgets)', () => {
  const { s, ta } = area('alpha beta');
  s.keyDown('Home', ctrl); s.keyDown('ArrowRight', { ...alt, ...shift });
  assertEqual(sel(ta), 'alpha');
  s.keyDown('c', ctrl); assertEqual(clipboard.text, 'alpha');
  s.keyDown('End'); s.keyDown('v', ctrl); assertEqual(ta.value, 'alpha betaalpha');
  s.keyDown('Home', ctrl); s.keyDown('ArrowRight', { ...alt, ...shift }); s.keyDown('x', ctrl);
  assertEqual(ta.value, ' betaalpha'); assertEqual(clipboard.text, 'alpha');
  const inp = s.add(new TextInput({ y: 10, w: 20 })); inp.focus();
  s.keyDown('v', meta); assertEqual(inp.value, 'alpha');
  s.paste('multi\nline'); assertEqual(inp.value, 'alphamulti line'); // pasted newlines become spaces in an input
});

runner.test('native ctrl+V is left to the browser (no double paste); paste events insert', () => {
  const { s, ta } = area('');
  clipboard.copy('X');
  assertEqual(s.keyDown('v', { ...ctrl, native: true }), false);
  assertEqual(ta.value, '');
  s.paste('hello'); assertEqual(ta.value, 'hello');
});

runner.test('ctrl+D selects the word, then each next occurrence (wrapping)', () => {
  const { s, ta } = area('foo bar foo\nfoo');
  s.keyDown('Home', ctrl); s.keyDown('ArrowRight');
  s.keyDown('d', ctrl); assertEqual(sel(ta), 'foo'); assertEqual(ta.selection.sc, 0);
  s.keyDown('d', ctrl); assertEqual(ta.selection.sc, 8); assertEqual(ta.selection.sr, 0);
  s.keyDown('d', ctrl); assertEqual(ta.selection.sr, 1);
  s.keyDown('d', ctrl); assertEqual(ta.selection.sr, 0); assertEqual(ta.selection.sc, 0); // wrapped
});

runner.test('option/alt jumps by words (and ctrl as on other platforms); shift extends; alt+backspace deletes a word', () => {
  const { s, ta } = area('hello big.world');
  s.keyDown('Home');
  s.keyDown('ArrowRight', alt); assertEqual(ta.col, 5);
  s.keyDown('ArrowRight', alt); assertEqual(ta.col, 9);
  s.keyDown('ArrowRight', alt); assertEqual(ta.col, 10);
  s.keyDown('ArrowLeft', alt); assertEqual(ta.col, 9);
  s.keyDown('ArrowLeft', alt); assertEqual(ta.col, 6);
  s.keyDown('ArrowRight', { ctrl: true, shift: true }); assertEqual(sel(ta), 'big');
  s.keyDown('End'); s.keyDown('Backspace', alt); assertEqual(ta.value, 'hello big.');
  s.keyDown('Backspace', alt); assertEqual(ta.value, 'hello big');
});

runner.test('cmd+arrows: up/down = document top/bottom, left/right = line start/end (shift selects)', () => {
  const { s, ta } = area('first line\nsecond line\nthird');
  s.keyDown('ArrowDown'); s.keyDown('ArrowRight'); s.keyDown('ArrowRight');
  s.keyDown('ArrowRight', meta); assertEqual(`${ta.row},${ta.col}`, '1,11');
  s.keyDown('ArrowLeft', meta); assertEqual(`${ta.row},${ta.col}`, '1,0');
  s.keyDown('ArrowDown', meta); assertEqual(`${ta.row},${ta.col}`, '2,5');
  s.keyDown('ArrowUp', meta); assertEqual(`${ta.row},${ta.col}`, '0,0');
  s.keyDown('ArrowDown', { meta: true, shift: true }); assertEqual(sel(ta), 'first line\nsecond line\nthird');
  s.keyDown('ArrowLeft'); s.keyDown('End', meta); s.keyDown('ArrowLeft', { meta: true, shift: true });
  assertEqual(sel(ta), 'third');
  s.keyDown('Backspace', meta); // already collapsed? deletes the selection first
  assertEqual(ta.value, 'first line\nsecond line\n');
});

// ------------------------------------------------------------------ mouse selection
runner.test('mouse: click places caret, shift+click extends, drag selects (even outside the box)', () => {
  const { s, ta } = area('hello world\nsecond');
  // inner text starts at x=2 (border+padding), y=1
  s.pointerDown(2 + 2, 1);
  assertEqual(`${ta.row},${ta.col}`, '0,2');
  s.pointerMove(2 + 8, 1); assertEqual(sel(ta), 'llo wo');
  s.pointerMove(2 + 3, 2); assertEqual(sel(ta), 'llo world\nsec');
  s.pointerMove(200, 200); // far outside: clamps to the end of the text
  assertEqual(sel(ta), 'llo world\nsecond');
  s.pointerUp(200, 200);
  s.pointerMove(5, 5); // no drag after release
  assertEqual(sel(ta), 'llo world\nsecond');
  s.click(2 + 1, 1); s.pointerDown(2 + 4, 1, shift); assertEqual(sel(ta), 'ell');
});

runner.test('double-click selects a word, triple-click the line; slow second click is just a click', () => {
  const { s, ta } = area('alpha beta gamma\nsecond');
  let t = 1000;
  s.now = () => t;
  s.click(2 + 7, 1); t += 100; s.click(2 + 7, 1);
  assertEqual(sel(ta), 'beta');
  t += 100; s.click(2 + 7, 1);
  assertEqual(sel(ta), 'alpha beta gamma\n');
  t += 100; s.click(2 + 7, 1); // fourth click starts over
  assertEqual(ta.selection, null);
  t += 1000; s.click(2 + 7, 1); t += 1000; s.click(2 + 7, 1);
  assertEqual(ta.selection, null);
});

runner.test('mouse selection works in TextInput too; double-click selects a word', () => {
  const s = headless(40, 6);
  const inp = s.add(new TextInput({ w: 30, value: 'one two three' }));
  let t = 0; s.now = () => t;
  s.click(2 + 5, 1); t += 80; s.click(2 + 5, 1);
  assertEqual(inp.selectedText, 'two');
  s.keyDown('a', ctrl); assertEqual(inp.selectedText, 'one two three');
  s.type('x'); assertEqual(inp.value, 'x');
});

runner.test('selection is painted with the theme selection colour and does not hide text', () => {
  const { s, ta } = area('hello');
  s.keyDown('Home', ctrl); s.keyDown('ArrowRight', shift); s.keyDown('ArrowRight', shift);
  s.compose();
  const sc = parseColor(DEFAULT_THEME.colors.selection);
  assertEqual(s.surface.getCell(2, 1).bg, sc); assertEqual(s.surface.getCell(3, 1).bg, sc);
  assert(s.surface.getCell(4, 1).bg !== sc);
  assertEqual(s.surface.getCell(2, 1).glyph, 'h'.charCodeAt(0));
});

runner.test('multi-line selections mark the line end; events: select / input / change', () => {
  const { s, ta } = area('ab\ncd');
  const log = [];
  ta.on('select', (e) => log.push('select:' + e.text.replace('\n', '\\n')));
  ta.on('input', () => log.push('input'));
  ta.on('change', (e) => log.push('change:' + e.value));
  s.keyDown('Home', ctrl); s.keyDown('ArrowDown', shift);
  s.compose();
  assertEqual(s.surface.getCell(2 + 2, 1).bg, parseColor(DEFAULT_THEME.colors.selection)); // the newline cell
  s.keyDown('ArrowRight', shift);
  assert(log.includes('select:ab\\nc'));
  s.type('Q'); assertEqual(log.filter((l) => l === 'input').length, 1);
  ta.blur(); assert(log.includes('change:Qd'));
});

// ------------------------------------------------------------------ colouring
runner.test('highlight(): per-line spans recolour text, background and font in TextArea', () => {
  const { s, ta } = area('let x = 1\nplain', {
    highlight: (line) => (line.startsWith('let')
      ? [{ start: 0, end: 3, fg: '#ff0000', bold: true }, { start: 8, end: 9, fg: 'warn', bg: '#000055', underline: true }] : []),
  });
  ta.blur(); s.compose();
  const red = parseColor('#ff0000');
  for (let c = 0; c < 3; c++) { const cell = s.surface.getCell(2 + c, 1); assertEqual(cell.fg, red); assertEqual(cell.font, 1); }
  const x = s.surface.getCell(2 + 4, 1);
  assertEqual(x.font, 0); assert(x.fg !== red);
  const one = s.surface.getCell(2 + 8, 1);
  assertEqual(one.bg, parseColor('#000055')); assert(one.flags & FLAG.UNDERLINE); assertEqual(one.fg, parseColor(DEFAULT_THEME.colors.warn));
  assertEqual(s.surface.getCell(2, 2).fg, parseColor(DEFAULT_THEME.colors.fg)); // second line untouched
});

runner.test('highlight(): receives (line,row,ctx) and can use effects/shadows; selection paints over it', () => {
  const seen = [];
  const { s, ta } = area('a\nb', { highlight: (line, row, ctx) => { seen.push([line, row, ctx.lines.length]); return [{ start: 0, end: 1, fx: 'wave', shadow: '#112233', fg: 'cyan' }]; } });
  ta.blur(); s.compose();
  assert(seen.some((x) => x.join() === 'a,0,2') && seen.some((x) => x.join() === 'b,1,2'));
  const c = s.surface.getCell(2, 1);
  assert(c.fx > 0 && c.flags & FLAG.SHADOW); assertEqual(c.shadow, parseColor('#112233'));
  ta.selectAll(); s.compose();
  const c2 = s.surface.getCell(2, 1);
  assertEqual(c2.bg, parseColor(DEFAULT_THEME.colors.selection)); assertEqual(c2.fg, parseColor('cyan'));
});

runner.test('marks: external decorations (lint warnings) can be added, ranged, and removed', () => {
  const { s, ta } = area('one two\nthree four');
  ta.blur();
  const id = ta.addMark({ row: 0, start: 4, end: 7, underline: true, fg: 'danger', fx: 'wave' });
  const group = ta.markRange(0, 5, 1, 5, { bg: '#330000' });
  s.compose();
  const c = s.surface.getCell(2 + 4, 1);
  assert(c.flags & FLAG.UNDERLINE); assertEqual(c.fg, parseColor(DEFAULT_THEME.colors.danger)); assert(c.fx > 0);
  assertEqual(s.surface.getCell(2 + 6, 1).bg, parseColor('#330000'));
  assertEqual(s.surface.getCell(2 + 2, 2).bg, parseColor('#330000'));      // second line part of the range
  assert(s.surface.getCell(2 + 6, 2).bg !== parseColor('#330000'));
  ta.removeMark(id); ta.removeMark(group); s.compose();
  assert(!(s.surface.getCell(2 + 4, 1).flags & FLAG.UNDERLINE));
  assertEqual(ta.marks.length, 0);
});

runner.test('TextInput supports the same colouring (highlight + marks), also with password masking', () => {
  const s = headless(40, 6);
  const inp = s.add(new TextInput({ w: 30, value: 'cmd 42', highlight: (v) => [{ start: 4, end: 6, fg: 'orange', bold: true }] }));
  inp.addMark({ start: 0, end: 3, underline: true });
  s.compose();
  assertEqual(s.surface.getCell(2 + 4, 1).fg, parseColor('orange')); assertEqual(s.surface.getCell(2 + 4, 1).font, 1);
  assert(s.surface.getCell(2, 1).flags & FLAG.UNDERLINE);
  const pw = s.add(new TextInput({ y: 3, w: 20, password: true, value: 'abcd', highlight: () => [{ start: 0, end: 2, fg: 'red' }] }));
  s.compose();
  assertEqual(s.surface.getCell(2, 4).fg, parseColor('red'));
  assertEqual(s.surface.getCell(2, 4).glyph, glyphIndex('•'));
  assertEqual(pw.value, 'abcd');
});

runner.test('changing the highlighter or calling refresh() repaints', () => {
  const { s, ta } = area('abc');
  s.compose(); assert(!s.dirty);
  ta.highlight = () => [{ start: 0, end: 1, fg: 'red' }];
  assert(s.dirty);
  s.compose(); assert(!s.dirty);
  ta.refresh(); assert(s.dirty);
});

// ------------------------------------------------------------------ block indent (Tab / Shift+Tab)
runner.test('Tab with several lines selected indents them all (selection kept); Shift+Tab un-indents; one line still inserts spaces', () => {
  const { s, ta } = area('one\ntwo\nthree\nfour', { tabSize: 4 });
  ta.select(0, 1, 2, 2);                                   // "ne\ntwo\nth"
  s.keyDown('Tab');
  assertEqual(ta.value, '    one\n    two\n    three\nfour');
  assertEqual(sel(ta), 'ne\n    two\n    th');             // still the same text selected
  s.keyDown('Tab'); assertEqual(ta.value, '        one\n        two\n        three\nfour');
  s.keyDown('Tab', shift); assertEqual(ta.value, '    one\n    two\n    three\nfour');
  assertEqual(sel(ta), 'ne\n    two\n    th');
  s.keyDown('Tab', shift); s.keyDown('Tab', shift);        // already flush left: nothing more to remove
  assertEqual(ta.value, 'one\ntwo\nthree\nfour');
  assertEqual(sel(ta), 'ne\ntwo\nth');
  // a selection that ends at column 0 of the next line does not touch that line
  ta.select(0, 0, 2, 0); s.keyDown('Tab');
  assertEqual(ta.value, '    one\n    two\nthree\nfour');
  // blank lines stay blank, partial indents are removed up to the tab size, tab characters count as one level
  ta.value = 'a\n\n  b\n\tc'; ta.select(0, 0, 3, 1);
  s.keyDown('Tab'); assertEqual(ta.value, '    a\n\n      b\n    \tc');
  s.keyDown('Tab', shift); assertEqual(ta.value, 'a\n\n  b\n\tc');
  s.keyDown('Tab', shift); assertEqual(ta.value, 'a\n\nb\nc');   // (less than a full tab of spaces goes too; a tab character is one level)
  // one line (or no selection): Tab inserts spaces as before, Shift+Tab is not eaten (focus navigation)
  ta.value = 'ab'; ta.setCursor(0, 1); s.keyDown('Tab'); assertEqual(ta.value, 'a   b');
  ta.select(0, 0, 0, 2); s.keyDown('Tab'); assertEqual(ta.value, '    b');
  s.keyDown('Tab', shift); assertEqual(ta.value, '    b');                  // plain Shift+Tab is left to focus navigation
});

runner.test('Tab / Shift+Tab block indent is one undo-able edit event and respects readOnly and tabSize', () => {
  const { s, ta } = area('a\nb', { tabSize: 2 });
  let inputs = 0; ta.on('input', () => inputs++);
  ta.selectAll(); s.keyDown('Tab');
  assertEqual(ta.value, '  a\n  b'); assertEqual(inputs, 1);
  s.keyDown('Tab', shift); assertEqual(ta.value, 'a\nb'); assertEqual(inputs, 2);
  s.keyDown('Tab', shift); assertEqual(inputs, 2);          // nothing to remove: no edit event
  ta.readOnly = true; s.keyDown('Tab'); assertEqual(ta.value, 'a\nb');
});

// ------------------------------------------------------------------ caret blink
runner.test('the caret stays solid while typing or moving and only blinks after a pause', () => {
  const { s, ta } = area('hello');
  const caretOn = (t) => { s.time = t; ta.update(); return ta._caretOn; };
  s.time = 10; s.keyDown('ArrowRight');                      // activity at t = 10
  assert(caretOn(10.0)); assert(caretOn(10.3)); assert(caretOn(10.6));
  assert(caretOn(10.7));                                      // would be "off" in the blink cycle (10.5-11) but is still held
  ta.insertText('x');                                         // typing renews the hold
  assert(caretOn(10.9)); assert(caretOn(11.4));
  const seen = new Set();
  for (let t = 12; t < 14; t += 0.25) seen.add(caretOn(t));
  assertEqual(seen.size, 2);                                  // idle: it blinks again (on and off)
  s.time = 20; s.keyDown('ArrowLeft'); assert(caretOn(20.2) && caretOn(20.6));   // moving holds it as well
  s.time = 30; s.pointerDown(2 + 1, 1); assert(caretOn(30.0) && caretOn(30.7));   // so does clicking
});

// ------------------------------------------------------------------ double-click + drag selects whole words
runner.test('double-click and drag selects word by word (both directions, across lines); triple-click drag selects lines', () => {
  const { s, ta } = area('alpha beta gamma delta\nsecond line here\nthird');
  let t = 1000; s.now = () => t;
  const x = (c) => 2 + c;
  s.click(x(7), 1); t += 100; s.pointerDown(x(7), 1);
  assertEqual(sel(ta), 'beta');
  s.pointerMove(x(14), 1); assertEqual(sel(ta), 'beta gamma');          // dragging into the middle of "gamma" takes the whole word
  s.pointerMove(x(20), 1); assertEqual(sel(ta), 'beta gamma delta');
  s.pointerMove(x(2), 1); assertEqual(sel(ta), 'alpha beta');           // back past the start: whole words on the left
  s.pointerMove(x(8), 2); assertEqual(sel(ta), 'beta gamma delta\nsecond line');
  s.pointerMove(x(7), 1); assertEqual(sel(ta), 'beta');
  s.pointerUp(x(7), 1);
  // a plain drag is unchanged: character by character
  t += 2000; s.pointerDown(x(2), 1); s.pointerMove(x(9), 1); assertEqual(sel(ta), 'pha bet'); s.pointerUp(x(9), 1);
  // triple-click and drag: whole lines
  t += 2000; s.click(x(3), 2); t += 100; s.click(x(3), 2); t += 100; s.pointerDown(x(3), 2);
  assertEqual(sel(ta), 'second line here\n');
  s.pointerMove(x(2), 3); assertEqual(sel(ta), 'second line here\nthird');
  s.pointerMove(x(2), 1); assertEqual(sel(ta), 'alpha beta gamma delta\nsecond line here\n');
  s.pointerUp(x(2), 1);
});

// ------------------------------------------------------------------ copy / cut the caret's line
runner.test('Ctrl+C / Ctrl+X with no selection copy / cut the caret line; paste puts a copied line back as a whole line', () => {
  const { s, ta } = area('first\nsecond\nthird');
  ta.setCursor(1, 3);
  s.keyDown('c', ctrl);
  assertEqual(clipboard.text, 'second\n');
  assertEqual(ta.value, 'first\nsecond\nthird');                          // copy changes nothing
  ta.setCursor(2, 2); s.keyDown('v', { ctrl: true });                       // (not native: pastes through the in-app clipboard)
  assertEqual(ta.value, 'first\nsecond\nsecond\nthird');                   // inserted as a whole line above the caret line
  assertEqual(`${ta.row},${ta.col}`, '3,2');                               // the caret stays on its own line
  ta.setCursor(0, 2); s.keyDown('x', ctrl);                                // cut the first line
  assertEqual(clipboard.text, 'first\n'); assertEqual(ta.value, 'second\nsecond\nthird'); assertEqual(`${ta.row},${ta.col}`, '0,2');
  ta.setCursor(2, 1); s.keyDown('x', ctrl); assertEqual(ta.value, 'second\nsecond'); assertEqual(ta.row, 1);   // the last line
  ta.setCursor(0, 0); s.keyDown('x', ctrl); s.keyDown('x', ctrl);
  assertEqual(ta.value, ''); assertEqual(clipboard.text, 'second\n');
  // a real selection still wins, and does not paste as a line
  ta.value = 'abc def'; ta.select(0, 0, 0, 3); s.keyDown('c', ctrl); assertEqual(clipboard.text, 'abc');
  ta.setCursor(0, 7); s.keyDown('v', { ctrl: true }); assertEqual(ta.value, 'abc defabc');
  ta.select(0, 0, 0, 3); s.keyDown('x', meta); assertEqual(ta.value, ' defabc');
  // a pasted line replaces a selection normally; a text copied elsewhere is never treated as a line
  clipboard.copy('plain'); ta.setCursor(0, 1); s.keyDown('v', { ctrl: true }); assertEqual(ta.value, ' plaindefabc');
  // read-only boxes copy but do not cut; TextInput copies / cuts its whole value
  const ro = area('keep\nme', { readOnly: true }); ro.ta.setCursor(0, 0); ro.s.keyDown('x', ctrl);
  assertEqual(ro.ta.value, 'keep\nme'); assertEqual(clipboard.text, 'keep\n');
  const s2 = headless(30, 5); const inp = s2.add(new TextInput({ w: 20, value: 'single line' })); inp.focus();
  s2.keyDown('c', ctrl); assertEqual(clipboard.text, 'single line');
  s2.keyDown('x', ctrl); assertEqual(inp.value, ''); assertEqual(clipboard.text, 'single line');
  s2.keyDown('v', { ctrl: true }); assertEqual(inp.value, 'single line');
  inp.value = ''; clipboard.copy('zzz'); s2.keyDown('c', ctrl); assertEqual(clipboard.text, 'zzz');         // nothing to copy: clipboard untouched
});
