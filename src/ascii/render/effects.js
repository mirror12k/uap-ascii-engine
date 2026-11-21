// Registry of per-cell text shader effects.
//
// An effect is a pair of GLSL function *bodies* injected into the text fragment shader:
//
//   warp:  body of `vec2 warp_NAME(Fx fx)`        -> returns a glyph *sample offset* in atlas pixels
//   color: body of `void color_NAME(inout Fx fx)` -> may modify fx.fg / fx.bg / fx.ink
//
// `Fx` (see shaders.js) exposes: cell, local, uv, pos, screen, time, param (0..1), params (vec3 0..1),
// ink, fg, bg, glyph, font.  Effects can declare extra `uniforms` ({ uName: 'float'|'vec2'|'vec3'|'vec4' })
// and `helpers` (GLSL functions placed before the effect functions).
//
// Effect ids are global & stable, so markdown (`fx=wave`) and Style.fx can name effects without a renderer.

const list = [null];            // index = id
const byName = new Map();
export const effectsState = { version: 1 };

const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function registerEffect(name, def = {}) {
  if (!NAME_RE.test(name)) throw new Error(`Invalid effect name "${name}" (use letters, digits, underscore)`);
  if (!def.warp && !def.color) throw new Error(`Effect "${name}" needs a warp and/or color GLSL body`);
  let id = byName.get(name);
  if (id === undefined) {
    if (list.length > 255) throw new Error('Too many effects (max 255)');
    id = list.length;
    list.push(null);
    byName.set(name, id);
  }
  list[id] = { id, name, warp: def.warp || '', color: def.color || '', uniforms: def.uniforms || {}, helpers: def.helpers || '' };
  effectsState.version++;
  return id;
}

export function unregisterEffect(name) {
  const id = byName.get(name);
  if (id === undefined) return;
  list[id] = null; // keep the id reserved so cached layouts never alias another effect
  byName.delete(name);
  effectsState.version++;
}

export const effectId = (name) => (name ? byName.get(name) || 0 : 0);
export const effectName = (id) => (list[id] ? list[id].name : '');
export const allEffects = () => list.filter(Boolean);

// ---------------------------------------------------------------- built-ins
registerEffect('wave', {
  warp: `return vec2(0.0, floor(sin(fx.time * 5.0 + float(fx.cell.x) * 0.9) * (1.5 + fx.param * 6.0) + 0.5));`,
});
registerEffect('shake', {
  warp: `
    float t = floor(fx.time * 24.0);
    return vec2(floor(hash21(vec2(float(fx.cell.x), t)) * 3.0) - 1.0, floor(hash21(vec2(t, float(fx.cell.x) + 7.0)) * 3.0) - 1.0);`,
});
registerEffect('glitch', {
  warp: `
    float t = floor(fx.time * 12.0);
    float band = floor(float(fx.local.y) / 4.0 + float(fx.cell.y) * 5.0);
    float on = step(0.82, hash21(vec2(band, t)));
    return vec2(on * (floor(hash21(vec2(t, band)) * 7.0) - 3.0), 0.0);`,
  color: `
    float t = floor(fx.time * 12.0);
    float on = step(0.9, hash21(vec2(float(fx.cell.x), t + float(fx.cell.y))));
    fx.fg.rgb = mix(fx.fg.rgb, fx.fg.bgr, on);`,
});
registerEffect('rainbow', {
  color: `
    float h = fract(float(fx.cell.x) * 0.06 + fx.time * 0.4 + fx.param);
    fx.fg.rgb = hsv2rgb(vec3(h, 0.65, 1.0));`,
});
registerEffect('pulse', {
  color: `fx.fg.rgb *= 0.55 + 0.45 * sin(fx.time * 4.0 + fx.param * 6.2831);`,
});
registerEffect('flicker', {
  color: `
    float r = hash21(vec2(float(fx.cell.x) + float(fx.cell.y) * 31.0, floor(fx.time * 14.0)));
    fx.ink *= step(0.18, r);`,
});
registerEffect('neon', {
  color: `
    fx.bg.rgb += fx.fg.rgb * 0.12;
    fx.fg.rgb = mix(fx.fg.rgb, vec3(1.0), 0.35 + 0.15 * sin(fx.time * 3.0));`,
});
registerEffect('frost', {
  color: `
    float sp = step(0.985, hash21(vec2(fx.pos.x * 0.5, floor(fx.time * 3.0) + fx.pos.y * 0.5)));
    fx.fg.rgb = mix(fx.fg.rgb, vec3(0.85, 0.97, 1.0), 0.35 + sp * 0.65);`,
});
registerEffect('scan', {
  color: `
    float y = fract(fx.time * 0.35) * 40.0 - 6.0;
    float d = abs(float(fx.cell.y) - y);
    fx.fg.rgb += vec3(0.5, 0.8, 1.0) * max(0.0, 1.0 - d / 4.0) * 0.8;`,
});

// ---------------------------------------------------------------- post-process presets
export const POST_PRESETS = {
  none: 'return color;',
  scanlines: `
    float s = 0.88 + 0.12 * step(0.5, fract(screen.y * 0.5));
    return vec4(color.rgb * s, color.a);`,
  crt: `
    vec2 c = uv - 0.5;
    float vig = 1.0 - dot(c, c) * 1.1;
    float s = 0.9 + 0.1 * step(0.5, fract(screen.y * 0.5));
    return vec4(color.rgb * s * vig, color.a);`,
  frost: `
    vec2 c = uv - 0.5;
    float vig = 1.0 - dot(c, c) * 0.9;
    vec3 tint = mix(color.rgb, color.rgb * vec3(0.88, 0.97, 1.08), 0.8);
    return vec4(tint * vig, color.a);`,
};
