import { Style, FLAG } from '../core/Surface.js';
import { effectId } from '../render/effects.js';
import { FONT_NAMES } from '../font/atlas.js';

/**
 * Plain options -> Style. Colours may be names/hex/theme keys.
 * { fg, bg, font:'code'|'code-bold'|'metal'|'metal-bold'|0..3, bold, italic, underline, strike, invert,
 *   shadow:color|true, shadowDx, shadowDy, fx:'wave', fxParam }
 */
export function makeStyle(o = {}, theme) {
  if (o instanceof Style) return o;
  const c = (v) => (v === undefined || v === null ? 0 : theme.color(v, 0));
  let font = 0;
  if (typeof o.font === 'number') font = o.font;
  else if (typeof o.font === 'string') font = Math.max(0, FONT_NAMES.indexOf(o.font));
  else font = (o.italic ? 2 : 0) + (o.bold ? 1 : 0);
  let flags = 0;
  if (o.underline) flags |= FLAG.UNDERLINE;
  if (o.strike) flags |= FLAG.STRIKE;
  if (o.invert) flags |= FLAG.INVERT;
  return new Style({
    fg: c(o.fg), bg: c(o.bg), font, flags,
    shadow: o.shadow ? (o.shadow === true ? theme.color('shadow') : c(o.shadow)) : 0,
    shadowDx: o.shadowDx, shadowDy: o.shadowDy,
    fx: typeof o.fx === 'string' ? effectId(o.fx) : (o.fx || 0), fxParam: o.fxParam || 0,
  });
}
