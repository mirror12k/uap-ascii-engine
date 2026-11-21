// Character <-> glyph-slot mapping.
//
// Glyph index space (per font):
//   0   .. 255 : "page 0"  – classic CP437 by byte value
//   256 .. 511 : "page 1"  – extras (rounded corners, eighth blocks, quadrants, shapes, ...)
//   512 .. 767 : "page 2"  – procedural line art: 512 + mask, every N/E/S/W x {none,light,double,heavy}
//
// A JS string is mapped by Unicode code point, so '┌', 'é', '█' just work.

export const PAGE_SIZE = 256;
export const PAGE_EXTRA = 256;
export const LINE_BASE = 512;
export const GLYPH_COUNT = 768;
export const ATLAS_COLS = 32;
export const ATLAS_ROWS = GLYPH_COUNT / ATLAS_COLS; // 24

// ---------------------------------------------------------------- CP437
let cp = '\u0000☺☻♥♦♣♠•◘○◙♂♀♪♫☼►◄↕‼¶§▬↨↑↓→←∟↔▲▼';
for (let c = 0x20; c < 0x7f; c++) cp += String.fromCharCode(c);
cp += '⌂';
cp += 'ÇüéâäàåçêëèïîìÄÅ';
cp += 'ÉæÆôöòûùÿÖÜ¢£¥₧ƒ';
cp += 'áíóúñÑªº¿⌐¬½¼¡«»';
cp += '░▒▓│┤╡╢╖╕╣║╗╝╜╛┐';
cp += '└┴┬├─┼╞╟╚╔╩╦╠═╬╧';
cp += '╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀';
cp += 'αßΓπΣσµτΦΘΩδ∞φε∩';
cp += '≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ';
export const CP437 = Array.from(cp);
if (CP437.length !== 256) throw new Error('CP437 table must have 256 entries, has ' + CP437.length);

// ---------------------------------------------------------------- line art
// Arm digits are given as 'NESW', each 0 none / 1 light / 2 double / 3 heavy.
export const LINE = { NONE: 0, LIGHT: 1, DOUBLE: 2, HEAVY: 3 };

export function maskFromArms(n, e, s, w) {
  return (n & 3) | ((e & 3) << 2) | ((s & 3) << 4) | ((w & 3) << 6);
}
export function armsFromMask(mask) {
  return { n: mask & 3, e: (mask >> 2) & 3, s: (mask >> 4) & 3, w: (mask >> 6) & 3 };
}
const m4 = (str) => maskFromArms(+str[0], +str[1], +str[2], +str[3]);

const LINE_CHARS = new Map(); // char -> mask
function addLines(startCode, list) {
  list.forEach((digits, i) => LINE_CHARS.set(String.fromCodePoint(startCode + i), m4(digits)));
}
addLines(0x2500, ['0101', '0303', '1010', '3030']);
addLines(0x250c, [
  '0110', '0310', '0130', '0330', '0011', '0013', '0031', '0033',
  '1100', '1300', '3100', '3300', '1001', '1003', '3001', '3003',
  '1110', '1310', '3110', '1130', '3130', '3310', '1330', '3330',
  '1011', '1013', '3011', '1031', '3031', '3013', '1033', '3033',
  '0111', '0113', '0311', '0313', '0131', '0133', '0331', '0333',
  '1101', '1103', '1301', '1303', '3101', '3103', '3301', '3303',
  '1111', '1113', '1311', '1313', '3111', '1131', '3131', '3113',
  '3311', '1133', '1331', '3313', '1333', '3133', '3331', '3333',
]);
addLines(0x2550, [
  '0202', '2020', '0210', '0120', '0220', '0012', '0021', '0022',
  '1200', '2100', '2200', '1002', '2001', '2002', '1210', '2120',
  '2220', '1012', '2021', '2022', '0212', '0121', '0222', '1202',
  '2101', '2202', '1212', '2121', '2222',
]);
addLines(0x2574, ['0001', '1000', '0100', '0010', '0003', '3000', '0300', '0030', '0301', '1030', '0103', '3010']);
// dashed lines are approximated by their solid siblings in line-mask space
for (const [ch, digits] of [['┄', '0101'], ['┅', '0303'], ['┆', '1010'], ['┇', '3030'], ['┈', '0101'], ['┉', '0303'],
  ['┊', '1010'], ['┋', '3030'], ['╌', '0101'], ['╍', '0303'], ['╎', '1010'], ['╏', '3030']]) {
  LINE_CHARS.set(ch, m4(digits));
}
export const LINE_CHAR_MASKS = LINE_CHARS;

// rounded corners are real glyphs in the extras page (they cannot be merged)
const ROUNDED = '╭╮╯╰';

// ---------------------------------------------------------------- extras page
export const EXTRA_CHARS = Array.from(
  ROUNDED +
  '▁▂▃▅▆▇' + '▉▊▋▍▎▏' + '▖▗▘▙▚▛▜▝▞▟' +
  '●◆◇□▶◀◢◣◤◥▪▫◦' +
  '≠✓✗★☆…×'
);
export const TOFU_INDEX = PAGE_EXTRA + 255;
export const ROUNDED_BASE = PAGE_EXTRA; // ╭╮╯╰ -> +0..3

// ---------------------------------------------------------------- lookup
const MAP = new Map();
CP437.forEach((ch, i) => { if (i > 0 && !MAP.has(ch)) MAP.set(ch, i); });
MAP.set(' ', 32);
MAP.set('\u0000', 0);
EXTRA_CHARS.forEach((ch, i) => { if (!MAP.has(ch)) MAP.set(ch, PAGE_EXTRA + i); });
for (const [ch, mask] of LINE_CHARS) MAP.set(ch, LINE_BASE + mask);

const FOLD = {
  '‘': "'", '’': "'", '‚': ',', '“': '"', '”': '"', '„': '"', '–': '-', '—': '-', '‐': '-', '−': '-',
  '‹': '<', '›': '>', '\t': ' ', '•': '•', '▬': '─', ' ': ' ', '→': '→',
};

const cache = new Map();
/** Glyph slot for one character (a string of length >= 1; first code point used). */
export function glyphIndex(ch) {
  let v = cache.get(ch);
  if (v !== undefined) return v;
  v = MAP.get(ch);
  if (v === undefined && FOLD[ch]) v = glyphIndex(FOLD[ch]);
  if (v === undefined) {
    const base = ch.normalize('NFD')[0];
    v = base !== ch && MAP.has(base) ? MAP.get(base) : TOFU_INDEX;
  }
  if (cache.size < 8192) cache.set(ch, v);
  return v;
}

/** Inverse lookup for tests / debugging; returns '' when the slot has no character. */
export function charForIndex(idx) {
  if (idx < 256) return CP437[idx];
  if (idx >= LINE_BASE) {
    for (const [ch, mask] of LINE_CHARS) if (mask === idx - LINE_BASE) return ch;
    return '';
  }
  return EXTRA_CHARS[idx - PAGE_EXTRA] || '';
}
