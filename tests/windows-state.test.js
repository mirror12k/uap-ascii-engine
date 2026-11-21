import { TestRunner, assert, assertEqual } from 'uap-game-engine/src/engine/TestRunner.js';
import {
  Box, Button, TextInput, TextArea, MarkdownBox, createState, useState, computed, State,
} from '../src/index.js';
import { headless, textOf } from './helpers.js';

export const runner = new TestRunner();

// ------------------------------------------------------------------ draggable windows
const win = (o) => new Box({ w: 12, h: 5, title: 'win', draggable: true, ...o });

runner.test('dragging by the title bar moves the window; dragging the body does not', () => {
  const s = headless(60, 20);
  const w = s.add(win({ x: 10, y: 5 }));
  s.pointerDown(14, 5); s.pointerMove(24, 9); s.pointerUp(24, 9);
  assertEqual(`${w.x},${w.y}`, '20,9');
  s.pointerDown(24, 11); s.pointerMove(40, 3); s.pointerUp(40, 3); // body press: no drag
  assertEqual(`${w.x},${w.y}`, '20,9');
});

runner.test('windows cannot be dragged outside the screen by default (title always reachable)', () => {
  const s = headless(60, 20);
  const w = s.add(win({ x: 10, y: 5 }));
  s.pointerDown(12, 5);
  s.pointerMove(-50, -50); assertEqual(`${w.x},${w.y}`, '0,0');
  s.pointerMove(500, 500); assertEqual(`${w.x},${w.y}`, `${60 - 12},${20 - 5}`);
  s.pointerMove(30, -3); assertEqual(w.y, 0);
  s.pointerUp(30, 0);
  // still grabbable at the very top: pressing its title works
  s.pointerDown(w.x + 3, 0); s.pointerMove(w.x + 3, 6); s.pointerUp(w.x + 3, 6);
  assertEqual(w.y, 6);
});

runner.test('keepInside:false allows leaving the screen; shrinking the screen pulls windows back in', () => {
  const s = headless(60, 20);
  const free = s.add(win({ x: 10, y: 5, draggable: { keepInside: false } }));
  s.pointerDown(12, 5); s.pointerMove(-20, 5); s.pointerUp(-20, 5);
  assert(free.x < 0);
  const kept = s.add(win({ x: 45, y: 14, title: 'k' }));
  s.setGrid(30, 10);
  assertEqual(`${kept.x},${kept.y}`, `${30 - 12},${10 - 5}`);
});

runner.test('windows bigger than the screen pin to the top-left', () => {
  const s = headless(10, 4);
  const w = s.add(win({ x: 3, y: 2, w: 20, h: 8 }));
  w.clampToParent();
  assertEqual(`${w.x},${w.y}`, '0,0');
});

runner.test('draggable children respect their parent content rect', () => {
  const s = headless(60, 20);
  const outer = s.add(new Box({ x: 5, y: 3, w: 30, h: 12 }));
  const inner = outer.add(win({ x: 2, y: 2, w: 8, h: 4 }));
  s.pointerDown(5 + 1 + 2 + 2, 3 + 1 + 2); // title row of inner
  s.pointerMove(0, 0);
  assertEqual(`${inner.x},${inner.y}`, '0,0');
  s.pointerMove(59, 19);
  assertEqual(`${inner.x},${inner.y}`, `${28 - 8},${10 - 4}`);
  s.pointerUp(59, 19);
});

// ------------------------------------------------------------------ z-order of windows
runner.test('the window you press last comes to the front (z-order follows use)', () => {
  const s = headless(60, 20);
  const a = s.add(win({ x: 5, y: 3, z: 100, title: 'A' }));
  const b = s.add(win({ x: 9, y: 5, z: 100, title: 'B' }));
  assertEqual(s.hitTest(10, 6), b);          // overlap: B was added last
  s.click(6, 4);                             // press inside A's visible part
  assertEqual(s.hitTest(10, 6), a);
  s.click(15, 8);                            // B's visible part
  assertEqual(s.hitTest(10, 6), b);
  s.click(6, 3); s.click(15, 9); s.click(6, 3);
  assertEqual(s.hitTest(10, 6), a);
  assert(a.z <= 100 && b.z <= 100, 'z does not grow without bound');
});

runner.test('pressing a child (button/textarea) inside a window raises the window; keyboard focus raises too', () => {
  const s = headless(70, 24);
  const mk = (x, name) => {
    const w = s.add(win({ x, y: 4, w: 30, h: 12, z: 100, title: name }));
    const ta = new TextArea({ x: 0, y: 0, w: 26, h: 5, name: name + '-ta' });
    const btn = new Button({ x: 22, y: 6, label: 'ok', name: name + '-btn' });
    w.add(ta, btn);
    return { w, ta, btn };
  };
  const A = mk(2, 'A'), B = mk(14, 'B');
  const topAt = (x, y) => { let e = s.hitTest(x, y); while (e && e !== A.w && e !== B.w) e = e.parent; return e; };
  assertEqual(topAt(20, 6), B.w);
  s.click(5 + 1, 4 + 2 + 1); // A's textarea (visible left part of A)
  assertEqual(topAt(20, 6), A.w);
  assertEqual(s.focused, A.ta);
  s.click(14 + 1 + 22 + 1, 4 + 1 + 6 + 1); // B's button, in the part of B that A does not cover
  assertEqual(topAt(20, 6), B.w);
  // Tab to A's textarea: keyboard focus alone raises A
  s.focus(null); A.w.z = 100; B.w.bringToFront();
  s.focus(A.ta);
  assertEqual(topAt(20, 6), A.w);
});

runner.test('windows render in z order: the later-used window draws over the other', () => {
  const s = headless(40, 10);
  const a = s.add(win({ x: 0, y: 0, w: 14, h: 5, title: 'AA', z: 100 }));
  const b = s.add(win({ x: 6, y: 0, w: 14, h: 5, title: 'BB', z: 100 }));
  assert(textOf(s).split('\n')[0].includes('BB'));
  s.click(2, 3);
  const row0 = textOf(s).split('\n')[0];
  assert(row0.includes('AA'), row0);
  assert(!row0.includes('BB') || row0.indexOf('AA') < row0.indexOf('BB'));
  assertEqual(s.hitTest(8, 2), a);
  void b;
});

runner.test('raiseOnClick can be used without dragging', () => {
  const s = headless(40, 10);
  const a = s.add(new Box({ x: 0, y: 0, w: 10, h: 5, raiseOnClick: true }));
  const b = s.add(new Box({ x: 5, y: 0, w: 10, h: 5, raiseOnClick: true }));
  s.click(2, 2); assertEqual(s.hitTest(7, 2), a);
  s.click(12, 2); assertEqual(s.hitTest(7, 2), b);
});

runner.test('dblclick event and click detail count', () => {
  const s = headless(30, 8);
  const b = s.add(new Button({ label: 'x' }));
  let t = 0; s.now = () => t;
  const log = [];
  b.on('click', (e) => log.push('click' + e.detail)); b.on('dblclick', () => log.push('dbl'));
  s.click(2, 1); t += 100; s.click(2, 1);
  assertEqual(log.join(), 'click1,click2,dbl');
});

// ------------------------------------------------------------------ state
runner.test('State: set, functional update, toggle, subscribe, equality short-circuit', () => {
  const st = createState(1);
  const seen = [];
  const off = st.subscribe((v, p) => seen.push(`${p}>${v}`));
  assertEqual(st.set(2), true); assertEqual(st.set(2), false);
  st.update((n) => n + 1); assertEqual(st.value, 3);
  off(); st.set(9);
  assertEqual(seen.join(), '1>2,2>3');
  const flag = createState(false); flag.toggle(); assertEqual(flag.get(), true);
  const imm = []; flag.subscribe((v) => imm.push(v), { immediate: true }); assertEqual(imm.join(), 'true');
  const [count, setCount] = useState(5); setCount((c) => c * 2); assertEqual(count.value, 10);
});

runner.test('computed state follows its dependencies and is read-only', () => {
  const a = createState(2), b = createState(3);
  const sum = computed(() => a.value + b.value, [a, b]);
  assertEqual(sum.value, 5);
  a.set(10); assertEqual(sum.value, 13);
  const doubled = a.map((n) => n * 2); a.set(1); assertEqual(doubled.value, 2);
  let threw = false; try { sum.set(1); } catch { threw = true; }
  assert(threw);
  assert(sum instanceof State);
});

runner.test('TextInput.bind is two-way: typing updates the state, state updates the input', () => {
  const s = headless(40, 8);
  const name = createState('bob');
  const inp = s.add(new TextInput({ w: 30 }));
  inp.bind(name);
  assertEqual(inp.value, 'bob');
  inp.focus(); s.type('by'); assertEqual(name.value, 'bobby');
  name.set('alice'); assertEqual(inp.value, 'alice');
  s.compose(); assert(textOf(s).includes('alice'));
});

runner.test('TextArea.bind and one-way props: derived label, enabled, visible', () => {
  const s = headless(60, 20);
  const doc = createState('x');
  const ta = s.add(new TextArea({ w: 30, h: 6 })); ta.bind(doc);
  ta.focus(); s.type('yz'); assertEqual(doc.value, 'xyz');
  const len = doc.map((v) => `chars: ${v.length}`);
  const btn = s.add(new Button({ y: 8, label: '' })); btn.bind(len, 'label');
  assertEqual(btn.label, 'chars: 3');
  doc.set('hello'); assertEqual(btn.label, 'chars: 5'); assertEqual(ta.value, 'hello');
  const busy = createState(true);
  btn.bind(busy, 'enabled', { to: (b) => !b });
  assertEqual(btn.enabled, false); busy.set(false); assertEqual(btn.enabled, true);
});

runner.test('Button: clicks counter, onClick/state increments, toggle buttons bound to state', () => {
  const s = headless(50, 10);
  const count = createState(0);
  const inc = s.add(new Button({ label: 'inc', onClick: () => count.update((n) => n + 1) }));
  s.click(2, 1); s.click(2, 1); s.click(2, 1);
  assertEqual(count.value, 3); assertEqual(inc.clicks, 3);
  const dark = createState(false);
  const tog = s.add(new Button({ y: 4, label: 'dark', toggle: true }));
  tog.bind(dark);
  const changes = []; tog.on('change', (e) => changes.push(e.pressed));
  s.click(2, 5); assertEqual(dark.value, true); assertEqual(tog.pressed, true);
  s.click(2, 5); assertEqual(dark.value, false);
  dark.set(true); assertEqual(tog.pressed, true);       // state -> button
  assertEqual(changes.join(), 'true,false');            // programmatic updates do not emit change
  s.keyDown('Tab'); s.keyDown('Tab'); s.keyDown('Enter');
  assertEqual(dark.value, false);                       // keyboard activation toggles too
  s.compose();
  tog.pressed = true; s.compose();
});

runner.test('watch() runs on changes and destroy() unsubscribes everything', () => {
  const s = headless(40, 8);
  const st = createState('a');
  const md = s.add(new MarkdownBox({ w: 30, h: 3 }));
  md.watch(st, (v) => { md.text = `**${v}**`; });
  assertEqual(md.text, '**a**');
  st.set('b'); assertEqual(md.text, '**b**');
  const inp = s.add(new TextInput({ y: 4, w: 20 })); inp.bind(st);
  inp.destroy();
  st.set('c'); assertEqual(inp.value, 'b');
  md.destroy(); st.set('d'); assertEqual(md.text, '**c**');
  assertEqual(inp.parent, null);
});

runner.test('Element.set assigns several props at once', () => {
  const b = new Button({ label: 'x' });
  b.set({ label: 'y', enabled: false });
  assertEqual(b.label, 'y'); assertEqual(b.enabled, false);
});
