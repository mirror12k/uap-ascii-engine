import { Style } from '../core/Surface.js';
import { Element } from './Element.js';
import { Rect } from './Rect.js';
import { maskFromArms, LINE_BASE, ROUNDED_BASE } from '../font/cp437.js';
import { makeStyle } from './style.js';

export const BORDER_STYLES = ['single', 'double', 'heavy', 'rounded', 'ascii', 'none'];
const ARM = { single: 1, double: 2, heavy: 3, rounded: 1 };

/** Define reactive properties: setting a different value invalidates (repaints) the element. */
export function reactive(proto, names) {
  for (const n of names) {
    Object.defineProperty(proto, n, {
      get() { return this['_' + n]; },
      set(v) {
        if (this['_' + n] === v) return;
        this['_' + n] = v;
        this.invalidate();
        if (this.onPropChange) this.onPropChange(n);
      },
      configurable: true,
    });
  }
}

/**
 * Rectangle with an outline made of line-drawing characters.
 * options: border ('single'|'double'|'heavy'|'rounded'|'ascii'|'none'), title, titleAlign, titleFont,
 *          fg, bg ('transparent' for none), borderColor, titleColor, padding (n | [x,y]), shadow (true | {dx,dy,strength,tint}),
 *          fillChar, z, x, y, w, h
 */
export class Box extends Element {
  constructor(o = {}) {
    super(o);
    this._border = o.border ?? 'single';
    this._title = o.title ?? '';
    this._titleAlign = o.titleAlign ?? 'left';
    this._titleFont = o.titleFont ?? 'metal';
    this._fg = o.fg;
    this._bg = o.bg;
    this._borderColor = o.borderColor;
    this._titleColor = o.titleColor;
    this._fillChar = o.fillChar ?? ' ';
    this._padding = o.padding ?? 0;
    this.mergeBorder = false; // set by Group: border glyphs are drawn by the group instead
    // Window behaviour. draggable: true | { handle: 'title'|'all', keepInside: true, raise: true }
    const d = o.draggable;
    this.draggable = d ? { handle: 'title', keepInside: true, ...(d === true ? {} : d) } : null;
    /** Move above its siblings whenever the user presses inside it (or focuses something inside it). */
    this.raiseOnClick = o.raiseOnClick ?? (this.draggable ? this.draggable.raise !== false : false);
    this._grab = null;
  }

  /** Top-left of the parent's content area in screen cells (the origin of this box's x/y). */
  _parentOrigin() {
    const p = this.parent;
    if (!p) return { x: 0, y: 0 };
    const a = p.absolutePosition(), c = p.contentRect();
    return { x: a.x + c.x, y: a.y + c.y };
  }

  /** Keep the whole box inside its parent's content area (no-op unless draggable.keepInside). */
  clampToParent(force = false) {
    const p = this.parent;
    if (!p || !(force || (this.draggable && this.draggable.keepInside))) return this;
    const c = p.contentRect();
    return this.moveTo(Math.max(0, Math.min(this.x, c.w - this.w)), Math.max(0, Math.min(this.y, c.h - this.h)));
  }
  onScreenResize() { if (this.draggable) this.clampToParent(); }

  handle(type, ev) {
    if (type === 'mousedown' && ev.button === 0 && this.raiseOnClick) this.bringToFront();
    const d = this.draggable;
    if (!d) return;
    if (type === 'mousedown' && ev.button === 0 && ev.target === this && (d.handle === 'all' || !this.borderWidth || ev.localY === 0)) {
      const o = this._parentOrigin();
      this._grab = { dx: ev.x - o.x - this.x, dy: ev.y - o.y - this.y };
    } else if (type === 'mousemove' && this._grab) {
      const o = this._parentOrigin();
      this.moveTo(ev.x - o.x - this._grab.dx, ev.y - o.y - this._grab.dy);
      this.clampToParent();
    } else if (type === 'mouseup') this._grab = null;
  }

  get borderWidth() { return this._border === 'none' || !this._border ? 0 : 1; }
  paddingXY() { const p = this._padding; return Array.isArray(p) ? [p[0] | 0, p[1] | 0] : [p | 0, p | 0]; }

  contentRect() {
    const b = this.borderWidth;
    const [px, py] = this.paddingXY();
    return new Rect(b + px, b + py, Math.max(0, this.w - 2 * (b + px)), Math.max(0, this.h - 2 * (b + py)));
  }

  // colours (overridden by Button for states)
  fgColor() { return this.theme.color(this._fg ?? 'fg'); }
  bgColor() { return this.theme.color(this._bg ?? 'panel'); }
  borderColorResolved() { return this.theme.color(this._borderColor ?? 'border'); }
  /** True when the border is highlighted (hover/focus/pressed). In a connected Group, hot edges win over neighbours' plain edges on shared cells. */
  borderHot() { return false; }
  titleColorResolved() { return this.theme.color(this._titleColor ?? 'bright'); }

  /** Border cells: [{x,y,mask} | {x,y,ch}] (cell coords relative to this box). */
  borderCells() {
    const { w, h } = this;
    const st = this._border;
    const cells = [];
    if (!st || st === 'none' || w <= 0 || h <= 0) return cells;
    if (st === 'ascii') {
      for (let x = 0; x < w; x++) for (const y of h > 1 ? [0, h - 1] : [0]) cells.push({ x, y, mask: 0, ch: (x === 0 || x === w - 1) ? '+' : '-' });
      for (let y = 1; y < h - 1; y++) for (const x of w > 1 ? [0, w - 1] : [0]) cells.push({ x, y, mask: 0, ch: '|' });
      return cells;
    }
    const t = ARM[st] || 1;
    const rounded = st === 'rounded';
    const m = (n, e, s, wv) => maskFromArms(n ? t : 0, e ? t : 0, s ? t : 0, wv ? t : 0);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const top = y === 0, bot = y === h - 1, lf = x === 0, rt = x === w - 1;
        if (!(top || bot || lf || rt)) continue;
        // arms point along the outline: horizontal arms on the top/bottom rows, vertical arms on the side columns
        const onRow = top || bot, onCol = lf || rt;
        let mask = m(onCol && !top, onRow && !rt, onCol && !bot, onRow && !lf);
        // thin boxes: a 1-row box is a horizontal line, a 1-col box a vertical line
        if (h === 1) mask = m(false, !rt, false, !lf);
        if (w === 1) mask = m(!top, false, !bot, false);
        const cell = { x, y, mask };
        if (rounded && w > 1 && h > 1) {
          if (top && lf) cell.rounded = 0; else if (top && rt) cell.rounded = 1;
          else if (bot && rt) cell.rounded = 2; else if (bot && lf) cell.rounded = 3;
        }
        cells.push(cell);
      }
    }
    return cells;
  }

  paint(s) {
    const fg = this.fgColor(), bg = this.bgColor();
    s.fillRect(0, 0, this.w, this.h, new Style({ fg, bg }), this._fillChar);
    if (this.borderWidth && !this.mergeBorder) this.paintBorder(s);
    this.paintTitle(s);
    this.paintContent(s, this.contentRect());
  }

  paintBorder(s) {
    const st = new Style({ fg: this.borderColorResolved() });
    for (const c of this.borderCells()) {
      if (c.ch) s.put(c.x, c.y, c.ch, st);
      else if (c.rounded !== undefined) s.put(c.x, c.y, ROUNDED_BASE + c.rounded, st);
      else s.put(c.x, c.y, LINE_BASE + c.mask, st);
    }
  }

  titleSpan() {
    if (!this._title || !this.borderWidth) return null;
    const maxLen = this.w - 4;
    if (maxLen <= 0) return null;
    let t = Array.from(String(this._title));
    if (t.length > maxLen) t = [...t.slice(0, Math.max(1, maxLen - 1)), '…'];
    const text = ` ${t.join('')} `;
    const len = t.length + 2;
    const x = this._titleAlign === 'center' ? Math.floor((this.w - len) / 2)
      : this._titleAlign === 'right' ? this.w - len - 2 : 2;
    return { text, x: Math.max(1, x), len };
  }

  paintTitle(s) {
    const span = this.titleSpan();
    if (!span) return;
    const st = makeStyle({ fg: this._titleColor ?? 'bright', font: this._titleFont }, this.theme);
    s.text(span.x, 0, span.text, st);
  }

  /** Hook for subclasses: draw inside `inner` (relative to this box). */
  paintContent(s, inner) {} // eslint-disable-line no-unused-vars
}

reactive(Box.prototype, ['border', 'title', 'titleAlign', 'titleFont', 'fg', 'bg', 'borderColor', 'titleColor', 'fillChar', 'padding']);
