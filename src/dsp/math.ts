export const midiToHz = (note: number) => 440 * 2 ** ((note - 69) / 12);

/** Padé tanh: within 2.5% of Math.tanh, and exactly +-1 from |x| = 3. */
export function softClip(x: number): number {
  if (x >= 3) return 1;
  if (x <= -3) return -1;
  const x2 = x * x;
  return (x * (27 + x2)) / (27 + 9 * x2);
}

/** Seeded xorshift32, so that a render is repeatable. Returns [0, 1). */
export class Random {
  private s: number;
  constructor(seed: number) {
    this.s = seed | 0 || 1;
  }
  next(): number {
    let s = this.s;
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    this.s = s;
    return (s >>> 0) / 4294967296;
  }
  bipolar(): number {
    return this.next() * 2 - 1;
  }
}

/** Pink noise: Paul Kellet's three-pole filter of white noise. */
export class Pink {
  private a = 0;
  private b = 0;
  private c = 0;
  next(white: number): number {
    this.a = 0.99765 * this.a + white * 0.099046;
    this.b = 0.963 * this.b + white * 0.2965164;
    this.c = 0.57 * this.c + white * 1.0526913;
    return (this.a + this.b + this.c + white * 0.1848) * 0.25;
  }
}
