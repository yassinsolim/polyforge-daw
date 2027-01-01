import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GROOVES } from '../grooves';
import { PRESETS } from '../presets';
import { arpCycle, arpNote } from '../sequencer/arp';
import { parseMidi } from '../sequencer/midi';
import { addNote, partNotes, renderEvents } from '../sequencer/pattern';
import { inScale, noteName, quantize, SCALES, stack } from '../sequencer/scale';
import { Scheduler } from '../sequencer/scheduler';
import { span, stepSeconds, warp } from '../sequencer/timing';
import { audible, emptySong, type Note } from '../song';

const note = (start: number, len: number, pitch: number, vel = 100): Note => ({ start, len, pitch, vel });

describe('timing', () => {
  it('a step is a sixteenth note', () => {
    expect(stepSeconds(120)).toBe(0.125);
    expect(span(0, 16, 120, 0)).toBe(2);
  });
  it('swing delays only the off-beat sixteenths, and bars keep their length', () => {
    for (const swing of [0, 0.3, 0.65]) {
      for (let s = 0; s <= 32; s += 2) expect(warp(s, swing)).toBe(s);
      expect(warp(5, swing)).toBeCloseTo(5 + swing / 2, 10);
      expect(span(0, 16, 100, swing)).toBeCloseTo(span(0, 16, 100, 0), 10);
    }
    expect(warp(1, 0.65) / 2).toBeCloseTo(0.6625, 10);
    expect(warp(1, 9)).toBe(warp(1, 0.65));
  });
  it('time never runs backwards inside a swung pair', () => {
    for (let p = 0; p < 4; p += 0.05) expect(warp(p + 0.05, 0.65)).toBeGreaterThan(warp(p, 0.65));
  });
});

describe('scales', () => {
  it('names notes with C4 as MIDI 60', () => {
    expect([noteName(60), noteName(69), noteName(22)]).toEqual(['C4', 'A4', 'A#0']);
  });
  it('knows A minor and C major share their notes', () => {
    for (let n = 0; n < 128; n++) expect(inScale(n, 9, 0)).toBe(inScale(n, 0, 1));
  });
  it('quantizes to the nearest scale note, the lower of two', () => {
    expect([60, 61, 63, 66, 70].map((n) => quantize(n, 0, 1))).toEqual([60, 60, 62, 65, 69]);
    for (let s = 0; s < SCALES.length; s++) for (let n = 20; n < 100; n++) {
      const q = quantize(n, 5, s);
      expect(inScale(q, 5, s)).toBe(true);
      expect(Math.abs(q - n)).toBeLessThanOrEqual(2);
    }
  });
  it('stacks diatonic chords', () => {
    expect(stack(60, 0, 1, 3)).toEqual([60, 64, 67]);
    expect(stack(62, 0, 1, 4)).toEqual([62, 65, 69, 72]);
    expect(stack(57, 9, 0, 3)).toEqual([57, 60, 64]);
  });
});

describe('arpeggiator', () => {
  const chord = [64, 60, 67];
  const play = (mode: number, octaves: number, n: number) => Array.from({ length: n }, (_, i) => arpNote(chord, mode, octaves, i));
  it('runs up, down, and up-down without repeating the ends', () => {
    expect(play(1, 1, 4)).toEqual([60, 64, 67, 60]);
    expect(play(2, 1, 4)).toEqual([67, 64, 60, 67]);
    expect(play(3, 1, 5)).toEqual([60, 64, 67, 64, 60]);
    expect(play(1, 2, 6)).toEqual([60, 64, 67, 72, 76, 79]);
  });
  it('random is repeatable, varied, and inside the chord', () => {
    const a = play(4, 2, 64);
    expect(play(4, 2, 64)).toEqual(a);
    expect(new Set(a)).toEqual(new Set(arpCycle(chord, 1, 2)));
  });
  it('handles one note and doubled octaves', () => {
    expect(arpCycle([60], 3, 1)).toEqual([60]);
    expect(arpCycle([60, 72], 1, 2)).toEqual([60, 72, 84]);
  });
});

describe('pattern', () => {
  const song = () => {
    const s = emptySong(PRESETS[0]!.patch);
    s.bars = 1;
    s.parts[0]!.notes = [note(0, 4, 60), note(0, 4, 64), note(14, 8, 67)];
    return s;
  };
  it('plays notes on their step, every loop, cut at the loop end', () => {
    expect(partNotes(song(), 0, 16).map((n) => n.pitch)).toEqual([60, 64]);
    expect(partNotes(song(), 0, 1)).toEqual([]);
    expect(partNotes(song(), 0, 30)).toMatchObject([{ pitch: 67, pos: 30, len: 2 }]);
  });
  it('arpeggiates the chord that sounds, restarting with each chord', () => {
    const s = song();
    Object.assign(s.parts[0]!.patch, { arpMode: 1, arpRate: 3, arpOctaves: 1, arpGate: 0.5 });
    expect(partNotes(s, 0, 0)).toMatchObject([{ pitch: 60, pos: 0, len: 0.25 }, { pitch: 64, pos: 0.5 }]);
    expect(partNotes(s, 0, 5)).toEqual([]);
    expect(partNotes(s, 0, 14)[0]).toMatchObject({ pitch: 67, pos: 14 });
  });
  it('renders swung drums at the right seconds and closes every note', () => {
    const s = song();
    s.master.bpm = 120;
    s.master.swing = 0.5;
    s.tracks[3]!.steps[1] = 100;
    const { events, seconds } = renderEvents(s, 2);
    expect(seconds).toBe(4);
    const hats = events.filter((e) => e.k === 'drum').map((e) => e.t);
    expect(hats[0]).toBeCloseTo(0.125 * 1.25, 9);
    expect(hats[1]).toBeCloseTo(2 + 0.125 * 1.25, 9);
    const ons = events.filter((e) => e.k === 'on');
    const offs = new Map(events.filter((e) => e.k === 'off').map((e) => [e.id, e.t]));
    expect(ons).toHaveLength(6);
    for (const e of ons) {
      expect(offs.get(e.id)).toBeGreaterThan(e.t);
      expect(offs.get(e.id)).toBeLessThanOrEqual(seconds);
    }
  });
  it('adding a note trims or replaces what it covers at that pitch only', () => {
    const before = [note(0, 8, 60), note(4, 1, 62), note(9, 2, 60)];
    expect(addNote(before, note(4, 6, 60))).toEqual([note(0, 4, 60), note(4, 6, 60), note(4, 1, 62)]);
  });
  it('solo beats mute', () => {
    const { tracks } = emptySong(PRESETS[0]!.patch);
    tracks[1]!.mute = true;
    expect(audible(tracks).filter(Boolean)).toHaveLength(7);
    tracks[1]!.solo = true;
    expect(audible(tracks)).toEqual([false, true, false, false, false, false, false, false]);
  });
  it('every starter groove plays drums and both parts, in view of the piano roll', () => {
    expect(GROOVES.map((g) => g.bpm)).toEqual([112, 128, 124, 88]);
    for (const g of GROOVES) {
      const s = g.song();
      expect(s.tracks.filter((t) => t.steps.some(Boolean)).length).toBeGreaterThanOrEqual(4);
      for (const p of s.parts) {
        expect(p.notes.length).toBeGreaterThan(10);
        for (const n of p.notes) {
          expect(n.pitch - p.base, `${g.name} ${n.pitch}`).toBeGreaterThanOrEqual(0);
          expect(n.pitch - p.base, `${g.name} ${n.pitch}`).toBeLessThan(25);
          expect(n.start + n.len, g.name).toBeLessThanOrEqual(64);
        }
      }
    }
  });
});

describe('scheduler', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  it('stamps exact step times although its timer is late and uneven', () => {
    let now = 0;
    const times: number[] = [];
    const late: number[] = [];
    const s = new Scheduler(() => now, () => 0.11, (_, t) => { times.push(t); late.push(t - now); });
    s.start(0.05);
    for (const wait of [0.025, 0.06, 0.03, 0.094, 0.025, 0.08, 0.01, 0.09]) {
      now += wait;
      s.tick();
    }
    s.stop();
    times.forEach((t, i) => expect(t).toBeCloseTo(0.05 + i * 0.11, 10));
    expect(times.length).toBeGreaterThan(4);
    expect(Math.min(...late)).toBeGreaterThan(0);
  });
  it('skips what it missed in a long stall and stays on the grid', () => {
    let now = 0;
    const steps: [number, number][] = [];
    const s = new Scheduler(() => now, () => 0.125, (step, t) => steps.push([step, t]));
    s.start(0);
    now = 1.01;
    s.tick();
    s.stop();
    expect(steps).toEqual([[0, 0], [8, 1]]);
  });
  it('wakes every 25 ms and stops when told', () => {
    let now = 0;
    const emit = vi.fn();
    const s = new Scheduler(() => now, () => 0.1, emit);
    s.start(0);
    for (let i = 0; i < 39; i++) {
      now += 0.025;
      vi.advanceTimersByTime(25);
    }
    expect(emit).toHaveBeenCalledTimes(11);
    s.stop();
    now += 1;
    vi.advanceTimersByTime(1000);
    expect(emit).toHaveBeenCalledTimes(11);
  });
});

describe('MIDI', () => {
  it('reads notes, sustain and pitch bend on any channel', () => {
    expect(parseMidi([0x93, 60, 127])).toEqual({ type: 'on', note: 60, vel: 1 });
    expect(parseMidi([0x90, 60, 0])).toEqual({ type: 'off', note: 60 });
    expect(parseMidi([0x85, 61, 40])).toEqual({ type: 'off', note: 61 });
    expect(parseMidi([0xb0, 64, 127])).toEqual({ type: 'sustain', down: true });
    expect(parseMidi([0xe0, 0, 64])).toEqual({ type: 'bend', semitones: 0 });
    expect(parseMidi([0xe0, 0, 0])).toEqual({ type: 'bend', semitones: -2 });
    expect(parseMidi([0xf8])).toBeNull();
  });
});
