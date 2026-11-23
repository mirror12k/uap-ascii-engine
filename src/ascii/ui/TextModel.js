// Pure text-editing model: lines, caret, selection, word/line operations. No rendering, fully unit-testable.

const WORD = /[\p{L}\p{N}_]/u;
/** 0 = end, 1 = whitespace, 2 = word, 3 = punctuation */
const kind = (c) => (c === undefined ? 0 : /\s/.test(c) ? 1 : WORD.test(c) ? 2 : 3);

export class TextModel {
  constructor(text = '', { multiline = true } = {}) {
    this.multiline = multiline;
    this.lines = [''];
    this.row = 0; this.col = 0;
    this.anchor = null;          // {row,col} while a selection exists
    this.wantCol = 0;
    this.setText(text);
  }

  get text() { return this.lines.join('\n'); }
  setText(t) {
    t = String(t ?? '').replace(/\r\n?/g, '\n');
    if (!this.multiline) t = t.replace(/\n+/g, ' ');
    this.lines = t.split('\n');
    this.row = Math.min(this.row, this.lines.length - 1);
    this.col = Math.min(this.col, this.lines[this.row].length);
    this.anchor = null;
  }

  // ---------------------------------------------------------------- selection
  /** Normalised selection {sr,sc,er,ec} or null when empty. */
  selection() {
    const a = this.anchor;
    if (!a || (a.row === this.row && a.col === this.col)) return null;
    const aFirst = a.row < this.row || (a.row === this.row && a.col < this.col);
    return aFirst ? { sr: a.row, sc: a.col, er: this.row, ec: this.col } : { sr: this.row, sc: this.col, er: a.row, ec: a.col };
  }
  get hasSelection() { return this.selection() !== null; }
  selectedText() {
    const s = this.selection();
    return s ? this.textBetween(s.sr, s.sc, s.er, s.ec) : '';
  }
  textBetween(sr, sc, er, ec) {
    if (sr === er) return this.lines[sr].slice(sc, ec);
    const out = [this.lines[sr].slice(sc)];
    for (let r = sr + 1; r < er; r++) out.push(this.lines[r]);
    out.push(this.lines[er].slice(0, ec));
    return out.join('\n');
  }
  /** Selection columns on one row as [from, to) – `to` is len+1 when the selection continues past the line end. */
  selectionOnRow(row) {
    const s = this.selection();
    if (!s || row < s.sr || row > s.er) return null;
    const len = this.lines[row].length;
    const from = row === s.sr ? s.sc : 0;
    const to = row === s.er ? s.ec : len + 1;
    return to > from ? [from, to] : null;
  }
  select(sr, sc, er, ec) {
    const p = (r, c) => { r = Math.max(0, Math.min(this.lines.length - 1, r)); return { row: r, col: Math.max(0, Math.min(this.lines[r].length, c)) }; };
    const a = p(sr, sc), b = p(er, ec);
    this.anchor = a; this.row = b.row; this.col = b.col; this.wantCol = this.col;
  }
  clearSelection() { this.anchor = null; }
  selectAll() { const l = this.lines.length - 1; this.select(0, 0, l, this.lines[l].length); }

  wordRange(row, col) {
    const line = this.lines[row];
    if (!line.length) return [0, 0];
    let i = Math.min(col, line.length - 1);
    if (col >= line.length) i = line.length - 1;
    const k = kind(line[i]);
    let s = i, e = i + 1;
    while (s > 0 && kind(line[s - 1]) === k) s--;
    while (e < line.length && kind(line[e]) === k) e++;
    return [s, e];
  }
  selectWord(row = this.row, col = this.col) { const [s, e] = this.wordRange(row, col); this.select(row, s, row, e); }
  selectLine(row = this.row) {
    if (!this.multiline) return this.selectAll();
    if (row < this.lines.length - 1) this.select(row, 0, row + 1, 0);
    else this.select(row, 0, row, this.lines[row].length);
  }

  /** Double-click-drag: select whole words from the initial word `init` ({row, sc, ec}) to the word at (row, col). */
  extendWords(init, row, col) {
    const [ws, we] = this.wordRange(row, col);
    const before = row < init.row || (row === init.row && col < init.sc);
    if (before) this.select(init.row, init.ec, row, ws); else this.select(init.row, init.sc, row, we);
  }
  /** Triple-click-drag: select whole lines from `initRow` to `row`. */
  extendLines(initRow, row) {
    const last = this.lines.length - 1;
    if (!this.multiline) { this.selectAll(); return; }
    if (row < initRow) this.select(initRow < last ? initRow + 1 : initRow, initRow < last ? 0 : this.lines[initRow].length, row, 0);
    else this.select(initRow, 0, row < last ? row + 1 : row, row < last ? 0 : this.lines[row].length);
  }
  offsetOf(row, col) { let o = 0; for (let r = 0; r < row; r++) o += this.lines[r].length + 1; return o + col; }
  posOf(offset) {
    let r = 0;
    while (r < this.lines.length - 1 && offset > this.lines[r].length) { offset -= this.lines[r].length + 1; r++; }
    return { row: r, col: offset };
  }

  /** ctrl-d: select the word under the caret; again: jump to the next occurrence of the selected text (wraps). */
  selectNextOccurrence() {
    const s = this.selection();
    if (!s) { this.selectWord(); return; }
    const needle = this.selectedText();
    if (!needle || needle.includes('\n')) return;
    const hay = this.text;
    const from = this.offsetOf(s.er, s.ec);
    let at = hay.indexOf(needle, from);
    if (at < 0) at = hay.indexOf(needle);
    if (at < 0) return;
    const a = this.posOf(at), b = this.posOf(at + needle.length);
    this.select(a.row, a.col, b.row, b.col);
  }

  // ---------------------------------------------------------------- movement
  setCursor(row, col, { extend = false, keepWant = false } = {}) {
    if (extend) { if (!this.anchor) this.anchor = { row: this.row, col: this.col }; } else this.anchor = null;
    this.row = Math.max(0, Math.min(this.lines.length - 1, row));
    this.col = Math.max(0, Math.min(this.lines[this.row].length, col));
    if (!keepWant) this.wantCol = this.col;
  }
  left(extend) {
    const s = this.selection();
    if (s && !extend) { this.setCursor(s.sr, s.sc); return; }
    if (this.col > 0) this.setCursor(this.row, this.col - 1, { extend });
    else if (this.row > 0) this.setCursor(this.row - 1, Infinity, { extend });
    else this.setCursor(this.row, this.col, { extend });
  }
  right(extend) {
    const s = this.selection();
    if (s && !extend) { this.setCursor(s.er, s.ec); return; }
    if (this.col < this.lines[this.row].length) this.setCursor(this.row, this.col + 1, { extend });
    else if (this.row < this.lines.length - 1) this.setCursor(this.row + 1, 0, { extend });
    else this.setCursor(this.row, this.col, { extend });
  }
  up(extend) {
    if (!this.multiline) return this.lineStart(extend);
    if (this.row === 0) return this.setCursor(0, 0, { extend });
    this.setCursor(this.row - 1, this.wantCol, { extend, keepWant: true });
  }
  down(extend) {
    if (!this.multiline) return this.lineEnd(extend);
    if (this.row === this.lines.length - 1) return this.setCursor(this.row, Infinity, { extend });
    this.setCursor(this.row + 1, this.wantCol, { extend, keepWant: true });
  }
  page(dir, rows, extend) {
    if (!this.multiline) return dir < 0 ? this.lineStart(extend) : this.lineEnd(extend);
    this.setCursor(this.row + dir * rows, this.wantCol, { extend, keepWant: true });
  }
  lineStart(extend) { this.setCursor(this.row, 0, { extend }); }
  lineEnd(extend) { this.setCursor(this.row, Infinity, { extend }); }
  docStart(extend) { this.setCursor(0, 0, { extend }); }
  docEnd(extend) { this.setCursor(Infinity, Infinity, { extend }); }

  wordLeftPos(row = this.row, col = this.col) {
    if (col === 0) return row > 0 ? { row: row - 1, col: this.lines[row - 1].length } : { row, col };
    const line = this.lines[row];
    let i = col;
    while (i > 0 && kind(line[i - 1]) === 1) i--;
    const k = kind(line[i - 1]);
    while (i > 0 && kind(line[i - 1]) === k && k !== 1) i--;
    return { row, col: i };
  }
  wordRightPos(row = this.row, col = this.col) {
    const line = this.lines[row];
    if (col >= line.length) return row < this.lines.length - 1 ? { row: row + 1, col: 0 } : { row, col };
    let i = col;
    while (i < line.length && kind(line[i]) === 1) i++;
    const k = kind(line[i]);
    while (i < line.length && kind(line[i]) === k && k !== 1) i++;
    return { row, col: i };
  }
  wordLeft(extend) { const p = this.wordLeftPos(); this.setCursor(p.row, p.col, { extend }); }
  wordRight(extend) { const p = this.wordRightPos(); this.setCursor(p.row, p.col, { extend }); }

  // ---------------------------------------------------------------- editing (return true when the text changed)
  deleteSelection() {
    const s = this.selection();
    if (!s) return false;
    const head = this.lines[s.sr].slice(0, s.sc), tail = this.lines[s.er].slice(s.ec);
    this.lines.splice(s.sr, s.er - s.sr + 1, head + tail);
    this.row = s.sr; this.col = s.sc; this.wantCol = s.sc; this.anchor = null;
    return true;
  }
  insert(text) {
    text = String(text).replace(/\r\n?/g, '\n');
    if (!this.multiline) text = text.replace(/\n+/g, ' ');
    if (!text && !this.hasSelection) return false;
    this.deleteSelection();
    if (!text) return true;
    const parts = text.split('\n');
    const line = this.lines[this.row];
    const head = line.slice(0, this.col), tail = line.slice(this.col);
    if (parts.length === 1) {
      this.lines[this.row] = head + parts[0] + tail;
      this.col += parts[0].length;
    } else {
      const last = parts[parts.length - 1];
      this.lines.splice(this.row, 1, head + parts[0], ...parts.slice(1, -1), last + tail);
      this.row += parts.length - 1;
      this.col = last.length;
    }
    this.wantCol = this.col;
    return true;
  }

  // ---------------------------------------------------------------- block indent (Tab / Shift+Tab on several lines)
  /**
   * The rows a Tab / Shift+Tab applies to: every row the selection touches (a selection that ends at column 0 of a row does
   * not include that row), or just the caret row when there is no selection.
   */
  indentRows() {
    const s = this.selection();
    if (!s) return [this.row, this.row];
    return [s.sr, s.er > s.sr && s.ec === 0 ? s.er - 1 : s.er];
  }
  /** Indent rows r0..r1 by `unit` spaces (blank rows stay blank); the caret and selection keep covering the same text. */
  indentLines(r0, r1, unit) {
    const pad = ' '.repeat(unit);
    const grown = {};
    for (let r = r0; r <= r1; r++) if (this.lines[r].length) { this.lines[r] = pad + this.lines[r]; grown[r] = true; }
    const move = (p) => { if (grown[p.row]) p.col += unit; };
    move(this); if (this.anchor) move(this.anchor);
    this.wantCol = this.col;
    return Object.keys(grown).length > 0;
  }
  /** Remove up to `unit` leading spaces (or one tab) from rows r0..r1. Returns true when something was removed. */
  outdentLines(r0, r1, unit) {
    const removed = {};
    for (let r = r0; r <= r1; r++) {
      const line = this.lines[r];
      let n = 0;
      if (line[0] === '\t') n = 1; else while (n < unit && line[n] === ' ') n++;
      if (n) { this.lines[r] = line.slice(n); removed[r] = n; }
    }
    const move = (p) => { if (removed[p.row]) p.col = Math.max(0, p.col - removed[p.row]); };
    move(this); if (this.anchor) move(this.anchor);
    this.wantCol = this.col;
    return Object.keys(removed).length > 0;
  }
  /** Remove a whole row and its line break; the caret keeps its column on the row that moves up into its place. */
  deleteLine(row = this.row) {
    this.anchor = null;
    if (this.lines.length === 1) { const had = this.lines[0] !== ''; this.lines[0] = ''; this.row = 0; this.col = 0; this.wantCol = 0; return had; }
    this.lines.splice(row, 1);
    this.row = Math.min(row, this.lines.length - 1);
    this.col = Math.min(this.wantCol, this.lines[this.row].length);
    return true;
  }
  newline(autoIndent = true) {
    if (!this.multiline) return false;
    this.deleteSelection();
    const line = this.lines[this.row];
    const indent = autoIndent ? /^\s*/.exec(line.slice(0, this.col))[0] : '';
    this.lines.splice(this.row, 1, line.slice(0, this.col), indent + line.slice(this.col));
    this.row++; this.col = indent.length; this.wantCol = this.col;
    return true;
  }
  backspace(mode = 'char') {
    if (this.deleteSelection()) return true;
    let from;
    if (mode === 'line') from = { row: this.row, col: 0 };
    else if (mode === 'word') from = this.wordLeftPos();
    else from = this.col > 0 ? { row: this.row, col: this.col - 1 } : this.row > 0 ? { row: this.row - 1, col: this.lines[this.row - 1].length } : null;
    if (!from || (from.row === this.row && from.col === this.col)) return false;
    this.select(from.row, from.col, this.row, this.col);
    return this.deleteSelection();
  }
  del(mode = 'char') {
    if (this.deleteSelection()) return true;
    let to;
    if (mode === 'word') to = this.wordRightPos();
    else to = this.col < this.lines[this.row].length ? { row: this.row, col: this.col + 1 } : this.row < this.lines.length - 1 ? { row: this.row + 1, col: 0 } : null;
    if (!to || (to.row === this.row && to.col === this.col)) return false;
    this.select(this.row, this.col, to.row, to.col);
    return this.deleteSelection();
  }
}
