import { TestRunner, assert, assertEqual } from 'uap-game-engine/src/engine/TestRunner.js';
import { parseInline, parseBlocks, parseAttrs, splitChunks } from '../src/ascii/markdown/parse.js';
import { layoutMarkdown, measureMarkdown, chunkCache } from '../src/ascii/markdown/layout.js';
import { DEFAULT_THEME, Theme } from '../src/ascii/core/theme.js';
import { FLAG } from '../src/ascii/core/Surface.js';
import { parseColor } from '../src/ascii/core/color.js';
import { registerEffect, effectId } from '../src/ascii/render/effects.js';

export const runner = new TestRunner();
const T = DEFAULT_THEME;

function lineText(line) {
  let s = '';
  for (const r of line.runs) { s = s.padEnd(r.x, ' ') + r.text; }
  return s;
}
const textLines = (md, w = 40, theme = T, opts) => layoutMarkdown(md, w, theme, opts).lines.map(lineText);
const runsOf = (md, w = 40, theme = T) => layoutMarkdown(md, w, theme).lines.flatMap((l) => l.runs);
const find = (runs, text) => runs.find((r) => r.text.includes(text));

// -------------------------------------------------------------- parser
runner.test('inline: bold, italic, bold-italic, strike, code', () => {
  const n = parseInline('a **b** *c* ***d*** ~~e~~ `f`');
  const types = n.filter((x) => x.t !== 'text').map((x) => x.t);
  assertEqual(types.join(','), 'strong,em,strong,del,code');
  assertEqual(n.find((x) => x.t === 'strong' && x.c[0].t === 'em').c[0].c[0].s, 'd');
});

runner.test('inline: underscores inside words are not emphasis', () => {
  const n = parseInline('snake_case_name and _real_');
  assertEqual(n.filter((x) => x.t === 'em').length, 1);
  assertEqual(n[0].s, 'snake_case_name and ');
});

runner.test('inline: stars with spaces around are literal; nested emphasis works', () => {
  assertEqual(parseInline('2 * 3 * 4').length, 1);
  const n = parseInline('**bold *and italic* text**');
  assertEqual(n.length, 1);
  assertEqual(n[0].t, 'strong');
  assert(n[0].c.some((x) => x.t === 'em'));
});

runner.test('inline: escapes, hard breaks, soft breaks', () => {
  assertEqual(parseInline('\\*not\\*')[0].s, '*not*');
  assertEqual(parseInline('a  \nb').map((x) => x.t).join(','), 'text,br,text');
  assertEqual(parseInline('a\nb').map((x) => x.t).join(','), 'text,sb,text');
  assertEqual(parseInline('a\\\nb').map((x) => x.t).join(','), 'text,br,text');
});

runner.test('inline: links, link attrs, spans, autolinks', () => {
  const l = parseInline('[go](cmd:go "title")')[0];
  assertEqual(l.t, 'link'); assertEqual(l.href, 'cmd:go');
  const k = parseInline('[x](y){fg=red}')[0];
  assertEqual(k.attrs, 'fg=red');
  const sp = parseInline('[hot]{fg=red bg=#222 shadow fx=wave:200}')[0];
  assertEqual(sp.t, 'span');
  const u = parseInline('see https://example.com/a?b=1, ok')[1];
  assertEqual(u.t, 'link'); assertEqual(u.href, 'https://example.com/a?b=1');
  assertEqual(parseInline('<https://x.io>')[0].href, 'https://x.io');
  assertEqual(parseInline('[ ] task')[0].s, '[ ] task'); // brackets without target stay literal
});

runner.test('inline: code spans protect their content', () => {
  const n = parseInline('`**not bold**` and ``a`b``');
  assertEqual(n[0].t, 'code'); assertEqual(n[0].s, '**not bold**');
  assertEqual(n[2].s, 'a`b');
});

runner.test('attribute parsing', () => {
  const a = parseAttrs('fg=red bg="#223344" shadow=#000:2:1 fx=wave:200:10 font=metal bold .warn underline=false');
  assertEqual(a.fg, 'red'); assertEqual(a.bg, '#223344'); assertEqual(a.shadow, '#000');
  assertEqual(a.shadowDx, 2); assertEqual(a.shadowDy, 1);
  assertEqual(a.fx, 'wave'); assertEqual(a.fxParam, 200 | (10 << 8));
  assertEqual(a.font, 'metal'); assertEqual(a.bold, true); assertEqual(a.underline, false);
  assertEqual(a.classes[0], 'warn');
  assertEqual(parseAttrs('shadow').shadow, true);
});

runner.test('blocks: heading, hr, lists, quote, fence', () => {
  const b = parseBlocks('# Title\n\ntext\n\n- a\n- b\n  - nested\n\n1. x\n2. y\n\n> quote\n\n---\n\n```js\ncode\n```');
  assertEqual(b.map((x) => x.type).join(','), 'heading,paragraph,list,list,quote,hr,code');
  assertEqual(b[2].items.length, 2);
  assertEqual(b[2].items[1].blocks[1].type, 'list');
  assertEqual(b[3].ordered, true);
  assertEqual(b[6].lang, 'js'); assertEqual(b[6].text, 'code');
});

runner.test('blocks: task items and ordered start numbers', () => {
  const b = parseBlocks('- [ ] todo\n- [x] done\n\n3. three');
  assertEqual(b[0].items[0].checked, false); assertEqual(b[0].items[1].checked, true);
  assertEqual(b[1].start, 3);
});

runner.test('splitChunks keeps fences whole and splits on blank lines', () => {
  const c = splitChunks('a\nb\n\n```\nx\n\ny\n```\n\nc');
  assertEqual(c.length, 3);
  assertEqual(c[1], '```\nx\n\ny\n```');
});

// -------------------------------------------------------------- layout
runner.test('layout: word wrap fits the width and never splits words that fit', () => {
  const lines = textLines('the quick brown fox jumps over the lazy dog', 16);
  for (const l of lines) assert(l.length <= 16, `"${l}" exceeds 16`);
  assertEqual(lines.join(' '), 'the quick brown fox jumps over the lazy dog');
  assertEqual(lines[0], 'the quick brown');
});

runner.test('layout: overlong words are hard-split', () => {
  const lines = textLines('abcdefghijklmnop', 5);
  assertEqual(lines.join('|'), 'abcde|fghij|klmno|p');
});

runner.test('layout: width 1 and empty text do not crash', () => {
  assertEqual(layoutMarkdown('', 10, T).height, 0);
  assertEqual(layoutMarkdown('ab cd', 1, T).height, 4);
  layoutMarkdown('# h\n- l\n> q\n```\nc\n```', 1, T);
});

runner.test('layout: styles map to the right fonts and flags', () => {
  const runs = runsOf('plain **bold** *ital* ***both*** ~~gone~~ [link](x)');
  assertEqual(find(runs, 'plain').style.font, 0);
  assertEqual(find(runs, 'bold').style.font, 1);
  assertEqual(find(runs, 'ital').style.font, 2);
  assertEqual(find(runs, 'both').style.font, 3);
  assert(find(runs, 'gone').style.flags & FLAG.STRIKE);
  const link = find(runs, 'link');
  assert(link.style.flags & FLAG.UNDERLINE); assertEqual(link.href, 'x');
  assertEqual(link.style.fg, parseColor(T.colors.link));
});

runner.test('layout: colour spans recolour text, background, shadow and effects', () => {
  registerEffect('testfx', { color: 'fx.fg.rgb *= 0.5;' });
  const runs = runsOf('[hot]{fg=#ff0000 bg=#001122 shadow=#000000 fx=testfx:7} cold');
  const hot = find(runs, 'hot').style;
  assertEqual(hot.fg, parseColor('#ff0000')); assertEqual(hot.bg, parseColor('#001122'));
  assertEqual(hot.shadow, parseColor('#000000'));
  assertEqual(hot.fx, effectId('testfx')); assertEqual(hot.fxParam, 7);
  const cold = find(runs, 'cold').style;
  assertEqual(cold.bg, 0); assertEqual(cold.shadow, 0); assertEqual(cold.fx, 0);
});

runner.test('layout: spans nest and combine with emphasis; named classes come from the theme', () => {
  const th = new Theme({ styles: { shout: { fg: '#ff00ff', bold: true } } });
  const runs = runsOf('[a **b**]{fg=red} [c]{.shout}', 40, th);
  const b = find(runs, 'b').style;
  assertEqual(b.fg, parseColor('red')); assertEqual(b.font, 1);
  const c = find(runs, 'c').style;
  assertEqual(c.fg, parseColor('#ff00ff')); assertEqual(c.font, 1);
});

runner.test('layout: links are collected with their cell ranges, even across wraps', () => {
  const L = layoutMarkdown('go [long link text here](a:b) now', 12, T);
  assert(L.links.length >= 2, 'link split by wrapping yields one range per line');
  assert(L.links.every((l) => l.href === 'a:b'));
  const first = L.links[0];
  assertEqual(L.lines[first.y].runs.find((r) => r.href).text.length, first.x1 - first.x0);
  const one = layoutMarkdown('x [ab](h) y', 40, T).links;
  assertEqual(one.length, 1); assertEqual(one[0].x0, 2); assertEqual(one[0].x1, 4); assertEqual(one[0].text, 'ab');
});

runner.test('layout: lists use hanging indents and bullets', () => {
  const t = textLines('- alpha beta gamma delta\n- two\n  - nested', 14);
  assertEqual(t[0], '• alpha beta');
  assertEqual(t[1], '  gamma delta');
  assert(t.some((l) => l.startsWith('  ◦ nested')), t.join('|'));
  const o = textLines('1. one\n2. two', 20);
  assertEqual(o[0], '1. one'); assertEqual(o[1], '2. two');
});

runner.test('layout: quotes, code blocks, rules, headings', () => {
  assertEqual(textLines('> hello there friend', 10).join('|'), '│ hello|│ there|│ friend');
  const code = layoutMarkdown('```\nlet x = 1;\n```', 20, T);
  assertEqual(lineText(code.lines[0]), ' let x = 1;');
  assert(code.lines[0].fill, 'code line has a fill style for the full row');
  assertEqual(textLines('---', 6)[0], '──────');
  const h = textLines('# Big', 10);
  assertEqual(h[0], 'Big'); assertEqual(h[1], '═'.repeat(10));
  const hr = runsOf('# Big', 10);
  assertEqual(hr[0].style.font, 3); // h1: metal-bold
});

runner.test('layout: tasks render checkboxes', () => {
  const t = textLines('- [x] done\n- [ ] todo', 20);
  assertEqual(t[0], '■ done'); assertEqual(t[1], '□ todo');
});

runner.test('layout: paragraphs are separated by one blank row; lineBreaks=preserve keeps newlines', () => {
  assertEqual(textLines('a\n\nb', 10).join('|'), 'a||b');
  assertEqual(textLines('a\nb', 10).join('|'), 'a b');
  assertEqual(textLines('a\nb', 10, T, { lineBreaks: 'preserve' }).join('|'), 'a|b');
});

runner.test('measureMarkdown matches layout height', () => {
  const md = '# T\n\nsome words that wrap around a few times in here\n\n- a\n- b';
  assertEqual(measureMarkdown(md, 12, T), layoutMarkdown(md, 12, T).height);
  assert(measureMarkdown(md, 12, T) > measureMarkdown(md, 60, T));
});

// -------------------------------------------------------------- caching
runner.test('cache: re-laying out identical text hits the chunk cache', () => {
  const md = 'para one\n\npara two\n\npara three';
  layoutMarkdown(md, 33, T);
  const again = layoutMarkdown(md, 33, T);
  assertEqual(again.stats.laidOut, 0); assertEqual(again.stats.chunks, 3);
});

runner.test('cache: editing one paragraph only re-lays-out that chunk', () => {
  layoutMarkdown('alpha\n\nbeta\n\ngamma', 31, T);
  const edited = layoutMarkdown('alpha\n\nBETA!\n\ngamma', 31, T);
  assertEqual(edited.stats.laidOut, 1);
});

runner.test('cache: width and theme changes invalidate', () => {
  layoutMarkdown('same text', 20, T);
  assertEqual(layoutMarkdown('same text', 21, T).stats.laidOut, 1);
  const th = new Theme();
  layoutMarkdown('themed', 20, th);
  th.setColor('fg', '#123456');
  assertEqual(layoutMarkdown('themed', 20, th).stats.laidOut, 1);
});

runner.test('cache: registering an effect invalidates layouts that might name it', () => {
  layoutMarkdown('[x]{fx=later_fx}', 25, T);
  registerEffect('later_fx', { color: 'fx.ink = 1.0;' });
  const L = layoutMarkdown('[x]{fx=later_fx}', 25, T);
  assertEqual(L.stats.laidOut, 1);
  assertEqual(L.lines[0].runs[0].style.fx, effectId('later_fx'));
});

runner.test('cache: is bounded (LRU)', () => {
  for (let i = 0; i < 1500; i++) layoutMarkdown('unique chunk ' + i, 29, T);
  assert(chunkCache.size <= 1024, 'cache size ' + chunkCache.size);
});

runner.test('perf: large document re-layout is fast when mostly cached', () => {
  const doc = Array.from({ length: 400 }, (_, i) => `## Section ${i}\n\nSome **bold** and *italic* text with a [link](x:${i}) in paragraph ${i}.`).join('\n\n');
  layoutMarkdown(doc, 60, T);
  const t0 = performance.now();
  for (let i = 0; i < 20; i++) layoutMarkdown(doc, 60, T);
  const per = (performance.now() - t0) / 20;
  assert(per < 25, `cached re-layout took ${per.toFixed(2)}ms`);
});
