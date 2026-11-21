import { parseColor } from './color.js';

/**
 * Colour palette + named markdown styles. Colours are referenced by name (`'accent'`) everywhere
 * (element options, markdown `{fg=accent}`), falling back to CSS-like names and hex.
 * Changing a colour bumps `version`, which invalidates layout caches.
 */
export class Theme {
  constructor(overrides = {}) {
    this.version = 1;
    this.colors = {
      bg: '#080c11', panel: '#0f151c', panel2: '#151d26', fg: '#b9c8d4', dim: '#62727f', bright: '#e8f4fb',
      accent: '#5cc8ff', ice: '#a9e6ff', steel: '#8fa3b3', border: '#4f6475', borderHot: '#8fd6ff',
      link: '#6cb6ff', linkHover: '#ffffff', warn: '#ffb454', danger: '#ff5d5d', ok: '#6fdc8c',
      codeBg: '#141c25', codeFg: '#9fd4b2', quote: '#7f93a3', selection: '#35648c', shadow: '#000000',
      caret: '#e8f4fb', placeholder: '#4d5b66', buttonBg: '#16212b', buttonHover: '#1f3345', buttonDown: '#2b4d68',
      disabled: '#46535e',
      ...overrides.colors,
    };
    /** Named style classes usable as `{.warn}` in markdown: { fg, bg, shadow, fx, bold, italic, underline, strike } */
    this.styles = {
      warn: { fg: 'warn' }, danger: { fg: 'danger', bold: true }, ok: { fg: 'ok' }, dim: { fg: 'dim' },
      title: { fg: 'ice', italic: true }, key: { fg: 'bright', bg: 'panel2' },
      ...overrides.styles,
    };
    /** Markdown element styling. */
    this.markdown = {
      h1: { fg: 'ice', bold: true, italic: true, rule: '═' },
      h2: { fg: 'accent', italic: true, rule: '─' },
      h3: { fg: 'accent', bold: true },
      h4: { fg: 'steel', bold: true },
      h5: { fg: 'steel', bold: true },
      h6: { fg: 'dim', bold: true },
      bullets: ['•', '◦', '▪'],
      quoteBar: '│',
      ...overrides.markdown,
    };
  }

  /** Resolve a colour spec against this theme. */
  color(spec, fallback = 0) {
    const c = parseColor(spec, this);
    return c === undefined ? fallback : c;
  }

  setColor(name, value) { this.colors[name] = value; this.version++; }
  defineStyle(name, def) { this.styles[name] = def; this.version++; }
}

export const DEFAULT_THEME = new Theme();
