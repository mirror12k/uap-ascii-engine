import { Style, FLAG } from '../core/Surface.js';
import { Box } from './Box.js';

/**
 * Multi-line editable text with vertical + horizontal scrolling (no soft wrap – built for code).
 * Events: 'input', 'change' (on blur), 'scroll'. options: value, placeholder, tabSize, lineNumbers,
 * readOnly, autoIndent, scrollbar + Box options.
 * Keys: arrows, Home/End (Ctrl = document), PageUp/PageDown, Enter, Backspace/Delete, Tab. Mouse: click, wheel.
 */
export class TextArea extends Box {
  constructor(o = {}) {
    super({ padding: [1, 0], bg: 'panel2', ...o });
    this.lines = String(o.value ?? '').replace(/\r\n?/g, '\n').split('\n');
    this.row = 0; this.col = 0; this.wantCol = 0;
    this.scrollY = 0; this.scrollX = 0;
    this.placeholder = o.placeholder ?? '';
    this.tabSize = o.tabSize ?? 2;
    this.lineNumbers = !!o.lineNumbers;
    this.readOnly = !!o.readOnly;
    this.autoIndent = o.autoIndent !== false;
    this.scrollbar = o.scrollbar !== false;
    this.focusable = true;
    this.cursor = 'text';
    this._caretOn = false;
    this._valueAtFocus = this.value;
  }

  get value() { return this.lines.join('\n'); }
  set value(v) {
    v = String(v ?? '').replace(/\r\n?/g, '\n');
    if (v === this.value) return;
    this.lines = v.split('\n');
    this.row = Math.min(this.row, this.lines.length - 1);
    this.col = Math.min(this.col, this.lines[this.row].length);
    this.invalidate();
  }
  get lineCount() { return this.lines.length; }

  // ---- geometry
  gutterWidth() { return this.lineNumbers ? String(this.lines.length).length + 1 : 0; }
  viewport() {
    const inner = this.contentRect();
    const gutter = this.gutterWidth();
    const reserve = !this.borderWidth && this.scrollbar && this.lines.length > inner.h ? 1 : 0;
    return { x: inner.x + gutter, y: inner.y, w: Math.max(0, inner.w - gutter - reserve), h: inner.h, gutter, inner, reserve };
  }
  get maxScrollY() { return Math.max(0, this.lines.length - this.viewport().h); }

  ensureCursorVisible() {
    const v = this.viewport();
    if (v.h <= 0 || v.w <= 0) return;
    if (this.row < this.scrollY) this.scrollY = this.row;
    if (this.row >= this.scrollY + v.h) this.scrollY = this.row - v.h + 1;
    if (this.col < this.scrollX) this.scrollX = this.col;
    if (this.col >= this.scrollX + v.w) this.scrollX = this.col - v.w + 1;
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

  // ---- editing
  _changed() { this._caretOn = true; this.ensureCursorVisible(); this.invalidate(); this.emit('input', { value: this.value }); }
  _moved() { this._caretOn = true; this.ensureCursorVisible(); this.invalidate(); }

  insert(text) {
    if (this.readOnly) return;
    text = String(text).replace(/\r\n?/g, '\n');
    if (!text) return;
    const parts = text.split('\n');
    const line = this.lines[this.row];
    const head = line.slice(0, this.col), tail = line.slice(this.col);
    if (parts.length === 1) {
      this.lines[this.row] = head + parts[0] + tail;
      this.col += parts[0].length;
    } else {
      const mid = parts.slice(1, -1);
      const last = parts[parts.length - 1];
      this.lines.splice(this.row, 1, head + parts[0], ...mid, last + tail);
      this.row += parts.length - 1;
      this.col = last.length;
    }
    this.wantCol = this.col;
    this._changed();
  }

  newline() {
    if (this.readOnly) return;
    const line = this.lines[this.row];
    const indent = this.autoIndent ? /^\s*/.exec(line)[0] : '';
    const head = line.slice(0, this.col), tail = line.slice(this.col);
    this.lines.splice(this.row, 1, head, indent + tail);
    this.row++; this.col = indent.length; this.wantCol = this.col;
    this._changed();
  }

  backspace() {
    if (this.readOnly) return;
    if (this.col > 0) {
      const l = this.lines[this.row];
      this.lines[this.row] = l.slice(0, this.col - 1) + l.slice(this.col);
      this.col--;
    } else if (this.row > 0) {
      const prev = this.lines[this.row - 1];
      this.lines.splice(this.row - 1, 2, prev + this.lines[this.row]);
      this.row--; this.col = prev.length;
    } else return;
    this.wantCol = this.col;
    this._changed();
  }

  del() {
    if (this.readOnly) return;
    const l = this.lines[this.row];
    if (this.col < l.length) this.lines[this.row] = l.slice(0, this.col) + l.slice(this.col + 1);
    else if (this.row < this.lines.length - 1) this.lines.splice(this.row, 2, l + this.lines[this.row + 1]);
    else return;
    this._changed();
  }

  setCursor(row, col, keepWant = false) {
    this.row = Math.max(0, Math.min(this.lines.length - 1, row));
    this.col = Math.max(0, Math.min(this.lines[this.row].length, col));
    if (!keepWant) this.wantCol = this.col;
    this._moved();
  }

  handle(type, ev) {
    switch (type) {
      case 'text': this.insert(ev.text); ev.preventDefault(); break;
      case 'keydown': this._key(ev); break;
      case 'wheel': if (this.scrollBy(Math.sign(ev.deltaY) * Math.max(1, Math.abs(ev.deltaY)))) { ev.preventDefault(); ev.stopPropagation(); } break;
      case 'mousedown': {
        const v = this.viewport();
        this.setCursor(this.scrollY + ev.localY - v.y, this.scrollX + ev.localX - v.x);
        break;
      }
      case 'focus': this._valueAtFocus = this.value; this._caretOn = true; this.invalidate(); break;
      case 'blur': {
        this._caretOn = false; this.invalidate();
        const v = this.value;
        if (v !== this._valueAtFocus) { this._valueAtFocus = v; this.emit('change', { value: v }); }
        break;
      }
      default: break;
    }
  }

  _key(ev) {
    const page = Math.max(1, this.viewport().h - 1);
    const line = this.lines[this.row];
    const eat = () => ev.preventDefault();
    switch (ev.key) {
      case 'ArrowLeft':
        if (this.col > 0) this.setCursor(this.row, this.col - 1);
        else if (this.row > 0) this.setCursor(this.row - 1, Infinity);
        eat(); break;
      case 'ArrowRight':
        if (this.col < line.length) this.setCursor(this.row, this.col + 1);
        else if (this.row < this.lines.length - 1) this.setCursor(this.row + 1, 0);
        eat(); break;
      case 'ArrowUp': this.setCursor(this.row - 1, this.wantCol, true); eat(); break;
      case 'ArrowDown': this.setCursor(this.row + 1, this.wantCol, true); eat(); break;
      case 'PageUp': this.setCursor(this.row - page, this.wantCol, true); eat(); break;
      case 'PageDown': this.setCursor(this.row + page, this.wantCol, true); eat(); break;
      case 'Home': if (ev.ctrl) this.setCursor(0, 0); else this.setCursor(this.row, 0); eat(); break;
      case 'End': if (ev.ctrl) this.setCursor(Infinity, Infinity); else this.setCursor(this.row, Infinity); eat(); break;
      case 'Enter': this.newline(); eat(); break;
      case 'Backspace': this.backspace(); eat(); break;
      case 'Delete': this.del(); eat(); break;
      case 'Tab': if (!ev.shift) { this.insert(' '.repeat(this.tabSize - (this.col % this.tabSize || 0) || this.tabSize)); eat(); } break;
      default: break;
    }
  }

  update() {
    const s = this.screen;
    if (!s || !this.focused) return;
    const on = Math.floor(s.time * 2) % 2 === 0;
    if (on !== this._caretOn) { this._caretOn = on; this.invalidate(); }
  }

  borderColorResolved() { return this.theme.color(this.focused ? 'borderHot' : (this._borderColor ?? 'border')); }

  paintContent(s) {
    const th = this.theme;
    const v = this.viewport();
    if (v.w <= 0 || v.h <= 0) return;
    this.scrollY = Math.max(0, Math.min(this.scrollY, this.maxScrollY));
    const fg = new Style({ fg: this.fgColor() });
    const numStyle = new Style({ fg: th.color('dim') });
    const empty = this.lines.length === 1 && this.lines[0] === '';
    if (empty && this.placeholder && !this.focused) {
      s.text(v.x, v.y, this.placeholder, new Style({ fg: th.color('placeholder') }), v.x + v.w);
    }
    for (let i = 0; i < v.h; i++) {
      const li = this.scrollY + i;
      if (li >= this.lines.length) break;
      if (v.gutter) s.text(v.inner.x, v.y + i, String(li + 1).padStart(v.gutter - 1, ' ') + ' ', numStyle);
      s.text(v.x, v.y + i, this.lines[li].slice(this.scrollX, this.scrollX + v.w), fg, v.x + v.w);
    }
    if (this.focused && this._caretOn && !this.readOnly) {
      const cy = this.row - this.scrollY, cx = this.col - this.scrollX;
      if (cy >= 0 && cy < v.h && cx >= 0 && cx < v.w) {
        s.put(v.x + cx, v.y + cy, this.lines[this.row][this.col] || ' ', new Style({ fg: this.fgColor(), flags: FLAG.INVERT }));
      }
    }
    if (this.scrollbar && this.lines.length > v.h) this._scrollbar(s, v);
  }

  _scrollbar(s, v) {
    const th = this.theme;
    const onBorder = !!this.borderWidth;
    const x = onBorder ? this.w - 1 : v.inner.x + v.inner.w - 1;
    const y0 = onBorder ? 1 : v.inner.y;
    const trackH = onBorder ? this.h - 2 : v.h;
    if (trackH <= 0) return;
    const total = this.lines.length;
    const thumbH = Math.max(1, Math.round((trackH * v.h) / total));
    const max = total - v.h;
    const thumbY = max > 0 ? Math.round(((trackH - thumbH) * this.scrollY) / max) : 0;
    for (let i = 0; i < trackH; i++) {
      const on = i >= thumbY && i < thumbY + thumbH;
      s.put(x, y0 + i, on ? '█' : '░', new Style({ fg: th.color(on ? 'accent' : 'dim') }));
    }
  }
}
