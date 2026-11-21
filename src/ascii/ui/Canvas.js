import { Surface } from '../core/Surface.js';
import { Element } from './Element.js';
import { makeStyle } from './style.js';
import { LINE_BASE, maskFromArms } from '../font/cp437.js';

/**
 * A grid of arbitrary characters, each with its own style ("pixels"). The surface persists between frames –
 * draw with set/text/line/box/fill, the screen is invalidated automatically.
 *
 * Style options: { fg, bg, font, bold, italic, underline, strike, shadow, fx, fxParam }  (or a Style)
 */
export class Canvas extends Element {
  constructor(o = {}) {
    super(o);
    this.surface = new Surface(this.w, this.h);
    this.defaultStyle = o.style || { fg: 'fg' };
    if (o.bg) this.clear(o.bg);
  }

  _style(st) { return makeStyle(st ?? this.defaultStyle, this.theme); }
  _touch() { this.invalidateScene(); }
  /** Call after writing to `canvas.surface` directly (fast path for per-frame animation). */
  touch() { this.invalidateScene(); return this; }

  // the surface is the content: never cleared on repaint
  _repaint() { this._dirty = false; }
  resize(w, h) {
    w = Math.max(0, w | 0); h = Math.max(0, h | 0);
    if (w === this.w && h === this.h) return this;
    const old = this.surface;
    this.w = w; this.h = h;
    this.surface = new Surface(w, h);
    this.surface.blit(old, 0, 0);
    this._touch();
    return this;
  }

  clear(bg = 0) {
    this.surface.clear(bg ? this.theme.color(bg) : 0);
    this._touch();
    return this;
  }
  /** Set one cell: a character plus style. */
  set(x, y, ch, style) { this.surface.put(x, y, ch, this._style(style)); this._touch(); return this; }
  get(x, y) { return this.surface.getCell(x, y); }
  text(x, y, str, style) { this.surface.text(x, y, String(str), this._style(style)); this._touch(); return this; }
  fill(ch = ' ', style, rect) {
    const r = rect || { x: 0, y: 0, w: this.w, h: this.h };
    this.surface.fillRect(r.x, r.y, r.w, r.h, this._style(style), ch);
    this._touch();
    return this;
  }

  _line(x, y, mask, style) {
    // merge with an already drawn line glyph so crossings become junctions
    if (this.surface.inBounds(x, y)) {
      const g = this.surface.data[this.surface.index(x, y) + 2] & 0xffff;
      if (g >= LINE_BASE) mask |= g - LINE_BASE;
    }
    this.surface.put(x, y, LINE_BASE + mask, style);
  }
  /** Line-art horizontal line (type 1 light, 2 double, 3 heavy). */
  hline(x, y, len, style, type = 1) {
    const st = this._style(style);
    for (let i = 0; i < len; i++) this._line(x + i, y, maskFromArms(0, i < len - 1 ? type : 0, 0, i > 0 ? type : 0) | (len === 1 ? maskFromArms(0, type, 0, type) : 0), st);
    this._touch(); return this;
  }
  vline(x, y, len, style, type = 1) {
    const st = this._style(style);
    for (let i = 0; i < len; i++) this._line(x, y + i, maskFromArms(i > 0 ? type : 0, 0, i < len - 1 ? type : 0, 0) | (len === 1 ? maskFromArms(type, 0, type, 0) : 0), st);
    this._touch(); return this;
  }
  /** Outline rectangle drawn with merging line glyphs. */
  box(x, y, w, h, style, type = 1) {
    if (w < 2 || h < 2) return this;
    const st = this._style(style), t = type;
    for (let i = 1; i < w - 1; i++) { this._line(x + i, y, maskFromArms(0, t, 0, t), st); this._line(x + i, y + h - 1, maskFromArms(0, t, 0, t), st); }
    for (let j = 1; j < h - 1; j++) { this._line(x, y + j, maskFromArms(t, 0, t, 0), st); this._line(x + w - 1, y + j, maskFromArms(t, 0, t, 0), st); }
    this._line(x, y, maskFromArms(0, t, t, 0), st); this._line(x + w - 1, y, maskFromArms(0, 0, t, t), st);
    this._line(x, y + h - 1, maskFromArms(t, t, 0, 0), st); this._line(x + w - 1, y + h - 1, maskFromArms(t, 0, 0, t), st);
    this._touch(); return this;
  }
  /** Bresenham line of one repeated character. */
  line(x0, y0, x1, y1, ch = '█', style) {
    const st = this._style(style);
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      this.surface.put(x0, y0, ch, st);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
    this._touch(); return this;
  }
  /** Copy a Surface (or another Canvas's surface) in. */
  blit(src, x = 0, y = 0) { this.surface.blit(src.surface || src, x, y); this._touch(); return this; }
}
