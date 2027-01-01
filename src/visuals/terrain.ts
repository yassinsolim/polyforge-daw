import { bands } from './spectrum';
import { program, type Program } from './gl';

const COLS = 192;
const ROWS = 110;
/** One ridge is added per 1/60 s whatever the display's rate. */
const ROW_SECONDS = 1 / 60;

const VS = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D history;
uniform int head;
uniform float slide, aspect;
out float vHeight;
out float vRow;
out float vCol;
const int COLS = ${COLS};
const int ROWS = ${ROWS};
float level(int col, int row) {
  return texelFetch(history, ivec2(clamp(col, 0, COLS - 1), (head - min(row, ROWS - 1) + ROWS * 2) % ROWS), 0).r;
}
void main() {
  int col = gl_VertexID >> 1;
  int edge = gl_VertexID & 1;
  // Strip 0 is the cut front face; strip n joins ridge n-1 to ridge n.
  int row = max(0, gl_InstanceID - 1 + edge);
  bool skirt = gl_InstanceID == 0 && edge == 0;
  float h = skirt ? 0.0 : level(col, row) * 0.5 + 0.25 * (level(col - 1, row) + level(col + 1, row));
  h = pow(h, 1.7);
  vHeight = h;
  vRow = float(row);
  vCol = float(col);
  float depth = row == 0 ? 0.0 : (float(row) + slide) / float(ROWS);
  float x = (float(col) / float(COLS - 1) - 0.5) * 4.3;
  float y = skirt ? -0.06 : h * 1.1;
  float z = depth * 4.6;
  // Camera above the front edge, tilted down.
  vec3 p = vec3(x, y - 1.2, z + 1.25);
  float c = 0.921, s = 0.389;
  p = vec3(p.x, p.y * c + p.z * s, p.z * c - p.y * s);
  float f = 1.5;
  float fx = f / max(aspect, 1.2) * 1.05;
  gl_Position = vec4(p.x * fx, p.y * f - 0.06, (p.z - 1.0) * 0.5, p.z);
}`;

const FS = `#version 300 es
precision highp float;
in float vHeight;
in float vRow;
in float vCol;
out vec4 color;
const float ROWS = ${ROWS.toFixed(1)};
vec3 ramp(float t) {
  vec3 a = vec3(0.03, 0.22, 0.24), b = vec3(0.10, 0.86, 0.68), c = vec3(1.0, 0.78, 0.22), d = vec3(1.0, 0.30, 0.13);
  return t < 0.3 ? mix(a, b, t / 0.3) : t < 0.62 ? mix(b, c, (t - 0.3) / 0.32) : mix(c, d, min(1.0, (t - 0.62) / 0.3));
}
float grid(float x, float width) {
  float w = fwidth(x);
  return (1.0 - smoothstep(width * w, (width + 1.0) * w, abs(fract(x + 0.5) - 0.5))) * clamp(1.0 - (w - 0.35) * 2.0, 0.25, 1.0);
}
void main() {
  float far = vRow / ROWS;
  vec3 tint = ramp(vHeight);
  float ridge = grid(vRow / 2.0, 0.5);
  float rib = grid(vCol / 8.0, 0.2) * 0.3;
  float glow = 0.3 + vHeight * 1.7;
  vec3 c = vec3(0.012, 0.028, 0.032) + tint * (0.05 + vHeight * 0.22);
  c += tint * max(ridge, rib) * glow;
  c *= mix(1.0, 0.1, smoothstep(0.1, 1.0, far));
  color = vec4(c, 1.0);
}`;

/** The spectrum as a landscape: pitch runs left to right, loudness is height, and time flows away from the viewer. */
export class Terrain {
  private readonly prog: Program;
  private readonly texture: WebGLTexture;
  private readonly row = new Uint8Array(COLS);
  private head = 0;
  private clock = 0;

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.prog = program(gl, VS, FS);
    this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, COLS, ROWS, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array(COLS * ROWS));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  }

  push(db: Float32Array | null, sampleRate: number, dt: number) {
    const { gl } = this;
    if (db) bands(db, sampleRate, this.row);
    else this.row.fill(0);
    this.clock = Math.min(this.clock + dt, ROW_SECONDS * 20);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    for (; this.clock >= ROW_SECONDS; this.clock -= ROW_SECONDS) {
      this.head = (this.head + 1) % ROWS;
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, this.head, COLS, 1, gl.RED, gl.UNSIGNED_BYTE, this.row);
    }
  }

  draw(aspect: number) {
    const { gl, prog } = this;
    gl.clearColor(0.008, 0.02, 0.024, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    prog.use();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.uniform1i(prog.u('history'), 0);
    gl.uniform1i(prog.u('head'), this.head);
    gl.uniform1f(prog.u('slide'), this.clock / ROW_SECONDS);
    gl.uniform1f(prog.u('aspect'), aspect);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, COLS * 2, ROWS);
    gl.disable(gl.DEPTH_TEST);
  }
}
