// Headless-Chrome WebGL tests. Run with: docker/run npm run build && docker/run npm run test:browser
// Compares real GPU output (readPixels) with CPU-rasterised glyphs, drives real DOM input, takes screenshots.
import { createRequire } from 'module';
import { mkdirSync } from 'fs';
import { resolve } from 'path';
const require = createRequire(import.meta.url);
const puppeteer = require('puppeteer'); // installed globally in the docker image

let failed = 0, passed = 0;
const check = (cond, msg) => { if (cond) { passed++; console.log('✓ ' + msg); } else { failed++; console.log('✗ ' + msg); } };
const section = (s) => console.log('\n--- ' + s);

mkdirSync('dist/shots', { recursive: true });
const browser = await puppeteer.launch({
  headless: true,
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'],
});

async function openPage(file, w = 1280, h = 800) {
  const page = await browser.newPage();
  page.errors = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') page.errors.push(m.text()); });
  page.on('pageerror', (e) => page.errors.push('pageerror: ' + e.message));
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
  await page.goto('file://' + resolve(file));
  await page.waitForFunction('window.__ready || window.__ascii', { timeout: 20000 });
  return page;
}

try {
  // =================================================================== testbed
  const page = await openPage('dist/testbed.html');
  section('WebGL2 + metrics');
  const info = await page.evaluate(() => ({
    gl2: typeof WebGL2RenderingContext !== 'undefined' && T.screen.renderer.gl instanceof WebGL2RenderingContext,
    cols: T.screen.cols, rows: T.screen.rows, scale: T.screen.scale, origin: T.screen.origin, size: T.screen.size,
    cell: T.screen.cellPixelSize,
  }));
  check(info.gl2, 'renderer uses a WebGL2 context');
  check(info.cols === 106 && info.rows === 40 && info.scale === 1, `1280x800 @1x -> ${info.cols}x${info.rows} cells`);
  check(info.origin.x === 4 && info.origin.y === 0, `grid is centred (origin ${info.origin.x},${info.origin.y})`);
  const m2 = await page.evaluate(() => { T.screen.scaleOption = 2; T.screen.resize(); const r = { c: T.screen.cols, r: T.screen.rows, s: T.screen.scale }; T.screen.scaleOption = 1; T.screen.resize(); return r; });
  check(m2.c === 53 && m2.r === 20 && m2.s === 2, `scale 2 -> ${m2.c}x${m2.r} cells`);
  const rt = await page.evaluate(() => { const p = T.screen.cellToPixel(10, 5); const c = T.screen.pixelToCell(p.x + 3, p.y + 3); return c; });
  check(rt.x === 10 && rt.y === 5 && rt.inside, 'cellToPixel / pixelToCell round-trip');

  section('solid colours & flags');
  const sol = await page.evaluate(() => {
    const { Style, parseColor } = T.lib;
    const c = T.fullCanvas();
    c.set(3, 2, ' ', { bg: '#00ff00' });
    c.set(5, 2, '█', { fg: '#ff0000', bg: '#0000ff' });
    c.set(7, 2, ' ', { bg: '#102030', underline: true, fg: '#ffffff' });
    c.set(9, 2, ' ', { bg: '#102030', strike: true, fg: '#ffffff' });
    c.set(11, 2, 'A', { fg: '#ffffff', bg: '#000000', invert: true });
    const px = (cx) => T.readCells(cx, 2).px;
    return { green: px(3)[6 * 12 + 5], red: px(5)[6 * 12 + 5], und: px(7), strike: px(9), inv: px(11), err: T.readCells(3, 2).glError };
  });
  check(sol.green.join() === '0,255,0,255', 'bg colour renders exactly');
  check(sol.red.join() === '255,0,0,255', 'full block glyph renders solid fg');
  const rowLit = (px, y) => px.slice(y * 12, y * 12 + 12).every((p) => p[0] === 255);
  check(rowLit(sol.und, 18) && rowLit(sol.und, 19) && !rowLit(sol.und, 17), 'underline draws the bottom two pixel rows');
  check(rowLit(sol.strike, 9) && rowLit(sol.strike, 10) && !rowLit(sol.strike, 8), 'strike-through draws through the middle');
  const white = sol.inv.filter((p) => p[0] > 200).length;
  check(white > 100 && white < 220, `inverted glyph: background becomes the fg colour (${white} lit px)`);
  check(sol.err === 0, 'no GL errors');

  section('glyph rendering is pixel-exact against the CPU atlas');
  const glyphs = await page.evaluate(() => {
    const out = [];
    const cases = [];
    for (const ch of ['A', 'g', 'W', '@', 'é', 'Ä', '┼', '╔', '╞', '█', '░', '╭', '●', '?', '}']) for (const font of [0, 1, 2, 3]) cases.push([ch, font]);
    const c = T.fullCanvas();
    cases.forEach(([ch, font], i) => c.set(i % 50, Math.floor(i / 50) * 2, ch, { fg: '#ffffff', bg: '#000000', font }));
    cases.forEach(([ch, font], i) => {
      const cx = i % 50, cy = Math.floor(i / 50) * 2;
      const { px } = T.readCells(cx, cy);
      const want = T.rasterizeGlyph(T.lib.glyphIndex(ch), font);
      let bad = 0;
      for (let k = 0; k < 240; k++) { const lit = px[k][0] > 40; if (lit !== (want[k] === 1)) bad++; }
      out.push({ ch, font, bad });
    });
    return out;
  });
  const badGlyphs = glyphs.filter((g) => g.bad);
  check(badGlyphs.length === 0, `${glyphs.length} glyph/font combinations match pixel-for-pixel` + (badGlyphs.length ? ' BAD: ' + JSON.stringify(badGlyphs.slice(0, 5)) : ''));

  section('metal face shading (bevel) differs from flat code face');
  const metal = await page.evaluate(() => {
    const c = T.fullCanvas();
    c.set(1, 1, 'H', { fg: '#c0c8d0', bg: '#000000', font: 2 });
    c.set(3, 1, 'H', { fg: '#c0c8d0', bg: '#000000', font: 0 });
    const colors = (cx) => new Set(T.readCells(cx, 1).px.map((p) => p.join())).size;
    return { metal: colors(1), code: colors(3) };
  });
  check(metal.code === 2 && metal.metal > 6, `code face is flat (${metal.code} colours), metal face is shaded (${metal.metal} colours)`);

  section('drop shadow');
  const sh = await page.evaluate(() => {
    const c = T.fullCanvas();
    c.set(4, 4, 'I', { fg: '#ffffff', bg: '#000000', shadow: '#ff0000' });
    const { px, w } = T.readCells(3, 3, 3, 3);
    const ink = T.rasterizeGlyph(T.lib.glyphIndex('I'), 0);
    let bad = 0, shadowPx = 0;
    for (let y = 0; y < 60; y++) for (let x = 0; x < 36; x++) {
      const lx = x - 12, ly = y - 20; // relative to cell (4,4)
      const at = (ax, ay) => (ax >= 0 && ay >= 0 && ax < 12 && ay < 20 ? ink[ay * 12 + ax] : 0);
      const want = at(lx, ly) ? 'w' : at(lx - 2, ly - 2) ? 'r' : 'k';
      const p = px[y * w + x];
      const got = p[0] > 200 && p[1] > 200 ? 'w' : p[0] > 200 ? 'r' : 'k';
      if (want === 'r') shadowPx++;
      if (want !== got) bad++;
    }
    return { bad, shadowPx };
  });
  check(sh.shadowPx > 10 && sh.bad === 0, `glyph shadow (offset 2,2, spills into neighbouring cells) matches the model (${sh.shadowPx} shadow px, ${sh.bad} wrong)`);

  section('shader bindings: custom effects, uniforms, post-process');
  const fx = await page.evaluate(() => {
    const out = {};
    const { registerEffect } = T.screen.shaders;
    const c = T.fullCanvas();
    T.screen.shaders.registerEffect('t_red', { color: 'fx.fg.rgb = vec3(1.0, 0.0, 0.0);' });
    c.set(2, 2, 'I', { fg: '#ffffff', bg: '#000000', fx: 't_red' });
    out.red = T.readCells(2, 2).px.filter((p) => p[0] > 200 && p[1] < 30).length;
    out.redWhite = T.readCells(2, 2).px.filter((p) => p[1] > 200).length;

    T.screen.shaders.registerEffect('t_shift', { warp: 'return vec2(-2.0, 0.0);' });
    c.set(4, 2, 'I', { fg: '#ffffff', bg: '#000000', fx: 't_shift' });
    const { px } = T.readCells(4, 2);
    const ink = T.rasterizeGlyph(T.lib.glyphIndex('I'), 0);
    let bad = 0;
    for (let y = 0; y < 20; y++) for (let x = 0; x < 12; x++) {
      const want = x - 2 >= 0 ? ink[y * 12 + x - 2] : 0;
      if ((px[y * 12 + x][0] > 200) !== (want === 1)) bad++;
    }
    out.shiftBad = bad;

    T.screen.shaders.registerEffect('t_uni', { uniforms: { uTest: 'float' }, color: 'fx.fg.rgb = vec3(uTest);' });
    T.screen.shaders.setUniform('uTest', 0.5);
    c.set(6, 2, 'I', { fg: '#ffffff', bg: '#000000', fx: 't_uni' });
    const mid = T.readCells(6, 2).px.find((p) => p[0] > 30);
    out.uniform = mid ? mid[0] : -1;
    T.screen.shaders.setUniform('uTest', 1.0);
    const hi = T.readCells(6, 2).px.find((p) => p[0] > 30);
    out.uniform2 = hi ? hi[0] : -1;

    try { T.screen.shaders.registerEffect('t_bad', { color: 'this is not glsl at all;' }); out.badThrew = false; }
    catch (e) { out.badThrew = true; out.badMsg = String(e.message).slice(0, 80); }
    out.afterBad = T.readCells(2, 2).px.filter((p) => p[0] > 200 && p[1] < 30).length;
    out.badRegistered = T.lib.effectId('t_bad');

    T.screen.shaders.setPost('return vec4(vec3(1.0) - color.rgb, color.a);');
    out.inverted = T.readCells(10, 10).px[0].join();
    try { T.screen.shaders.setPost('garbage'); out.badPostThrew = false; } catch (e) { out.badPostThrew = true; }
    out.postStill = T.readCells(10, 10).px[0].join();
    T.screen.shaders.setPost('none');
    out.normal = T.readCells(10, 10).px[0].join();
    for (const name of ['scanlines', 'crt', 'frost']) { T.screen.shaders.setPost(name); out[name] = T.readCells(30, 10).glError; }
    T.screen.shaders.setPost('none');
    // every built-in effect compiles and draws without GL errors
    out.builtins = {};
    for (const name of ['wave', 'shake', 'glitch', 'rainbow', 'pulse', 'flicker', 'neon', 'frost', 'scan']) {
      c.set(8, 5, 'A', { fg: '#ffffff', bg: '#000000', fx: name });
      out.builtins[name] = T.readCells(8, 5).glError;
    }
    return out;
  });
  check(fx.red > 20 && fx.redWhite === 0, `color effect recolours the glyph (${fx.red} red px)`);
  check(fx.shiftBad === 0, 'warp effect shifts the glyph sample exactly 2px');
  check(Math.abs(fx.uniform - 128) <= 1 && fx.uniform2 === 255, `custom uniform drives an effect (${fx.uniform} -> ${fx.uniform2})`);
  check(fx.badThrew && fx.badRegistered === 0, `invalid GLSL is rejected with a message ("${fx.badMsg}") and not registered`);
  check(fx.afterBad > 20, 'rendering still works after a rejected shader');
  const inv = fx.normal.split(',').map((v, i) => (i < 3 ? 255 - +v : +v)).join(',');
  check(fx.inverted === inv, `custom post-process shader inverts the screen (${fx.normal} -> ${fx.inverted})`);
  check(fx.badPostThrew && fx.postStill === fx.inverted, 'invalid post shader throws and the previous one stays');
  check(['scanlines', 'crt', 'frost'].every((n) => fx[n] === 0), 'post presets (scanlines, crt, frost) draw cleanly');
  check(Object.values(fx.builtins).every((e) => e === 0), 'all built-in effects compile and draw: ' + Object.keys(fx.builtins).join(','));

  section('markdown through the GPU');
  const md = await page.evaluate(() => {
    T.clearScene();
    const { MarkdownText } = T;
    T.screen.add(new MarkdownText({ x: 0, y: 0, w: 30, h: 2, text: '*a* b [x]{fg=#ff0000 bg=#0000ff}' }));
    const a = T.readCells(0, 0).px; const x = T.readCells(4, 0).px;
    const want = T.rasterizeGlyph(T.lib.glyphIndex('A'), 2);
    let bad = 0;
    const bg = a[0].join();
    for (let k = 0; k < 240; k++) if ((a[k].join() !== bg) !== (want[k] === 1)) bad++;
    return { bad, xHasRed: x.some((p) => p.join() === '255,0,0,255'), xBg: x[0].join() };
  });
  check(md.bad === 0, 'italic markdown renders in the metal (presentation) font, capitalised');
  check(md.xHasRed && md.xBg === '0,0,255,255', 'markdown span fg/bg reach the screen');

  section('real DOM input (mouse, keyboard, wheel)');
  await page.evaluate(() => {
    T.clearScene();
    const { Button, TextInput, TextArea, MarkdownBox } = T;
    const owner = { onClick(ev) { T.counters.clicks++; }, onLink(ev) { T.counters.links.push(ev.href); }, onSubmit(ev) { T.counters.submits.push(ev.value); } };
    T.screen.add(new Button({ x: 2, y: 2, label: 'Press', owner, name: 'b' }));
    T.screen.add(new TextInput({ x: 2, y: 6, w: 20, owner, name: 'i' }));
    T.screen.add(new TextArea({ x: 2, y: 10, w: 30, h: 6, value: Array.from({ length: 40 }, (_, i) => 'line ' + i).join('\n'), name: 'a' }));
    T.screen.add(new MarkdownBox({ x: 40, y: 2, w: 30, h: 5, text: 'go [here](act:one) or [there](act:two)', owner, name: 'm' }));
    T.screen.render();
  });
  const pos = (cx, cy) => page.evaluate((x, y) => { const p = T.screen.cellToPixel(x, y); return { x: p.x + 6, y: p.y + 10 }; }, cx, cy);
  let p = await pos(5, 3);
  await page.mouse.move(p.x, p.y);
  check(await page.evaluate(() => document.getElementById('game').style.cursor) === 'pointer', 'hovering a button sets the pointer cursor');
  await page.mouse.click(p.x, p.y);
  check(await page.evaluate(() => T.counters.clicks) === 1, 'real mouse click reaches Button -> owner.onClick');
  p = await pos(6, 7);
  await page.mouse.click(p.x, p.y);
  await page.keyboard.type('hello world');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Enter');
  const sub = await page.evaluate(() => T.counters.submits.slice());
  check(sub[0] === 'hello worl', `typing + Backspace + Enter into TextInput (submitted "${sub[0]}")`);
  p = await pos(8, 12);
  await page.mouse.move(p.x, p.y);
  await page.mouse.wheel({ deltaY: 120 });
  const sc = await page.evaluate(() => [...T.screen.root.descendants()].find((e) => e.name === 'a').scrollY);
  check(sc > 0, `mouse wheel scrolls the TextArea (scrollY=${sc})`);
  p = await pos(51, 3); // "go [here]": x=2+... inner starts at 41; 'go ' => link at 44..48
  p = await pos(45, 3);
  await page.mouse.click(p.x, p.y);
  check((await page.evaluate(() => T.counters.links)).join() === 'act:one', 'clicking a markdown link calls owner.onLink with the href');
  check(await page.evaluate(() => T.screen.renderer.gl.getError()) === 0, 'no GL errors after interaction');

  section('specimen screenshot');
  await page.evaluate(() => T.specimen());
  await new Promise((r) => setTimeout(r, 300));
  await page.screenshot({ path: 'dist/shots/specimen.png' });
  await page.evaluate(() => { T.screen.scaleOption = 2; T.screen.resize(); T.specimen(); });
  await new Promise((r) => setTimeout(r, 300));
  await page.screenshot({ path: 'dist/shots/specimen-2x.png' });
  check(page.errors.length === 0, 'testbed produced no console errors/warnings' + (page.errors.length ? ': ' + page.errors.slice(0, 3).join(' | ') : ''));
  await page.close();

  // =================================================================== demo
  section('demo app');
  const demo = await openPage('dist/index.html');
  await demo.waitForFunction('window.__ascii.demo.t > 0.5', { timeout: 20000 });
  const d0 = await demo.evaluate(() => ({ t: window.__ascii.demo.t, cols: window.__ascii.screen.cols, log: window.__ascii.demo.consoleBox.text }));
  check(d0.t > 0.5, `demo is animating (t=${d0.t.toFixed(2)}s)`);
  check(d0.log.includes('boot'), 'demo console has content');
  await demo.screenshot({ path: 'dist/shots/demo.png' });
  // click the "Open a floating window" link through the real DOM
  const linkPos = await demo.evaluate(() => {
    const { screen, demo } = window.__ascii;
    const l = demo.docs.layout.links.find((k) => k.href === 'action:dialog');
    const inner = demo.docs.contentRect();
    const abs = demo.docs.absolutePosition();
    return { cx: abs.x + inner.x + l.x0 + 1, cy: abs.y + inner.y + l.y - demo.docs.scrollY };
  });
  const lp = await demo.evaluate((x, y) => { const p = window.__ascii.screen.cellToPixel(x, y); return { x: p.x + 6, y: p.y + 10 }; }, linkPos.cx, linkPos.cy);
  await demo.mouse.click(lp.x, lp.y);
  await new Promise((r) => setTimeout(r, 200));
  check(await demo.evaluate(() => window.__ascii.demo.dialog.visible), 'clicking the README link opened the floating dialog');
  await demo.screenshot({ path: 'dist/shots/demo-dialog.png' });
  // click CRT button
  const crtBtn = await demo.evaluate(() => { const b = [...window.__ascii.screen.root.descendants()].find((e) => e.name === 'crt'); const a = b.absolutePosition(); const p = window.__ascii.screen.cellToPixel(a.x + 2, a.y + 1); return { x: p.x + 6, y: p.y + 10 }; });
  await demo.mouse.click(crtBtn.x, crtBtn.y);
  await new Promise((r) => setTimeout(r, 200));
  check(await demo.evaluate(() => window.__ascii.demo.crt.value), 'CRT button toggled the post-process shader');
  await demo.screenshot({ path: 'dist/shots/demo-crt.png' });
  // ------------------------------------------------------------ windows: drag clamping + z-order (real DOM events)
  section('windows: drag clamping, second window, z-order');
  const px = (cx, cy, dx = 6, dy = 10) => demo.evaluate((x, y, ox, oy) => { const p = window.__ascii.screen.cellToPixel(x, y); return { x: p.x + ox, y: p.y + oy }; }, cx, cy, dx, dy);
  const dlg = () => demo.evaluate(() => { const d = window.__ascii.demo.dialog; return { x: d.x, y: d.y, w: d.w, h: d.h, cols: window.__ascii.screen.cols, rows: window.__ascii.screen.rows }; });
  let d = await dlg();
  let t = await px(d.x + 8, d.y);                       // the dialog's title bar
  await demo.mouse.move(t.x, t.y); await demo.mouse.down();
  await demo.mouse.move(-300, -300, { steps: 4 });
  d = await dlg();
  check(d.x === 0 && d.y === 0, `dragging far past the top-left corner stops at the edge (${d.x},${d.y})`);
  await demo.mouse.move(1279, 799, { steps: 4 });
  d = await dlg();
  check(d.x === d.cols - d.w && d.y === d.rows - d.h, `...and past the bottom-right corner (${d.x},${d.y} of ${d.cols}x${d.rows})`);
  await demo.mouse.up();
  // the window can still be grabbed and brought back
  t = await px(d.x + 8, d.y);
  await demo.mouse.move(t.x, t.y); await demo.mouse.down(); await demo.mouse.move(400, 300, { steps: 4 }); await demo.mouse.up();
  d = await dlg();
  check(d.x > 0 && d.y > 0 && d.x < d.cols - d.w, 'a window dragged to the edge can be dragged back');

  // open the second window through its README link (park the dialog first: it may sit on top of the link)
  await demo.evaluate(() => { window.__ascii.demo.dialog.visible = false; });
  const openEditor = await demo.evaluate(() => {
    const { demo } = window.__ascii;
    demo.docs.scrollTo(0);
    const l = demo.docs.layout.links.find((k) => k.href === 'action:editor');
    const inner = demo.docs.contentRect(), abs = demo.docs.absolutePosition();
    return { cx: abs.x + inner.x + l.x0 + 1, cy: abs.y + inner.y + l.y - demo.docs.scrollY };
  });
  t = await px(openEditor.cx, openEditor.cy);
  await demo.mouse.click(t.x, t.y);
  await new Promise((r) => setTimeout(r, 150));
  check(await demo.evaluate(() => window.__ascii.demo.editorWin.visible), 'the second link opens the text-editor window');
  check(await demo.evaluate(() => window.__ascii.screen.focused === window.__ascii.demo.scratchArea), 'its text area is focused');
  // put both windows on top of each other, then click whichever should win
  await demo.evaluate(() => { const { demo } = window.__ascii; demo.dialog.visible = true; demo.dialog.moveTo(demo.editorWin.x + 20, demo.editorWin.y + 10); });
  const topName = (cx, cy) => demo.evaluate((x, y) => { let e = window.__ascii.screen.hitTest(x, y); const { dialog, editorWin } = window.__ascii.demo; while (e && e !== dialog && e !== editorWin) e = e.parent; return e === dialog ? 'dialog' : e === editorWin ? 'editor' : 'none'; }, cx, cy);
  const geo = await demo.evaluate(() => { const { dialog, editorWin } = window.__ascii.demo; return { d: { x: dialog.x, y: dialog.y, w: dialog.w, h: dialog.h }, e: { x: editorWin.x, y: editorWin.y, w: editorWin.w, h: editorWin.h } }; });
  const overlap = { x: geo.d.x + 5, y: geo.d.y + 2 };                       // covered by both
  const eOnly = { x: geo.e.x + 3, y: geo.e.y + 2 };                         // only the editor window is here
  const dOnly = { x: geo.d.x + geo.d.w - 3, y: geo.d.y + geo.d.h - 2 };     // only the dialog is here
  t = await px(eOnly.x, eOnly.y); await demo.mouse.click(t.x, t.y);
  check(await topName(overlap.x, overlap.y) === 'editor', 'pressing the editor window brings it in front of the dialog');
  t = await px(dOnly.x, dOnly.y); await demo.mouse.click(t.x, t.y);
  check(await topName(overlap.x, overlap.y) === 'dialog', 'pressing the dialog brings it back in front');
  t = await px(eOnly.x, eOnly.y); await demo.mouse.click(t.x, t.y);
  check(await topName(overlap.x, overlap.y) === 'editor', 'z-order keeps following the most recently used window');
  await demo.screenshot({ path: 'dist/shots/demo-two-windows.png' });

  // ------------------------------------------------------------ text editing with real keyboard/mouse
  section('text area: selection, clipboard, shortcuts (real DOM events)');
  const area = () => demo.evaluate(() => { const a = window.__ascii.demo.scratchArea; return { sel: a.selectedText, value: a.value, row: a.row, col: a.col, x: a.absolutePosition().x, y: a.absolutePosition().y }; });
  let a = await area();
  const textCell = (row, col) => px(a.x + 4 + col, a.y + 1 + row); // border 1 + padding 1 + 2-column line-number gutter
  await demo.evaluate(() => { const { demo } = window.__ascii; demo.scratch.set('hello big world\nsecond line here\n'); demo.scratchArea.setCursor(0, 0); demo.scratchArea.focus(); });
  a = await area();
  const key = async (k, mods = []) => { for (const m of mods) await demo.keyboard.down(m); await demo.keyboard.press(k); for (const m of mods.reverse()) await demo.keyboard.up(m); };
  await key('ArrowRight', ['Shift']); await key('ArrowRight', ['Shift']); await key('ArrowRight', ['Shift']);
  check((await area()).sel === 'hel', 'Shift+Arrow selects with the real keyboard');
  await key('ArrowRight', ['Alt']);
  check((await area()).col === 5 && (await area()).sel === '', 'Alt+Arrow jumps a word (and drops the selection)');
  await key('KeyA', ['Control']);
  check((await area()).sel === 'hello big world\nsecond line here\n', 'Ctrl+A selects all');
  await key('ArrowUp', ['Meta']);
  check((await area()).row === 0 && (await area()).col === 0, 'Cmd+Up jumps to the top of the document');
  await key('ArrowDown', ['Meta']);
  check((await area()).row === 2, 'Cmd+Down jumps to the bottom');
  await key('ArrowUp'); await key('ArrowRight', ['Meta']);
  check((await area()).col === 'second line here'.length, 'Cmd+Right jumps to the end of the line');
  await key('ArrowLeft', ['Meta']);
  check((await area()).col === 0, 'Cmd+Left jumps to the start of the line');
  // mouse: double / triple click and drag
  t = await textCell(0, 8); await demo.mouse.click(t.x, t.y); await demo.mouse.click(t.x, t.y);
  check((await area()).sel === 'big', 'double-click selects the word under the mouse');
  await demo.mouse.click(t.x, t.y);
  check((await area()).sel === 'hello big world\n', 'triple-click selects the whole line');
  await new Promise((r) => setTimeout(r, 600));
  const t1 = await textCell(1, 2), t2 = await textCell(1, 8);
  await demo.mouse.move(t1.x, t1.y); await demo.mouse.down(); await demo.mouse.move(t2.x, t2.y, { steps: 5 }); await demo.mouse.up();
  check((await area()).sel === 'cond l', `mouse drag selects text (${JSON.stringify((await area()).sel)})`);
  // ctrl-d, copy / paste
  await key('KeyD', ['Control']);
  const afterD = await area();
  check(afterD.sel.length > 0, `Ctrl+D selects the word at the selection (${JSON.stringify(afterD.sel)})`);
  await demo.evaluate(() => window.__ascii.demo.scratchArea.setCursor(1, 0));
  await key('ArrowRight', ['Alt', 'Shift']);
  const word = (await area()).sel;
  await key('KeyC', ['Control']);
  await demo.evaluate(() => window.__ascii.demo.scratchArea.setCursor(0, 0));
  await key('KeyV', ['Control']);
  await new Promise((r) => setTimeout(r, 250));
  const pasted = await area();
  check(word === 'second' && pasted.value.startsWith('secondhello'), `Ctrl+C then Ctrl+V pastes exactly once (${JSON.stringify(pasted.value.slice(0, 18))})`);
  await key('KeyZ', ['Control']);

  // syntax highlighting reaches the GPU: the keyword 'local' is accent-coloured and bold
  await demo.evaluate(() => { const { demo } = window.__ascii; demo.crt.set(false); demo.scratch.set('local x = 1 -- note\n'); demo.scratchArea.blur(); }); // post-process off: exact colours
  const hl = await demo.evaluate(() => {
    const { screen, demo } = window.__ascii;
    screen.render();
    const a = demo.scratchArea, abs = a.absolutePosition();
    const cell = (c) => screen.surface.getCell(abs.x + 4 + c, abs.y + 1);
    const gl = screen.renderer.gl, cw = 12 * screen.scale, ch = 20 * screen.scale;
    const x = screen.origin.x + (abs.x + 4) * cw, y = screen.origin.y + (abs.y + 1) * ch;
    const buf = new Uint8Array(cw * ch * 4);
    gl.readPixels(x, screen.canvas.height - y - ch, cw, ch, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    const accent = window.__ascii.screen.theme.color('accent');
    const want = [accent & 255, (accent >>> 8) & 255, (accent >>> 16) & 255];
    let n = 0; for (let i = 0; i < buf.length; i += 4) if (buf[i] === want[0] && buf[i + 1] === want[1] && buf[i + 2] === want[2]) n++;
    return { font: cell(0).font, comment: cell(12).fg === screen.theme.color('dim'), accentPixels: n };
  });
  check(hl.font === 1 && hl.accentPixels > 20, `highlighted keyword is drawn bold in the accent colour on the GPU (${hl.accentPixels} px)`);
  check(hl.comment, 'comment span uses the dim colour');
  await demo.screenshot({ path: 'dist/shots/demo-editing.png' });

  // frame cost
  const perf = await demo.evaluate(async () => {
    const { screen } = window.__ascii;
    const t0 = performance.now(); let n = 0;
    while (performance.now() - t0 < 1000) { screen.invalidate(); screen.render(); n++; }
    return { fps: n, ms: 1000 / n };
  });
  console.log(`  (software GL) full recompose+draw: ${perf.ms.toFixed(2)} ms/frame`);
  check(perf.ms < 40, 'full-screen recompose + draw stays fast even on software GL');
  check(demo.errors.length === 0, 'demo produced no console errors/warnings' + (demo.errors.length ? ': ' + demo.errors.slice(0, 3).join(' | ') : ''));
  await demo.close();
} finally {
  await browser.close();
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
