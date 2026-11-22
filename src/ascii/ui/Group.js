import { Style } from '../core/Surface.js';
import { Element } from './Element.js';
import { Rect } from './Rect.js';
import { LINE_BASE, ROUNDED_BASE } from '../font/cp437.js';

/**
 * Combines adjacent boxes/buttons into one connected shape: borders are merged so shared edges become
 * single lines with proper junctions (├ ┬ ┼ ╦ ...).
 *
 * layout: 'row'  – children side by side (sizes from `sizes`, child.flex, or child.w)
 *         'column' – stacked
 *         'free' – children keep their own x/y (overlapping or touching borders are still merged)
 * connected: share borders (default true). gap: extra cells between children (only when not connected).
 */
export class Group extends Element {
  constructor(o = {}) {
    super(o);
    this.layout = o.layout ?? 'free';
    this.sizes = o.sizes || null;
    this.gap = o.gap ?? 0;
    this.connected = o.connected !== false;
    this.clipChildren = false;
    this.passThrough = true;
  }

  /** Add children and return the group (chainable). */
  addAll(list) { this.add(...list); return this; }

  doLayout() {
    if (this.layout === 'free' || !this.children.length) return;
    const kids = this.children.filter((c) => c.visible);
    const sizes = kids.map((c, i) => {
      if (this.sizes && this.sizes[i] !== undefined) return this.sizes[i];
      if (c.flex) return `${c.flex}*`;
      return this.layout === 'row' ? c.w : c.h;
    });
    const overlap = this.connected ? 1 : 0;
    const r = new Rect(0, 0, this.w, this.h);
    const rects = this.layout === 'row' ? r.cols(sizes, this.gap, overlap) : r.rows(sizes, this.gap, overlap);
    kids.forEach((c, i) => c.setRect(rects[i]));
  }

  prepare() {
    this.doLayout();
    for (const c of this.children) if ('mergeBorder' in c) c.mergeBorder = this.connected;
  }

  compose(target, ox, oy, clip) {
    if (!this.visible) return;
    super.compose(target, ox, oy, clip);
    // a connected group nested in another connected group is merged by the outermost one
    const nested = this.parent instanceof Group && this.parent.connected;
    if (this.connected && !nested) this._composeBorders(target, ox + this.x, oy + this.y, clip);
  }

  /** Gather border cells of all boxes below this group (descending through nested connected groups). */
  _collect(bx, by, cells) {
    for (const child of this.sortedChildren()) {
      if (!child.visible) continue;
      if (child instanceof Group && child.connected) {
        child.prepare();
        child._collect(bx + child.x, by + child.y, cells);
        continue;
      }
      if (typeof child.borderCells !== 'function') continue;
      const col = child.borderColorResolved();
      const hot = typeof child.borderHot === 'function' && child.borderHot();
      for (const c of child.borderCells()) {
        const X = bx + child.x + c.x, Y = by + child.y + c.y;
        const key = Y * 65536 + X;
        let e = cells.get(key);
        if (!e) { e = { X, Y, mask: 0, count: 0, rounded: undefined, ch: null, col, hot }; cells.set(key, e); }
        e.mask |= c.mask; e.count++;
        // a highlighted edge keeps its colour even where a later (lower / right) sibling shares the cell
        if (hot || !e.hot) { e.col = col; e.hot = hot; e.bg = hot ? child.bgColor() : undefined; }
        if (c.rounded !== undefined) e.rounded = c.rounded;
        if (c.ch) e.ch = c.ch;
      }
    }
  }

  _composeBorders(target, bx, by, clip) {
    const cells = new Map();
    this._collect(bx, by, cells);
    const styles = new Map();
    for (const e of cells.values()) {
      if (clip && (e.X < clip.x || e.Y < clip.y || e.X >= clip.x + clip.w || e.Y >= clip.y + clip.h)) continue;
      if (e.X < 0 || e.Y < 0 || e.X >= target.w || e.Y >= target.h) continue;
      // keep titles that were drawn into the top border row
      const cur = target.data[target.index(e.X, e.Y) + 2] & 0xffff;
      if (cur !== 0 && cur !== 32 && cur < LINE_BASE && !(cur >= 0xb3 && cur <= 0xda)) continue;
      // a highlighted box also keeps its highlight fill on shared edge cells (siblings painted later would cover it)
      const key = e.bg ? e.col + ':' + e.bg : e.col;
      let st = styles.get(key);
      if (!st) styles.set(key, st = new Style(e.bg ? { fg: e.col, bg: e.bg } : { fg: e.col }));
      if (e.ch) target.put(e.X, e.Y, e.ch, st);
      else if (e.count === 1 && e.rounded !== undefined) target.put(e.X, e.Y, ROUNDED_BASE + e.rounded, st);
      else if (e.mask) target.put(e.X, e.Y, LINE_BASE + e.mask, st);
    }
  }
}
