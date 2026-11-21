import { Style } from '../core/Surface.js';
import { TextEditBox } from './TextEditBox.js';

/**
 * Single-line text field with selection, word jumps, clipboard and colouring (see TextEditBox).
 * Events: 'input' (every edit), 'change' (committed on blur/Enter), 'submit' (Enter), 'select'.
 * options: value, placeholder, maxLength, password, readOnly, filter (RegExp tested per typed character),
 *          highlight(line,row,ctx) + Box options.  `input.bind(state)` binds `value` two-way.
 */
export class TextInput extends TextEditBox {
  constructor(o = {}) {
    super({ h: 3, ...o }, { multiline: false });
    if (!this.borderWidth && !o.h) this.h = 1;
    this.placeholder = o.placeholder ?? '';
    this.maxLength = o.maxLength ?? Infinity;
    this.password = !!o.password;
    this.filter = o.filter || null;
    this.model.col = this.model.lines[0].length;
  }

  get caret() { return this.model.col; }
  set caret(v) { this.model.setCursor(0, v); this.invalidate(); }

  sanitize(text) {
    text = text.replace(/[\r\n]+/g, ' ');
    if (this.filter) text = Array.from(text).filter((c) => this.filter.test(c)).join('');
    const sel = this.model.selection();
    const room = this.maxLength - (this.model.text.length - (sel ? sel.ec - sel.sc : 0));
    return room >= text.length ? text : text.slice(0, Math.max(0, room));
  }

  posFromLocal(lx) {
    const inner = this.contentRect();
    return { row: 0, col: Math.max(0, Math.min(this.model.text.length, this.scrollX + lx - inner.x)) };
  }

  ensureCursorVisible() {
    const W = this.contentRect().w;
    if (W <= 0) return;
    const c = this.model.col;
    if (c < this.scrollX) this.scrollX = c;
    if (c >= this.scrollX + W) this.scrollX = c - W + 1;
    if (this.model.text.length < W) this.scrollX = 0;
  }

  keyExtra(ev) {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      if (this.model.text !== this._valueAtFocus) { this._valueAtFocus = this.model.text; this.emit('change', { value: this.model.text }); }
      this.emit('submit', { value: this.model.text });
      return true;
    }
    if (ev.key === 'Escape') { ev.preventDefault(); this.blur(); return true; }
    return false;
  }

  paintContent(s, inner) {
    if (inner.w <= 0 || inner.h <= 0) return;
    this.ensureCursorVisible();
    const th = this.theme;
    const y = inner.y + Math.floor((inner.h - 1) / 2);
    const raw = this.model.text;
    if (!raw && !this.focused && this.placeholder) {
      s.text(inner.x, y, this.placeholder, new Style({ fg: th.color('placeholder') }), inner.x + inner.w);
      return;
    }
    const shown = this.password ? '•'.repeat(raw.length) : raw;
    this.paintRow(s, inner.x, y, 0, shown, this.scrollX, inner.w);
    const cx = this.model.col - this.scrollX;
    if (cx >= 0 && cx < inner.w) this.paintCaret(s, inner.x + cx, y, shown[this.model.col]);
  }
}
