// Colours are packed into one u32: 0xAABBGGRR (so a Uint32Array upload is R,G,B,A in memory order).

export const rgba = (r, g, b, a = 255) =>
  (((a & 255) << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255)) >>> 0;
export const alphaOf = (c) => c >>> 24;
export const redOf = (c) => c & 255;
export const greenOf = (c) => (c >>> 8) & 255;
export const blueOf = (c) => (c >>> 16) & 255;
export const unpack = (c) => [c & 255, (c >>> 8) & 255, (c >>> 16) & 255, c >>> 24];
export const withAlpha = (c, a) => ((c & 0x00ffffff) | ((a & 255) << 24)) >>> 0;

export const NAMED = {
  transparent: 0,
  black: '#000000', white: '#ffffff', red: '#ff4b4b', green: '#4bdc6e', blue: '#4b8cff',
  yellow: '#ffd84b', orange: '#ff9a3c', purple: '#a76bff', magenta: '#ff5ad2', cyan: '#4be3ff',
  pink: '#ff8fc0', brown: '#a8693c', gray: '#8a949c', grey: '#8a949c', silver: '#c0c8ce',
  gold: '#ffc83c', teal: '#3cc8b4', lime: '#a8ff3c', navy: '#1c2f6b', maroon: '#7a1c2c',
  olive: '#8a8a2a', ice: '#a9e6ff', steel: '#8fa3b3', rust: '#b5532a',
};

const HEX = /^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/** Parse a colour spec. Returns `undefined` if it cannot be understood. */
export function parseColor(spec, theme) {
  if (spec == null) return undefined;
  if (typeof spec === 'number') return spec >>> 0;
  if (Array.isArray(spec)) return rgba(spec[0], spec[1], spec[2], spec[3] ?? 255);
  if (typeof spec !== 'string') return undefined;
  const s = spec.trim();
  if (!s) return undefined;
  if (s[0] === '$' || (theme && theme.colors && s in theme.colors)) {
    const v = theme && theme.colors[s[0] === '$' ? s.slice(1) : s];
    if (v !== undefined) return parseColor(v);
  }
  const lower = s.toLowerCase();
  if (lower in NAMED && lower !== '__proto__') return parseColor(NAMED[lower]);
  if (s[0] === '#' || HEX.test(s)) {
    const m = HEX.exec(s);
    if (!m) return undefined;
    let h = m[1];
    if (h.length <= 4) h = h.split('').map((c) => c + c).join('');
    const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) : 255;
    return rgba(r, g, b, a);
  }
  const fn = /^rgba?\(([^)]+)\)$/i.exec(s);
  if (fn) {
    const p = fn[1].split(/[\s,\/]+/).filter(Boolean).map(Number);
    if (p.length >= 3 && p.every((n) => !Number.isNaN(n))) {
      const a = p.length > 3 ? (p[3] <= 1 ? Math.round(p[3] * 255) : p[3]) : 255;
      return rgba(p[0], p[1], p[2], a);
    }
  }
  return undefined;
}

/** `src` over `dst` (straight alpha). */
export function blend(dst, src) {
  const a = src >>> 24;
  if (a === 255) return src;
  if (a === 0) return dst;
  const da = dst >>> 24;
  const t = a / 255;
  const mix = (s, d) => Math.round(s * t + d * (1 - t));
  return rgba(mix(src & 255, dst & 255), mix((src >>> 8) & 255, (dst >>> 8) & 255),
    mix((src >>> 16) & 255, (dst >>> 16) & 255), Math.max(a, da));
}

/** Multiply rgb by k (keeps alpha). */
export function scale(c, k) {
  return rgba(Math.min(255, Math.round((c & 255) * k)), Math.min(255, Math.round(((c >>> 8) & 255) * k)),
    Math.min(255, Math.round(((c >>> 16) & 255) * k)), c >>> 24);
}

export function lerp(a, b, t) {
  const m = (x, y) => Math.round(x + (y - x) * t);
  return rgba(m(a & 255, b & 255), m((a >>> 8) & 255, (b >>> 8) & 255), m((a >>> 16) & 255, (b >>> 16) & 255), m(a >>> 24, b >>> 24));
}
