import { Shader } from '../../uap.js';
import { buildAtlas, ATLAS_W, ATLAS_H } from '../font/atlas.js';
import { VERTEX_SOURCE, buildFragmentSource } from './shaders.js';
import { allEffects, effectsState, registerEffect, unregisterEffect, POST_PRESETS } from './effects.js';

/**
 * Draws a cell Surface to the canvas with one full-screen WebGL2 draw call.
 * Also is the "shader bindings" object: registerEffect / setPost / setUniform.
 */
export class AsciiRenderer {
  constructor(gl) {
    this.gl = gl;
    const atlas = buildAtlas();
    this.atlasInfo = atlas;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.atlasTex = Shader.createDataTexture(gl, gl.R8, gl.RED, gl.UNSIGNED_BYTE, ATLAS_W, ATLAS_H, atlas.data, 1);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    this.cellTex = Shader.createTexture(gl);
    this.cellTexSize = [0, 0];
    this.vao = gl.createVertexArray();

    this.program = null;
    this._builtVersion = -1;
    this._post = 'none';
    this._postDirty = true;
    this.uniforms = new Map();   // user uniform name -> [values]
    this._uniformTypes = new Map();
    this.lastError = null;

    this.clearColor = [0.04, 0.055, 0.075, 1];
    this.view = { cols: 0, rows: 0, originX: 0, originY: 0, scale: 1, width: 0, height: 0 };
    this._uploadedVersion = -1;
    this._uploadedSurface = null;
  }

  // ------------------------------------------------------------ shader bindings
  /** Register a custom text effect (see effects.js) and compile immediately, throwing on GLSL errors. */
  registerEffect(name, def) {
    const id = registerEffect(name, def);
    try {
      this._rebuild(true);
    } catch (e) {
      unregisterEffect(name);
      this._rebuild(false);
      throw e;
    }
    return id;
  }

  /** Whole-screen post-process: preset name ('none'|'scanlines'|'crt'|'frost') or a GLSL body. */
  setPost(presetOrBody) {
    const prev = this._post;
    this._post = presetOrBody || 'none';
    this._postDirty = true;
    try {
      this._rebuild(true);
    } catch (e) {
      this._post = prev;
      this._rebuild(false);
      throw e;
    }
  }
  get post() { return this._post; }
  static get postPresets() { return Object.keys(POST_PRESETS); }

  /** Set a uniform that a custom effect declared (`uniforms: { uSpeed: 'float' }`). */
  setUniform(name, ...values) { this.uniforms.set(name, values); }

  // ------------------------------------------------------------ program management
  _rebuild(strict) {
    const gl = this.gl;
    const fx = allEffects();
    const src = buildFragmentSource(fx, this._post);
    let program;
    try {
      program = new Shader(gl, VERTEX_SOURCE, src);
    } catch (e) {
      this.lastError = e;
      if (strict) throw e;
      if (this.program) return;
      throw e;
    }
    this.program = program;
    this._builtVersion = effectsState.version;
    this._postDirty = false;
    this._uniformTypes = new Map();
    for (const e of fx) for (const [n, t] of Object.entries(e.uniforms || {})) this._uniformTypes.set(n, t);
    this.lastError = null;
  }

  // ------------------------------------------------------------ frame
  setView(view) { Object.assign(this.view, view); }

  _uploadCells(surface) {
    const gl = this.gl;
    const w = surface.w * 2, h = surface.h;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.cellTex);
    if (this.cellTexSize[0] !== w || this.cellTexSize[1] !== h) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32UI, w, h, 0, gl.RGBA_INTEGER, gl.UNSIGNED_INT, surface.data);
      this.cellTexSize = [w, h];
    } else {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA_INTEGER, gl.UNSIGNED_INT, surface.data);
    }
    this._uploadedVersion = surface.version;
    this._uploadedSurface = surface;
  }

  render(surface, time = 0) {
    const gl = this.gl;
    if (!this.program || this._builtVersion !== effectsState.version || this._postDirty) {
      try { this._rebuild(false); } catch (e) { console.error('[ascii] shader build failed:', e.message); return; }
    }
    if (surface.w === 0 || surface.h === 0) return;
    if (this._uploadedSurface !== surface || this._uploadedVersion !== surface.version) this._uploadCells(surface);

    const v = this.view;
    gl.viewport(0, 0, v.width, v.height);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    this.program.use();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.atlasTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.cellTex);
    const p = this.program;
    p.setUniformInt('uAtlas', 0);
    p.setUniformInt('uCells', 1);
    p.setUniformInt('uGrid', surface.w, surface.h);
    p.setUniform('uRes', v.width, v.height);
    p.setUniform('uOrigin', v.originX, v.originY);
    p.setUniform('uScale', v.scale);
    p.setUniform('uTime', time);
    p.setUniform('uClear', ...this.clearColor);
    for (const [name, vals] of this.uniforms) {
      if (this._uniformTypes.has(name)) p.setUniform(name, ...vals);
    }
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }
}

