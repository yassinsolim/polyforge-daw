import { program, QUAD_VS, Target, type Program } from './gl';
import { Scope } from './scope';
import { Terrain } from './terrain';

export type VisualMode = 'terrain' | 'scope';
export type AudioTap = { spectrum: AnalyserNode; scope: [AnalyserNode, AnalyserNode] };

const BLUR_FS = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D source;
uniform vec2 step_;
uniform float cut;
out vec4 color;
vec3 tap(float i) { return max(texture(source, uv + step_ * i).rgb - cut, 0.0); }
void main() {
  vec3 c = tap(0.0) * 0.227;
  c += (tap(1.385) + tap(-1.385)) * 0.316;
  c += (tap(3.231) + tap(-3.231)) * 0.0703;
  color = vec4(c, 1.0);
}`;

const FINAL_FS = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D scene, bloom;
uniform float rows, glow;
out vec4 color;
void main() {
  vec3 c = texture(scene, uv).rgb + texture(bloom, uv).rgb * glow;
  c = 1.0 - exp(-c * 1.5);
  c *= 0.93 + 0.07 * sin(uv.y * rows * 3.14159);
  vec2 d = uv - 0.5;
  c *= 1.0 - dot(d, d) * 0.55;
  color = vec4(c, 1.0);
}`;

/** Uses up the phosphor's light: what is in the target fades by a constant factor. */
const FADE_FS = `#version 300 es
precision highp float;
uniform float keep;
out vec4 color;
void main() { color = vec4(vec3(0.0), keep); }`;

class Renderer {
  private readonly scene: Target;
  private readonly phosphor: Target;
  private readonly bloom: [Target, Target];
  private readonly blur: Program;
  private readonly final: Program;
  private readonly fade: Program;
  private readonly terrain: Terrain;
  private readonly scope: Scope;
  private readonly db = new Float32Array(2048);
  private readonly l = new Float32Array(2048);
  private readonly r = new Float32Array(2048);

  constructor(private readonly gl: WebGL2RenderingContext) {
    const float = gl.getExtension('EXT_color_buffer_float') !== null || gl.getExtension('EXT_color_buffer_half_float') !== null;
    this.scene = new Target(gl, float, true);
    this.phosphor = new Target(gl, float);
    this.bloom = [new Target(gl, float), new Target(gl, float)];
    this.blur = program(gl, QUAD_VS, BLUR_FS);
    this.final = program(gl, QUAD_VS, FINAL_FS);
    this.fade = program(gl, QUAD_VS, FADE_FS);
    this.terrain = new Terrain(gl);
    this.scope = new Scope(gl);
  }

  draw(mode: VisualMode, tap: AudioTap | null, dt: number) {
    const { gl } = this;
    const { width, height } = gl.canvas;
    const aspect = width / height;
    this.scene.resize(width, height);
    this.phosphor.resize(width, height);
    for (const t of this.bloom) t.resize(Math.max(1, width >> 2), Math.max(1, height >> 2));

    if (tap) tap.spectrum.getFloatFrequencyData(this.db);
    this.terrain.push(tap && this.db, tap?.spectrum.context.sampleRate ?? 48000, dt);

    let source = this.scene;
    if (mode === 'terrain') {
      this.scene.bind();
      this.terrain.draw(aspect);
    } else {
      source = this.phosphor;
      this.phosphor.bind();
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ZERO, gl.SRC_ALPHA);
      this.fade.use();
      gl.uniform1f(this.fade.u('keep'), 0.045 ** (dt / 0.16));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (tap) {
        tap.scope[0].getFloatTimeDomainData(this.l);
        tap.scope[1].getFloatTimeDomainData(this.r);
      }
      this.scope.drawBeam(this.l, this.r, aspect, Math.min(dt, 0.05));
    }

    gl.activeTexture(gl.TEXTURE0);
    this.blur.use();
    gl.uniform1i(this.blur.u('source'), 0);
    const [a, b] = this.bloom;
    const pass = (from: Target, to: Target, x: number, y: number, cut: number) => {
      to.bind();
      gl.bindTexture(gl.TEXTURE_2D, from.texture);
      gl.uniform2f(this.blur.u('step_'), x / to.width, y / to.height);
      gl.uniform1f(this.blur.u('cut'), cut);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    pass(source, a, 1, 0, mode === 'terrain' ? 0.3 : 0);
    pass(a, b, 0, 1, 0);
    pass(b, a, 2, 0, 0);
    pass(a, b, 0, 2, 0);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    this.final.use();
    gl.bindTexture(gl.TEXTURE_2D, source.texture);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, b.texture);
    gl.uniform1i(this.final.u('scene'), 0);
    gl.uniform1i(this.final.u('bloom'), 1);
    gl.uniform1f(this.final.u('rows'), height / 2);
    gl.uniform1f(this.final.u('glow'), mode === 'terrain' ? 0.7 : 0.9);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE0);
    if (mode === 'scope') {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      this.scope.drawGrid(width, height);
      gl.disable(gl.BLEND);
    }
  }
}

/** Owns the canvas: size, frame rate and a lost GPU context. */
export class Visualizer {
  mode: VisualMode = 'terrain';
  /** Smoothed frames per second. */
  fps = 0;
  private readonly gl: WebGL2RenderingContext | null;
  private renderer: Renderer | null = null;
  private last = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' });
    if (!this.gl) return;
    this.renderer = new Renderer(this.gl);
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.renderer = null;
    });
    canvas.addEventListener('webglcontextrestored', () => (this.renderer = new Renderer(this.gl!)));
  }

  get supported() {
    return this.gl !== null;
  }

  frame(now: number, tap: AudioTap | null) {
    const dt = this.last ? Math.min((now - this.last) / 1000, 0.25) : 1 / 60;
    this.last = now;
    if (dt > 0) this.fps += (1 / dt - this.fps) * (this.fps ? 0.05 : 1);
    if (!this.renderer) return;
    const scale = Math.min(devicePixelRatio, 2);
    const width = Math.max(1, Math.round(this.canvas.clientWidth * scale));
    const height = Math.max(1, Math.round(this.canvas.clientHeight * scale));
    if (this.canvas.width !== width || this.canvas.height !== height) Object.assign(this.canvas, { width, height });
    this.renderer.draw(this.mode, tap, dt);
  }
}
