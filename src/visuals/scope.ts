import { program, QUAD_VS, type Program } from './gl';
import { trigger } from './spectrum';

const POINTS = 1024;

/** Each segment of the trace is a quad lit by a Gaussian beam: a slow beam burns brighter than a fast one. */
const BEAM_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a;
layout(location = 1) in vec2 b;
uniform vec2 scale, offset;
uniform float size;
out vec2 local;
out float len;
void main() {
  vec2 d = (b - a) * scale;
  // Measured in units of the canvas height so that the beam is round.
  len = length(d);
  vec2 dir = len > 1e-5 ? d / len : vec2(1.0, 0.0);
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  float along = mix(-size, len + size, corner.x);
  float side = mix(-size, size, corner.y);
  local = vec2(along, side);
  vec2 p = a * scale + dir * along + vec2(-dir.y, dir.x) * side;
  gl_Position = vec4(p, 0.0, 1.0);
  gl_Position.x = p.x * offset.y + offset.x;
}`;

const BEAM_FS = `#version 300 es
precision highp float;
in vec2 local;
in float len;
uniform float size, power;
uniform vec3 tint;
out vec4 color;
float erf(float x) {
  float s = sign(x), a = abs(x);
  x = 1.0 + (0.278393 + (0.230389 + 0.078108 * a * a) * a) * a;
  x *= x;
  return s - s / (x * x);
}
void main() {
  float sigma = size / 3.2;
  float across = exp(-local.y * local.y / (2.0 * sigma * sigma));
  float k = 0.7071 / sigma;
  float along = len < 1e-4 ? exp(-local.x * local.x / (2.0 * sigma * sigma)) / (sigma * 2.5) : (erf(local.x * k) - erf((local.x - len) * k)) * 0.5 / len;
  color = vec4(tint * across * along * power, 1.0);
}`;

const GRID_FS = `#version 300 es
precision highp float;
in vec2 uv;
uniform vec2 size;
uniform float split;
out vec4 color;
float line(float d, float w) { return 1.0 - smoothstep(w, w + 1.0, abs(d)); }
void main() {
  vec2 px = uv * size;
  float x0 = split * size.x;
  float cell = size.y / 8.0;
  vec2 mid = px.x < x0 ? vec2(x0 * 0.5, size.y * 0.5) : vec2(x0 + (size.x - x0) * 0.5, size.y * 0.5);
  vec2 d = px - mid;
  vec2 g = abs(fract(d / cell + 0.5) - 0.5) * cell;
  float a = max(line(g.x, 0.0), line(g.y, 0.0)) * 0.05 + max(line(d.x, 0.0), line(d.y, 0.0)) * 0.1 + line(px.x - x0, 0.5) * 0.12;
  color = vec4(vec3(0.3, 0.9, 0.75) * a, 1.0);
}`;

/** An oscilloscope in two halves: left against right channel, turned 45 degrees so mono is upright; and the waveform. */
export class Scope {
  private readonly beam: Program;
  private readonly grid: Program;
  private readonly vao: WebGLVertexArrayObject;
  private readonly buffer: WebGLBuffer;
  private readonly data = new Float32Array(POINTS * 2);

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.beam = program(gl, BEAM_VS, BEAM_FS);
    this.grid = program(gl, QUAD_VS, GRID_FS);
    this.vao = gl.createVertexArray();
    this.buffer = gl.createBuffer();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    for (const i of [0, 1]) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 2, gl.FLOAT, false, 8, i * 8);
      gl.vertexAttribDivisor(i, 1);
    }
    gl.bindVertexArray(null);
  }

  drawGrid(width: number, height: number) {
    const { gl, grid } = this;
    grid.use();
    gl.uniform2f(grid.u('size'), width, height);
    gl.uniform1f(grid.u('split'), this.split(width / height));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private split(aspect: number) {
    return Math.min(0.5, 1 / aspect);
  }

  /** Adds this frame's beam to the bound target. `dt` evens out the brightness between display rates. */
  drawBeam(l: Float32Array, r: Float32Array, aspect: number, dt: number) {
    const { gl, beam, data } = this;
    const split = this.split(aspect);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    beam.use();
    gl.uniform1f(beam.u('size'), 0.024);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);

    const from = l.length - POINTS;
    for (let i = 0; i < POINTS; i++) {
      const a = l[from + i]!;
      const b = r[from + i]!;
      data[i * 2] = (b - a) * 0.95;
      data[i * 2 + 1] = (a + b) * 0.62;
    }
    this.trace([1, 1], [split - 1, 1 / aspect], 0.0016 * dt * 60, [0.25, 1, 0.68]);

    const at = trigger(l);
    for (let i = 0; i < POINTS; i++) {
      data[i * 2] = (i / (POINTS - 1)) * 2 - 1;
      data[i * 2 + 1] = (l[at + i]! + r[at + i]!) * 0.55;
    }
    const half = (1 - split) * aspect;
    this.trace([half, 1], [split, 1 / aspect], 0.0042 * dt * 60, [1, 0.72, 0.22]);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
  }

  private trace(scale: [number, number], offset: [number, number], power: number, tint: [number, number, number]) {
    const { gl, beam } = this;
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data);
    gl.uniform2f(beam.u('scale'), ...scale);
    gl.uniform2f(beam.u('offset'), ...offset);
    gl.uniform1f(beam.u('power'), power);
    gl.uniform3f(beam.u('tint'), ...tint);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, POINTS - 1);
  }
}
