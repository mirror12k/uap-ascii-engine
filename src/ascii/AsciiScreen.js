import { Entity, Game } from '../uap.js';
import { Surface } from './core/Surface.js';
import { DEFAULT_THEME } from './core/theme.js';
import { AsciiRenderer } from './render/AsciiRenderer.js';
import { CELL_W, CELL_H } from './font/atlas.js';
import { Element } from './ui/Element.js';
import { Rect } from './ui/Rect.js';
import { UIEvent } from './ui/events.js';
import { clipboard } from './ui/clipboard.js';

/**
 * The text-mode screen: a UAP Entity that owns the WebGL renderer, the element tree (`root`) and input routing.
 *
 *   const game = new Game(canvas);
 *   const screen = new AsciiScreen(game, { theme, scale: 'auto', post: 'crt' });
 *   screen.add(new Box({ x: 2, y: 1, w: 30, h: 8, title: 'Hello' }));
 *   game.start();
 *
 * Screen metrics: screen.cols, screen.rows, screen.size, screen.rect, screen.cellToPixel(), screen.pixelToCell().
 * options: theme, scale ('auto' | integer pixel multiplier), minCols (never go below this many columns by
 *          reducing the scale), post (post-process preset or GLSL), bindEvents (default true), dpr (override),
 *          headless (no WebGL / DOM listeners – used by tests; drive with pointerMove/pointerDown/... and setGrid)
 */
export class AsciiScreen extends Entity {
  constructor(game, opts = {}) {
    super();
    this.game = game;
    this.canvas = game.canvas;
    this.theme = opts.theme || DEFAULT_THEME;
    this.scaleOption = opts.scale ?? 'auto';
    this.minCols = opts.minCols ?? 0;
    this.dprOverride = opts.dpr;
    this.cols = 0; this.rows = 0; this.scale = 1;
    this.origin = { x: 0, y: 0 };
    this.time = 0;
    this.surface = new Surface(0, 0);
    this._listeners = new Map();
    this._dirty = true;
    this.hovered = null;
    this.focused = null;
    this._pressed = null;
    this.mouse = { x: -1, y: -1, fx: 0, fy: 0 };
    this._lastDown = null;
    this._clickCount = 0;
    /** Clock in ms used for double/triple-click detection (replaceable in tests). */
    this.now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

    this.root = new Element({ x: 0, y: 0, w: 0, h: 0 });
    this.root._screen = this;
    this.root.clipChildren = true;
    this.root.passThrough = true;

    this.headless = !!opts.headless;
    this.renderer = this.headless ? null : new AsciiRenderer(game.gl);
    /** Shader bindings: registerEffect / setPost / setUniform */
    this.shaders = this.renderer;
    if (opts.post && this.renderer) this.renderer.setPost(opts.post);

    this._handlers = [];
    if (this.headless) {
      this.setGrid(opts.cols ?? 80, opts.rows ?? 24);
    } else {
      if (opts.bindEvents !== false) this._bindEvents();
      game.onResize = () => this.resize();
      this.resize();
      game.add(this);
    }
  }

  // ---------------------------------------------------------------- metrics
  /** Pixel size of one character cell on the canvas (device pixels). */
  get cellPixelSize() { return { w: CELL_W * this.scale, h: CELL_H * this.scale }; }
  get size() { return { cols: this.cols, rows: this.rows }; }
  get rect() { return new Rect(0, 0, this.cols, this.rows); }

  resize() {
    const canvas = this.canvas;
    const dpr = this.dprOverride ?? (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
    const cssW = (typeof window !== 'undefined' ? window.innerWidth : canvas.width) || 1;
    const cssH = (typeof window !== 'undefined' ? window.innerHeight : canvas.height) || 1;
    const W = Math.max(1, Math.floor(cssW * dpr)), H = Math.max(1, Math.floor(cssH * dpr));
    canvas.width = W; canvas.height = H;
    if (canvas.style) canvas.style.imageRendering = 'pixelated';

    let scale = this.scaleOption === 'auto' ? Math.max(1, Math.round(dpr)) : Math.max(1, this.scaleOption | 0);
    if (this.minCols > 0) while (scale > 1 && Math.floor(W / (CELL_W * scale)) < this.minCols) scale--;
    this.scale = scale;
    const cols = Math.max(1, Math.floor(W / (CELL_W * scale)));
    const rows = Math.max(1, Math.floor(H / (CELL_H * scale)));
    this.origin = { x: Math.floor((W - cols * CELL_W * scale) / 2), y: Math.floor((H - rows * CELL_H * scale) / 2) };
    const changed = cols !== this.cols || rows !== this.rows;
    this.cols = cols; this.rows = rows;
    this.surface.resize(cols, rows);
    this.root.w = cols; this.root.h = rows;
    this.renderer.setView({ cols, rows, originX: this.origin.x, originY: this.origin.y, scale, width: W, height: H });
    this._dirty = true;
    this._notifyResize();
    this._emit('resize', { cols, rows, scale, changed });
  }

  _notifyResize() { for (const el of this.root.descendants()) el.onScreenResize(); }

  /** Force a grid size (headless/tests). */
  setGrid(cols, rows) {
    this.cols = cols; this.rows = rows;
    this.surface.resize(cols, rows);
    this.root.w = cols; this.root.h = rows;
    this._dirty = true;
    this._notifyResize();
    this._emit('resize', { cols, rows, scale: this.scale, changed: true });
  }

  /** Cell under a DOM client position (null when outside the grid). */
  pixelToCell(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    const px = (clientX - r.left) * (this.canvas.width / (r.width || 1));
    const py = (clientY - r.top) * (this.canvas.height / (r.height || 1));
    const fx = (px - this.origin.x) / (CELL_W * this.scale);
    const fy = (py - this.origin.y) / (CELL_H * this.scale);
    const x = Math.floor(fx), y = Math.floor(fy);
    return { x, y, fx, fy, inside: x >= 0 && y >= 0 && x < this.cols && y < this.rows };
  }
  /** CSS-pixel position (relative to the canvas element) of a cell's top-left corner. */
  cellToPixel(cx, cy) {
    const r = this.canvas.getBoundingClientRect();
    const k = (r.width || this.canvas.width) / this.canvas.width;
    return { x: (this.origin.x + cx * CELL_W * this.scale) * k, y: (this.origin.y + cy * CELL_H * this.scale) * k };
  }

  // ---------------------------------------------------------------- scene
  add(...els) { this.root.add(...els); return els[0]; }
  remove(el) { return this.root.remove(el); }
  invalidate() { this._dirty = true; }
  get dirty() { return this._dirty; }

  on(type, fn) {
    if (!this._listeners.has(type)) this._listeners.set(type, []);
    this._listeners.get(type).push(fn);
    return () => { const l = this._listeners.get(type); l.splice(l.indexOf(fn), 1); };
  }
  _emit(type, props) { const l = this._listeners.get(type); if (l) for (const fn of [...l]) fn(props, this); }

  hitTest(cx, cy) { return this.root.hitTest(cx, cy); }

  _elementRemoved(el) {
    const inside = (e) => { for (let p = e; p; p = p.parent) if (p === el) return true; return false; };
    if (this.focused && inside(this.focused)) this.focus(null);
    if (this.hovered && inside(this.hovered)) this.hovered = null;
    if (this._pressed && inside(this._pressed)) this._pressed = null;
  }

  // ---------------------------------------------------------------- focus
  focusables() {
    const out = [];
    const walk = (el) => {
      for (const c of el.sortedChildren()) {
        if (!c.visible) continue;
        if (c.focusable && c.enabled) out.push(c);
        walk(c);
      }
    };
    walk(this.root);
    return out;
  }
  focus(el) {
    if (el === this.focused) return;
    const old = this.focused;
    this.focused = el || null;
    if (old) { old.focused = false; old.fire('blur', new UIEvent('blur', { target: old })); }
    if (el) {
      for (let p = el; p; p = p.parent) if (p.raiseOnClick) p.bringToFront(); // keyboard focus raises the owning window too
      el.focused = true;
      el.fire('focus', new UIEvent('focus', { target: el }));
    }
    this._dirty = true;
  }
  focusNext(dir = 1) {
    const list = this.focusables();
    if (!list.length) return;
    const i = list.indexOf(this.focused);
    if (i < 0) { this.focus(dir > 0 ? list[0] : list[list.length - 1]); return; }
    this.focus(list[(i + dir + list.length) % list.length]);
  }

  // ---------------------------------------------------------------- frame
  update(dt) {
    this.time += dt;
    const walk = (el) => { el.update(dt); for (const c of el.children) walk(c); };
    walk(this.root);
  }

  /** Recompose the element tree into the cell surface (only when something changed). */
  compose() {
    const bg = this.theme.color('bg'), fg = this.theme.color('fg');
    this.surface.clear(bg, fg);
    this.root.compose(this.surface, 0, 0, { x: 0, y: 0, w: this.cols, h: this.rows });
    this._dirty = false;
    if (!this.renderer) return;
    const c = this.renderer.clearColor;
    c[0] = (bg & 255) / 255; c[1] = ((bg >>> 8) & 255) / 255; c[2] = ((bg >>> 16) & 255) / 255; c[3] = 1;
  }

  render() {
    if (this._dirty) this.compose();
    if (this.renderer) this.renderer.render(this.surface, this.time);
  }

  // ---------------------------------------------------------------- input
  // The DOM listeners below just translate events and call these methods, which can also be driven
  // programmatically (tests, replays, scripted tutorials).

  /** Pointer moved to cell (cx,cy). */
  pointerMove(cx, cy, extra = {}) {
    const inside = cx >= 0 && cy >= 0 && cx < this.cols && cy < this.rows;
    this.mouse = { x: cx, y: cy, fx: extra.fx ?? cx, fy: extra.fy ?? cy, inside };
    const target = inside ? this.hitTest(cx, cy) : null;
    if (target !== this.hovered) {
      const old = this.hovered;
      this.hovered = target;
      if (old) { old.hovered = false; old.fire('mouseleave', new UIEvent('mouseleave', { target: old, x: cx, y: cy })); }
      if (target) { target.hovered = true; target.fire('mouseenter', new UIEvent('mouseenter', { target, x: cx, y: cy })); }
    }
    const dest = this._pressed || target;
    if (dest) dest.dispatch('mousemove', new UIEvent('mousemove', { target: dest, x: cx, y: cy, ...extra }));
    let cur = '';
    for (let el = target; el && !cur; el = el.parent) if (el.enabled !== false) cur = el.cursor;
    if (this.canvas && this.canvas.style) this.canvas.style.cursor = cur || '';
    return target;
  }
  pointerLeave() {
    if (this.hovered) { const old = this.hovered; old.hovered = false; this.hovered = null; old.fire('mouseleave', new UIEvent('mouseleave', { target: old })); }
    if (this.canvas && this.canvas.style) this.canvas.style.cursor = '';
  }
  pointerDown(cx, cy, extra = {}) {
    this.pointerMove(cx, cy, extra);
    const target = this.mouse.inside ? this.hitTest(cx, cy) : null;
    this._pressed = target;
    const t = this.now(), ld = this._lastDown;
    this._clickCount = ld && ld.target === target && ld.x === cx && ld.y === cy && t - ld.t < 450 ? (this._clickCount % 3) + 1 : 1;
    this._lastDown = { x: cx, y: cy, t, target };
    let f = target;
    while (f && !(f.focusable && f.enabled)) f = f.parent;
    this.focus(f);
    if (target) target.dispatch('mousedown', new UIEvent('mousedown', { target, x: cx, y: cy, button: 0, detail: this._clickCount, ...extra }));
    return target;
  }
  pointerUp(cx, cy, extra = {}) {
    const pressed = this._pressed;
    this._pressed = null;
    if (!pressed) return null;
    const props = { target: pressed, x: cx, y: cy, button: 0, detail: this._clickCount, ...extra };
    pressed.dispatch('mouseup', new UIEvent('mouseup', props));
    const inside = cx >= 0 && cy >= 0 && cx < this.cols && cy < this.rows;
    if (inside && this.hitTest(cx, cy) === pressed) {
      pressed.dispatch('click', new UIEvent('click', { ...props }));
      if (this._clickCount === 2) pressed.dispatch('dblclick', new UIEvent('dblclick', { ...props }));
    }
    return pressed;
  }
  /** Convenience: press + release at a cell. */
  click(cx, cy, extra = {}) { this.pointerDown(cx, cy, extra); return this.pointerUp(cx, cy, extra); }
  /** Wheel over a cell; deltaY in lines (positive = down). Returns the event (check defaultPrevented). */
  wheel(cx, cy, deltaY, extra = {}) {
    const target = cx >= 0 && cy >= 0 && cx < this.cols && cy < this.rows ? this.hitTest(cx, cy) : null;
    if (!target) return null;
    const ev = new UIEvent('wheel', { target, x: cx, y: cy, deltaY, ...extra });
    target.dispatch('wheel', ev);
    return ev;
  }
  /** Key pressed. Returns true if a focused element consumed it. */
  keyDown(key, extra = {}) {
    const f = this.focused;
    const base = { key, code: extra.code || key, shift: false, ctrl: false, alt: false, meta: false, ...extra };
    if (f) {
      const ev = new UIEvent('keydown', base);
      ev.target = f;
      f.dispatch('keydown', ev);
      if (!ev.defaultPrevented && key.length === 1 && !base.ctrl && !base.meta) {
        const te = new UIEvent('text', { ...base, text: key });
        te.target = f;
        f.dispatch('text', te);
        if (te.defaultPrevented) ev.defaultPrevented = true;
      }
      if (ev.defaultPrevented) return true;
    }
    if (key === 'Tab') { this.focusNext(base.shift ? -1 : 1); this._emit('keydown', { key }); return true; }
    this._emit('keydown', { key });
    return false;
  }
  keyUp(key, extra = {}) {
    const f = this.focused;
    if (f) { const ev = new UIEvent('keyup', { key, code: key, ...extra }); ev.target = f; f.dispatch('keyup', ev); }
  }
  /** Type a string into the focused element, key by key. */
  type(str) { for (const ch of str) this.keyDown(ch); }
  paste(text) {
    const f = this.focused;
    if (f && text) { const ev = new UIEvent('text', { text }); ev.target = f; f.dispatch('text', ev); return true; }
    return false;
  }

  _bindEvents() {
    const on = (target, type, fn, opts) => { target.addEventListener(type, fn, opts); this._handlers.push([target, type, fn, opts]); };
    const mods = (e) => ({ shift: e.shiftKey, ctrl: e.ctrlKey, alt: e.altKey, meta: e.metaKey, original: e });
    const cell = (e) => this.pixelToCell(e.clientX, e.clientY);

    on(this.canvas, 'mousemove', (e) => { const c = cell(e); this.pointerMove(c.x, c.y, { fx: c.fx, fy: c.fy, ...mods(e) }); });
    on(this.canvas, 'mouseleave', () => this.pointerLeave());
    on(this.canvas, 'mousedown', (e) => { const c = cell(e); this.pointerDown(c.x, c.y, { fx: c.fx, fy: c.fy, button: e.button, ...mods(e) }); });
    on(window, 'mouseup', (e) => { const c = cell(e); this.pointerUp(c.x, c.y, { fx: c.fx, fy: c.fy, button: e.button, ...mods(e) }); });
    on(this.canvas, 'wheel', (e) => {
      const c = cell(e);
      const lines = Math.sign(e.deltaY) * Math.max(1, Math.round(Math.abs(e.deltaY) / (e.deltaMode === 1 ? 1 : 40)));
      const ev = this.wheel(c.x, c.y, lines, mods(e));
      if (ev && ev.defaultPrevented) e.preventDefault();
    }, { passive: false });
    on(window, 'keydown', (e) => {
      if (this.keyDown(e.key, { code: e.code, native: true, ...mods(e) })) { e.preventDefault(); return; }
      // Ctrl/Cmd+V on a text widget waits for the browser's 'paste' event; if none arrives, use the in-app clipboard
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v' && this.focused && this.focused.model) {
        clearTimeout(this._pasteTimer);
        this._pasteTimer = setTimeout(() => { this._pasteTimer = null; this.paste(clipboard.text); }, 60);
      }
    });
    on(window, 'keyup', (e) => this.keyUp(e.key, { code: e.code, ...mods(e) }));
    on(window, 'paste', (e) => {
      clearTimeout(this._pasteTimer); this._pasteTimer = null;
      // an empty system clipboard (denied permission, copy made in-app) falls back to the in-app clipboard
      const text = (e.clipboardData && e.clipboardData.getData('text')) || clipboard.text;
      if (this.paste(text)) e.preventDefault();
    });
  }

  /** Remove DOM listeners (call when discarding the screen). */
  destroy() {
    for (const [t, type, fn, opts] of this._handlers) t.removeEventListener(type, fn, opts);
    this._handlers = [];
    if (!this.headless) this.game.remove(this);
  }
}

/** Create a UAP Game + AsciiScreen on a canvas in one go. */
export function createAsciiGame(canvas, opts = {}) {
  const game = new Game(canvas, opts.fps ?? 60);
  const screen = new AsciiScreen(game, opts);
  return { game, screen };
}
