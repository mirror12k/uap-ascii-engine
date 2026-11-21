import { Style } from '../core/Surface.js';
import { Box } from './Box.js';
import { layoutMarkdown } from '../markdown/layout.js';
import { effectsState } from '../render/effects.js';

/**
 * Box that renders markdown into its inner area (see markdown/parse.js for the supported syntax).
 *
 *   const box = new MarkdownBox({ x:2, y:2, w:40, h:12, text:'# Hello\n**bold** *presentation* [link](go:next)', owner: this });
 *   box.text = 'updated';              // cheap: re-layout is cached per chunk, only changed paragraphs are re-laid-out
 *
 * Links emit 'link' ({href, text}) -> onLink option / on('link') / owner.onLink(ev).
 * options: text, autoHeight, maxHeight, scrollbar, lineBreaks ('space'|'preserve'), + Box options
 */
export class MarkdownBox extends Box {
  constructor(o = {}) {
    super({ padding: [1, 0], ...o });
    this._text = String(o.text ?? '');
    this._textVersion = 1;
    this.scrollY = 0;
    this.autoHeight = !!o.autoHeight;
    this.maxHeight = o.maxHeight ?? Infinity;
    this.scrollbar = o.scrollbar !== false;
    this.lineBreaks = o.lineBreaks ?? 'space';
    this.focusable = !!o.focusable;
    this._layout = null;
    this._layoutKey = '';
    this._reserve = 0;
    this._linksByLine = null;
    this.hoverLink = null;
    this._hoverStyles = new Map();
    this.stats = { layouts: 0, chunksLaidOut: 0, chunksCached: 0 };
  }

  get text() { return this._text; }
  set text(v) {
    v = String(v ?? '');
    if (v === this._text) return;
    this._text = v;
    this._textVersion++;
    this.hoverLink = null;
    this.invalidate();
  }
  append(s) { this.text = this._text + s; return this; }

  onResize() { this._layoutKey = ''; }
  onPropChange(n) { if (n === 'fg') this._layoutKey = ''; }

  /** Laid-out markdown for the current text and width (cached). */
  get layout() { this.ensureLayout(); return this._layout; }
  get contentHeight() { return this.layout.height; }

  ensureLayout() {
    const theme = this.theme;
    const inner = super.contentRect();
    const key = `${this._textVersion}|${inner.w}|${inner.h}|${theme.version}|${effectsState.version}|${this.lineBreaks}|${this._fg ?? ''}`;
    if (key === this._layoutKey && this._layout) return;
    const opts = { lineBreaks: this.lineBreaks, fg: this._fg };
    let width = inner.w;
    let layout = layoutMarkdown(this._text, width, theme, opts);
    this._reserve = 0;
    if (!this.borderWidth && this.scrollbar && !this.autoHeight && layout.height > inner.h && width > 2) {
      this._reserve = 1;
      layout = layoutMarkdown(this._text, width - 1, theme, opts);
    }
    this.stats.layouts++;
    this.stats.chunksLaidOut += layout.stats.laidOut;
    this.stats.chunksCached += layout.stats.chunks - layout.stats.laidOut;
    this._layout = layout;
    this._layoutKey = key;
    this._linksByLine = null;
    this.scrollY = Math.max(0, Math.min(this.scrollY, this.maxScroll));
  }

  get maxScroll() { return Math.max(0, (this._layout ? this._layout.height : 0) - super.contentRect().h); }

  prepare() {
    this.ensureLayout();
    if (this.autoHeight) {
      const b = this.borderWidth, py = this.paddingXY()[1];
      const want = Math.min(this.maxHeight, this._layout.height + 2 * (b + py));
      if (want !== this.h) { this.resize(this.w, Math.max(want, 2 * (b + py))); this.ensureLayout(); }
    }
  }

  scrollTo(y) {
    this.ensureLayout();
    const v = Math.max(0, Math.min(Math.round(y), this.maxScroll));
    if (v !== this.scrollY) { this.scrollY = v; this.invalidate(); return true; }
    return false;
  }
  scrollBy(dy) { return this.scrollTo(this.scrollY + dy); }
  scrollToBottom() { return this.scrollTo(Infinity); }

  _hoverStyle(style) {
    let s = this._hoverStyles.get(style);
    if (!s) {
      s = new Style(style);
      s.fg = this.theme.color('linkHover');
      this._hoverStyles.set(style, s);
    }
    return s;
  }

  paintContent(s, inner) {
    if (inner.w <= 0 || inner.h <= 0) return;
    this.ensureLayout();
    const L = this._layout;
    const effW = inner.w - this._reserve;
    const hl = this.hoverLink;
    for (let row = 0; row < inner.h; row++) {
      const li = this.scrollY + row;
      const line = L.lines[li];
      if (!line) break;
      const y = inner.y + row;
      if (line.fill) s.fillRect(inner.x, y, effW, 1, line.fill);
      for (const r of line.runs) {
        let st = r.style;
        if (hl && r.href && hl.y === li && r.x >= hl.x0 && r.x < hl.x1) st = this._hoverStyle(st);
        s.text(inner.x + r.x, y, r.text, st, inner.x + effW);
      }
    }
    if (this.scrollbar && L.height > inner.h) this._paintScrollbar(s, inner, L.height);
  }

  _paintScrollbar(s, inner, total) {
    const th = this.theme;
    const onBorder = !!this.borderWidth;
    const x = onBorder ? this.w - 1 : inner.x + inner.w - 1;
    const y0 = onBorder ? 1 : inner.y;
    const trackH = onBorder ? this.h - 2 : inner.h;
    if (trackH <= 0) return;
    const thumbH = Math.max(1, Math.round((trackH * inner.h) / total));
    const max = total - inner.h;
    const thumbY = max > 0 ? Math.round(((trackH - thumbH) * this.scrollY) / max) : 0;
    const track = new Style({ fg: th.color('dim') });
    const thumb = new Style({ fg: th.color('accent') });
    for (let i = 0; i < trackH; i++) s.put(x, y0 + i, i >= thumbY && i < thumbY + thumbH ? '█' : '░', i >= thumbY && i < thumbY + thumbH ? thumb : track);
  }

  linkAt(localX, localY) {
    this.ensureLayout();
    const inner = super.contentRect();
    const row = this.scrollY + localY - inner.y;
    const col = localX - inner.x;
    if (row < 0 || col < 0 || row >= this._layout.height) return null;
    if (!this._linksByLine) {
      this._linksByLine = new Map();
      for (const l of this._layout.links) {
        if (!this._linksByLine.has(l.y)) this._linksByLine.set(l.y, []);
        this._linksByLine.get(l.y).push(l);
      }
    }
    const list = this._linksByLine.get(row);
    return list ? list.find((l) => col >= l.x0 && col < l.x1) || null : null;
  }

  handle(type, ev) {
    super.handle(type, ev);
    switch (type) {
      case 'mousemove': {
        const l = this.linkAt(ev.localX, ev.localY);
        if (l !== this.hoverLink && (!l || !this.hoverLink || l.href !== this.hoverLink.href || l.y !== this.hoverLink.y || l.x0 !== this.hoverLink.x0)) {
          this.hoverLink = l;
          this.cursor = l ? 'pointer' : '';
          this.invalidate();
        }
        break;
      }
      case 'mouseleave': if (this.hoverLink) { this.hoverLink = null; this.cursor = ''; this.invalidate(); } break;
      case 'click': {
        if (ev.button !== 0) break;
        const l = this.linkAt(ev.localX, ev.localY);
        if (l) this.emit('link', { href: l.href, text: l.text, link: l, source: ev });
        break;
      }
      case 'wheel':
        if (this.scrollBy(Math.sign(ev.deltaY) * Math.max(1, Math.abs(ev.deltaY)))) { ev.preventDefault(); ev.stopPropagation(); }
        break;
      case 'keydown': {
        if (!this.focused) break;
        const page = Math.max(1, super.contentRect().h - 1);
        const map = { ArrowUp: -1, ArrowDown: 1, PageUp: -page, PageDown: page, Home: -Infinity, End: Infinity };
        if (ev.key in map && this.scrollBy(map[ev.key])) ev.preventDefault();
        break;
      }
      default: break;
    }
  }
}

/** Borderless markdown text (a label that can hold any markdown). */
export class MarkdownText extends MarkdownBox {
  constructor(o = {}) { super({ border: 'none', padding: 0, bg: 'transparent', ...o }); }
}
