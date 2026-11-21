import { AsciiScreen, charForIndex } from '../src/index.js';

/** An AsciiScreen with no WebGL/DOM: drive it with click()/keyDown()/type()... and read rows back as text. */
export function headless(cols = 60, rows = 20, opts = {}) {
  const fakeGame = { canvas: { width: 1, height: 1, style: {} }, gl: null, add() {}, remove() {} };
  return new AsciiScreen(fakeGame, { headless: true, cols, rows, ...opts });
}

export function rowsOf(screen) {
  screen.compose();
  const out = [];
  for (let y = 0; y < screen.rows; y++) out.push(screen.surface.rowText(y, charForIndex));
  return out;
}

export const textOf = (screen) => rowsOf(screen).join('\n');
