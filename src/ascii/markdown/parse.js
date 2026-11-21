// A small, dependency-free markdown parser tuned for game UIs.
//
// Blocks : headings, paragraphs, bullet/numbered/task lists (nested), block quotes, fenced code, rules
// Inline : **bold**, *italic*, _italic_, ***both***, ~~strike~~, `code`, [text](href), <autolinks>,
//          bare URLs, backslash escapes, hard breaks, and attribute spans:  [text]{fg=red bg=#223 shadow fx=wave:200 .warn}
//
// The parser is pure (string -> plain objects) so results can be cached by source text.

const PUNCT = /[!-/:-@[-`{-~]/;
const isSpace = (c) => c === undefined || c === ' ' || c === '\n' || c === '\t';
const isAlnum = (c) => c !== undefined && /[\p{L}\p{N}]/u.test(c);

// ------------------------------------------------------------------ chunking
const FENCE_RE = /^\s{0,3}(`{3,}|~{3,})/;

/**
 * Split a document into top-level chunks (separated by blank lines, fences kept whole).
 * Chunks are the unit of the layout cache: editing one paragraph only re-lays-out that chunk.
 */
export function splitChunks(text) {
  const chunks = [];
  let cur = [];
  let fence = null;
  const flush = () => { if (cur.length) { chunks.push(cur.join('\n')); cur = []; } };
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    const fm = FENCE_RE.exec(line);
    if (fence) {
      cur.push(line);
      if (fm && fm[1][0] === fence.ch && fm[1].length >= fence.len && !line.replace(FENCE_RE, '').trim()) { fence = null; flush(); }
      continue;
    }
    if (fm) { flush(); fence = { ch: fm[1][0], len: fm[1].length }; cur.push(line); continue; }
    if (!line.trim()) { flush(); continue; }
    cur.push(line);
  }
  flush();
  return chunks;
}

// ------------------------------------------------------------------ blocks
const HEADING_RE = /^\s{0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const HR_RE = /^\s{0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const QUOTE_RE = /^\s{0,3}>/;
const LIST_RE = /^(\s*)([-*+]|\d{1,9}[.)])([ \t]+)(.*)$/;

const isBlockStart = (l) => FENCE_RE.test(l) || HEADING_RE.test(l) || HR_RE.test(l) || QUOTE_RE.test(l) || LIST_RE.test(l);
const indentOf = (l) => { let n = 0; while (l[n] === ' ') n++; return n; };

export function parseBlocks(src) {
  return blocks(src.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n'));
}

function blocks(lines) {
  const out = [];
  let i = 0;
  const n = lines.length;
  while (i < n) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }

    let m = FENCE_RE.exec(line);
    if (m) {
      const ch = m[1][0], len = m[1].length;
      const lang = line.slice(line.indexOf(m[1]) + len).trim().split(/\s+/)[0] || '';
      const indent = indentOf(line);
      const body = [];
      i++;
      while (i < n) {
        const cm = FENCE_RE.exec(lines[i]);
        if (cm && cm[1][0] === ch && cm[1].length >= len && !lines[i].replace(FENCE_RE, '').trim()) { i++; break; }
        body.push(lines[i].slice(Math.min(indent, indentOf(lines[i]))));
        i++;
      }
      out.push({ type: 'code', lang, text: body.join('\n') });
      continue;
    }

    m = HEADING_RE.exec(line);
    if (m) { out.push({ type: 'heading', level: m[1].length, inline: parseInline((m[2] || '').trim()) }); i++; continue; }

    if (HR_RE.test(line)) { out.push({ type: 'hr' }); i++; continue; }

    if (QUOTE_RE.test(line)) {
      const inner = [];
      while (i < n && lines[i].trim() && (QUOTE_RE.test(lines[i]) || (inner.length && !isBlockStart(lines[i])))) {
        inner.push(lines[i].replace(/^\s{0,3}> ?/, ''));
        i++;
      }
      out.push({ type: 'quote', blocks: blocks(inner) });
      continue;
    }

    m = LIST_RE.exec(line);
    if (m) {
      const res = parseList(lines, i);
      out.push(res.block);
      i = res.next;
      continue;
    }

    // paragraph
    const para = [line.trim()];
    i++;
    while (i < n && lines[i].trim() && !isBlockStart(lines[i])) { para.push(lines[i].trim()); i++; }
    out.push({ type: 'paragraph', inline: parseInline(para.join('\n')) });
  }
  return out;
}

function parseList(lines, i) {
  const n = lines.length;
  const first = LIST_RE.exec(lines[i]);
  const baseIndent = first[1].length;
  const ordered = /\d/.test(first[2]);
  const start = ordered ? parseInt(first[2], 10) : 1;
  const items = [];
  while (i < n) {
    const m = LIST_RE.exec(lines[i]);
    if (!m || m[1].length > baseIndent + 1 || m[1].length < baseIndent) break;
    if (/\d/.test(m[2]) !== ordered) break;
    const contentIndent = m[1].length + m[2].length + (m[3].length > 4 ? 1 : m[3].length);
    const itemLines = [m[4]];
    i++;
    while (i < n && lines[i].trim()) {
      const l = lines[i];
      const ind = indentOf(l);
      if (ind >= contentIndent) { itemLines.push(l.slice(contentIndent)); i++; continue; }
      if (LIST_RE.test(l) || isBlockStart(l)) break;
      itemLines.push(l.trim()); // lazy continuation
      i++;
    }
    let checked;
    const tm = /^\[( |x|X)\][ \t]+/.exec(itemLines[0]);
    if (tm) { checked = tm[1] !== ' '; itemLines[0] = itemLines[0].slice(tm[0].length); }
    items.push({ blocks: blocks(itemLines), checked });
  }
  return { block: { type: 'list', ordered, start, items }, next: i };
}

// ------------------------------------------------------------------ inline
const URL_RE = /(https?:\/\/[^\s<>()[\]]*[^\s<>()[\].,;:!?'"])/g;

function pushText(out, s) {
  if (!s) return;
  if (!s.includes('://')) { out.push({ t: 'text', s }); return; }
  let last = 0;
  URL_RE.lastIndex = 0;
  let m;
  while ((m = URL_RE.exec(s))) {
    if (m.index > last) out.push({ t: 'text', s: s.slice(last, m.index) });
    out.push({ t: 'link', href: m[1], c: [{ t: 'text', s: m[1] }] });
    last = m.index + m[1].length;
  }
  if (last < s.length) out.push({ t: 'text', s: s.slice(last) });
}

function runLength(s, i, c) { let j = i; while (s[j] === c) j++; return j - i; }

/** Index after a code span starting at i (a backtick), or -1 if it has no closer. */
function skipCodeSpan(s, i) {
  const len = runLength(s, i, '`');
  let j = i + len;
  while (j < s.length) {
    const k = s.indexOf('`', j);
    if (k < 0) return -1;
    const r = runLength(s, k, '`');
    if (r === len) return k + r;
    j = k + r;
  }
  return -1;
}

function findBracketClose(s, i) {
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (c === '\\') { j++; continue; }
    if (c === '`') { const e = skipCodeSpan(s, j); if (e > 0) j = e - 1; continue; }
    if (c === '[') depth++;
    else if (c === ']') { depth--; if (depth === 0) return j; }
  }
  return -1;
}

function findParenClose(s, i) {
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (c === '\\') { j++; continue; }
    if (c === '(') depth++;
    else if (c === ')') { depth--; if (depth === 0) return j; }
    else if (c === '\n') return -1;
  }
  return -1;
}

function findClose(s, from, c, L) {
  for (let j = from; j < s.length;) {
    const ch = s[j];
    if (ch === '\\') { j += 2; continue; }
    if (ch === '`') { const e = skipCodeSpan(s, j); j = e > 0 ? e : j + runLength(s, j, '`'); continue; }
    if (ch === c) {
      const r = runLength(s, j, c);
      const canClose = j > from && !isSpace(s[j - 1]) && (c !== '_' || !isAlnum(s[j + r]));
      if (r === L && canClose) return j;
      j += r;
      continue;
    }
    j++;
  }
  return -1;
}

export function parseInline(s) {
  const out = [];
  let buf = '';
  let i = 0;
  const n = s.length;
  const flush = () => { if (buf) { pushText(out, buf); buf = ''; } };

  while (i < n) {
    const c = s[i];

    if (c === '\\') {
      const nx = s[i + 1];
      if (nx === '\n') { flush(); out.push({ t: 'br' }); i += 2; continue; }
      if (nx !== undefined && PUNCT.test(nx)) { buf += nx; i += 2; continue; }
      buf += c; i++; continue;
    }

    if (c === '\n') {
      const hard = buf.endsWith('  ');
      buf = buf.replace(/ +$/, '');
      flush();
      out.push({ t: hard ? 'br' : 'sb' });
      i++;
      while (s[i] === ' ') i++;
      continue;
    }

    if (c === '`') {
      const len = runLength(s, i, '`');
      const end = skipCodeSpan(s, i);
      if (end > 0) {
        let code = s.slice(i + len, end - len).replace(/\n/g, ' ');
        if (code.length > 2 && code[0] === ' ' && code.endsWith(' ') && code.trim()) code = code.slice(1, -1);
        flush();
        out.push({ t: 'code', s: code });
        i = end;
        continue;
      }
      buf += '`'.repeat(len); i += len; continue;
    }

    if (c === '[') {
      const close = findBracketClose(s, i);
      if (close > 0) {
        const inner = s.slice(i + 1, close);
        const after = s[close + 1];
        if (after === '(') {
          const end = findParenClose(s, close + 1);
          if (end > 0) {
            let href = s.slice(close + 2, end).trim();
            const q = href.search(/\s+["']/);
            if (q > 0) href = href.slice(0, q);
            if (href[0] === '<' && href.endsWith('>')) href = href.slice(1, -1);
            flush();
            const node = { t: 'link', href, c: parseInline(inner) };
            i = end + 1;
            if (s[i] === '{') {
              const e = s.indexOf('}', i);
              if (e > 0) { node.attrs = s.slice(i + 1, e); i = e + 1; }
            }
            out.push(node);
            continue;
          }
        } else if (after === '{') {
          const end = s.indexOf('}', close + 2);
          if (end > 0) {
            flush();
            out.push({ t: 'span', attrs: s.slice(close + 2, end), c: parseInline(inner) });
            i = end + 1;
            continue;
          }
        }
      }
      buf += c; i++; continue;
    }

    if (c === '*' || c === '_' || c === '~') {
      const run = runLength(s, i, c);
      const prev = s[i - 1];
      let L = 0;
      if (c === '~') L = run >= 2 ? 2 : 0;
      else L = Math.min(run, 3);
      const canOpen = L > 0 && !isSpace(s[i + run]) && (c !== '_' || !isAlnum(prev));
      if (canOpen) {
        const close = findClose(s, i + L, c, L);
        if (close > 0 && close > i + L) {
          flush();
          const inner = parseInline(s.slice(i + L, close));
          let node;
          if (c === '~') node = { t: 'del', c: inner };
          else if (L === 1) node = { t: 'em', c: inner };
          else if (L === 2) node = { t: 'strong', c: inner };
          else node = { t: 'strong', c: [{ t: 'em', c: inner }] };
          out.push(node);
          i = close + L;
          continue;
        }
      }
      buf += c.repeat(run); i += run; continue;
    }

    if (c === '<') {
      const m = /^<((?:https?|mailto|[a-z][a-z0-9+.-]*):[^\s<>]+)>/i.exec(s.slice(i));
      if (m) { flush(); out.push({ t: 'link', href: m[1], c: [{ t: 'text', s: m[1] }] }); i += m[0].length; continue; }
    }

    buf += c; i++;
  }
  flush();
  return out;
}

// ------------------------------------------------------------------ attribute spans
const ATTR_RE = /([.#]?[A-Za-z][\w-]*)(?:=("[^"]*"|'[^']*'|[^\s,]+))?/g;

/**
 * `fg=red bg=#223 shadow=#000:2:2 fx=wave:200 font=metal bold italic underline strike invert .warn`
 * -> { fg, bg, shadow, shadowDx, shadowDy, fx, fxParam, font, bold, italic, underline, strike, invert, classes }
 */
export function parseAttrs(str) {
  const a = { classes: [] };
  if (!str) return a;
  let m;
  ATTR_RE.lastIndex = 0;
  while ((m = ATTR_RE.exec(str))) {
    const key = m[1];
    let val = m[2];
    if (val && (val[0] === '"' || val[0] === "'")) val = val.slice(1, -1);
    if (key[0] === '.') { a.classes.push(key.slice(1)); continue; }
    switch (key.toLowerCase()) {
      case 'fg': case 'color': case 'c': a.fg = val; break;
      case 'bg': case 'background': a.bg = val; break;
      case 'shadow': case 'ds': {
        if (val === undefined) { a.shadow = true; break; }
        const [col, dx, dy] = val.split(':');
        a.shadow = col || true;
        if (dx !== undefined) { a.shadowDx = parseInt(dx, 10); a.shadowDy = dy !== undefined ? parseInt(dy, 10) : a.shadowDx; }
        break;
      }
      case 'fx': case 'effect': case 'shader': {
        if (!val) break;
        const [name, ...p] = val.split(':');
        a.fx = name;
        let param = 0;
        p.slice(0, 3).forEach((v, k) => { param |= (Math.max(0, Math.min(255, parseInt(v, 10) || 0)) << (8 * k)); });
        a.fxParam = param >>> 0;
        break;
      }
      case 'font': a.font = val; break;
      case 'bold': case 'b': a.bold = val !== 'false' && val !== '0'; break;
      case 'italic': case 'i': a.italic = val !== 'false' && val !== '0'; break;
      case 'underline': case 'u': a.underline = val !== 'false' && val !== '0'; break;
      case 'strike': case 's': a.strike = val !== 'false' && val !== '0'; break;
      case 'invert': a.invert = val !== 'false' && val !== '0'; break;
      default: break;
    }
  }
  return a;
}
