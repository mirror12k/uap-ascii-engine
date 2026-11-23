import { Style } from '../core/Surface.js';
import { TextEditBox } from './TextEditBox.js';

/**
 * Multi-line editor with vertical + horizontal scrolling (no soft wrap – built for code), selection,
 * clipboard, word/line shortcuts and colouring (see TextEditBox for the full list).
 * Events: 'input', 'change' (on blur), 'select', 'scroll'.
 * options: value, placeholder, tabSize, lineNumbers, readOnly, autoIndent, scrollbar,
 *          highlight(line,row,ctx) + Box options.  `area.bind(state)` binds `value` two-way.
 */
export class TextArea extends TextEditBox {
  constructor(o = {}) {
    super(o, { multiline: true });
    this.scrollY = 0;
    this.placeholder = o.placeholder ?? '';
    this.tabSize = o.tabSize ?? 2;
    this.lineNumbers = !!o.lineNumbers;
    this.autoIndent = o.autoIndent !== false;
    this.scrollbar = o.scrollbar !== false;
  }

  // ---- geometry
  gutterWidth() { return this.lineNumbers ? String(this.model.lines.length).length + 1 : 0; }
  viewport() {
    const inner = this.contentRect();
    const gutter = this.gutterWidth();
    const reserve = !this.borderWidth && this.scrollbar && this.model.lines.length > inner.h ? 1 : 0;
    return { x: inner.x + gutter, y: inner.y, w: Math.max(0, inner.w - gutter - reserve), h: inner.h, gutter, inner, reserve };
  }
  get maxScrollY() { return Math.max(0, this.model.lines.length - this.viewport().h); }
  pageRows() { return Math.max(1, this.viewport().h - 1); }

  posFromLocal(lx, ly) {
    const v = this.viewport();
    const row = Math.max(0, Math.min(this.model.lines.length - 1, this.scrollY + ly - v.y));
    return { row, col: Math.max(0, Math.min(this.model.lines[row].length, this.scrollX + lx - v.x)) };
  }

  ensureCursorVisible() {
    const v = this.viewport();
    if (v.h <= 0 || v.w <= 0) return;
    const { row, col } = this.model;
    if (row < this.scrollY) this.scrollY = row;
    if (row >= this.scrollY + v.h) this.scrollY = row - v.h + 1;
    if (col < this.scrollX) this.scrollX = col;
    if (col >= this.scrollX + v.w) this.scrollX = col - v.w + 1;
    this.scrollY = Math.max(0, Math.min(this.scrollY, this.maxScrollY));
    this.scrollX = Math.max(0, this.scrollX);
  }

  scrollBy(dy) {
    const ny = Math.max(0, Math.min(this.scrollY + dy, this.maxScrollY));
    if (ny === this.scrollY) return false;
    this.scrollY = ny;
    this.invalidate();
    this.emit('scroll', { scrollY: ny });
    return true;
  }

  /**
   * Tab: insert spaces to the next tab stop; with several lines selected indent them all instead (the selection stays).
   * Shift+Tab with several lines selected un-indents them; otherwise it keeps moving the focus back.
   */
  keyExtra(ev) {
    if (ev.key !== 'Tab' || ev.ctrl || ev.meta || ev.alt) return false;
    const sel = this.model.selection();
    const multi = !!sel && sel.sr !== sel.er;
    if (ev.shift && !multi) return false;          // (plain Shift+Tab: focus navigation)
    ev.preventDefault();
    if (this.readOnly) return true;
    const m = this.model;
    const [r0, r1] = m.indentRows();
    if (ev.shift) {
      if (m.outdentLines(r0, r1, this.tabSize)) this._edited(); else this._moved();
    } else if (multi) {
      if (m.indentLines(r0, r1, this.tabSize)) this._edited(); else this._moved();
    } else {
      this.insertText(' '.repeat(this.tabSize - (m.col % this.tabSize)));
    }
    return true;
  }

  handle(type, ev) {
    if (type === 'wheel') {
      if (this.scrollBy(Math.sign(ev.deltaY) * Math.max(1, Math.abs(ev.deltaY)))) { ev.preventDefault(); ev.stopPropagation(); }
      return;
    }
    super.handle(type, ev);
  }

  paintContent(s) {
    const th = this.theme;
    const v = this.viewport();
    if (v.w <= 0 || v.h <= 0) return;
    this.scrollY = Math.max(0, Math.min(this.scrollY, this.maxScrollY));
    const m = this.model;
    const numStyle = new Style({ fg: th.color('dim') });
    if (m.lines.length === 1 && m.lines[0] === '' && this.placeholder && !this.focused) {
      s.text(v.x, v.y, this.placeholder, new Style({ fg: th.color('placeholder') }), v.x + v.w);
    }
    for (let i = 0; i < v.h; i++) {
      const li = this.scrollY + i;
      if (li >= m.lines.length) break;
      if (v.gutter) s.text(v.inner.x, v.y + i, String(li + 1).padStart(v.gutter - 1, ' ') + ' ', numStyle);
      this.paintRow(s, v.x, v.y + i, li, m.lines[li], this.scrollX, v.w);
    }
    const cy = m.row - this.scrollY, cx = m.col - this.scrollX;
    if (cy >= 0 && cy < v.h && cx >= 0 && cx < v.w) this.paintCaret(s, v.x + cx, v.y + cy, m.lines[m.row][m.col]);
    if (this.scrollbar && m.lines.length > v.h) this._scrollbar(s, v);
  }

  _scrollbar(s, v) {
    const th = this.theme;
    const onBorder = !!this.borderWidth;
    const x = onBorder ? this.w - 1 : v.inner.x + v.inner.w - 1;
    const y0 = onBorder ? 1 : v.inner.y;
    const trackH = onBorder ? this.h - 2 : v.h;
    if (trackH <= 0) return;
    const total = this.model.lines.length;
    const thumbH = Math.max(1, Math.round((trackH * v.h) / total));
    const max = total - v.h;
    const thumbY = max > 0 ? Math.round(((trackH - thumbH) * this.scrollY) / max) : 0;
    for (let i = 0; i < trackH; i++) {
      const on = i >= thumbY && i < thumbY + thumbH;
      s.put(x, y0 + i, on ? '█' : '░', new Style({ fg: th.color(on ? 'accent' : 'dim') }));
    }
  }
}
