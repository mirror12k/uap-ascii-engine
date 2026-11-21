import { glyphIndex } from '../font/cp437.js';
import { blend, scale, rgba } from './color.js';

export const FLAG = { UNDERLINE: 1, STRIKE: 2, SHADOW: 4, INVERT: 8, BLINK: 16 };
export const STRIDE = 8; // u32 per cell: fg, bg, glyph|font<<16|flags<<24, fx|param<<8, shadowColor, shadowOff, -, -
const O = { FG: 0, BG: 1, GLYPH: 2, FX: 3, SHADOW: 4, SHADOW_OFF: 5 };

/** Everything that can be attached to a drawn character. 0 = "inherit what is already there". */
export class Style {
  constructor(o = {}) {
    this.fg = o.fg || 0;
    this.bg = o.bg || 0;
    this.font = o.font || 0;
    this.flags = o.flags || 0;
    this.shadow = o.shadow || 0;      // packed colour; non-zero enables the glyph drop shadow
    this.shadowDx = o.shadowDx || 0;  // hi-res pixels (0,0 => default 2,2)
    this.shadowDy = o.shadowDy || 0;
    this.fx = o.fx || 0;              // effect id (see effects.js)
    this.fxParam = o.fxParam || 0;    // 24 bits
  }
  with(o) { return Object.assign(new Style(this), o); }
}

const isBlank = (g) => g === 0 || g === 32;

export class Surface {
  constructor(w = 0, h = 0) {
    this.w = 0; this.h = 0; this.data = new Uint32Array(0); this.version = 0;
    this.resize(w, h);
  }

  resize(w, h) {
    w = Math.max(0, w | 0); h = Math.max(0, h | 0);
    if (w === this.w && h === this.h) return false;
    this.w = w; this.h = h;
    this.data = new Uint32Array(w * h * STRIDE);
    this.version++;
    return true;
  }

  clear(bg = 0, fg = 0) {
    const d = this.data;
    d.fill(0);
    if (bg || fg) for (let i = 0; i < d.length; i += STRIDE) { d[i] = fg; d[i + 1] = bg; }
    this.version++;
  }

  inBounds(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h; }
  index(x, y) { return (y * this.w + x) * STRIDE; }

  /** Plain-object view of a cell (for tests/debugging). */
  getCell(x, y) {
    if (!this.inBounds(x, y)) return null;
    const i = this.index(x, y), d = this.data;
    return {
      fg: d[i], bg: d[i + 1], glyph: d[i + 2] & 0xffff, font: (d[i + 2] >>> 16) & 255, flags: d[i + 2] >>> 24,
      fx: d[i + 3] & 255, fxParam: d[i + 3] >>> 8, shadow: d[i + 4], shadowOff: d[i + 5],
    };
  }

  /** Draw one glyph with a style. Transparent style parts inherit the cell's current state. */
  put(x, y, ch, style) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const g = typeof ch === 'number' ? ch : glyphIndex(ch);
    const d = this.data, i = (y * this.w + x) * STRIDE;
    if (style.fg) d[i] = style.fg;
    const bg = style.bg;
    if (bg >>> 24 === 255) d[i + 1] = bg;
    else if (bg >>> 24 !== 0) d[i + 1] = blend(d[i + 1], bg);
    const flags = style.flags | (style.shadow ? FLAG.SHADOW : 0);
    d[i + 2] = (g | (style.font << 16) | (flags << 24)) >>> 0;
    d[i + 3] = ((style.fx & 255) | (style.fxParam << 8)) >>> 0;
    d[i + 4] = style.shadow;
    d[i + 5] = style.shadowDx || style.shadowDy ? ((style.shadowDx & 255) | ((style.shadowDy & 255) << 8)) : 0;
    this.version++;
  }

  /** Write a string; returns the x after the last character. */
  text(x, y, str, style, maxX = this.w) {
    if (y < 0 || y >= this.h) return x;
    for (const ch of str) {
      if (x >= maxX) break;
      this.put(x, y, ch, style);
      x++;
    }
    return x;
  }

  fillRect(x, y, w, h, style, ch = ' ') {
    const g = typeof ch === 'number' ? ch : glyphIndex(ch);
    const x1 = Math.min(this.w, x + w), y1 = Math.min(this.h, y + h);
    for (let yy = Math.max(0, y); yy < y1; yy++) for (let xx = Math.max(0, x); xx < x1; xx++) this.put(xx, yy, g, style);
  }

  /** Copy `src` here at (dx,dy). clip = {x,y,w,h} in this surface's coordinates (optional). */
  blit(src, dx, dy, clip) {
    let cx0 = 0, cy0 = 0, cx1 = this.w, cy1 = this.h;
    if (clip) {
      cx0 = Math.max(cx0, clip.x); cy0 = Math.max(cy0, clip.y);
      cx1 = Math.min(cx1, clip.x + clip.w); cy1 = Math.min(cy1, clip.y + clip.h);
    }
    const x0 = Math.max(cx0, dx), x1 = Math.min(cx1, dx + src.w);
    const y0 = Math.max(cy0, dy), y1 = Math.min(cy1, dy + src.h);
    if (x0 >= x1 || y0 >= y1) return;
    const d = this.data, s = src.data;
    for (let y = y0; y < y1; y++) {
      let di = (y * this.w + x0) * STRIDE;
      let si = ((y - dy) * src.w + (x0 - dx)) * STRIDE;
      for (let x = x0; x < x1; x++, di += STRIDE, si += STRIDE) {
        const sbg = s[si + 1];
        const a = sbg >>> 24;
        const g = s[si + 2] & 0xffff;
        const hasInk = !isBlank(g) || (s[si + 2] >>> 24) !== 0;
        if (a === 255) {
          for (let k = 0; k < STRIDE; k++) d[di + k] = s[si + k];
        } else if (a === 0) {
          if (!hasInk) continue;
          d[di] = s[si] || d[di];
          for (let k = 2; k < STRIDE; k++) d[di + k] = s[si + k];
        } else {
          d[di + 1] = blend(d[di + 1], sbg);
          if (hasInk) {
            d[di] = s[si] || d[di];
            for (let k = 2; k < STRIDE; k++) d[di + k] = s[si + k];
          }
        }
      }
    }
    this.version++;
  }

  /** Darken (or tint) a region – the DOS-style drop shadow of boxes. */
  shadeRect(x, y, w, h, strength = 0.4, tint = 0, clip) {
    let cx0 = 0, cy0 = 0, cx1 = this.w, cy1 = this.h;
    if (clip) {
      cx0 = Math.max(cx0, clip.x); cy0 = Math.max(cy0, clip.y);
      cx1 = Math.min(cx1, clip.x + clip.w); cy1 = Math.min(cy1, clip.y + clip.h);
    }
    const d = this.data;
    for (let yy = Math.max(cy0, y); yy < Math.min(cy1, y + h); yy++) {
      for (let xx = Math.max(cx0, x); xx < Math.min(cx1, x + w); xx++) {
        const i = (yy * this.w + xx) * STRIDE;
        d[i] = scale(d[i], strength);
        d[i + 1] = scale(d[i + 1], strength);
        if (tint) { d[i] = blend(d[i], tint); d[i + 1] = blend(d[i + 1], tint); }
      }
    }
    this.version++;
  }

  /** Replace the whole content with a copy of another surface (same size). */
  copyFrom(src) {
    this.resize(src.w, src.h);
    this.data.set(src.data);
    this.version++;
  }

  /** The text of one row, for tests. */
  rowText(y, charForIndex) {
    let s = '';
    for (let x = 0; x < this.w; x++) {
      const g = this.data[this.index(x, y) + O.GLYPH] & 0xffff;
      s += g === 0 ? ' ' : (charForIndex ? charForIndex(g) || '?' : String.fromCharCode(g));
    }
    return s;
  }
}

export { rgba };
