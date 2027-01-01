import type { TrackParams } from '../params';
import { ACCENT } from '../song';
import { Svf } from './filter';
import { Random, softClip } from './math';

const TAU = 2 * Math.PI;
/** Decay knob to a multiplier of each drum's own length: 0.3x to 3.3x, 1x in the middle. */
const stretch = (knob: number) => 3.3 ** (knob * 2 - 1);

/** Exponential decay, 60 dB in `seconds`. */
class Decay {
  v = 0;
  private c = 0;
  constructor(private readonly sr: number) {}
  hit(level: number, seconds: number) {
    this.v = level;
    this.c = Math.exp(-6.908 / (seconds * this.sr));
  }
  next() {
    const v = this.v;
    this.v *= this.c;
    return v;
  }
}

abstract class Drum {
  protected accent = 0;
  private live = false;
  private last = 0;
  private click = 0;
  constructor(protected readonly sr: number, protected readonly rnd: Random) {}

  hit(vel: number, p: TrackParams) {
    // The cut-off old hit fades out in a few milliseconds instead of clicking.
    this.click = this.live ? this.last : 0;
    this.accent = vel * 127 >= ACCENT ? 1 : 0;
    this.live = true;
    this.start(vel, p, 2 ** (p.tune / 12), stretch(p.decay));
  }
  get active() {
    return this.live;
  }
  next(): number {
    const y = this.tick() + this.click;
    this.click *= 0.985;
    this.last = y;
    if (this.loudness() < 0.0002 && Math.abs(this.click) < 0.0002) this.live = false;
    return y;
  }
  protected abstract start(vel: number, p: TrackParams, tune: number, len: number): void;
  protected abstract tick(): number;
  protected abstract loudness(): number;
  /** Fades the drum out: a closed hat stops the open one. */
  choke() {}
}

/** Sine with a two-stage pitch drop, a noise click and saturation. */
class Kick extends Drum {
  private readonly amp = new Decay(this.sr);
  private readonly drop = new Decay(this.sr);
  private readonly sag = new Decay(this.sr);
  private readonly tick0 = new Decay(this.sr);
  private phase = 0;
  private hz = 0;
  private drive = 1;
  protected start(vel: number, p: TrackParams, tune: number, len: number) {
    this.phase = 0;
    this.hz = 47 * tune;
    this.drive = 1 + p.tone * 4 + this.accent;
    this.amp.hit(vel, 0.62 * len);
    this.drop.hit(4.6, 0.055);
    this.sag.hit(0.55, 0.28);
    this.tick0.hit(0.25 + 0.35 * p.tone, 0.008);
  }
  protected tick() {
    this.phase += (this.hz * (1 + this.drop.next() + this.sag.next())) / this.sr;
    const body = Math.sin(TAU * this.phase);
    const x = body + this.tick0.next() * this.rnd.bipolar();
    return (softClip(x * this.drive) / softClip(this.drive)) * this.amp.next();
  }
  protected loudness() {
    return this.amp.v;
  }
}

/** Two detuned shell modes and high-passed wires. */
class Snare extends Drum {
  private readonly body = new Decay(this.sr);
  private readonly wires = new Decay(this.sr);
  private readonly bend = new Decay(this.sr);
  private readonly hp = new Svf(this.sr);
  private a = 0;
  private b = 0;
  private hz = 0;
  protected start(vel: number, p: TrackParams, tune: number, len: number) {
    this.a = this.b = 0;
    this.hz = 182 * tune;
    this.hp.set(1500 + 900 * this.accent, 0.8);
    this.body.hit(vel * (1 - p.tone * 0.5), 0.15 * len);
    this.wires.hit(vel * (0.3 + p.tone * 0.8), (0.19 + 0.04 * this.accent) * len);
    this.bend.hit(0.7, 0.03);
  }
  protected tick() {
    const f = (this.hz * (1 + this.bend.next())) / this.sr;
    this.a += f;
    this.b += f * 1.81;
    this.hp.step(this.rnd.bipolar());
    return softClip((Math.sin(TAU * this.a) + 0.5 * Math.sin(TAU * this.b)) * this.body.next() * 1.1 + this.hp.high * this.wires.next());
  }
  protected loudness() {
    return Math.max(this.body.v, this.wires.v);
  }
}

/** Four quick band-passed bursts, then a tail. */
class Clap extends Drum {
  private readonly env = new Decay(this.sr);
  private readonly bp = new Svf(this.sr);
  private readonly hp = new Svf(this.sr);
  private n = 0;
  private burst = 0;
  private vel = 0;
  private tail = 0;
  private readonly gap = Math.round(this.sr * 0.0105);
  protected start(vel: number, p: TrackParams, tune: number, len: number) {
    this.n = this.burst = 0;
    this.vel = vel;
    this.tail = 0.24 * len;
    this.bp.set(1150 * tune * (0.8 + p.tone * 0.5), 1.5);
    this.hp.set(500, 0.7);
    this.env.hit(vel, 0.022);
  }
  protected tick() {
    if (++this.n === this.gap && this.burst < 3) {
      this.n = 0;
      this.burst++;
      if (this.burst < 3) this.env.hit(this.vel, 0.022);
      else this.env.hit(this.vel * 0.9, this.tail);
    }
    this.bp.step(this.rnd.bipolar());
    this.hp.step(this.bp.band);
    return softClip(this.hp.high * 1.9 * this.env.next());
  }
  protected loudness() {
    return this.burst < 3 ? 1 : this.env.v;
  }
}

/** Six square oscillators at clashing ratios, ring-modulated in pairs: the metal behind hats and cymbals. */
class Metal {
  private static readonly HZ = [205.3, 304.4, 369.6, 522.7, 540, 800];
  private readonly phase = new Float64Array(6);
  private readonly sq = new Float64Array(6);
  constructor(private readonly sr: number) {}
  next(tune: number): number {
    for (let i = 0; i < 6; i++) {
      let p = this.phase[i]! + (Metal.HZ[i]! * tune) / this.sr;
      if (p >= 1) p -= 1;
      this.phase[i] = p;
      this.sq[i] = p < 0.5 ? 1 : -1;
    }
    const s = this.sq;
    return (s[0]! * s[3]! + s[1]! * s[4]! + s[2]! * s[5]! + 0.5 * (s[3]! + s[4]! + s[5]!)) * 0.25;
  }
}

class Hat extends Drum {
  private readonly env = new Decay(this.sr);
  private readonly metal = new Metal(this.sr);
  private readonly bp = new Svf(this.sr);
  private readonly hp = new Svf(this.sr);
  private tune = 1;
  constructor(sr: number, rnd: Random, private readonly seconds: number) {
    super(sr, rnd);
  }
  protected start(vel: number, p: TrackParams, tune: number, len: number) {
    this.tune = tune * 1.6;
    this.bp.set(9200 + 1200 * this.accent, 0.9);
    this.hp.set(5200 + p.tone * 4200, 0.8);
    this.env.hit(vel, this.seconds * len);
  }
  protected tick() {
    this.bp.step(this.metal.next(this.tune) + 0.35 * this.rnd.bipolar());
    this.hp.step(this.bp.band);
    return this.hp.high * 2.1 * this.env.next();
  }
  protected loudness() {
    return this.env.v;
  }
  override choke() {
    if (this.env.v > 0.0002) this.env.hit(this.env.v, 0.02);
  }
}

/** Two struck modes, multiplied, through a high-pass. */
class Rimshot extends Drum {
  private readonly env = new Decay(this.sr);
  private readonly hp = new Svf(this.sr);
  private a = 0;
  private b = 0;
  private f = 1;
  private mix = 0;
  protected start(vel: number, p: TrackParams, tune: number, len: number) {
    this.a = this.b = 0;
    this.f = tune;
    this.mix = p.tone;
    this.hp.set(420, 0.8);
    this.env.hit(vel, 0.055 * len);
  }
  protected tick() {
    this.a += (455 * this.f) / this.sr;
    this.b += (1667 * this.f) / this.sr;
    const x = Math.sin(TAU * this.a);
    const y = Math.sin(TAU * this.b);
    this.hp.step(softClip((x + y * (0.5 + this.mix) + x * y) * 1.6));
    return this.hp.high * 1.1 * this.env.next();
  }
  protected loudness() {
    return this.env.v;
  }
}

class Tom extends Drum {
  private readonly env = new Decay(this.sr);
  private readonly bend = new Decay(this.sr);
  private readonly skin = new Decay(this.sr);
  private readonly lp = new Svf(this.sr);
  private phase = 0;
  private hz = 0;
  protected start(vel: number, p: TrackParams, tune: number, len: number) {
    this.phase = 0;
    this.hz = 112 * tune;
    this.lp.set(900 + 2500 * p.tone, 0.7);
    this.env.hit(vel, 0.38 * len);
    this.bend.hit(0.75, 0.12);
    this.skin.hit(vel * (0.15 + 0.4 * p.tone), 0.07);
  }
  protected tick() {
    this.phase += (this.hz * (1 + this.bend.next())) / this.sr;
    this.lp.step(this.rnd.bipolar());
    return softClip(Math.sin(TAU * this.phase) * 1.3 * this.env.next() + this.lp.low * this.skin.next());
  }
  protected loudness() {
    return this.env.v;
  }
}

/** Metal and noise with a slow shimmer; short decay makes it a ride. */
class Crash extends Drum {
  private readonly env = new Decay(this.sr);
  private readonly splash = new Decay(this.sr);
  private readonly metal = new Metal(this.sr);
  private readonly hp = new Svf(this.sr);
  private readonly bp = new Svf(this.sr);
  private tune = 1;
  private noise = 0;
  protected start(vel: number, p: TrackParams, tune: number, len: number) {
    this.tune = tune * 1.27;
    this.noise = 0.3 + 0.7 * p.tone;
    this.hp.set(3000, 0.7);
    this.bp.set(6200 * tune, 0.7);
    this.env.hit(vel * 0.6, 1.7 * len);
    this.splash.hit(vel * 0.5, 0.35 * len);
  }
  protected tick() {
    this.bp.step(this.metal.next(this.tune) + this.noise * this.rnd.bipolar());
    this.hp.step(this.bp.band);
    return this.hp.high * 1.5 * (this.env.next() + this.splash.next());
  }
  protected loudness() {
    return this.env.v;
  }
}

const CLOSED = 3;
const OPEN = 4;
/** Brings the eight drums to a balanced mix with every Level knob at the same place. */
const TRIM = [0.64, 0.66, 0.78, 0.8, 0.62, 0.55, 0.66, 0.5];

export class DrumKit {
  private duck = 0;
  private ducked = 0;
  private readonly duckFall: number;
  private readonly drums: Drum[];
  private readonly gains: number[];
  private params: TrackParams[];
  private on: boolean[];

  constructor(sampleRate: number, params: TrackParams[], on: boolean[], seed = 77) {
    const rnd = new Random(seed);
    this.drums = [
      new Kick(sampleRate, rnd), new Snare(sampleRate, rnd), new Clap(sampleRate, rnd),
      new Hat(sampleRate, rnd, 0.075), new Hat(sampleRate, rnd, 0.42),
      new Rimshot(sampleRate, rnd), new Tom(sampleRate, rnd), new Crash(sampleRate, rnd),
    ];
    this.params = params;
    this.on = on;
    this.gains = params.map((p, i) => (on[i] ? p.level : 0));
    this.duckFall = Math.exp(-1 / (0.11 * sampleRate));
  }

  set(params: TrackParams[], on: boolean[]) {
    this.params = params;
    this.on = on;
  }

  hit(track: number, vel: number) {
    const drum = this.drums[track];
    if (!drum) return;
    drum.hit(vel, this.params[track]!);
    if (track === CLOSED) this.drums[OPEN]!.choke();
    if (track === 0 && this.on[0]) this.duck = 1;
  }

  render(outL: Float32Array, outR: Float32Array, at: number, n: number) {
    for (let t = 0; t < this.drums.length; t++) {
      const drum = this.drums[t]!;
      const p = this.params[t]!;
      const target = this.on[t] ? p.level : 0;
      if (!drum.active) {
        this.gains[t] = target;
        continue;
      }
      const l = TRIM[t]! * Math.min(1, 1 - p.pan);
      const r = TRIM[t]! * Math.min(1, 1 + p.pan);
      let g = this.gains[t]!;
      for (let i = at; i < at + n; i++) {
        g += (target - g) * 0.004;
        const y = drum.next() * g;
        outL[i]! += y * l;
        outR[i]! += y * r;
      }
      this.gains[t] = g;
    }
  }

  /** Duck envelope for the synths: rises to 1 within a few milliseconds of a kick, then falls. */
  nextDuck(): number {
    this.duck *= this.duckFall;
    return (this.ducked += (this.duck - this.ducked) * 0.01);
  }
}
