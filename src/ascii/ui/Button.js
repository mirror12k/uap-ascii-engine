import { Box } from './Box.js';
import { makeStyle } from './style.js';

/**
 * Outlined clickable box. Emits 'click' (mouse release over it, or Enter/Space when focused): use onClick / on('click') / owner.onClick.
 * options: label, plus every Box option. Colours per state: bg/hoverBg/downBg, borderColor/hoverBorder, fg/hoverFg.
 */
export class Button extends Box {
  constructor(o = {}) {
    const label = o.label ?? '';
    super({ h: 3, w: Math.max(5, Array.from(String(label)).length + 4), ...o });
    this._label = String(label);
    this.focusable = true;
    this.cursor = 'pointer';
    this.down = false;
    this.labelFont = o.labelFont ?? 'code-bold';
    this.hoverBg = o.hoverBg; this.downBg = o.downBg; this.hoverBorder = o.hoverBorder; this.hoverFg = o.hoverFg;
    this.disabledFg = o.disabledFg;
    /** toggle: true makes it a two-state button (`pressed`, 'change' event). `clicks` counts every click. */
    this.toggle = !!o.toggle;
    this._pressed = !!o.pressed;
    this.clicks = 0;
  }
  get bindDefault() { return this.toggle ? { prop: 'pressed', event: 'change' } : { prop: 'label', event: null }; }
  get pressed() { return this._pressed; }
  set pressed(v) { v = !!v; if (v !== this._pressed) { this._pressed = v; this.invalidate(); } }
  get label() { return this._label; }
  set label(v) { v = String(v); if (v !== this._label) { this._label = v; this.invalidate(); } }

  set enabled(v) { const was = this._enabled; this._enabled = v; if (was !== v) { this.invalidate(); this.cursor = v ? 'pointer' : ''; } }
  get enabled() { return this._enabled !== false; }

  bgColor() {
    const t = this.theme;
    if (!this.enabled) return t.color(this._bg ?? 'buttonBg');
    if (this.down || this._pressed) return t.color(this.downBg ?? 'buttonDown');
    if (this.hovered) return t.color(this.hoverBg ?? 'buttonHover');
    return t.color(this._bg ?? 'buttonBg');
  }
  borderColorResolved() {
    const t = this.theme;
    if (!this.enabled) return t.color('disabled');
    if (this.hovered || this.focused || this.down || this._pressed) return t.color(this.hoverBorder ?? 'borderHot');
    return t.color(this._borderColor ?? 'border');
  }
  borderHot() { return this.enabled && !!(this.hovered || this.focused || this.down || this._pressed); }
  fgColor() {
    const t = this.theme;
    if (!this.enabled) return t.color(this.disabledFg ?? 'disabled');
    if (this.hovered || this.down) return t.color(this.hoverFg ?? 'bright');
    return t.color(this._fg ?? 'fg');
  }

  paintContent(s, inner) {
    if (!this._label || inner.w <= 0 || inner.h <= 0) return;
    const chars = Array.from(this._label);
    const text = chars.length > inner.w ? chars.slice(0, Math.max(1, inner.w - 1)).join('') + '…' : this._label;
    const len = Array.from(text).length;
    const st = makeStyle({ fg: this.fgColor(), font: this.labelFont, underline: this.focused && !this.hovered }, this.theme);
    s.text(inner.x + Math.floor((inner.w - len) / 2), inner.y + Math.floor((inner.h - 1) / 2), text, st);
  }

  handle(type, ev) {
    super.handle(type, ev);
    if (!this.enabled) return;
    switch (type) {
      case 'click':
        if (ev.target === this && (ev.button ?? 0) === 0) {
          this.clicks++;
          if (this.toggle) { this._pressed = !this._pressed; this.invalidate(); this.emit('change', { pressed: this._pressed }); }
        }
        break;
      case 'mouseenter': this.hovered = true; this.invalidate(); break;
      case 'mouseleave': this.hovered = false; this.down = false; this.invalidate(); break;
      case 'mousedown': if (ev.button === 0) { this.down = true; this.invalidate(); } break;
      case 'mouseup': if (this.down) { this.down = false; this.invalidate(); } break;
      case 'keydown':
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); this.emit('click', { button: 0, keyboard: true }); }
        break;
      case 'focus': case 'blur': this.invalidate(); break;
      default: break;
    }
  }

  /** Programmatic click. */
  click() { if (this.enabled) this.emit('click', { button: 0, programmatic: true }); }
}
