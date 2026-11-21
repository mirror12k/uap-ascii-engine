import { Surface } from '../core/Surface.js';
import { DEFAULT_THEME } from '../core/theme.js';
import { Rect } from './Rect.js';
import { UIEvent, ownerMethodName } from './events.js';

let nextId = 1;

/**
 * Base scene-graph node. Coordinates are in character cells, relative to the parent's content rect.
 *
 * Events: `el.on('click', fn)` or constructor options `onClick: fn`. If `owner` is set and has a method
 * named `on<Type>` (onClick, onLink, onChange, onSubmit ...) it is called with the event for events that
 * were aimed at this element, so an object can be the "self" of its UI:
 *     new Button({ label: 'Go', owner: this })   // -> this.onClick(ev) ; ev.element tells which widget
 */
export class Element {
  constructor(o = {}) {
    this.id = o.id ?? `el${nextId++}`;
    this.name = o.name ?? '';
    this._x = o.x | 0; this._y = o.y | 0;
    this.w = Math.max(0, (o.w ?? 1) | 0); this.h = Math.max(0, (o.h ?? 1) | 0);
    this._z = o.z || 0;
    this.flex = o.flex || 0; // weight when laid out by a Group
    this._visible = o.visible !== false;
    this.enabled = o.enabled !== false;
    this.owner = o.owner || null;
    this.data = o.data;
    this.parent = null;
    this.children = [];
    this.focusable = false;
    this.focused = false;
    this.hovered = false;
    this.cursor = '';
    this.clipChildren = true;
    this.passThrough = !!o.passThrough; // ignore mouse hit-testing for this element itself
    this.shadow = normalizeShadow(o.shadow);
    this.surface = new Surface(this.w, this.h);
    this._dirty = true;
    this._order = 0;
    this._sorted = true;
    this._listeners = new Map();
    this._screen = null;
    for (const [k, v] of Object.entries(o)) {
      if (/^on[A-Z]/.test(k) && typeof v === 'function') this.on(k[2].toLowerCase() + k.slice(3), v);
    }
  }

  // ---------------------------------------------------------------- scene
  get screen() { let e = this; while (e) { if (e._screen) return e._screen; e = e.parent; } return null; }
  get theme() { const s = this.screen; return s ? s.theme : DEFAULT_THEME; }
  get x() { return this._x; }
  set x(v) { v |= 0; if (v !== this._x) { this._x = v; this.invalidateScene(); } }
  get y() { return this._y; }
  set y(v) { v |= 0; if (v !== this._y) { this._y = v; this.invalidateScene(); } }
  get visible() { return this._visible; }
  set visible(v) { v = !!v; if (v !== this._visible) { this._visible = v; this.invalidateScene(); } }
  get z() { return this._z; }
  set z(v) { if (v !== this._z) { this._z = v; if (this.parent) this.parent._sorted = false; this.invalidateScene(); } }

  add(...kids) {
    for (const child of kids) {
      if (child.parent) child.parent.remove(child);
      child.parent = this;
      child._order = ++Element._orderCounter;
      this.children.push(child);
      this._sorted = false;
      child.onAttached();
    }
    this.invalidateScene();
    return kids[0];
  }
  remove(child) {
    const i = this.children.indexOf(child);
    if (i < 0) return false;
    this.children.splice(i, 1);
    const s = child.screen;
    if (s) s._elementRemoved(child);
    child.parent = null;
    this.invalidateScene();
    return true;
  }
  removeFromParent() { return this.parent ? this.parent.remove(this) : false; }
  clearChildren() { for (const c of [...this.children]) this.remove(c); }
  onAttached() {}

  sortedChildren() {
    if (!this._sorted) {
      this.children.sort((a, b) => a._z - b._z || a._order - b._order);
      this._sorted = true;
    }
    return this.children;
  }
  /** Raise above all siblings (z is only touched if a sibling sits on a higher layer, so it never grows unbounded). */
  bringToFront() {
    if (!this.parent) return this;
    let max = -Infinity;
    for (const c of this.parent.children) if (c !== this) max = Math.max(max, c._z);
    if (this._z < max) this._z = max;
    this._order = ++Element._orderCounter;
    this.parent._sorted = false;
    this.invalidateScene();
    return this;
  }
  *descendants() { for (const c of this.sortedChildren()) { yield c; yield* c.descendants(); } }

  // ---------------------------------------------------------------- geometry
  get rect() { return new Rect(this.x, this.y, this.w, this.h); }
  /** Area (relative to this element) that children are positioned in and clipped to. */
  contentRect() { return new Rect(0, 0, this.w, this.h); }
  /** Absolute cell position of this element's top-left corner. */
  absolutePosition() {
    let x = this.x, y = this.y, p = this.parent;
    while (p) { const c = p.contentRect(); x += p.x + c.x; y += p.y + c.y; p = p.parent; }
    // the root's own x/y are 0 and its content rect is the screen
    return { x, y };
  }
  moveTo(x, y) {
    if (x === this.x && y === this.y) return this;
    this.x = x | 0; this.y = y | 0; this.invalidateScene();
    return this;
  }
  resize(w, h) {
    w = Math.max(0, w | 0); h = Math.max(0, h | 0);
    if (w === this.w && h === this.h) return this;
    this.w = w; this.h = h;
    this.invalidate();
    this.onResize();
    return this;
  }
  setBounds(x, y, w, h) { this.moveTo(x, y); return this.resize(w, h); }
  setRect(r) { return this.setBounds(r.x, r.y, r.w, r.h); }
  onResize() {}

  // ---------------------------------------------------------------- invalidation
  invalidate() { this._dirty = true; this.invalidateScene(); }
  invalidateScene() { const s = this.screen; if (s) s.invalidate(); }

  // ---------------------------------------------------------------- painting
  /** Subclasses draw into `surface` (this.w x this.h). */
  paint(surface) {} // eslint-disable-line no-unused-vars
  /** Called before compositing (auto-size etc). */
  prepare() {}
  _repaint() {
    this.surface.resize(this.w, this.h);
    this.surface.clear();
    this.paint(this.surface);
    this._dirty = false;
  }

  compose(target, ox, oy, clip) {
    if (!this.visible) return;
    this.prepare();
    const ax = ox + this.x, ay = oy + this.y;
    if (this.shadow) {
      const s = this.shadow;
      target.shadeRect(ax + s.dx, ay + s.dy, this.w, this.h, s.strength, s.tint, clip);
    }
    if (this._dirty) this._repaint();
    target.blit(this.surface, ax, ay, clip);
    this.composeChildren(target, ax, ay, clip);
  }

  composeChildren(target, ax, ay, clip) {
    if (!this.children.length) return;
    const c = this.contentRect();
    const box = { x: ax + c.x, y: ay + c.y, w: c.w, h: c.h };
    const childClip = this.clipChildren ? intersectClip(clip, box) : clip;
    if (childClip && (childClip.w <= 0 || childClip.h <= 0)) return;
    for (const child of this.sortedChildren()) child.compose(target, box.x, box.y, childClip);
  }

  // ---------------------------------------------------------------- hit testing
  hitTest(px, py, ox = 0, oy = 0, clip = null) {
    if (!this.visible) return null;
    const ax = ox + this.x, ay = oy + this.y;
    if (clip && (px < clip.x || py < clip.y || px >= clip.x + clip.w || py >= clip.y + clip.h)) return null;
    const c = this.contentRect();
    const box = { x: ax + c.x, y: ay + c.y, w: c.w, h: c.h };
    const childClip = this.clipChildren ? intersectClip(clip, box) : clip;
    const kids = this.sortedChildren();
    for (let i = kids.length - 1; i >= 0; i--) {
      const hit = kids[i].hitTest(px, py, box.x, box.y, childClip);
      if (hit) return hit;
    }
    if (!this.passThrough && px >= ax && py >= ay && px < ax + this.w && py < ay + this.h) return this;
    return null;
  }

  // ---------------------------------------------------------------- events
  on(type, fn) {
    if (!this._listeners.has(type)) this._listeners.set(type, []);
    this._listeners.get(type).push(fn);
    return () => this.off(type, fn);
  }
  off(type, fn) {
    const l = this._listeners.get(type);
    if (!l) return;
    const i = l.indexOf(fn);
    if (i >= 0) l.splice(i, 1);
  }

  /** Built-in behaviour for an event (override in widgets). */
  handle(type, ev) {} // eslint-disable-line no-unused-vars

  /** Run built-in behaviour then listeners (+ owner callback for events aimed at this element). */
  fire(type, ev) {
    ev.element = this;
    this.handle(type, ev);
    const l = this._listeners.get(type);
    if (l) for (const fn of [...l]) fn.call(this.owner || this, ev, this);
    if (this.owner && ev.target === this) {
      const m = this.owner[ownerMethodName(type)];
      if (typeof m === 'function') m.call(this.owner, ev, this);
    }
  }

  /** Dispatch bubbling from this element up through its ancestors. */
  dispatch(type, ev) {
    ev.type = type;
    if (!ev.target) ev.target = this;
    const pos = (e) => e.absolutePosition();
    for (let el = this; el && !ev.propagationStopped; el = el.parent) {
      if (!el.enabled && type !== 'mouseleave') continue;
      const p = pos(el);
      ev.localX = ev.x - p.x; ev.localY = ev.y - p.y;
      el.fire(type, ev);
    }
    return ev;
  }

  /** Emit a widget-level event ('click', 'link', 'change', ...) aimed at this element. */
  emit(type, props = {}) {
    const ev = new UIEvent(type, props);
    ev.target = this;
    this.fire(type, ev);
    return ev;
  }

  // ---------------------------------------------------------------- state binding (React-like)
  /**
   * Bind a State (see state.js) to a property. `prop` defaults to the widget's natural one: TextInput/TextArea
   * `value` (two-way), Button `label` (or `pressed` for toggle buttons, two-way). `{to, from}` convert between
   * state and property; `{twoWay:false}` makes it one-way.
   */
  bind(state, prop, opts = {}) {
    const def = this.bindDefault || { prop: 'value', event: null };
    prop = prop ?? def.prop;
    const to = opts.to || ((v) => v), from = opts.from || ((v) => v);
    const apply = (v) => { this[prop] = to(v); };
    apply(state.value);
    const offs = [state.subscribe(apply)];
    if (opts.twoWay ?? (prop === def.prop && !!def.event)) offs.push(this.on(def.event, () => state.set(from(this[prop]))));
    (this._bindings || (this._bindings = [])).push(...offs);
    return this;
  }
  /** Run `fn(value, prev)` whenever `state` changes (also once now unless {immediate:false}); cleaned up by destroy(). */
  watch(state, fn, { immediate = true } = {}) {
    const off = state.subscribe(fn, { immediate });
    (this._bindings || (this._bindings = [])).push(off);
    return this;
  }
  /** Assign several properties at once: `el.set({ label: 'Go', enabled: false })`. */
  set(props) { Object.assign(this, props); return this; }
  unbindAll() { for (const off of this._bindings || []) off(); this._bindings = []; }
  /** Called on every element when the screen grid changes size. */
  onScreenResize() {}

  focus() { const s = this.screen; if (s) s.focus(this); return this; }
  blur() { const s = this.screen; if (s && s.focused === this) s.focus(null); return this; }

  /** Per-frame hook (time-based visuals such as caret blink). */
  update(dt) {} // eslint-disable-line no-unused-vars

  destroy() { this.unbindAll(); this.removeFromParent(); }
}
Element._orderCounter = 0;

export function intersectClip(a, b) {
  if (!a) return b;
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w), y1 = Math.min(a.y + a.h, b.y + b.h);
  return { x, y, w: Math.max(0, x1 - x), h: Math.max(0, y1 - y) };
}

export function normalizeShadow(s) {
  if (!s) return null;
  if (s === true) return { dx: 2, dy: 1, strength: 0.38, tint: 0 };
  return { dx: s.dx ?? 2, dy: s.dy ?? 1, strength: s.strength ?? 0.38, tint: s.tint ?? 0 };
}

