import { clamp, DIVISION_BEATS, Wave, type Patch } from '../params';
import type { Slide } from './engine';
import { Envelope } from './envelope';
import { Ladder } from './filter';
import { midiToHz, Pink, Random } from './math';
import { Oscillator, type OscShape } from './oscillator';

export const VOICES = 8;
/** Pitch, filter and LFO are updated once per this many samples. */
const CONTROL = 16;
const VOICE_GAIN = 0.2;
/** A slide takes this long, in seconds, or the Glide knob's time if that is longer. */
const SLIDE_TIME = 0.08;
/** A note ended by less than this, in seconds, can still be tied to the next. */
const TIE_WINDOW = 0.005;
/** How far a full filter accent opens the filter, in octaves. */
const ACCENT_OCTAVES = 4;

/** Continuous parameters glide to a new value instead of jumping. */
const SMOOTHED = ['osc1Level', 'osc2Level', 'pulseWidth', 'spread', 'fmRatio', 'fmAmount', 'sub', 'noise', 'reso', 'envAmount', 'keyTrack', 'lfoDepth', 'width', 'level'] as const;

const left = new Float32Array(CONTROL);
const right = new Float32Array(CONTROL);
const shape: OscShape = { pulseWidth: 0, spread: 0, fmRatio: 0, fmIndex: 0, width: 0 };

class Voice {
  id = 0;
  note = 0;
  age = 0;
  held = false;
  readonly amp = new Envelope();
  private readonly filterEnv = new Envelope();
  private readonly osc1 = new Oscillator();
  private readonly osc2 = new Oscillator();
  private readonly filterL = new Ladder();
  private readonly filterR = new Ladder();
  private readonly pink = new Pink();
  private pitch = 0;
  private vel = 0;
  private velTarget = 0;
  private subPhase = 0;
  private g = -1;
  private sliding = false;
  /** Samples since the key was let go. */
  private released = 0;

  constructor(private readonly sampleRate: number, private readonly rnd: Random) {}

  /** Still sounding at the level it was let go at, so the next note can carry it on. */
  get tieable() {
    return this.amp.active && (this.held || this.released < TIE_WINDOW * this.sampleRate);
  }

  start(id: number, note: number, vel: number, patch: Patch, legato: boolean, from: number, slide = false) {
    const fresh = !this.amp.active;
    this.id = id;
    this.note = note;
    this.held = true;
    this.sliding = slide;
    this.velTarget = vel;
    if (legato) {
      this.amp.resume();
      this.filterEnv.resume();
      return;
    }
    this.vel = vel;
    this.pitch = (slide || patch.glide > 0.002) && from >= 0 ? from : note;
    if (fresh) {
      this.osc1.start(this.rnd, patch.osc1Wave);
      this.osc2.start(this.rnd, patch.osc2Wave);
      this.filterL.reset();
      this.filterR.reset();
      this.subPhase = 0;
      this.g = -1;
    }
    this.configure(patch);
    this.filterEnv.on();
    this.amp.on();
  }

  configure(p: Patch) {
    this.amp.set(p.ampA, p.ampD, p.ampS, p.ampR, this.sampleRate);
    this.filterEnv.set(p.filterA, p.filterD, p.filterS, p.filterR, this.sampleRate);
  }

  stop() {
    this.held = false;
    this.released = 0;
    this.amp.off();
    this.filterEnv.off();
  }

  render(p: Patch, cutoffOct: number, lfo: number, bend: number, outL: Float32Array, outR: Float32Array, at: number, n: number) {
    const sr = this.sampleRate;
    if (!this.held) this.released += n;
    const glide = this.sliding ? Math.max(p.glide, SLIDE_TIME) : p.glide;
    this.pitch += (this.note - this.pitch) * (1 - Math.exp((-n * 4) / (glide * sr)));
    this.vel += (this.velTarget - this.vel) * 0.05;
    const vibrato = p.lfoDest === 1 ? lfo * p.lfoDepth * p.lfoDepth * 2 : 0;
    const pitch = this.pitch + bend + vibrato;
    const dt = midiToHz(pitch) / sr;
    const amp0 = this.amp.level;

    shape.pulseWidth = p.pulseWidth;
    shape.spread = p.spread;
    shape.fmRatio = p.fmRatio;
    // The modulator follows the note's loudness: bright strike, pure tail.
    shape.fmIndex = p.fmAmount * 8 * (0.15 + 0.85 * amp0 * amp0) * (0.4 + 0.6 * this.vel);
    shape.width = p.width;

    left.fill(0, 0, n);
    right.fill(0, 0, n);
    const limit = (x: number) => Math.min(x, 0.45);
    if (p.osc1Level > 0.001) {
      this.osc1.render(p.osc1Wave, left, right, n, limit(dt * 2 ** (p.osc1Oct + p.osc1Semi / 12 + p.osc1Fine / 1200)), p.osc1Level * 0.5, -p.width * 0.5, shape);
    }
    if (p.osc2Level > 0.001) {
      this.osc2.render(p.osc2Wave, left, right, n, limit(dt * 2 ** (p.osc2Oct + p.osc2Semi / 12 + p.osc2Fine / 1200)), p.osc2Level * 0.5, p.width * 0.5, shape);
    }
    if (p.sub > 0.001) {
      let q = this.subPhase;
      for (let i = 0; i < n; i++) {
        const y = Math.sin(2 * Math.PI * q) * p.sub * 0.8;
        left[i]! += y;
        right[i]! += y;
        q += dt * 0.5;
        if (q >= 1) q -= 1;
      }
      this.subPhase = q;
    }
    if (p.noise > 0.001) {
      for (let i = 0; i < n; i++) {
        const w = this.rnd.bipolar();
        const y = (p.noiseColor ? this.pink.next(w) : w) * p.noise * 0.5;
        left[i]! += y;
        right[i]! += y;
      }
    }

    let env = 0;
    for (let i = 0; i < n; i++) env = this.filterEnv.next();
    const oct = cutoffOct + p.envAmount * 7 * env * (0.55 + 0.45 * this.vel) + (p.keyTrack * (pitch - 60)) / 12 + (p.lfoDest === 0 ? lfo * p.lfoDepth * 3 : 0);
    const g = Math.tan(Math.PI * clamp(2 ** oct / sr, 0.0004, 0.45));
    const g0 = this.g < 0 ? g : this.g;
    const k = p.reso * 3.95;
    this.filterL.process(left, n, p.filterType, g0, g, k);
    this.filterR.process(right, n, p.filterType, g0, g, k);
    this.g = g;

    const tremolo = p.lfoDest === 2 ? 1 - p.lfoDepth * (0.5 - 0.5 * lfo) : 1;
    const gain = VOICE_GAIN * tremolo * 2 * p.level * p.level * (0.25 + 0.75 * this.vel) * 1.4;
    for (let i = 0; i < n; i++) {
      const e = this.amp.next() * gain;
      outL[at + i]! += left[i]! * e;
      outR[at + i]! += right[i]! * e;
    }
  }
}

type Held = { id: number; note: number; vel: number };

/** One synth part: eight voices, a shared LFO, and mono mode with legato slides. */
export class Synth {
  bend = 0;
  /** How far the sequencer opens the filter now, 0-1. */
  accent = 0;
  private accentOct = 0;
  private readonly voices: Voice[];
  private readonly rnd: Random;
  private readonly cur: Patch;
  private target: Patch;
  private cutoffOct: number;
  private clock = 0;
  private lfoPhase = 0;
  private lfoHold = 0;
  private stack: Held[] = [];
  private lastNote = -1;

  constructor(private readonly sampleRate: number, patch: Patch, seed: number) {
    this.rnd = new Random(seed);
    this.voices = Array.from({ length: VOICES }, () => new Voice(sampleRate, this.rnd));
    this.cur = { ...patch };
    this.target = patch;
    this.cutoffOct = Math.log2(patch.cutoff);
  }

  setPatch(patch: Patch) {
    if (patch.mono !== this.target.mono) this.releaseAll();
    const { target, cur } = this;
    this.target = patch;
    const hold = SMOOTHED.map((k) => cur[k]);
    Object.assign(cur, patch);
    SMOOTHED.forEach((k, i) => (cur[k] = hold[i]!));
    if (target.osc1Wave !== patch.osc1Wave || target.osc2Wave !== patch.osc2Wave) {
      // A different sound: nothing to glide from.
      if (this.activeVoices === 0) Object.assign(cur, patch);
    }
    for (const v of this.voices) v.configure(patch);
  }

  get activeVoices() {
    let n = 0;
    for (const v of this.voices) if (v.amp.active) n++;
    return n;
  }

  syncLfo() {
    this.lfoPhase = 0;
  }

  noteOn(id: number, note: number, vel: number, slide?: Slide) {
    const from = slide?.from ?? this.lastNote;
    if (this.cur.mono) {
      const v = this.voices[0]!;
      const legato = this.stack.length > 0 || (slide !== undefined && v.tieable);
      this.stack.push({ id, note, vel });
      v.start(id, note, vel, this.cur, legato, from, slide !== undefined);
    } else {
      const tied = slide?.tie ? this.tiedVoice(slide.from) : undefined;
      const v = tied ?? this.allocate(note);
      v.age = ++this.clock;
      v.start(id, note, vel, this.cur, tied !== undefined, from, slide !== undefined);
    }
    this.lastNote = note;
  }

  noteOff(id: number) {
    if (this.cur.mono) {
      this.stack = this.stack.filter((h) => h.id !== id);
      const v = this.voices[0]!;
      const top = this.stack.at(-1);
      if (!top) v.stop();
      else if (v.id === id) v.start(top.id, top.note, top.vel, this.cur, true, -1);
      return;
    }
    for (const v of this.voices) if (v.held && v.id === id) v.stop();
  }

  /** Lets go of every note whose id passes the test. */
  releaseAll(test: (id: number) => boolean = () => true) {
    for (const id of this.stack.map((h) => h.id)) if (test(id)) this.noteOff(id);
    for (const v of this.voices) if (v.held && test(v.id)) v.stop();
  }

  /** The sequencer's voice that plays `note` or just did; the oldest, as newer ones may have slid there this instant. */
  private tiedVoice(note: number): Voice | undefined {
    let found: Voice | undefined;
    for (const v of this.voices) if (v.id > 0 && v.note === note && v.tieable && (!found || v.age < found.age)) found = v;
    return found;
  }

  private allocate(note: number): Voice {
    let best = this.voices[0]!;
    let bestScore = Infinity;
    for (const v of this.voices) {
      // Free, then the same key again, then the quietest released voice, then the oldest held one.
      const score = !v.amp.active ? -1 : v.note === note ? 0 : !v.held ? 1 + v.amp.level : 10 + v.age;
      if (score < bestScore) {
        bestScore = score;
        best = v;
      }
    }
    return best;
  }

  private lfo(n: number, bpm: number): number {
    const p = this.cur;
    const hz = p.lfoSync > 0 ? bpm / 60 / DIVISION_BEATS[p.lfoSync - 1]! : p.lfoRate;
    const x = this.lfoPhase;
    this.lfoPhase += (hz * n) / this.sampleRate;
    if (this.lfoPhase >= 1) {
      this.lfoPhase -= Math.floor(this.lfoPhase);
      this.lfoHold = this.rnd.bipolar();
    }
    switch (p.lfoWave) {
      case 0: return Math.sin(2 * Math.PI * x);
      case 1: return x < 0.5 ? 4 * x - 1 : 3 - 4 * x;
      case 2: return 1 - 2 * x;
      case 3: return x < 0.5 ? 1 : -1;
      default: return this.lfoHold;
    }
  }

  /** Adds `n` samples to the outputs from index `at`. */
  render(outL: Float32Array, outR: Float32Array, at: number, n: number, bpm: number) {
    const { cur, target } = this;
    for (let i = 0; i < n; i += CONTROL) {
      const m = Math.min(CONTROL, n - i);
      const ease = 1 - Math.exp(-m / (0.008 * this.sampleRate));
      for (const k of SMOOTHED) cur[k] += (target[k] - cur[k]) * ease;
      this.cutoffOct += (Math.log2(target.cutoff) - this.cutoffOct) * ease;
      // Twice as fast as the knobs, so that an accent is open when its note strikes.
      this.accentOct += (this.accent * ACCENT_OCTAVES - this.accentOct) * (1 - (1 - ease) ** 2);
      const lfo = this.lfo(m, bpm);
      for (const v of this.voices) if (v.amp.active) v.render(cur, this.cutoffOct + this.accentOct, lfo, this.bend, outL, outR, at + i, m);
    }
  }
}

/** True if this patch uses the FM controls. */
export const usesFm = (p: Patch) => p.osc1Wave === Wave.FM || p.osc2Wave === Wave.FM;
