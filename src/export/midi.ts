import { PRESETS } from '../presets';
import { locate } from '../sequencer/arrange';
import { partNotes } from '../sequencer/pattern';
import { warp } from '../sequencer/timing';
import { audible, STEPS, type Song } from '../song';

/** Ticks per quarter note. */
export const PPQ = 480;
const TICKS_PER_STEP = PPQ / 4;
/** General MIDI drum notes, in the order of TRACK_NAMES: kick, snare, clap, closed and open hat, side stick, low tom, crash. */
export const GM_DRUMS = [36, 38, 39, 42, 46, 37, 45, 49] as const;
/** Channel 10, counted from 0. */
const DRUM_CHANNEL = 9;
/** Half a step, so that a hit ends before the next one even in full swing. */
const DRUM_TICKS = TICKS_PER_STEP / 2;

type Timed = { tick: number; bytes: number[] };

/** Variable-length quantity: seven bits per byte, high bit set on all but the last. */
function vlq(n: number): number[] {
  const out = [n & 0x7f];
  while ((n >>>= 7)) out.unshift((n & 0x7f) | 0x80);
  return out;
}

const text = (s: string) => [...s].map((c) => c.charCodeAt(0));
const u16 = (n: number) => [n >> 8, n & 0xff];
const u32 = (n: number) => [...u16(n >>> 16), ...u16(n & 0xffff)];
const chunk = (tag: string, body: number[]) => [...text(tag), ...u32(body.length), ...body];
const meta = (type: number, data: number[]) => [0xff, type, ...vlq(data.length), ...data];
const isOff = (e: Timed) => Number((e.bytes[0]! & 0xf0) === 0x80);

/** One MTrk chunk. At the same tick a note ends before the next one starts. */
function track(name: string, head: number[][], notes: Timed[], end: number): number[] {
  const body = [meta(0x03, text(name)), ...head].flatMap((m) => [0, ...m]);
  let last = 0;
  for (const e of notes.sort((a, b) => a.tick - b.tick || isOff(b) - isOff(a))) {
    body.push(...vlq(e.tick - last), ...e.bytes);
    last = e.tick;
  }
  return chunk('MTrk', [...body, ...vlq(end - last), ...meta(0x2f, [])]);
}

/**
 * `bars` bars of the song as a Standard MIDI File, format 1: part 1 with the tempo, drums on channel 10, then part 2.
 * It holds the notes as they are heard: swung, arpeggiated, and without what is muted.
 */
export function encodeMidi(song: Song, bars: number): Uint8Array<ArrayBuffer> {
  const { bpm, swing } = song.master;
  const steps = bars * STEPS;
  const tick = (pos: number) => Math.round(warp(Math.min(pos, steps), swing) * TICKS_PER_STEP);
  const note = (channel: number, pitch: number, vel: number, from: number, to: number): Timed[] => [
    { tick: from, bytes: [0x90 | channel, pitch, vel] },
    { tick: Math.max(to, from + 1), bytes: [0x80 | channel, pitch, 0] },
  ];
  const on = audible(song.tracks);
  const synths: Timed[][] = song.parts.map(() => []);
  const drums: Timed[] = [];
  for (let s = 0; s < steps; s++) {
    const { pattern, local } = locate(song, s);
    song.patterns[pattern]!.drums.forEach((d, t) => {
      const vel = d[local % STEPS]!;
      if (vel && on[t]) drums.push(...note(DRUM_CHANNEL, GM_DRUMS[t]!, vel, tick(s), tick(s) + DRUM_TICKS));
    });
    song.parts.forEach((part, p) => {
      if (!part.mute) for (const n of partNotes(song, p, s)) synths[p]!.push(...note(p, n.pitch, n.vel, tick(n.pos), tick(n.pos + n.len)));
    });
  }
  const end = tick(steps);
  const name = (p: number) => `Synth ${p + 1}: ${PRESETS[song.parts[p]!.preset]!.name}`;
  const tempo = meta(0x51, u32(Math.round(60e6 / bpm)).slice(1));
  // 4/4, a metronome click per quarter note, eight 32nds to the quarter.
  const meter = meta(0x58, [4, 2, 24, 8]);
  const tracks = [track(name(0), [tempo, meter], synths[0]!, end), track('Drums', [], drums, end), track(name(1), [], synths[1]!, end)];
  return Uint8Array.from([...chunk('MThd', [...u16(1), ...u16(tracks.length), ...u16(PPQ)]), ...tracks.flat()]);
}
