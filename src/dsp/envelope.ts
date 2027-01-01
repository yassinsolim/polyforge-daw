/**
 * Analog-style ADSR. Attack charges towards an overshoot target and reaches 1 after `a` seconds,
 * decay falls 60 dB of the way to the sustain level in `d`, and release reaches zero `r` seconds after full level.
 */
export type Adsr = { a: number; d: number; s: number; r: number };

const OVERSHOOT = 1.3;
const ATTACK = Math.log(OVERSHOOT / (OVERSHOOT - 1));
const DECAY = Math.log(1000);
const UNDERSHOOT = 0.001;
const RELEASE = Math.log((1 + UNDERSHOOT) / UNDERSHOOT);

/** The level `t` seconds after the key went down, for a key held `gate` seconds. */
export function adsrLevel(env: Adsr, t: number, gate = Infinity): number {
  if (t <= 0) return 0;
  if (t > gate) {
    const from = adsrLevel(env, gate);
    return Math.max(0, (from + UNDERSHOOT) * Math.exp((-RELEASE * (t - gate)) / env.r) - UNDERSHOOT);
  }
  if (t < env.a) return OVERSHOOT * (1 - Math.exp((-ATTACK * t) / env.a));
  return env.s + (1 - env.s) * Math.exp((-DECAY * (t - env.a)) / env.d);
}

const enum Stage { Idle, Attack, Decay, Release }

/** The same curve one sample at a time. A retrigger continues from the current level, so it never clicks. */
export class Envelope {
  level = 0;
  private stage: Stage = Stage.Idle;
  private before: Stage = Stage.Idle;
  private ca = 0;
  private cd = 0;
  private cr = 0;
  private sustain = 0;

  set(a: number, d: number, s: number, r: number, sampleRate: number) {
    this.ca = Math.exp(-ATTACK / (a * sampleRate));
    this.cd = Math.exp(-DECAY / (d * sampleRate));
    this.cr = Math.exp(-RELEASE / (r * sampleRate));
    this.sustain = s;
  }
  get active() {
    return this.stage !== Stage.Idle;
  }
  on() {
    this.stage = Stage.Attack;
  }
  off() {
    if (this.stage === Stage.Idle || this.stage === Stage.Release) return;
    this.before = this.stage;
    this.stage = Stage.Release;
  }
  /** Takes back a release, as if the key had stayed down. */
  resume() {
    if (this.stage === Stage.Release) this.stage = this.before;
  }
  next(): number {
    switch (this.stage) {
      case Stage.Idle:
        return 0;
      case Stage.Attack:
        this.level = OVERSHOOT + (this.level - OVERSHOOT) * this.ca;
        if (this.level >= 1) {
          this.level = 1;
          this.stage = Stage.Decay;
        }
        break;
      case Stage.Decay:
        this.level = this.sustain + (this.level - this.sustain) * this.cd;
        break;
      case Stage.Release:
        this.level = -UNDERSHOOT + (this.level + UNDERSHOOT) * this.cr;
        if (this.level <= 0) {
          this.level = 0;
          this.stage = Stage.Idle;
        }
    }
    return this.level;
  }
}
