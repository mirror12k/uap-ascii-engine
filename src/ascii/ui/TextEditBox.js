import { Style, FLAG } from '../core/Surface.js';
import { Box } from './Box.js';
import { TextModel } from './TextModel.js';
import { overlayStyle } from './style.js';
import { clipboard } from './clipboard.js';

/**
 * Shared base of TextInput and TextArea: editing model, selection (keyboard, mouse drag, double/triple click),
 * clipboard, shortcuts and the colouring pipeline.
 *
 * Colouring (same for both widgets):
 *   box.highlight = (line, row, ctx) => [{ start, end, fg, bg, bold, italic, underline, strike, shadow, fx, ... }, ...]
 *   box.addMark({ row, start, end, underline: true, fg: 'danger' })   // external decorations: lint warnings etc.
 *   box.markRange(r0, c0, r1, c1, style) / box.removeMark(id) / box.clearMarks()
 * Span styles use the markdown vocabulary; later spans win over earlier ones; the selection is painted on top.
 * `highlight` runs for visible rows on every repaint, so keep it cheap (or cache inside it).
 *
 * Shortcuts: Shift+arrows select; Ctrl/Cmd+A all, C copy, X cut, V paste, D select word (again: next occurrence);
 * Alt/Ctrl+Left/Right jump words; Cmd+Up/Down document start/end, Cmd+Left/Right line start/end;
 * Home/End (Ctrl: document), Alt/Ctrl+Backspace/Delete delete words, Cmd+Backspace deletes to line start.
 * Ctrl/Cmd+C and X with no selection copy / cut the caret's line (paste puts it back as a whole line).
 * Mouse: click, Shift+click, drag, double-click word (drag: word by word), triple-click line (drag: line by line).
 */
const CARET_HOLD = 0.8;   // seconds the caret stays solid after typing / moving

export class TextEditBox extends Box {
  constructor(o = {}, { multiline = true } = {}) {
    super({ padding: [1, 0], bg: 'panel2', ...o });
    this.model = new TextModel(o.value ?? '', { multiline });
    this.scrollX = 0;
    this.readOnly = !!o.readOnly;
    this.focusable = true;
    this.cursor = 'text';
    this._highlight = o.highlight || null;
    this._marks = [];
    this._markId = 0;
    this._caretOn = false;
    this._caretHold = 0;
    this._dragging = false;
    this._valueAtFocus = this.model.text;
    this._lastSel = '';
  }

  /** `bind(state)` is two-way on `value` by default. */
  get bindDefault() { return { prop: 'value', event: 'input' }; }

  // ---------------------------------------------------------------- value & selection API
  get value() { return this.model.text; }
  set value(v) {
    v = String(v ?? '');
    const m = this.model;
    if (v === m.text) return;
    // a caret that sat at the very end stays at the end when the text is replaced from outside (state binding)
    const last = m.lines.length - 1;
    const atEnd = m.row === last && m.col === m.lines[last].length;
    m.setText(v);
    if (atEnd) m.docEnd(false);
    this.invalidate();
  }
  get selectedText() { return this.model.selectedText(); }
  get selection() { return this.model.selection(); }
  get row() { return this.model.row; }
  set row(v) { this.model.setCursor(v, this.model.col); this.invalidate(); }
  get col() { return this.model.col; }
  set col(v) { this.model.setCursor(this.model.row, v); this.invalidate(); }
  get lines() { return this.model.lines; }
  get lineCount() { return this.model.lines.length; }

  setCursor(row, col, extend = false) { this.model.setCursor(row, col, { extend }); this._moved(); return this; }
  select(sr, sc, er, ec) { this.model.select(sr, sc, er, ec); this._moved(); return this; }
  selectAll() { this.model.selectAll(); this._moved(); return this; }
  /** Replace the selection (or insert at the caret) as if typed. */
  insertText(text) {
    text = this.sanitize(String(text));
    if (this.readOnly) return false;
    if (this.model.insert(text)) { this._edited(); return true; }
    return false;
  }
  /** Hook: filter/limit text before it is inserted. */
  sanitize(text) { return text; }

  /**
   * Copy the selection; with no selection copy the caret's line (a text area copies it with its line break, so pasting it back
   * inserts a whole line above the caret's line, like most editors). Returns the copied text.
   */
  copy() {
    let t = this.model.selectedText();
    if (t) this._lineCopy = null;
    else {
      const line = this.model.lines[this.model.row];
      t = this.model.multiline ? `${line}\n` : line;
      this._lineCopy = t || null;
    }
    if (t) clipboard.copy(t);
    return t;
  }
  /** Cut the selection; with no selection cut the caret's whole line. */
  cut() {
    const had = this.model.hasSelection;
    const t = this.copy();
    if (!t || this.readOnly) return t;
    if (had) { if (this.model.deleteSelection()) this._edited(); }
    else if (this.model.multiline ? this.model.deleteLine() : (this.model.setText(''), true)) this._edited();
    return t;
  }
  paste(text = clipboard.text) { return this._pasteText(text); }
  /**
   * Insert pasted text. Text that was copied as a whole line (copy with no selection) goes in as a whole line above the
   * caret's line when nothing is selected, and the caret stays where it was in its own line.
   */
  _pasteText(text) {
    const m = this.model;
    const asLine = m.multiline && this._lineCopy && text === this._lineCopy && !m.hasSelection;
    const col = m.col;
    if (asLine) m.setCursor(m.row, 0);
    const done = this.insertText(text);
    if (asLine) m.setCursor(m.row, col);
    return done;
  }
  // ---------------------------------------------------------------- colouring API
  get highlight() { return this._highlight; }
  set highlight(fn) { this._highlight = fn || null; this.invalidate(); }
  /** Force a repaint (e.g. when your highlighter depends on outside state). */
  refresh() { this.invalidate(); return this; }

  addMark(mark) {
    const m = { id: ++this._markId, group: mark.group ?? this._markId, row: mark.row ?? 0, start: mark.start, end: mark.end, style: { ...mark } };
    this._marks.push(m);
    this.invalidate();
    return m.group;
  }
  /** Mark a (possibly multi-line) range; returns an id usable with removeMark. */
  markRange(sr, sc, er, ec, style = {}) {
    const group = ++this._markId;
    for (let r = sr; r <= er && r < this.model.lines.length; r++) {
      const start = r === sr ? sc : 0;
      const end = r === er ? ec : this.model.lines[r].length;
      this._marks.push({ id: ++this._markId, group, row: r, start, end, style: { ...style } });
    }
    this.invalidate();
    return group;
  }
  removeMark(id) { const n = this._marks.length; this._marks = this._marks.filter((m) => m.group !== id); if (n !== this._marks.length) this.invalidate(); }
  clearMarks() { if (this._marks.length) { this._marks = []; this.invalidate(); } }
  get marks() { return this._marks; }

  spansForRow(row, text) {
    const out = [];
    if (this._highlight) {
      const r = this._highlight(text, row, { lines: this.model.lines, theme: this.theme });
      if (Array.isArray(r)) for (const s of r) if (s && s.end > s.start) out.push(s);
    }
    for (const m of this._marks) if (m.row === row && m.end > m.start) out.push({ ...m.style, start: m.start, end: m.end });
    return out;
  }

  // ---------------------------------------------------------------- events
  /** Show the caret solid; it only blinks after a pause with no typing or caret movement (so it is easy to find while working). */
  _caretVisible() { this._caretOn = true; this._caretHold = (this.screen ? this.screen.time : 0) + CARET_HOLD; }
  _edited() { this._caretVisible(); this.ensureCursorVisible(); this.invalidate(); this.emit('input', { value: this.model.text }); this._announceSelection(); }
  _moved() { this._caretVisible(); this.ensureCursorVisible(); this.invalidate(); this._announceSelection(); }
  _announceSelection() {
    const m = this.model;
    const key = `${m.row},${m.col},${m.anchor ? m.anchor.row + ',' + m.anchor.col : '-'}`;
    if (key === this._lastSel) return;
    this._lastSel = key;
    this.emit('select', { selection: m.selection(), text: m.selectedText(), row: m.row, col: m.col });
  }

  /** Subclasses: map local cell coordinates to a text position. */
  posFromLocal() { return { row: 0, col: 0 }; }
  ensureCursorVisible() {}
  pageRows() { return 1; }
  /** Subclass key hook; return true when handled. */
  keyExtra() { return false; }

  handle(type, ev) {
    super.handle(type, ev);
    const m = this.model;
    switch (type) {
      case 'text': if (!this.readOnly) this._pasteText(ev.text); ev.preventDefault(); break;
      case 'keydown': this._key(ev); break;
      case 'mousedown': {
        if (ev.button !== 0) break;
        const p = this.posFromLocal(ev.localX, ev.localY);
        const d = ev.detail || 1;
        const wr = m.wordRange(p.row, p.col);
        this._dragMode = d;
        this._dragInit = { row: p.row, sc: wr[0], ec: wr[1] };   // the first word or line: a drag grows the selection from it
        if (d === 2) m.selectWord(p.row, p.col);
        else if (d >= 3) m.selectLine(p.row);
        else m.setCursor(p.row, p.col, { extend: ev.shift });
        this._dragging = true;
        this._moved();
        break;
      }
      case 'mousemove':
        if (this._dragging) {
          const p = this.posFromLocal(ev.localX, ev.localY);
          if (this._dragMode === 1) m.setCursor(p.row, p.col, { extend: true });
          else if (this._dragMode === 2) m.extendWords(this._dragInit, p.row, p.col);      // double-click + drag: word by word
          else m.extendLines(this._dragInit.row, p.row);                                     // triple-click + drag: line by line
          this._moved();
        }
        break;
      case 'mouseup': this._dragging = false; break;
      case 'focus': this._valueAtFocus = m.text; this._caretVisible(); this.invalidate(); break;
      case 'blur': {
        this._caretOn = false; this._dragging = false; this.invalidate();
        if (m.text !== this._valueAtFocus) { this._valueAtFocus = m.text; this.emit('change', { value: m.text }); }
        break;
      }
      default: break;
    }
  }

  _key(ev) {
    const m = this.model;
    const k = ev.key, shift = !!ev.shift, alt = !!ev.alt, ctrl = !!ev.ctrl, meta = !!ev.meta;
    const handled = (changed) => { ev.preventDefault(); if (changed) this._edited(); else this._moved(); };
    if ((ctrl || meta) && k.length === 1) {
      switch (k.toLowerCase()) {
        case 'a': m.selectAll(); return handled(false);
        case 'c': this.copy(); ev.preventDefault(); return undefined;
        case 'x': this.cut(); ev.preventDefault(); return undefined;
        case 'v':
          if (ev.native) return undefined; // let the browser deliver a real 'paste' event
          ev.preventDefault();
          this.paste();
          return undefined;
        case 'd': m.selectNextOccurrence(); return handled(false);
        default: return undefined;
      }
    }
    if (this.keyExtra(ev)) return undefined;
    switch (k) {
      case 'ArrowLeft': if (meta) m.lineStart(shift); else if (alt || ctrl) m.wordLeft(shift); else m.left(shift); return handled(false);
      case 'ArrowRight': if (meta) m.lineEnd(shift); else if (alt || ctrl) m.wordRight(shift); else m.right(shift); return handled(false);
      case 'ArrowUp': if (meta) m.docStart(shift); else m.up(shift); return handled(false);
      case 'ArrowDown': if (meta) m.docEnd(shift); else m.down(shift); return handled(false);
      case 'PageUp': m.page(-1, this.pageRows(), shift); return handled(false);
      case 'PageDown': m.page(1, this.pageRows(), shift); return handled(false);
      case 'Home': if (ctrl || meta) m.docStart(shift); else m.lineStart(shift); return handled(false);
      case 'End': if (ctrl || meta) m.docEnd(shift); else m.lineEnd(shift); return handled(false);
      case 'Backspace': return handled(!this.readOnly && m.backspace(meta ? 'line' : (alt || ctrl) ? 'word' : 'char'));
      case 'Delete': return handled(!this.readOnly && m.del((alt || ctrl) ? 'word' : 'char'));
      case 'Enter':
        if (!m.multiline) return undefined;
        return handled(!this.readOnly && m.newline(this.autoIndent !== false));
      default: return undefined;
    }
  }

  update() {
    const s = this.screen;
    if (!s || !this.focused) return;
    const on = s.time < this._caretHold || Math.floor(s.time * 2) % 2 === 0;
    if (on !== this._caretOn) { this._caretOn = on; this.invalidate(); }
  }

  borderColorResolved() { return this.theme.color(this.focused ? 'borderHot' : (this._borderColor ?? 'border')); }
  borderHot() { return !!this.focused; }

  // ---------------------------------------------------------------- painting
  /**
   * Draw one logical row: `shown` is the text to display (may differ from the model line, e.g. passwords).
   * Applies highlight/mark spans, then the selection on top.
   */
  paintRow(s, x, y, row, shown, scrollX, width) {
    const th = this.theme;
    const raw = this.model.lines[row] ?? '';
    const spans = this.spansForRow(row, raw);
    const sel = this.model.selectionOnRow(row);
    const base = new Style({ fg: this.fgColor() });
    const selBg = th.color('selection');
    const cache = new Map();
    const chars = Array.from(shown);
    for (let i = 0; i < width; i++) {
      const col = scrollX + i;
      const inSel = sel && col >= sel[0] && col < sel[1];
      if (col >= chars.length && !inSel) break;
      let key = inSel ? 's' : '';
      for (let si = 0; si < spans.length; si++) if (col >= spans[si].start && col < spans[si].end) key += si + ',';
      let st = cache.get(key);
      if (!st) {
        st = base;
        for (let si = 0; si < spans.length; si++) if (col >= spans[si].start && col < spans[si].end) st = overlayStyle(st, spans[si], th);
        if (inSel) { st = new Style(st); st.bg = selBg; }
        cache.set(key, st);
      }
      s.put(x + i, y, chars[col] ?? ' ', st);
    }
  }

  paintCaret(s, x, y, ch) {
    if (this.focused && this._caretOn && !this.readOnly) s.put(x, y, ch || ' ', new Style({ fg: this.fgColor(), flags: FLAG.INVERT }));
  }
}
