import { describe, expect, it } from 'vitest';
import { DrumKit } from '../dsp/drums';
import { Engine, engineParams, type EngineEvent } from '../dsp/engine';
import { adsrLevel, Envelope, type Adsr } from '../dsp/envelope';
import { Ladder } from '../dsp/filter';
import { Limiter } from '../dsp/limiter';
import { midiToHz, Random } from '../dsp/math';
import { pumpCurve } from '../dsp/pump';
import { impulseResponse } from '../dsp/reverb';
import { defaults, PATCH, TRACK, Wave, type Patch } from '../params';
import { PRESETS } from '../presets';
import { emptySong, TRACK_NAMES } from '../song';

const SR = 48000;
const plain: Patch = { ...defaults(PATCH), osc1Wave: Wave.Sine, osc2Level: 0, cutoff: 18000, envAmount: 0, keyTrack: 0, reso: 0, width: 0, ampA: 0.001, ampS: 1 };

function render(patch: Patch, events: EngineEvent[], seconds: number, block = 128) {
  const engine = new Engine(SR, engineParams(emptySong(patch)));
  engine.schedule(events);
  const n = Math.ceil((seconds * SR) / block) * block;
  const out = Array.from({ length: 3 }, () => [new Float32Array(n), new Float32Array(n)]);
  for (let at = 0; at < n; at += block) engine.process(out.map((p) => p.map((c) => c.subarray(at, at + block))), at, block);
  return out;
}
const on = (t: number, note: number, id = 1, vel = 0.8): EngineEvent => ({ t, k: 'on', part: 0, id, note, vel });
const off = (t: number, id = 1): EngineEvent => ({ t, k: 'off', part: 0, id });
const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
/** Amplitude of one frequency (Goertzel). */
function tone(x: Float32Array, hz: number): number {
  let re = 0, im = 0;
  for (let i = 0; i < x.length; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / x.length);
    re += x[i]! * w * Math.cos((2 * Math.PI * hz * i) / SR);
    im += x[i]! * w * Math.sin((2 * Math.PI * hz * i) / SR);
  }
  return (4 * Math.hypot(re, im)) / x.length;
}
function pitchOf(x: Float32Array): number {
  const ups: number[] = [];
  for (let i = 1; i < x.length; i++) if (x[i - 1]! < 0 && x[i]! >= 0) ups.push(i - x[i]! / (x[i]! - x[i - 1]!));
  return (SR * (ups.length - 1)) / (ups.at(-1)! - ups[0]!);
}

describe('tuning', () => {
  it('follows equal temperament from A4 = 440 Hz', () => {
    expect(midiToHz(69)).toBe(440);
    expect(midiToHz(60)).toBeCloseTo(261.6256, 3);
    expect(midiToHz(21)).toBeCloseTo(27.5, 6);
    expect(midiToHz(81) / midiToHz(69)).toBe(2);
  });
  it.each([45, 69, 93])('a voice plays MIDI note %i at its pitch', (note) => {
    const [l] = render(plain, [on(0, note)], 0.5)[0]!;
    expect(pitchOf(l!.subarray(SR / 10))).toBeCloseTo(midiToHz(note), 1);
  });
});

describe('envelope', () => {
  const env: Adsr = { a: 0.1, d: 0.3, s: 0.4, r: 0.5 };
  it('peaks at the attack time, settles on sustain and is silent after the release time', () => {
    expect(adsrLevel(env, 0)).toBe(0);
    expect(adsrLevel(env, 0.1)).toBeCloseTo(1, 6);
    expect(adsrLevel(env, 0.4)).toBeCloseTo(0.4, 2);
    expect(adsrLevel({ ...env, s: 1 }, 2.4999, 2)).toBeLessThan(1e-4);
    expect(adsrLevel(env, 9, 2)).toBe(0);
  });
  it('releases from wherever it was when let go in mid-attack', () => {
    const at = adsrLevel(env, 0.03);
    expect(at).toBeLessThan(0.7);
    expect(adsrLevel(env, 0.0301, 0.03)).toBeCloseTo(at, 2);
  });
  it('matches the curve sample by sample', () => {
    const e = new Envelope();
    e.set(env.a, env.d, env.s, env.r, SR);
    e.on();
    for (let i = 1; i <= SR * 1.2; i++) {
      if (i === SR / 2 + 1) e.off();
      const level = e.next();
      if (i % 997 === 0) expect(level).toBeCloseTo(adsrLevel(env, i / SR, 0.5), 2);
    }
    expect(e.active).toBe(false);
  });
});

describe('ladder filter', () => {
  const gainAt = (type: number, hz: number, cutoff = 1000) => {
    const f = new Ladder();
    const buf = Float32Array.from({ length: SR / 2 }, (_, i) => 0.01 * Math.sin((2 * Math.PI * hz * i) / SR));
    const g = Math.tan((Math.PI * cutoff) / SR);
    f.process(buf, buf.length, type, g, g, 0);
    return 20 * Math.log10(tone(buf.subarray(SR / 4), hz) / 0.01);
  };
  it('falls 24 dB per octave', () => {
    expect(gainAt(0, 4000) - gainAt(0, 8000)).toBeGreaterThan(21);
    expect(gainAt(0, 4000) - gainAt(0, 8000)).toBeLessThan(30);
    expect(gainAt(2, 200) - gainAt(2, 100)).toBeCloseTo(24, -0.5);
    expect(gainAt(0, 50)).toBeCloseTo(0, 0);
    expect(gainAt(2, 15000)).toBeCloseTo(0, 0);
  });
  it('passes the middle in band-pass mode', () => {
    expect(gainAt(1, 1000)).toBeCloseTo(0, 0);
    expect(gainAt(1, 100)).toBeLessThan(-25);
    expect(gainAt(1, 10000)).toBeLessThan(-25);
  });
  it('stays finite under full resonance and the fastest sweep', () => {
    const f = new Ladder();
    const rnd = new Random(5);
    let top = 0;
    for (let b = 0; b < 2000; b++) {
      const buf = Float32Array.from({ length: 16 }, () => rnd.bipolar() * 4);
      f.process(buf, 16, b % 3, b % 2 ? 0.001 : 6, b % 2 ? 6 : 0.001, 3.95);
      top = Math.max(top, peak(buf));
    }
    expect(top).toBeLessThan(60);
  });
});

describe('synth voices', () => {
  it('band-limits the saw: aliases of a high note stay far below it', () => {
    const [l] = render({ ...plain, osc1Wave: Wave.Saw }, [on(0, 96)], 0.6)[0]!;
    const x = l!.subarray(SR / 10);
    const f = midiToHz(96);
    // Harmonic 15 (31.4 kHz) folds to 16.6 kHz.
    expect(tone(x, SR - 15 * f) / tone(x, f)).toBeLessThan(0.01);
  });
  it('plays eight notes at once and steals the oldest for a ninth', () => {
    const notes = [48, 51, 55, 58, 62, 65, 69, 72, 76];
    const [l] = render(plain, notes.map((n, i) => on(i * 0.01, n, i + 1)), 1)[0]!;
    const x = l!.subarray(SR / 4);
    for (const n of notes.slice(1)) expect(tone(x, midiToHz(n))).toBeGreaterThan(0.05);
    expect(tone(x, midiToHz(48))).toBeLessThan(0.005);
  });
  it('mono mode slides between overlapping notes and returns to the held one', () => {
    const mono = { ...plain, mono: 1, glide: 0.05 };
    const [l] = render(mono, [on(0, 48, 1), on(0.5, 60, 2), off(1, 2), off(1.5, 1)], 2)[0]!;
    expect(pitchOf(l!.subarray(0.3 * SR, 0.48 * SR))).toBeCloseTo(midiToHz(48), 0);
    expect(pitchOf(l!.subarray(0.7 * SR, 0.95 * SR))).toBeCloseTo(midiToHz(60), 0);
    expect(pitchOf(l!.subarray(1.25 * SR, 1.48 * SR))).toBeCloseTo(midiToHz(48), 0);
    expect(peak(l!.subarray(1.9 * SR))).toBe(0);
  });
  it('starts a note on its exact sample, whatever the block size', () => {
    const t = 0.01234;
    const first = (block: number) => render(plain, [on(t, 69)], 0.05, block)[0]![0]!.findIndex((v) => v !== 0);
    expect(first(128)).toBe(Math.round(t * SR) + 1);
    expect(first(512)).toBe(first(128));
  });
  it('flush silences the sequencer but not a held key', () => {
    const engine = new Engine(SR, engineParams(emptySong(plain)));
    engine.schedule([on(0, 60, 1), on(0, 72, -1), on(0.2, 48, 2)]);
    const run = (frame: number) => {
      const out = Array.from({ length: 3 }, () => [new Float32Array(SR), new Float32Array(SR)]);
      engine.process(out, frame, SR);
      return out[0]![0]!;
    };
    engine.process(Array.from({ length: 3 }, () => [new Float32Array(128), new Float32Array(128)]), 0, 128);
    engine.flush();
    run(128);
    const x = run(128 + SR);
    expect(tone(x, midiToHz(72))).toBeGreaterThan(0.05);
    expect(tone(x, midiToHz(60))).toBeLessThan(0.001);
    expect(tone(x, midiToHz(48))).toBeLessThan(0.001);
  });
  it.each(PRESETS.map((p) => [p.name, p] as const))('%s sounds, stays in range and dies away', (_, { patch, demo }) => {
    const notes = patch.mono ? demo.slice(0, 1) : demo;
    const [l, r] = render(patch, [...notes.map((n, i) => on(0, n, i + 1)), ...notes.map((_n, i) => off(1, i + 1))], 4)[0]!;
    expect(rms(l!.subarray(0, SR))).toBeGreaterThan(0.01);
    expect(Math.max(peak(l!), peak(r!))).toBeLessThan(1.6);
    expect(l!.every(Number.isFinite)).toBe(true);
    expect(peak(l!.subarray(3.9 * SR))).toBeLessThan(0.002);
  });
});

describe('slides and filter accents', () => {
  const slideOn = (t: number, note: number, id: number, from: number, tie: boolean): EngineEvent => ({ t, k: 'on', part: 0, id, note, vel: 0.8, slide: { from, tie } });
  it.each([['mono', 1], ['poly', 0]])('a tied slide glides without a new attack (%s)', (_, mono) => {
    const patch = { ...plain, mono, ampA: 0.1, ampR: 0.3 };
    const x = render(patch, [on(0, 48, 1), off(0.5, 1), slideOn(0.5, 60, 2, 48, true), off(1, 2)], 1)[0]![0]!;
    const early = pitchOf(x.subarray(0.5 * SR, 0.53 * SR));
    expect(early).toBeGreaterThan(midiToHz(48) * 1.02);
    expect(early).toBeLessThan(midiToHz(60) * 0.95);
    expect(pitchOf(x.subarray(0.8 * SR, 0.98 * SR))).toBeCloseTo(midiToHz(60), 0);
    // One voice at its steady level throughout.
    const steady = rms(x.subarray(0.3 * SR, 0.45 * SR));
    for (let t = 0.5; t < 0.95; t += 0.05) expect(rms(x.subarray(t * SR, (t + 0.05) * SR)) / steady).toBeCloseTo(1, 1);
  });
  it('an accent opens the filter and only while it lasts', () => {
    const patch = { ...plain, osc1Wave: Wave.Saw, cutoff: 200 };
    const x = render(patch, [on(0, 45, 1), { t: 0.5, k: 'filter', part: 0, accent: 1 }, { t: 1, k: 'filter', part: 0, accent: 0 }], 1.5)[0]![0]!;
    const high = (t: number) => tone(x.subarray(t * SR, (t + 0.2) * SR), 1100);
    expect(high(0.7)).toBeGreaterThan(high(0.2) * 20);
    expect(high(1.25)).toBeLessThan(high(0.2) * 1.2);
  });
});

describe('sidechain pump', () => {
  /** Gain of the synth over time, from a render with the pump and one without. */
  const gain = (duck: number, bpm: number, track = 0, muted = false) => {
    const run = (amount: number) => {
      const song = emptySong(plain);
      Object.assign(song.master, { duck: amount, bpm });
      song.tracks[0]!.mute = muted;
      const engine = new Engine(SR, engineParams(song));
      engine.schedule([on(0, 69), { t: 0.5, k: 'drum', track, vel: 1 }]);
      const out = Array.from({ length: 3 }, () => [new Float32Array(2 * SR), new Float32Array(2 * SR)]);
      engine.process(out, 0, 2 * SR);
      return { x: out[0]![0]!, pumped: engine.pumped };
    };
    const wet = run(duck), dry = run(0);
    const level = (x: Float32Array, t: number) => rms(x.subarray(t * SR, (t + 0.005) * SR));
    return { at: (t: number) => level(wet.x, t) / level(dry.x, t), pumped: wet.pumped };
  };
  it('dips at the kick by the set amount and recovers in one beat', () => {
    const full = gain(1, 120), half = gain(0.5, 120);
    expect(full.at(0.48)).toBeCloseTo(1, 6);
    expect(full.pumped).toBeLessThan(0.1);
    expect(half.pumped).toBeGreaterThan(0.5);
    expect(half.pumped).toBeLessThan(0.55);
    expect(full.at(0.75)).toBeCloseTo(1 - pumpCurve(0.5), 1);
    expect(full.at(1.02)).toBeCloseTo(1, 3);
  });
  it('follows the tempo', () => {
    expect(gain(1, 60).at(1)).toBeCloseTo(1 - pumpCurve(0.5), 1);
    expect(gain(1, 180).at(0.9)).toBeCloseTo(1, 3);
  });
  it('only an audible kick triggers it', () => {
    expect(gain(1, 120, 1).pumped).toBe(1);
    expect(gain(1, 120, 0, true).pumped).toBe(1);
  });
});

describe('drums', () => {
  const hit = (track: number, vel = 0.72, params = defaults(TRACK)) => {
    const kit = new DrumKit(SR, TRACK_NAMES.map(() => params), TRACK_NAMES.map(() => true));
    const l = new Float32Array(SR * 6), r = new Float32Array(SR * 6);
    kit.hit(track, vel);
    kit.render(l, r, 0, l.length);
    return l;
  };
  it.each(TRACK_NAMES.map((n, i) => [n, i] as const))('%s hits at once, in range, and ends', (_, track) => {
    const x = hit(track);
    expect(peak(x.subarray(0, 0.03 * SR))).toBeGreaterThan(0.04);
    expect(peak(x)).toBeLessThan(1.2);
    expect(peak(x.subarray(5.5 * SR))).toBeLessThan(0.001);
    expect(peak(hit(track, 1))).toBeGreaterThan(peak(x));
  });
  it('the kick drops in pitch to its tuned note', () => {
    const x = hit(0, 0.72, { ...defaults(TRACK), tone: 0, decay: 1 });
    const early = pitchOf(x.subarray(0, 0.04 * SR));
    const late = pitchOf(x.subarray(0.4 * SR, 0.8 * SR));
    expect(early).toBeGreaterThan(late * 1.7);
    expect(late).toBeCloseTo(47, -0.5);
  });
  it('a closed hat cuts the open one', () => {
    const run = (closed: boolean) => {
      const kit = new DrumKit(SR, TRACK_NAMES.map(() => defaults(TRACK)), TRACK_NAMES.map(() => true));
      const l = new Float32Array(SR), r = new Float32Array(SR);
      kit.hit(4, 0.8);
      kit.render(l, r, 0, 4800);
      if (closed) kit.hit(3, 0.01);
      kit.render(l, r, 4800, SR - 4800);
      return rms(l.subarray(6500, 9000));
    };
    expect(run(true)).toBeLessThan(run(false) * 0.1);
  });
});

describe('master', () => {
  it('the limiter never passes its ceiling and leaves quiet sound alone', () => {
    const rnd = new Random(9);
    const loud = Float32Array.from({ length: SR }, (_, i) => rnd.bipolar() * (i % 7000 < 300 ? 5 : 0.5));
    const quiet = loud.map((v) => v * 0.1);
    for (const [input, limited] of [[loud, true], [quiet, false]] as const) {
      const limiter = new Limiter(SR);
      const l = new Float32Array(SR), r = new Float32Array(SR);
      for (let i = 0; i + 128 <= SR; i += 128) limiter.process(input.subarray(i, i + 128), input.subarray(i, i + 128), l.subarray(i, i + 128), r.subarray(i, i + 128));
      expect(peak(l)).toBeLessThanOrEqual(0.9661);
      if (limited) expect(limiter.reduction).toBeLessThan(0.3);
      else for (let i = 0; i < 40000; i += 777) expect(l[i + limiter.latency]).toBeCloseTo(input[i]!, 5);
    }
  });
  it('the reverb falls 60 dB in its decay time and differs between sides', () => {
    const [l, r] = impulseResponse(SR, 2, 0.5);
    const at = (t: number) => rms(l.subarray(t * SR, (t + 0.1) * SR));
    const drop = 20 * Math.log10(at(0.1) / at(1.1));
    expect(drop).toBeGreaterThan(28);
    expect(drop).toBeLessThan(40);
    const cross = l.reduce((s, v, i) => s + v * r[i]!, 0) / (rms(l) * rms(r) * l.length);
    expect(Math.abs(cross)).toBeLessThan(0.1);
  });
});
