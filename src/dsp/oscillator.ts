import { Wave } from '../params';
import type { Random } from './math';

const TAU = 2 * Math.PI;
/** Uneven detuning keeps the five saws from beating in step. */
const STACK_TUNE = [0, -1, 0.94, -0.48, 0.55];
const STACK_PAN = [0, -0.9, 0.9, 0.55, -0.55];
const STACK_GAIN = 0.5;

/** Band-limits a unit step at phase 0 (PolyBLEP). */
function blep(p: number, dt: number): number {
  if (p < dt) {
    const t = p / dt;
    return t + t - t * t - 1;
  }
  if (p > 1 - dt) {
    const t = (p - 1) / dt;
    return t * t + t + t + 1;
  }
  return 0;
}

export type OscShape = { pulseWidth: number; spread: number; fmRatio: number; fmIndex: number; width: number };

export class Oscillator {
  private readonly phase = new Float64Array(5);
  private mod = 0;

  start(rnd: Random, wave: number) {
    // Free-running phases for the stack; the others start at zero so that every attack is the same.
    for (let i = 0; i < 5; i++) this.phase[i] = wave === Wave.SuperSaw ? rnd.next() : 0;
    this.mod = 0;
  }

  /** Adds `n` samples at `dt` cycles per sample, with gain `gain` and pan `pan` (-1 to 1). */
  render(wave: number, l: Float32Array, r: Float32Array, n: number, dt: number, gain: number, pan: number, shape: OscShape) {
    if (wave === Wave.SuperSaw) {
      for (let v = 0; v < 5; v++) this.saw(v, l, r, n, dt * (1 + STACK_TUNE[v]! * shape.spread * 0.025), gain * STACK_GAIN, STACK_PAN[v]! * shape.width);
      return;
    }
    if (wave === Wave.Saw) {
      this.saw(0, l, r, n, dt, gain, pan);
      return;
    }
    const gl = gain * (1 - pan);
    const gr = gain * (1 + pan);
    let p = this.phase[0]!;
    let m = this.mod;
    const pw = shape.pulseWidth;
    for (let i = 0; i < n; i++) {
      let y: number;
      if (wave === Wave.Square) {
        let q = p + 1 - pw;
        if (q >= 1) q -= 1;
        // The mean is removed so that pulse-width changes do not thump.
        y = (p < pw ? 1 : -1) + blep(p, dt) - blep(q, dt) - (2 * pw - 1);
        y *= 0.7;
      } else if (wave === Wave.Triangle) {
        y = p < 0.25 ? 4 * p : p < 0.75 ? 2 - 4 * p : 4 * p - 4;
      } else if (wave === Wave.Sine) {
        y = Math.sin(TAU * p);
      } else {
        y = Math.sin(TAU * p + shape.fmIndex * Math.sin(TAU * m));
        m += dt * shape.fmRatio;
        m -= Math.floor(m);
      }
      l[i]! += y * gl;
      r[i]! += y * gr;
      p += dt;
      if (p >= 1) p -= 1;
    }
    this.phase[0] = p;
    this.mod = m;
  }

  private saw(v: number, l: Float32Array, r: Float32Array, n: number, dt: number, gain: number, pan: number) {
    const gl = gain * (1 - pan);
    const gr = gain * (1 + pan);
    let p = this.phase[v]!;
    for (let i = 0; i < n; i++) {
      const y = 2 * p - 1 - blep(p, dt);
      l[i]! += y * gl;
      r[i]! += y * gr;
      p += dt;
      if (p >= 1) p -= 1;
    }
    this.phase[v] = p;
  }
}
