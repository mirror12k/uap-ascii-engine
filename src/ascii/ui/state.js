/**
 * Tiny reactive state (React-flavoured) for wiring controls without boilerplate.
 *
 *   const name = createState('');
 *   input.bind(name);                       // two-way: typing updates `name`, `name.set()` updates the input
 *   label.watch(name, (v) => label.text = `hi ${v}`);
 *   const count = createState(0);
 *   button.on('click', () => count.update((n) => n + 1));
 *   const doubled = computed(() => count.value * 2, [count]);
 */
export class State {
  constructor(value) { this._value = value; this._subs = new Set(); }
  get value() { return this._value; }
  get() { return this._value; }

  /** Set a value, or pass a function `(prev) => next` (like React's setState). Returns true if it changed. */
  set(next) {
    if (typeof next === 'function') next = next(this._value);
    if (Object.is(next, this._value)) return false;
    const prev = this._value;
    this._value = next;
    for (const fn of [...this._subs]) fn(next, prev);
    return true;
  }
  update(fn) { return this.set(fn); }
  toggle() { return this.set((v) => !v); }

  /** Listen for changes; returns an unsubscribe function. `{ immediate: true }` also calls it right away. */
  subscribe(fn, { immediate = false } = {}) {
    this._subs.add(fn);
    if (immediate) fn(this._value, undefined);
    return () => this._subs.delete(fn);
  }
  map(fn) { return computed(() => fn(this._value), [this]); }
}

export const createState = (initial) => new State(initial);

/** `const [count, setCount] = useState(0)` – the state object and its setter. */
export const useState = (initial) => { const s = new State(initial); return [s, (v) => s.set(v)]; };

/** Read-only state derived from other states. */
export function computed(fn, deps) {
  const s = new State(fn());
  const recompute = () => State.prototype.set.call(s, fn());
  for (const d of deps) d.subscribe(recompute);
  s.set = () => { throw new Error('computed state is read-only'); };
  return s;
}
