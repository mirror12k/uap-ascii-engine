# UAP ASCII Engine

An extended-ASCII 2D interface engine built on [`uap-game-engine`](https://github.com/mirror12k/uap-game-engine).
Every character on screen is drawn by a WebGL2 fragment shader from a pixel-font atlas – no 2D-canvas text,
no DOM text. Comes with boxes, connected boxes, buttons, inputs, a canvas, and a caching markdown renderer.

![demo](docs/demo.png)

## Run it (docker only)

Nothing here ever runs on the host: `docker/run` builds the image on first use and runs any command in a
cap-dropped, non-root container (same scheme as the upstream engine's `docker/run`).

```bash
docker/run npm install            # installs uap-game-engine (pinned commit tarball)
docker/run npm test               # 139 node unit tests (fonts, colour, surface, markdown, UI, editing, windows, state)
docker/run npm run build          # dist/index.html (demo), dist/testbed.html, dist/uap-ascii-engine.js
docker/run npm run test:browser   # headless Chrome + software WebGL2: GPU pixels vs CPU model, real DOM input, screenshots
docker/run npm run server         # then open http://localhost:8080/dist/index.html
docker/run bash                   # a shell inside the sandbox
```

Screenshots from the browser test land in `dist/shots/`.

> `uap-game-engine` is a **pinned GitHub tarball** (see `package.json`): upstream only ships a prebuilt `dist/` to npm, and its
> `files` whitelist drops `src/` from git installs. `src/uap.js` is the single seam that imports it.

## Quick start

```js
import { createAsciiGame, Box, Button, MarkdownBox, TextInput, Rect } from './src/index.js';

const { game, screen } = createAsciiGame(document.getElementById('game'), { scale: 'auto' });

const [left, right] = screen.rect.inset(1).cols(['2*', '1*'], 1);      // layout in character cells
screen.add(new MarkdownBox({ ...left, title: 'log', text: '# Hello\n**bold** *presentation face* [go](act:go)', owner: me }));
screen.add(new Button({ x: right.x, y: right.y, label: 'Go', owner: me }));   // me.onClick(ev)
game.start();
```

`me` is any object: events aimed at an element are also delivered to `owner.on<Type>(ev)` (`onClick`, `onLink`,
`onChange`, `onSubmit`, ...) – `ev.element` tells you which widget. Listeners (`el.on('click', fn)`) and
constructor options (`onClick: fn`) work too.

## Screen metrics & layout

| API | |
|---|---|
| `screen.cols`, `screen.rows`, `screen.size`, `screen.rect` | size of the grid in characters (`Rect`) |
| `screen.scale` / option `scale` (`'auto'` or integer), `minCols` | integer pixel multiplier (auto = devicePixelRatio) |
| `screen.pixelToCell(clientX, clientY)` / `cellToPixel(cx, cy)` | DOM ⇄ cell conversion |
| `screen.on('resize', fn)` | re-flow your UI when the grid changes |
| `Rect` | `inset`, `centered(w,h)`, `anchor('bottom-right', w, h, margin)`, `cols([10,'*','2*'], gap, overlap)`, `rows(...)`, `intersect`, ... |

## Fonts

One atlas, four faces, 12×20 px cells, generated from pixel data in code (`src/ascii/font/`):

| face | used for |
|---|---|
| `code` | the programming face – clean 5×7 pixel caps/lowercase with real descenders, built for long reading |
| `code-bold` | same glyphs, a thicker cut (markdown `**bold**`) |
| `metal` | the dead-planet presentation face (markdown `*italic*`), **designed on its own** (`font/metal.js`): capitals only, 1px-pixel strokes made of verticals, horizontals and straight diagonals with 45° cut corners – `A` is a diagonal plus a vertical stem, `*` a tiny five-pixel x, `+` a five-pixel plus. The fragment shader finishes it as an embossed steel plate with a frost speckle |
| `metal-bold` | heavier plates (`***both***`) |

Glyph slots: CP437 (so `é ñ ß π ≤ ░▒▓█ ☺ ♥ ...` work), an extras page (rounded corners, eighth blocks, quadrants, shapes), and
**256 procedural line-art glyphs – every N/E/S/W × {none, light, double, heavy} combination** – so connected boxes
get every junction (`├ ┬ ┼ ╦ ╪ ╫ ┿ ...`) without a lookup table. Unknown characters fold to a base letter or a tofu box.

## Elements

All positions/sizes are in cells, relative to the parent's content rect; `z` orders siblings.

| class | notes |
|---|---|
| `Box` | outline `single\|double\|heavy\|rounded\|ascii\|none`, `title` (+`titleAlign`), `fg`, `bg` (`'transparent'`), `borderColor`, `padding`, `shadow: true \| {dx,dy,strength}` |
| `Group` | `layout: 'row'\|'column'\|'free'`; children share borders and merge junctions, nested groups merge across each other (grids). Children size by fixed `w`/`h`, `flex: n`, or `sizes: [...]` |
| `Canvas` | persistent grid of characters with per-cell style: `set, text, fill, line, hline, vline, box` (line glyphs merge into junctions); `canvas.surface.put` + `touch()` for fast animation |
| `Button` | a Box with a label, hover/pressed/focus/disabled states; Enter/Space when focused; `click` event |
| `TextInput` | single line: `placeholder`, `password`, `maxLength`, `filter`; `input` / `change` / `submit` / `select` events; everything in *Text editing* below |
| `TextArea` | multi-line: auto-indent, Tab, wheel, scrollbar, `lineNumbers`, `readOnly`; same editing + colouring as `TextInput` |
| `MarkdownBox` / `MarkdownText` | markdown in a box (bordered) / borderless; `autoHeight`, scrolling, `link` event, `append()` |
| `Element` | base class – subclass it for your own widgets (`paint(surface)`, `handle(type, ev)`) |

### Windows (draggable, layered)

`new Box({ title, draggable: true, shadow: true, z: 100 })` makes a window: drag it by the title bar (`draggable: { handle: 'all' }` for the whole box).
By default it **cannot leave the screen** (`keepInside: true`, re-applied when the browser is resized, so a title bar can never be lost; `clampToParent(true)` clamps programmatically).
The window you pressed last – or whose child got keyboard focus – comes to the front (`raiseOnClick`, also usable without dragging; `el.bringToFront()`).
Clicks carry `ev.detail` (1/2/3) and a `dblclick` event is emitted.

### State (React-like)

```js
const name = createState('');            // also: useState(0) -> [state, setter], computed(fn, deps), state.map(fn)
input.bind(name);                        // TextInput/TextArea: two-way on `value`
area.bind(doc);
button.bind(label);                      // Button: one-way on `label`
toggle.bind(dark);                       // Button({ toggle: true }): two-way on `pressed` ('change' event)
count.update((n) => n + 1);              // e.g. inside button.on('click', ...); button.clicks counts clicks too
label.watch(name, (v) => label.text = `hi ${v}`);   // run on change; destroy() unsubscribes
el.bind(state, 'enabled', { to: (busy) => !busy });   // any property, optional converters
```

### Text editing & colouring (TextInput and TextArea)

* **Selection**: Shift+arrows, mouse drag, Shift+click, double-click = word, triple-click = line, `Ctrl/Cmd+A`.
* **Clipboard**: `Ctrl/Cmd+C/X/V` (system clipboard when the browser allows it, always an in-app one).
* **Words**: `Option/Alt` (or Ctrl) + Left/Right jumps words, + Backspace/Delete deletes words, `Ctrl+D` selects the word, again = next occurrence.
* **Cmd+arrows**: Up/Down = start/end of the document, Left/Right = start/end of the line (Shift extends; `Cmd+Backspace` deletes to line start).
* API: `selectedText`, `selection`, `select(r0,c0,r1,c1)`, `setCursor`, `selectAll`, `insertText`, `copy/cut/paste`; events `input`, `change`, `select`.
* **Colour control** – the same style vocabulary as markdown `{…}` spans (`fg bg bold italic underline strike shadow fx font`):

```js
area.highlight = (line, row, ctx) => [{ start: 0, end: 3, fg: 'accent', bold: true }, { start: 8, end: 12, fg: 'ok' }];   // syntax highlighting
const id = area.addMark({ row: 3, start: 4, end: 9, underline: true, fg: 'danger', fx: 'wave' });                     // lint warnings
area.markRange(2, 0, 4, 10, { bg: '#4a3000' }); area.removeMark(id); area.clearMarks(); area.refresh();
```

The selection is painted over the colours. `highlight` runs for visible rows only, on every repaint.

Focus: click or `Tab`/`Shift+Tab`. The screen also exposes `pointerMove/pointerDown/click/wheel/keyDown/type/paste`, used by the DOM
listeners – and by `headless: true` screens in the tests.

## Markdown

Parsed by a small dependency-free parser (`src/ascii/markdown/`): `# headings`, paragraphs, `-`/`1.` lists (nested, `[x]` tasks),
`> quotes`, fenced code, `---`, `**bold**`, `*italic*`/`_italic_`, `***both***`, `~~strike~~`, `` `code` ``, `[text](href)`, `<autolinks>`, bare URLs,
escapes, hard breaks. Everything wraps to the box's inner width cell-accurately.

Style attributes on any span – `[text]{...}` (also after a link: `[a](b){fg=red}`):

```
[hot]{fg=red bg=#223344 shadow=#000000:2:2 fx=wave:200 font=metal bold underline .warn}
```

| attr | |
|---|---|
| `fg=` / `bg=` | recolour text / background (theme names, CSS-like names, `#rgb`, `#rrggbb[aa]`, `rgb()`) |
| `shadow` / `shadow=#color[:dx:dy]` | glyph drop shadow (shader samples neighbouring cells, so it spills across cells) |
| `fx=name[:p1:p2:p3]` | custom shader effect, params are bytes visible to the shader as `fx.params` |
| `font=`, `bold`, `italic`, `underline`, `strike`, `invert` | override the automatic font mapping |
| `.name` | a named style from `theme.styles` |

**Links** are underlined, highlight on hover, and emit `link` (`{href, text}`) → `onLink` option / `on('link')` / `owner.onLink(ev)`.

**Caching** – text is split into blank-line separated chunks; each chunk's parse + layout is cached (LRU) by `source + width + theme/effect version`.
`box.text = newText` is a no-op for equal strings, and for a changed document only the edited chunks are re-laid-out
(`box.stats` / `box.layout.stats` show this). Scrolling never re-lays-out. `measureMarkdown(text, width, theme)` gives the height for sizing.

## Shader bindings

```js
// per-cell effect: `warp` returns a glyph sample offset in atlas pixels, `color` edits fx.fg / fx.bg / fx.ink
screen.shaders.registerEffect('heat', {
  uniforms: { uHeat: 'float' },
  warp:  'return vec2(0.0, -floor(hash21(vec2(float(fx.cell.x), floor(fx.time * 6.0))) * uHeat));',
  color: 'fx.fg.rgb = mix(fx.fg.rgb, vec3(1.0, 0.3, 0.0), 0.5);',
});
screen.shaders.setUniform('uHeat', 2);
screen.shaders.setPost('crt');                       // 'none' | 'scanlines' | 'crt' | 'frost' | your own GLSL body
screen.shaders.setPost('return vec4(1.0 - color.rgb, color.a);');
```

Compilation happens immediately: bad GLSL throws with the driver's message and the previous program stays active.
Use effects from markdown (`fx=heat`), from `Canvas`/`makeStyle({ fx: 'heat' })`, or on a `Style`.
In shaders you get `Fx fx` (`cell, local, uv, pos, screen, time, param, params, ink, fg, bg, glyph, font`) plus `hash21()` and `hsv2rgb()`.
Built-ins: `wave shake glitch rainbow pulse flicker neon frost scan`.

## Layout of the repo

```
docker/            Dockerfile + run (sandbox)          src/ascii/font/      glyph data, CP437, atlas generator
src/index.js       public API                          src/ascii/render/    renderer, GLSL template, effects
src/uap.js         the one import of the UAP engine    src/ascii/markdown/  parser, layout, caches
src/ascii/core/    Surface (cell grid), colour, theme  src/ascii/ui/        elements
demo/              showcase app                        tests/               node tests + browser testbed
```

See [`PLAN.md`](PLAN.md) for the design notes. Not implemented: markdown tables/images,
IME composition, undo/redo, soft-wrap in `TextArea`, proportional fonts.
