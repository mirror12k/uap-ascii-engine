import { CELL_W, CELL_H, FONT_ATLAS_H } from '../font/atlas.js';
import { ATLAS_COLS } from '../font/cp437.js';
import { POST_PRESETS } from './effects.js';

export const VERTEX_SOURCE = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const PRELUDE = `#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;

uniform usampler2D uCells;   // 2 texels per cell (see core/Surface.js)
uniform sampler2D uAtlas;    // R8 glyph atlas
uniform ivec2 uGrid;         // cols, rows
uniform vec2 uRes;           // canvas size in pixels
uniform vec2 uOrigin;        // grid origin in pixels (top-left)
uniform float uScale;        // pixels per atlas pixel
uniform float uTime;
uniform vec4 uClear;
out vec4 outColor;

const ivec2 CELL = ivec2(${CELL_W}, ${CELL_H});
const int FONT_H = ${FONT_ATLAS_H};
const int ATLAS_COLS = ${ATLAS_COLS};

struct Fx {
  ivec2 cell; ivec2 local; vec2 uv; vec2 pos; vec2 screen;
  float time; float param; vec3 params;
  float ink; vec4 fg; vec4 bg; uint glyph; int font;
};

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
vec3 hsv2rgb(vec3 c) {
  vec3 p = abs(fract(c.xxx + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
  return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
}
`;

const MAIN = `
vec4 unpackColor(uint c) {
  return vec4(float(c & 255u), float((c >> 8) & 255u), float((c >> 16) & 255u), float(c >> 24)) / 255.0;
}
uvec4 cellA(ivec2 c) { return texelFetch(uCells, ivec2(c.x * 2, c.y), 0); }
uvec4 cellB(ivec2 c) { return texelFetch(uCells, ivec2(c.x * 2 + 1, c.y), 0); }

float atlasInk(uint glyph, int font, ivec2 local) {
  if (local.x < 0 || local.y < 0 || local.x >= CELL.x || local.y >= CELL.y) return 0.0;
  int g = int(glyph);
  ivec2 p = ivec2((g % ATLAS_COLS) * CELL.x + local.x, font * FONT_H + (g / ATLAS_COLS) * CELL.y + local.y);
  return texelFetch(uAtlas, p, 0).r;
}

// Drop shadow: a glyph with the SHADOW flag paints its own silhouette, offset, in its shadow colour.
// Only the cell itself and its left/up neighbours can cast onto this pixel (offsets are < one cell).
vec4 shadowAt(ivec2 ip, ivec2 cell) {
  vec4 acc = vec4(0.0);
  for (int dy = -1; dy <= 0; dy++) {
    for (int dx = -1; dx <= 0; dx++) {
      ivec2 c = cell + ivec2(dx, dy);
      if (c.x < 0 || c.y < 0) continue;
      uvec4 a = cellA(c);
      if (((a.z >> 24) & 4u) == 0u) continue;
      uvec4 b = cellB(c);
      ivec2 off = ivec2(2, 2);
      if (b.y != 0u) {
        off = ivec2(int(b.y & 255u), int((b.y >> 8) & 255u));
        if (off.x > 127) off.x -= 256;
        if (off.y > 127) off.y -= 256;
      }
      ivec2 q = ip - off - c * CELL;
      float cov = atlasInk(a.z & 0xFFFFu, int((a.z >> 16) & 255u), q);
      if (cov > 0.5) {
        vec4 sc = unpackColor(b.x);
        acc = vec4(sc.rgb, max(acc.a, sc.a));
      }
    }
  }
  return acc;
}

void main() {
  vec2 screen = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  ivec2 ip = ivec2(floor((screen - uOrigin) / uScale));
  vec4 col = uClear;
  ivec2 gridPx = uGrid * CELL;
  if (screen.x >= uOrigin.x && screen.y >= uOrigin.y && ip.x < gridPx.x && ip.y < gridPx.y) {
    ivec2 cell = ip / CELL;
    ivec2 local = ip - cell * CELL;
    uvec4 a = cellA(cell);
    vec4 fg = unpackColor(a.x);
    vec4 bg = unpackColor(a.y);
    uint glyph = a.z & 0xFFFFu;
    int font = int((a.z >> 16) & 255u);
    uint flags = a.z >> 24;
    int fxid = int(a.w & 255u);
    if ((flags & 8u) != 0u) { vec4 t = fg; fg = bg; bg = vec4(t.rgb, 1.0); fg.a = 1.0; }

    Fx fx;
    fx.cell = cell; fx.local = local;
    fx.uv = (vec2(local) + 0.5) / vec2(CELL);
    fx.pos = vec2(ip); fx.screen = screen; fx.time = uTime;
    fx.params = vec3(float((a.w >> 8) & 255u), float((a.w >> 16) & 255u), float((a.w >> 24) & 255u)) / 255.0;
    fx.param = fx.params.x;
    fx.glyph = glyph; fx.font = font;

    ivec2 sl = local;
    if (fxid > 0) sl += ivec2(floor(fxWarp(fxid, fx) + 0.5));
    float ink = atlasInk(glyph, font, sl);

    // metal faces: embossed plate – lit top-left edges, dark bottom-right edges, a steel gradient and cold frost speckle
    if (font >= 2 && ink > 0.5) {
      float tl = atlasInk(glyph, font, sl + ivec2(-1, -1));
      float br = atlasInk(glyph, font, sl + ivec2(1, 1));
      float g = 0.60 + 0.40 * (1.0 - float(local.y) / float(CELL.y));
      float streak = hash21(vec2(float(ip.y) * 0.37, floor(float(ip.x) / 5.0))) * 0.14;
      float frost = step(0.96, hash21(floor(vec2(ip) * 0.5))) * 0.30;
      vec3 cold = vec3(0.78, 0.92, 1.0);
      fg.rgb = fg.rgb * (g - streak) * (1.0 - (1.0 - br) * 0.42) + cold * ((1.0 - tl) * 0.38 + frost);
    }
    if ((flags & 1u) != 0u && local.y >= 18) ink = 1.0;                 // underline
    if ((flags & 2u) != 0u && local.y >= 9 && local.y < 11) ink = 1.0;  // strike-through
    if ((flags & 16u) != 0u && mod(floor(uTime * 2.0), 2.0) > 0.5) ink = 0.0; // blink

    fx.ink = ink; fx.fg = fg; fx.bg = bg;
    if (fxid > 0) fxColor(fxid, fx);

    vec4 base = fx.bg;
    if (fx.ink < 0.5) {
      vec4 sh = shadowAt(ip, cell);
      base = mix(base, vec4(sh.rgb, 1.0), sh.a);
    }
    col = mix(base, fx.fg, clamp(fx.ink, 0.0, 1.0) * fx.fg.a);
    col.a = 1.0;
  }
  outColor = postProcess(col, screen, screen / uRes, uTime);
}
`;

/**
 * Assemble the full fragment shader.
 * @param effects  [{id,name,warp,color,uniforms,helpers}]
 * @param post     preset name, or a GLSL body for `vec4 postProcess(vec4 color, vec2 screen, vec2 uv, float time)`
 */
export function buildFragmentSource(effects, post = 'none') {
  const uniforms = new Map();
  let helpers = '';
  let fns = '';
  let warpCases = '';
  let colorCases = '';
  for (const e of effects) {
    for (const [n, t] of Object.entries(e.uniforms || {})) uniforms.set(n, t);
    if (e.helpers) helpers += e.helpers + '\n';
    if (e.warp) {
      fns += `vec2 warp_${e.name}(Fx fx) {\n${e.warp}\n}\n`;
      warpCases += `    case ${e.id}: return warp_${e.name}(fx);\n`;
    }
    if (e.color) {
      fns += `void color_${e.name}(inout Fx fx) {\n${e.color}\n}\n`;
      colorCases += `    case ${e.id}: color_${e.name}(fx); break;\n`;
    }
  }
  const uniformDecl = [...uniforms].map(([n, t]) => `uniform ${t} ${n};`).join('\n');
  const postBody = Object.prototype.hasOwnProperty.call(POST_PRESETS, post) ? POST_PRESETS[post] : post;
  return `${PRELUDE}
${uniformDecl}
${helpers}
${fns}
vec2 fxWarp(int id, Fx fx) {
  switch (id) {
${warpCases}    default: break;
  }
  return vec2(0.0);
}
void fxColor(int id, inout Fx fx) {
  switch (id) {
${colorCases}    default: break;
  }
}
vec4 postProcess(vec4 color, vec2 screen, vec2 uv, float time) {
${postBody}
}
${MAIN}`;
}
