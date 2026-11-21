// Showcase for the UAP ASCII engine. Everything here is plain engine API – no DOM tricks.
import {
  createAsciiGame, Box, Group, Button, Canvas, TextInput, TextArea, MarkdownBox, MarkdownText, Style,
  parseColor, lerpColor, createState,
} from '../src/index.js';

const DOC = `# Welcome, operator
*The surface is dead metal. The signal is not.*

This text is **markdown** drawn by a *shader*. Normal text uses the **programming face** – a clean pixel font made for reading code for hours. **Bold** is a thicker cut of the same face, ~~strike-through~~ draws a line, and *italics switch to the presentation face*: the cold, cut-corner metal font.

## Links call back
[Open a floating window](action:dialog) · [Open a text editor](action:editor) · [Toggle CRT](action:crt) · [Clear console](action:clear) · [Docs](https://example.com)

Every link is underlined and clickable, and lands in \`onLink()\` on the object that owns this box.

## Colour & effects
[red text]{fg=red} on [blue]{bg=#1d4ed8 fg=white}, [shadowed]{shadow=#000000 fg=ice}, [wavy]{fx=wave}, [rainbow]{fx=rainbow}, [ember]{fx=ember fg=orange}, [glitch]{fx=glitch fg=cyan}, and a named style: [warning]{.warn}.

> Spans nest: [**bold and *italic* and red**]{fg=#ff6b6b shadow}.

## Lists
- Boxes, canvases, buttons
  - connected groups
  - text inputs and areas
- [x] markdown with caching
- [ ] world domination

1. single, double, heavy, rounded
2. drop shadows and z-order

\`\`\`lua
-- fenced code keeps its own face
function hello() return "cold" end
\`\`\`

---
Windows are draggable by their title, can never be dragged off-screen, and the one you used last comes to the front. Resize the browser: everything re-flows. Press **Tab** to cycle focus.

In the editors: *Shift/mouse* select, *double/triple click*, *Ctrl+A/C/X/V/D*, *Option+arrows* jump words, *Cmd+arrows* jump to the ends.`;

const EDITOR = `-- script.lua  (a real, scrollable text area)
local function scan(sector)
  for i = 1, 8 do
    if sector[i] == nil then
      return i
    end
  end
  return -1
end

print("scanning ...", scan({}))  -- TODO: handle sector 0`;

const KEYWORDS = new Set('and break do else elseif end false for function if in local nil not or repeat return then true until while'.split(' '));

// Syntax highlighting is just a function: line -> spans (same style vocabulary as the markdown {…} attributes)
function luaHighlight(line) {
  const spans = [];
  const re = /(--.*$)|("(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_]\w*)/g;
  let m;
  while ((m = re.exec(line))) {
    const start = m.index, end = start + m[0].length;
    if (m[1]) spans.push({ start, end, fg: 'dim' });
    else if (m[2]) spans.push({ start, end, fg: 'ok' });
    else if (m[3]) spans.push({ start, end, fg: 'warn' });
    else if (KEYWORDS.has(m[4])) spans.push({ start, end, fg: 'accent', bold: true });
  }
  const todo = /TODO|FIXME/.exec(line);
  if (todo) spans.push({ start: todo.index, end: todo.index + todo[0].length, bg: '#4a3000', fg: 'warn', underline: true, fx: 'wave' });
  return spans;
}

// A tiny linter drives `marks`: trailing whitespace and very long lines get a red wavy underline.
function lint(area) {
  area.clearMarks();
  area.lines.forEach((line, row) => {
    const trail = /\s+$/.exec(line);
    if (trail) area.addMark({ row, start: trail.index, end: line.length, bg: '#5a1010' });
    if (line.length > 48) area.addMark({ row, start: 48, end: line.length, underline: true, fg: 'danger', fx: 'wave' });
  });
}

const FX = ['wave', 'rainbow', 'glitch', 'shake', 'frost'];

const hash = (x, y) => { let h = (x * 374761393 + y * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
const noise = (x, y) => {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};

class Demo {
  constructor(game, screen) {
    this.game = game; this.screen = screen;
    this.t = 0; this.fxIndex = 0;
    this.crt = createState(false);          // bound to the CRT toggle button
    this.clicks = createState(0);
    this.scratch = createState('-- scratchpad: a second text area in its own window\nlocal greeting = "hello, cold earth"\nprint(greeting)   \n');
    this.build();
    screen.on('resize', () => this.layout());
    this.layout();
    this.log('**boot** ok – ' + screen.cols + '×' + screen.rows + ' cells');
  }

  build() {
    const s = this.screen;
    s.shaders.registerEffect('ember', {
      warp: 'return vec2(0.0, -floor(hash21(vec2(float(fx.cell.x), floor(fx.time * 6.0))) * 2.0));',
      color: 'fx.fg.rgb = mix(fx.fg.rgb, vec3(1.0, 0.35, 0.05), 0.5 + 0.5 * sin(fx.time * 5.0 + float(fx.cell.x)));',
    });

    this.header = new MarkdownBox({ border: 'double', borderColor: 'steel', bg: 'panel', text: '' });
    this.docs = new MarkdownBox({ title: 'README.md', text: DOC, owner: this, name: 'docs', focusable: true });
    this.consoleBox = new MarkdownBox({ title: 'console', text: '', name: 'console', lineBreaks: 'preserve' });
    this.planetBox = new Box({ title: 'orbit', border: 'rounded' });
    this.planet = new Canvas({ w: 10, h: 10 });
    this.planetBox.add(this.planet);

    this.buttons = new Group({ layout: 'row' });
    for (const [label, name] of [['Wave', 'fx0'], ['Rainbow', 'fx1'], ['Glitch', 'fx2'], ['Shake', 'fx3'], ['Frost', 'fx4'], ['CRT', 'crt']]) {
      const b = new Button({ label, name, owner: this, flex: 1, toggle: name === 'crt' });
      if (name === 'crt') b.bind(this.crt);
      this.buttons.add(b);
    }

    this.editor = new TextArea({ title: 'script.lua', value: EDITOR, lineNumbers: true, name: 'editor', owner: this, highlight: luaHighlight });
    this.editor.on('input', () => lint(this.editor));
    lint(this.editor);
    this.input = new TextInput({
      title: 'command', placeholder: 'type and press Enter…  (try: /help 42)', name: 'cmd', owner: this,
      highlight: (v) => [...v.matchAll(/\/\w+|\b\d+\b/g)].map((m) => (m[0][0] === '/' ? { start: m.index, end: m.index + m[0].length, fg: 'accent', bold: true } : { start: m.index, end: m.index + m[0].length, fg: 'warn' })),
    });
    this.footer = new MarkdownText({ text: '' });

    this.dialog = new Box({ title: 'Signal', border: 'double', shadow: true, z: 100, w: 40, h: 9, padding: [1, 0], borderColor: 'warn', bg: 'panel2', visible: false, draggable: true });
    this.dialogText = new MarkdownText({ x: 0, y: 0, w: 36, h: 4, text: '**Floating window.** Drop shadow, z-order above everything, and *draggable by its title bar*.' });
    this.dialogOk = new Button({ x: 14, y: 4, w: 8, label: 'OK', name: 'dialog-ok', owner: this });
    this.dialog.add(this.dialogText, this.dialogOk);

    // second window: a text area bound to state, with highlighting + lint marks and a live status line
    this.editorWin = new Box({ title: 'scratchpad.lua', border: 'double', shadow: true, z: 100, w: 52, h: 16, borderColor: 'accent', bg: 'panel2', visible: false, draggable: true });
    this.scratchArea = new TextArea({ x: 0, y: 0, w: 50, h: 10, lineNumbers: true, name: 'scratch', highlight: luaHighlight, owner: this });
    this.scratchArea.bind(this.scratch);
    this.scratchArea.on('input', () => lint(this.scratchArea));
    lint(this.scratchArea);
    this.scratchStatus = new MarkdownText({ x: 1, y: 10, w: 48, h: 1, text: '' });
    this.scratchStatus.watch(this.scratch, (v) => { this.scratchStatus.text = `[${v.length}]{.key} chars  [${v.split('\n').length}]{.key} lines  — bound to state`; });
    this.scratchClose = new Button({ x: 0, y: 11, w: 9, label: 'Close', name: 'editor-close', owner: this });
    this.editorWin.add(this.scratchArea, this.scratchStatus, this.scratchClose);

    s.add(this.header, this.docs, this.consoleBox, this.planetBox, this.buttons, this.editor, this.input, this.footer, this.dialog, this.editorWin);
    this.crt.subscribe((on) => { s.shaders.setPost(on ? 'crt' : 'none'); this.log(`post: **${on ? 'crt' : 'none'}**`); });
    this.clicks.subscribe(() => this.layout());
    this.setFx(0);
  }

  layout() {
    const s = this.screen;
    const [head, body, foot] = s.rect.rows([6, '*', 1]);
    this.header.setRect(head);
    this.footer.setRect(foot);
    const [left, right] = body.cols(['*', '*']);
    const [docs, cons] = left.rows(['3*', '1*']);
    this.docs.setRect(docs); this.consoleBox.setRect(cons);
    const [planet, buttons, editor, input] = right.rows(['*', 3, '*', 3]);
    this.planetBox.setRect(planet); this.buttons.setRect(buttons);
    this.editor.setRect(editor); this.input.setRect(input);
    const c = this.planetBox.contentRect();
    this.planet.setBounds(0, 0, c.w, c.h);
    const d = s.rect.centered(40, 9);
    if (!this.placed) { this.placed = true; this.dialog.moveTo(d.x, d.y); const e = s.rect.centered(52, 16); this.editorWin.moveTo(e.x + 10, e.y + 3); }
    this.dialog.clampToParent(true); this.editorWin.clampToParent(true);
    this.footer.text = `[Tab]{.key} focus  [drag]{.key} the window by its title   ·   ${s.cols}×${s.rows} cells @${s.scale}x   ·   fx: [${FX[this.fxIndex]}]{fg=accent}   ·   clicks: [${this.clicks.value}]{fg=accent}`;
  }

  setFx(i) {
    this.fxIndex = i;
    const fx = FX[i];
    this.header.text = `# [COLD EARTH]{fx=${fx}}  ·  ASCII ENGINE\n*the last terminal on a dead metal world* — effect: [${fx}]{fg=accent}`;
    if (this.footer.text) this.layout();
  }

  log(md) {
    this.consoleBox.append((this.consoleBox.text ? '\n' : '') + md);
    this.consoleBox.scrollToBottom();
  }

  // ---- owner callbacks (events bubble to the element's owner)
  onLink(ev) {
    this.log(`link → \`${ev.href}\` (“${ev.text}”)`);
    if (ev.href === 'action:dialog') this.open(this.dialog);
    else if (ev.href === 'action:editor') this.open(this.editorWin);
    else if (ev.href === 'action:crt') this.crt.toggle();
    else if (ev.href === 'action:clear') this.consoleBox.text = '';
  }
  onClick(ev) {
    const name = ev.element.name;
    if (ev.element instanceof Button) this.clicks.update((n) => n + 1);
    if (name.startsWith('fx')) this.setFx(+name.slice(2));
    else if (name === 'dialog-ok') this.dialog.visible = false;
    else if (name === 'editor-close') this.editorWin.visible = false;
    if (ev.element instanceof Button) this.log(`click → **${ev.element.label}**`);
  }
  onSubmit(ev) {
    this.log(`> ${ev.value.replace(/[*_`[\]]/g, '\\$&')}`);
    this.input.value = '';
  }
  open(win) {
    win.visible = true;
    win.bringToFront();
    win.clampToParent(true);
    const area = win === this.editorWin ? this.scratchArea : null;
    if (area) area.focus();
  }

  // ---- animation: a shaded, rotating metal planet drawn character by character
  update(dt) {
    this.t += dt;
    this.drawPlanet();
  }

  // Each cell is a '▀' whose fg/bg are two vertically stacked sphere samples: twice the vertical resolution.
  drawPlanet() {
    const c = this.planet, w = c.w, h = c.h;
    if (w < 4 || h < 3) return;
    if (!this.pal) {
      this.pal = {
        space: parseColor('#06090d'), dark: parseColor('#0b1118'), mid: parseColor('#5f7384'), light: parseColor('#d9edf8'),
        rust: parseColor('#6a4a3c'),
      };
    }
    const P = this.pal;
    const cx = (w - 1) / 2, cy = (h - 1) / 2;
    const R = Math.min(w * 12, h * 20) * 0.44;
    const spin = this.t * 0.22;
    const L = [-0.55, -0.4, 0.73];
    const ln = Math.hypot(...L);
    const surf = c.surface;
    const sample = (x, y) => {
      const X = (x - cx) * 12, Y = (y - cy) * 20;
      const d2 = (X * X + Y * Y) / (R * R);
      if (d2 > 1) {
        const hs = hash(Math.floor(x * 3), Math.floor(y * 3));
        if (hs > 0.992) { const tw = 0.4 + 0.6 * Math.abs(Math.sin(this.t * 2.5 + hs * 400)); return lerpColor(P.space, P.light, tw * 0.8); }
        return P.space;
      }
      const nx = X / R, ny = Y / R, nz = Math.sqrt(1 - d2);
      const lon = Math.atan2(nx, nz) + spin, lat = Math.asin(ny);
      const tex = 0.5 * noise(lon * 4, lat * 4) + 0.3 * noise(lon * 11, lat * 11) + 0.2 * noise(lon * 31, lat * 31);
      const ridge = Math.abs(noise(lon * 7 + 9, lat * 7) - 0.5) < 0.035 ? 0.4 : 1;
      const lum = Math.max(0, (nx * L[0] + ny * L[1] + nz * L[2]) / ln);
      const k = Math.min(1, lum * (0.55 + 0.6 * tex) * ridge);
      const base = k < 0.5 ? lerpColor(P.dark, P.mid, k * 2) : lerpColor(P.mid, P.light, (k - 0.5) * 2);
      return lerpColor(base, P.rust, Math.max(0, tex - 0.62) * 0.8 * k);
    };
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        surf.put(x, y, '▀', new Style({ fg: sample(x, y - 0.25), bg: sample(x, y + 0.25) }));
      }
    }
    c.touch();
  }
}

const canvas = document.getElementById('game');
const { game, screen } = createAsciiGame(canvas, { scale: 'auto', minCols: 60 });
const demo = new Demo(game, screen);
game.add({ update: (dt) => demo.update(dt) });
game.start();
window.__ascii = { game, screen, demo };
