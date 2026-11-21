// Page used by scripts/test-browser.js: exposes the engine (window.T) so tests can build scenes and read GPU pixels.
import * as lib from '../../src/index.js';
import { rasterizeGlyph } from '../../src/ascii/font/atlas.js';

const { createAsciiGame, Box, Group, Button, Canvas, MarkdownBox, MarkdownText, TextInput, TextArea } = lib;

const canvas = document.getElementById('game');
// dpr pinned to 1 and scale to 1 so pixel assertions are exact
const { game, screen } = createAsciiGame(canvas, { scale: 1, dpr: 1 });

const T = {
  lib, game, screen, rasterizeGlyph,
  counters: { clicks: 0, links: [], submits: [] },

  clearScene() {
    screen.root.clearChildren();
    screen.focus(null);
    screen.shaders.setPost('none');
    screen.invalidate();
  },

  /** Render now and return the RGBA pixels (top-left origin) of a block of cells. */
  readCells(cx, cy, cols = 1, rows = 1) {
    screen.render();
    const gl = screen.renderer.gl;
    const cw = lib.CELL_W * screen.scale, ch = lib.CELL_H * screen.scale;
    const x = screen.origin.x + cx * cw, y = screen.origin.y + cy * ch;
    const w = cols * cw, h = rows * ch;
    const buf = new Uint8Array(w * h * 4);
    gl.readPixels(x, canvas.height - y - h, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    // flip rows so row 0 is the top
    const out = new Array(w * h);
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const s = ((h - 1 - j) * w + i) * 4;
        out[j * w + i] = [buf[s], buf[s + 1], buf[s + 2], buf[s + 3]];
      }
    }
    return { w, h, px: out, glError: gl.getError() };
  },

  /** Full-screen canvas for putting individual cells. */
  fullCanvas() {
    T.clearScene();
    const c = new Canvas({ w: screen.cols, h: screen.rows });
    screen.add(c);
    return c;
  },

  /** A scene that shows every feature at once (for the specimen screenshot). */
  specimen() {
    T.clearScene();
    const s = screen;
    const R = s.rect;
    const [head, body] = R.rows([6, '*']);
    s.add(new MarkdownBox({ ...rectOpts(head), border: 'double', borderColor: 'steel',
      text: '# [COLD EARTH]{fx=frost}\n*no atmosphere. no people. only metal.*' }));
    const [a, b, c] = body.cols(['*', '*', '*']);
    s.add(new MarkdownBox({ ...rectOpts(a), title: 'programming face',
      text: 'Programming face: **bold**, ~~strike~~, `inline code`, [link](x:y).\n\nABCDEFGHIJKLMNOPQRSTUVWXYZ\nabcdefghijklmnopqrstuvwxyz\n0123456789 !"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~\n\nfunction fib(n) { return n < 2 ? n : fib(n-1) + fib(n-2); }' }));
    s.add(new MarkdownBox({ ...rectOpts(b), title: 'presentation face', border: 'heavy',
      text: '*Presentation face: italics. cut corners, capitals only.*\n\n***Bold presentation.***\n\n*abcdefghijklmnopqrstuvwxyz 0123456789*\n\n[shadow]{shadow=#ff3b3b:2:2 fg=white} [wave]{fx=wave} [rainbow]{fx=rainbow} [neon]{fx=neon fg=cyan}' }));
    const boxes = new Group({ ...rectOpts(c), h: 7, layout: 'row' });
    boxes.add(new Box({ title: 'A', border: 'double', flex: 1 }), new Box({ title: 'B', border: 'double', flex: 1 }));
    s.add(boxes);
    const col = c.inset(0, 8, 0, 0);
    const g2 = new Group({ x: col.x, y: col.y, w: col.w, h: 9, layout: 'column' });
    const inner = new Group({ layout: 'row', h: 5 });
    inner.add(new Box({ flex: 1, title: 'one' }), new Box({ flex: 1, title: 'two' }), new Box({ flex: 1, title: 'three' }));
    g2.add(inner); g2.add(new Group({ layout: 'row', flex: 1 }).addAll([new Button({ label: 'Ok', flex: 1 }), new Button({ label: 'Cancel', flex: 1 })]));
    s.add(g2);
    s.add(new Box({ x: c.x + 4, y: col.y + 10, w: Math.min(30, c.w - 6), h: 6, title: 'shadow', border: 'rounded', shadow: true, z: 5 }));
    const cv = new Canvas({ x: c.x + 2, y: col.y + 17, w: 24, h: 3 });
    cv.text(0, 0, '░▒▓█ ▀▄▌▐ ●◆▲▼ ←↑→↓', { fg: 'accent' }); cv.text(0, 1, '╭╮╰╯ ┌┬┐ ╔╦╗ ┏┳┓ éüñÄ ½', { fg: 'ok' });
    cv.text(0, 2, 'ÀÉÎÕÜ àéîõü ç Ç ß', { fg: 'warn' });
    s.add(cv);
    s.invalidate();
  },
};

function rectOpts(r) { return { x: r.x, y: r.y, w: r.w, h: r.h }; }
Object.assign(T, { rectOpts, Box, Group, Button, Canvas, MarkdownBox, MarkdownText, TextInput, TextArea });
window.T = T;
game.start(); // present frames so screenshots show the current scene
window.__ready = true;
