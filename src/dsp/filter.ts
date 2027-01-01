import { softClip } from './math';

/**
 * Four-pole zero-delay ladder with a saturating input. The low-pass is the fourth pole (24 dB/oct); the band-pass
 * and high-pass are mixes of the pole taps, which share the same resonance.
 */
export class Ladder {
  private a = 0;
  private b = 0;
  private c = 0;
  private d = 0;

  reset() {
    this.a = this.b = this.c = this.d = 0;
  }

  /** Filters in place. `g` is tan(pi * cutoff / rate), sliding from g0 to g1; `k` is feedback, self-oscillating at 4. */
  process(buf: Float32Array, n: number, type: number, g0: number, g1: number, k: number) {
    let { a, b, c, d } = this;
    const dg = (g1 - g0) / n;
    // Feedback drains the pass-band, so put part of it back.
    const makeup = 1 + k * 0.35;
    for (let i = 0, g = g0; i < n; i++, g += dg) {
      const h = 1 / (1 + g);
      const G = g * h;
      const s = h * (G * (G * (G * a + b) + c) + d);
      const u = softClip((buf[i]! * makeup - k * s) / (1 + k * G * G * G * G));
      const v1 = G * (u - a), y1 = v1 + a;
      a = y1 + v1;
      const v2 = G * (y1 - b), y2 = v2 + b;
      b = y2 + v2;
      const v3 = G * (y2 - c), y3 = v3 + c;
      c = y3 + v3;
      const v4 = G * (y3 - d), y4 = v4 + d;
      d = y4 + v4;
      buf[i] = type === 0 ? y4 : type === 1 ? 4 * (y2 - 2 * y3 + y4) : u - 4 * (y1 + y3) + 6 * y2 + y4;
    }
    this.a = a;
    this.b = b;
    this.c = c;
    this.d = d;
  }
}

/** Two-pole state-variable filter for the drums: read `low`, `band` or `high` after `step`. */
export class Svf {
  low = 0;
  band = 0;
  high = 0;
  private s1 = 0;
  private s2 = 0;
  private g = 0;
  private r = 0;
  private h = 0;
  constructor(private readonly sampleRate: number) {}
  set(hz: number, q: number) {
    this.g = Math.tan(Math.PI * Math.min(hz / this.sampleRate, 0.47));
    this.r = 1 / q;
    this.h = 1 / (1 + this.r * this.g + this.g * this.g);
  }
  step(x: number) {
    const { g } = this;
    this.high = (x - (this.r + g) * this.s1 - this.s2) * this.h;
    this.band = g * this.high + this.s1;
    this.s1 = g * this.high + this.band;
    this.low = g * this.band + this.s2;
    this.s2 = g * this.band + this.low;
  }
}
