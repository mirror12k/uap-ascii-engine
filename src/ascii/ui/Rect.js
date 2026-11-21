/** Integer rectangle in character cells, with the layout helpers UIs usually need. */
export class Rect {
  constructor(x = 0, y = 0, w = 0, h = 0) { this.x = x; this.y = y; this.w = w; this.h = h; }
  get right() { return this.x + this.w; }
  get bottom() { return this.y + this.h; }
  clone() { return new Rect(this.x, this.y, this.w, this.h); }
  equals(r) { return r.x === this.x && r.y === this.y && r.w === this.w && r.h === this.h; }
  contains(px, py) { return px >= this.x && py >= this.y && px < this.right && py < this.bottom; }
  intersect(r) {
    const x = Math.max(this.x, r.x), y = Math.max(this.y, r.y);
    const x1 = Math.min(this.right, r.right), y1 = Math.min(this.bottom, r.bottom);
    return new Rect(x, y, Math.max(0, x1 - x), Math.max(0, y1 - y));
  }
  union(r) {
    const x = Math.min(this.x, r.x), y = Math.min(this.y, r.y);
    return new Rect(x, y, Math.max(this.right, r.right) - x, Math.max(this.bottom, r.bottom) - y);
  }
  get empty() { return this.w <= 0 || this.h <= 0; }
  offset(dx, dy) { return new Rect(this.x + dx, this.y + dy, this.w, this.h); }
  inset(l, t = l, r = l, b = t) { return new Rect(this.x + l, this.y + t, Math.max(0, this.w - l - r), Math.max(0, this.h - t - b)); }
  grow(n) { return this.inset(-n); }

  /** A w x h rectangle centred inside this one. */
  centered(w, h = this.h) {
    return new Rect(this.x + Math.floor((this.w - w) / 2), this.y + Math.floor((this.h - h) / 2), w, h);
  }

  /** Anchor a w x h rectangle: 'top-left' | 'top' | 'top-right' | 'left' | 'center' | 'right' | 'bottom-left' | 'bottom' | 'bottom-right'. */
  anchor(where, w, h, margin = 0) {
    const m = this.inset(margin);
    const cx = m.x + Math.floor((m.w - w) / 2), cy = m.y + Math.floor((m.h - h) / 2);
    const x = where.includes('left') ? m.x : where.includes('right') ? m.right - w : cx;
    const y = where.includes('top') ? m.y : where.includes('bottom') ? m.bottom - h : cy;
    return new Rect(x, y, w, h);
  }

  _split(total, sizes, gap) {
    const fixed = sizes.reduce((a, s) => a + (typeof s === 'number' ? s : 0), 0);
    const weights = sizes.map((s) => (typeof s === 'string' ? (parseFloat(s) || 1) : 0));
    const wsum = weights.reduce((a, b) => a + b, 0);
    let free = Math.max(0, total - fixed - gap * (sizes.length - 1));
    const out = [];
    let given = 0;
    let wseen = 0;
    sizes.forEach((s, i) => {
      if (typeof s === 'number') { out.push(s); return; }
      wseen += weights[i];
      const want = wsum ? Math.round((free * wseen) / wsum) - given : 0; // spreads rounding error
      given += want;
      out.push(want);
    });
    return out;
  }

  /** Split into columns. Sizes: numbers are cells, '*' / '2*' are flexible weights. `overlap` shares borders (use 1 for connected boxes). */
  cols(sizes, gap = 0, overlap = 0) {
    const widths = this._split(this.w, sizes, gap - overlap);
    let x = this.x;
    return widths.map((w) => { const r = new Rect(x, this.y, w, this.h); x += w + gap - overlap; return r; });
  }
  /** Split into rows (see cols). */
  rows(sizes, gap = 0, overlap = 0) {
    const heights = this._split(this.h, sizes, gap - overlap);
    let y = this.y;
    return heights.map((h) => { const r = new Rect(this.x, y, this.w, h); y += h + gap - overlap; return r; });
  }
  toString() { return `Rect(${this.x},${this.y} ${this.w}x${this.h})`; }
}
