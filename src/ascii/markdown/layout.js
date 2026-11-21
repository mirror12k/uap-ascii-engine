import { Style, FLAG } from '../core/Surface.js';
import { effectId, effectsState } from '../render/effects.js';
import { splitChunks, parseBlocks, parseAttrs } from './parse.js';
import { LRU } from './cache.js';
import { FONT_NAMES } from '../font/atlas.js';

// Two cache levels:
//   chunkCache : chunk source + width + theme/effect versions  -> laid-out lines of that chunk
//   (per element, see ui/MarkdownBox.js): full text + width -> assembled layout
export const chunkCache = new LRU(1024);

/** Layout result: { lines: [{ runs:[{x,text,style,href}], fill:Style|null }], links:[{y,x0,x1,href,text}], height } */

// ------------------------------------------------------------------ inline state -> Style
class State {
  constructor(o = {}) {
    this.bold = false; this.italic = false; this.underline = false; this.strike = false; this.invert = false;
    this.fg = 0; this.bg = 0; this.shadow = 0; this.shadowDx = 0; this.shadowDy = 0;
    this.fx = 0; this.fxParam = 0; this.font = -1; this.href = null; this.code = false;
    Object.assign(this, o);
  }
  child() { return new State(this); }
}

function applyAttrs(state, attrs, theme) {
  const apply = (a) => {
    if (a.fg !== undefined) state.fg = theme.color(a.fg, state.fg);
    if (a.bg !== undefined) state.bg = theme.color(a.bg, state.bg);
    if (a.shadow !== undefined) {
      state.shadow = a.shadow === true ? theme.color('shadow') : theme.color(a.shadow, theme.color('shadow'));
      if (a.shadowDx !== undefined) { state.shadowDx = a.shadowDx; state.shadowDy = a.shadowDy; }
    }
    if (a.fx !== undefined) { state.fx = effectId(a.fx); state.fxParam = a.fxParam || 0; }
    if (a.bold !== undefined) state.bold = a.bold;
    if (a.italic !== undefined) state.italic = a.italic;
    if (a.underline !== undefined) state.underline = a.underline;
    if (a.strike !== undefined) state.strike = a.strike;
    if (a.invert !== undefined) state.invert = a.invert;
    if (a.font !== undefined) { const f = FONT_NAMES.indexOf(a.font); if (f >= 0) state.font = f; }
  };
  for (const cls of attrs.classes) {
    const def = theme.styles[cls];
    if (def) apply(def);
  }
  apply(attrs);
}

const styleKeyCache = new WeakMap(); // theme -> Map(key -> Style) – cleared with theme version below
function toStyle(state, theme) {
  let m = styleKeyCache.get(theme);
  if (!m || m.version !== theme.version + ':' + effectsState.version) {
    m = new Map();
    m.version = theme.version + ':' + effectsState.version;
    styleKeyCache.set(theme, m);
  }
  const key = [state.bold, state.italic, state.underline, state.strike, state.invert, state.fg, state.bg, state.shadow,
    state.shadowDx, state.shadowDy, state.fx, state.fxParam, state.font, state.code].join(',');
  let s = m.get(key);
  if (s) return s;
  const font = state.font >= 0 ? state.font : (state.italic ? 2 : 0) + (state.bold ? 1 : 0);
  let flags = 0;
  if (state.underline) flags |= FLAG.UNDERLINE;
  if (state.strike) flags |= FLAG.STRIKE;
  if (state.invert) flags |= FLAG.INVERT;
  s = new Style({
    fg: state.fg || theme.color('fg'), bg: state.bg, font, flags, shadow: state.shadow,
    shadowDx: state.shadowDx, shadowDy: state.shadowDy, fx: state.fx, fxParam: state.fxParam,
  });
  m.set(key, s);
  return s;
}

// ------------------------------------------------------------------ inline -> items
function inlineItems(nodes, state, theme, out = []) {
  for (const n of nodes) {
    switch (n.t) {
      case 'text': out.push({ k: 'text', s: n.s.replace(/\t/g, '    '), style: toStyle(state, theme), href: state.href }); break;
      case 'sb': out.push({ k: 'sb' }); break;
      case 'br': out.push({ k: 'br' }); break;
      case 'strong': { const c = state.child(); c.bold = true; inlineItems(n.c, c, theme, out); break; }
      case 'em': { const c = state.child(); c.italic = true; inlineItems(n.c, c, theme, out); break; }
      case 'del': { const c = state.child(); c.strike = true; inlineItems(n.c, c, theme, out); break; }
      case 'code': {
        const c = state.child();
        c.code = true; c.font = state.bold ? 1 : 0;
        c.fg = theme.color('codeFg'); c.bg = theme.color('codeBg');
        out.push({ k: 'text', s: n.s, style: toStyle(c, theme), href: state.href, nobreak: false });
        break;
      }
      case 'link': {
        const c = state.child();
        c.href = n.href; c.underline = true;
        if (!c.fg || c.fg === state.fg) c.fg = theme.color('link');
        if (n.attrs) applyAttrs(c, parseAttrs(n.attrs), theme);
        inlineItems(n.c, c, theme, out);
        break;
      }
      case 'span': {
        const c = state.child();
        applyAttrs(c, parseAttrs(n.attrs), theme);
        inlineItems(n.c, c, theme, out);
        break;
      }
      default: break;
    }
  }
  return out;
}

// ------------------------------------------------------------------ wrapping
// length in code points (surrogate pairs count once) without allocating
const cpLen = (s) => { let n = s.length; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); if (c >= 0xd800 && c < 0xdc00) n--; } return n; };

/** Greedy word wrap of inline items into lines of segments. */
function wrap(items, width, preserveNewlines) {
  const lines = [];
  let line = [];
  let x = 0;
  let word = [];
  let wlen = 0;
  let space = null;
  width = Math.max(1, width);

  const newline = () => { lines.push(line); line = []; x = 0; };
  const pushSeg = (text, style, href) => {
    const last = line[line.length - 1];
    if (last && last.style === style && last.href === href) last.text += text;
    else line.push({ text, style, href });
  };
  const placeWord = () => {
    if (!wlen) { return; }
    const sp = space && x > 0 ? 1 : 0;
    if (x > 0 && x + sp + wlen > width) newline();
    else if (sp) { pushSeg(' ', space.style, space.href); x += 1; }
    if (wlen > width) {
      for (const piece of word) {
        for (const ch of piece.text) {
          if (x >= width) newline();
          pushSeg(ch, piece.style, piece.href);
          x++;
        }
      }
    } else {
      for (const piece of word) pushSeg(piece.text, piece.style, piece.href);
      x += wlen;
    }
    word = []; wlen = 0; space = null;
  };

  let seen = null;
  for (const it of items) {
    if (it.style) seen = it.style;
    if (it.k === 'br' || (it.k === 'sb' && preserveNewlines)) { placeWord(); space = null; newline(); continue; }
    if (it.k === 'sb') { placeWord(); space = space || { style: seen || new Style(), href: null }; continue; }
    // split text into words and spaces
    const parts = it.s.split(/( +)/);
    for (const p of parts) {
      if (!p) continue;
      if (p[0] === ' ') { placeWord(); space = { style: it.style, href: it.href }; }
      else { word.push({ text: p, style: it.style, href: it.href }); wlen += cpLen(p); }
    }
  }
  placeWord();
  if (line.length || !lines.length) lines.push(line);
  return lines;
}

function segsToLine(segs, dx = 0) {
  const runs = [];
  let x = dx;
  for (const s of segs) { runs.push({ x, text: s.text, style: s.style, href: s.href || null }); x += cpLen(s.text); }
  return { runs, fill: null };
}

const shift = (line, dx) => { for (const r of line.runs) r.x += dx; return line; };
const blank = () => ({ runs: [], fill: null });

// ------------------------------------------------------------------ blocks
function layoutBlocks(list, ctx, depth = 0) {
  const lines = [];
  list.forEach((b, i) => {
    const out = layoutBlock(b, ctx, depth);
    if (i > 0 && out.length && !(b.type === 'list' && depth > 0)) lines.push(blank());
    lines.push(...out);
  });
  return lines;
}

function layoutBlock(b, ctx, depth) {
  const { theme, width } = ctx;
  const base = new State({ fg: ctx.fg || 0 });
  switch (b.type) {
    case 'paragraph': {
      const items = inlineItems(b.inline, base, theme);
      return wrap(items, width, ctx.preserve).map((l) => segsToLine(l));
    }
    case 'heading': {
      const spec = theme.markdown['h' + b.level] || {};
      const st = new State({ fg: theme.color(spec.fg, ctx.fg || 0), bold: !!spec.bold, italic: !!spec.italic });
      const items = inlineItems(b.inline, st, theme);
      const lines = wrap(items, width, false).map((l) => segsToLine(l));
      if (spec.rule) {
        const rs = toStyle(new State({ fg: theme.color(spec.ruleFg || spec.fg, ctx.fg || 0) }), theme);
        lines.push({ runs: [{ x: 0, text: spec.rule.repeat(width), style: rs, href: null }], fill: null });
      }
      return lines;
    }
    case 'hr': {
      const rs = toStyle(new State({ fg: theme.color('dim') }), theme);
      return [{ runs: [{ x: 0, text: '─'.repeat(width), style: rs, href: null }], fill: null }];
    }
    case 'quote': {
      const inner = layoutBlocks(b.blocks, { ...ctx, width: Math.max(1, width - 2), fg: theme.color('quote') }, depth);
      const bar = toStyle(new State({ fg: theme.color('dim') }), theme);
      const barCh = theme.markdown.quoteBar || '│';
      return inner.map((l) => {
        shift(l, 2);
        l.runs.unshift({ x: 0, text: barCh, style: bar, href: null });
        return l;
      });
    }
    case 'code': {
      const style = toStyle(new State({ fg: theme.color('codeFg'), bg: theme.color('codeBg') }), theme);
      const fill = toStyle(new State({ bg: theme.color('codeBg') }), theme);
      const lines = [];
      const w = Math.max(1, width - 2);
      for (const src of b.text.split('\n')) {
        const chars = Array.from(src.replace(/\t/g, '    '));
        if (!chars.length) lines.push({ runs: [], fill });
        for (let k = 0; k < chars.length; k += w) {
          lines.push({ runs: [{ x: 1, text: chars.slice(k, k + w).join(''), style, href: null }], fill });
        }
      }
      return lines.length ? lines : [{ runs: [], fill }];
    }
    case 'list': {
      const lines = [];
      const bullets = theme.markdown.bullets || ['•'];
      const markers = b.items.map((it, k) => {
        if (it.checked !== undefined) return it.checked ? '■' : '□';
        return b.ordered ? `${b.start + k}.` : bullets[depth % bullets.length];
      });
      const mw = Math.max(...markers.map(cpLen)) + 1;
      const markerStyle = toStyle(new State({ fg: theme.color('accent') }), theme);
      b.items.forEach((it, k) => {
        const inner = layoutBlocks(it.blocks, { ...ctx, width: Math.max(1, width - mw) }, depth + 1);
        if (!inner.length) inner.push(blank());
        inner.forEach((l, li) => {
          shift(l, mw);
          if (li === 0) l.runs.unshift({ x: 0, text: markers[k], style: markerStyle, href: null });
        });
        lines.push(...inner);
      });
      return lines;
    }
    default: return [];
  }
}

// ------------------------------------------------------------------ public API
function collectLinks(lines) {
  const links = [];
  lines.forEach((line, y) => {
    let cur = null;
    for (const r of line.runs) {
      const len = cpLen(r.text);
      if (r.href) {
        if (cur && cur.href === r.href && cur.x1 === r.x) { cur.x1 = r.x + len; cur.text += r.text; }
        else { cur = { y, x0: r.x, x1: r.x + len, href: r.href, text: r.text }; links.push(cur); }
      } else cur = null;
    }
  });
  return links;
}

/**
 * Lay markdown out for a column `width` cells wide.
 * opts: { lineBreaks: 'space'|'preserve' }
 */
export function layoutMarkdown(text, width, theme, opts = {}) {
  width = Math.max(1, width | 0);
  const preserve = opts.lineBreaks === 'preserve';
  const ver = `${theme.version}|${effectsState.version}|${width}|${preserve ? 1 : 0}|${opts.fg || ''}`;
  const lines = [];
  let chunkIdx = 0;
  const stats = { chunks: 0, laidOut: 0 };
  for (const src of splitChunks(text || '')) {
    const key = ver + '|' + src;
    let chunk = chunkCache.get(key);
    stats.chunks++;
    if (!chunk) {
      stats.laidOut++;
      chunk = layoutBlocks(parseBlocks(src), { theme, width, preserve, fg: opts.fg ? theme.color(opts.fg) : 0 });
      chunkCache.set(key, chunk);
    }
    if (chunkIdx++ > 0) lines.push(blank());
    lines.push(...chunk);
  }
  return { lines, links: collectLinks(lines), height: lines.length, width, stats };
}

/** Height (in rows) the markdown needs at a given width – use for auto-sizing boxes. */
export function measureMarkdown(text, width, theme, opts) {
  return layoutMarkdown(text, width, theme, opts).height;
}
