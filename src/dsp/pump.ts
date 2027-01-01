/** A kick pushes the synths down, and they swell back over this many beats. */
export const PUMP_BEATS = 1;
/** Time constant of the way down, in seconds: fast enough to clear the kick, slow enough not to click. */
const ATTACK = 0.002;

/** Depth of the dip, 1 to 0, so many beats after a kick. */
export const pumpCurve = (beats: number) => (beats < 0 || beats >= PUMP_BEATS ? 0 : (1 - beats / PUMP_BEATS) ** 2);

/** The same curve one sample at a time, rounded off at the kick. */
export class Pump {
  private beats = PUMP_BEATS;
  private depth = 0;
  private readonly attack: number;

  constructor(private readonly sampleRate: number) {
    this.attack = 1 - Math.exp(-1 / (ATTACK * sampleRate));
  }

  kick() {
    this.beats = 0;
  }

  next(bpm: number): number {
    const target = pumpCurve(this.beats);
    if (target > 0) this.beats += bpm / 60 / this.sampleRate;
    else if (this.depth < 1e-6) return (this.depth = 0);
    return (this.depth += (target - this.depth) * this.attack);
  }
}
