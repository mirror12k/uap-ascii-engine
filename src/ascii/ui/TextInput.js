import { Style, FLAG } from '../core/Surface.js';
import { Box } from './Box.js';

/**
 * Single-line text field. Events: 'input' (every edit), 'change' (committed on blur/Enter), 'submit' (Enter).
 * options: value, placeholder, maxLength, password, readOnly, filter (RegExp tested per typed character) + Box options
 */
export class TextInput extends Box {
  constructor(o = {}) {
    super({ h: 3, padding: [1, 0], bg: 'panel2', ...o });
    if (!this.borderWidth && !o.h) this.h = 1;
    this._value = String(o.value ?? '');
    this.caret = this._value.length;
    this.scroll = 0;
    this.placeholder = o.placeholder ?? '';
    this.maxLength = o.maxLength ?? Infinity;
    this.password = !!o.password;
    this.readOnly = !!o.readOnly;
    this.filter = o.filter || null;
    this.focusable = true;
    this.cursor = 'text'; // CSS mouse cursor
    this._caretOn = false;
    this._valueAtFocus = this._value;
  }

  get value() { return this._value; }
  set value(v) {
    v = String(v ?? '').replace(/[\r\n]+/g, ' ');
    if (v === this._value) return;
    this._value = v;
    this.caret = Math.min(this.caret, v.length);
    this.invalidate();
  }

  borderColorResolved() { return this.theme.color(this.focused ? 'borderHot' : (this._borderColor ?? 'border')); }

  insert(text) {
    if (this.readOnly) return;
    text = String(text).replace(/[\r\n]+/g, ' ');
    if (this.filter) text = Array.from(text).filter((c) => this.filter.test(c)).join('');
    if (!text) return;
    const room = this.maxLength - this._value.length;
    if (room <= 0) return;
    text = text.slice(0, room);
    this._value = this._value.slice(0, this.caret) + text + this._value.slice(this.caret);
    this.caret += text.length;
    this._caretOn = true;
    this.invalidate();
    this.emit('input', { value: this._value });
  }

  _edit(newValue, newCursor) {
    this._value = newValue; this.caret = newCursor; this._caretOn = true;
    this.invalidate();
    this.emit('input', { value: this._value });
  }

  _wordLeft() { let i = this.caret; while (i > 0 && this._value[i - 1] === ' ') i--; while (i > 0 && this._value[i - 1] !== ' ') i--; return i; }
  _wordRight() { let i = this.caret; const n = this._value.length; while (i < n && this._value[i] === ' ') i++; while (i < n && this._value[i] !== ' ') i++; return i; }

  handle(type, ev) {
    switch (type) {
      case 'text': this.insert(ev.text); ev.preventDefault(); break;
      case 'keydown': this._key(ev); break;
      case 'mousedown': {
        const inner = this.contentRect();
        this.caret = Math.max(0, Math.min(this._value.length, this.scroll + ev.localX - inner.x));
        this._caretOn = true; this.invalidate();
        break;
      }
      case 'focus': this._valueAtFocus = this._value; this._caretOn = true; this.invalidate(); break;
      case 'blur': this._caretOn = false; this.invalidate(); this._commit(); break;
      default: break;
    }
  }

  _commit() { if (this._value !== this._valueAtFocus) { this._valueAtFocus = this._value; this.emit('change', { value: this._value }); } }

  _key(ev) {
    const v = this._value, c = this.caret;
    const move = (n) => { this.caret = Math.max(0, Math.min(v.length, n)); this._caretOn = true; this.invalidate(); ev.preventDefault(); };
    switch (ev.key) {
      case 'ArrowLeft': move(ev.ctrl || ev.alt ? this._wordLeft() : c - 1); break;
      case 'ArrowRight': move(ev.ctrl || ev.alt ? this._wordRight() : c + 1); break;
      case 'Home': move(0); break;
      case 'End': move(v.length); break;
      case 'Backspace':
        if (!this.readOnly && c > 0) { const s = ev.ctrl || ev.alt ? this._wordLeft() : c - 1; this._edit(v.slice(0, s) + v.slice(c), s); }
        ev.preventDefault(); break;
      case 'Delete':
        if (!this.readOnly && c < v.length) this._edit(v.slice(0, c) + v.slice(c + 1), c);
        ev.preventDefault(); break;
      case 'Enter': this._commit(); this.emit('submit', { value: v }); ev.preventDefault(); break;
      case 'Escape': this.blur(); ev.preventDefault(); break;
      default: break;
    }
  }

  update() {
    const s = this.screen;
    if (!s || !this.focused) return;
    const on = Math.floor(s.time * 2) % 2 === 0;
    if (on !== this._caretOn) { this._caretOn = on; this.invalidate(); }
  }

  paintContent(s, inner) {
    if (inner.w <= 0 || inner.h <= 0) return;
    const th = this.theme;
    const W = inner.w;
    // keep the caret inside the window
    if (this.caret < this.scroll) this.scroll = this.caret;
    if (this.caret >= this.scroll + W) this.scroll = this.caret - W + 1;
    if (this._value.length < W) this.scroll = 0;
    const y = inner.y + Math.floor((inner.h - 1) / 2);
    const shown = this.password ? '•'.repeat(this._value.length) : this._value;
    if (!shown && !this.focused && this.placeholder) {
      s.text(inner.x, y, this.placeholder, new Style({ fg: th.color('placeholder') }), inner.x + W);
    } else {
      s.text(inner.x, y, shown.slice(this.scroll, this.scroll + W), new Style({ fg: this.fgColor() }), inner.x + W);
    }
    if (this.focused && this._caretOn && !this.readOnly) {
      const cx = inner.x + this.caret - this.scroll;
      const ch = shown[this.caret] || ' ';
      s.put(cx, y, ch, new Style({ fg: this.fgColor(), flags: FLAG.INVERT }));
    }
  }
}
