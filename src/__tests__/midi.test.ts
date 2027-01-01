import { describe, expect, it } from 'vitest';
import { encodeMidi, GM_DRUMS, PPQ } from '../export/midi';
import { GROOVES } from '../grooves';
import { PRESETS } from '../presets';
import { emptySong, type Song } from '../song';

type Played = { channel: number; pitch: number; vel: number; tick: number; len: number };
type Track = { metas: { type: number; data: number[] }[]; notes: Played[]; end: number };

/** A strict reader of Standard MIDI Files, written from the specification and sharing no code with the encoder. */
function parse(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
  expect(tag(0)).toBe('MThd');
  expect(view.getUint32(4)).toBe(6);
  const header = { format: view.getUint16(8), tracks: view.getUint16(10), division: view.getUint16(12) };
  const tracks: Track[] = [];
  let at = 14;
  while (at < bytes.length) {
    expect(tag(at)).toBe('MTrk');
    const stop = at + 8 + view.getUint32(at + 4);
    at += 8;
    const number = () => {
      let n = 0, b: number;
      do n = (n << 7) | ((b = bytes[at++]!) & 0x7f); while (b & 0x80);
      return n;
    };
    const track: Track = { metas: [], notes: [], end: -1 };
    const open = new Map<string, Played>();
    let tick = 0;
    while (at < stop) {
      expect(track.end).toBe(-1);
      tick += number();
      const status = bytes[at++]!;
      if (status === 0xff) {
        const type = bytes[at++]!;
        const size = number();
        track.metas.push({ type, data: [...bytes.subarray(at, at + size)] });
        at += size;
        if (type === 0x2f) track.end = tick;
        continue;
      }
      const channel = status & 15, pitch = bytes[at++]!, vel = bytes[at++]!;
      expect(pitch | vel).toBeLessThan(128);
      const key = `${channel}:${pitch}`;
      if (status >> 4 === 9) {
        expect(open.has(key), 'a note struck twice without release').toBe(false);
        const note = { channel, pitch, vel, tick, len: 0 };
        open.set(key, note);
        track.notes.push(note);
      } else {
        expect(status >> 4).toBe(8);
        open.get(key)!.len = tick - open.get(key)!.tick;
        open.delete(key);
      }
    }
    expect(at).toBe(stop);
    expect(open.size, 'notes left on').toBe(0);
    expect(track.end).toBeGreaterThanOrEqual(0);
    tracks.push(track);
  }
  expect(tracks).toHaveLength(header.tracks);
  return { ...header, tracks };
}

const STEP = PPQ / 4;
const song = (): Song => {
  const s = emptySong(PRESETS[0]!.patch);
  s.patterns.forEach((p) => (p.bars = 1));
  return s;
};

describe('MIDI file', () => {
  it('writes the exact bytes of a one-note song', () => {
    const s = song();
    s.master.bpm = 120;
    s.patterns[0]!.parts[0]!.notes = [{ start: 4, len: 2, pitch: 60, vel: 100 }];
    const name = [...`Synth 1: ${PRESETS[0]!.name}`].map((c) => c.charCodeAt(0));
    const body = [
      0, 0xff, 0x03, name.length, ...name,
      0, 0xff, 0x51, 3, 0x07, 0xa1, 0x20,
      0, 0xff, 0x58, 4, 4, 2, 24, 8,
      0x83, 0x60, 0x90, 60, 100,
      0x81, 0x70, 0x80, 60, 0,
      // 1920 - 720 ticks to the end of the bar.
      0x89, 0x30, 0xff, 0x2f, 0,
    ];
    const expected = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, 3, 0x01, 0xe0, 0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, body.length, ...body];
    expect([...encodeMidi(s, 1).subarray(0, expected.length)]).toEqual(expected);
  });

  it('reads back every note, drum hit and velocity of a chained song', () => {
    const s = song();
    s.master.bpm = 97;
    s.patterns[0]!.parts[0]!.notes = [{ start: 0, len: 4, pitch: 57, vel: 90 }, { start: 0, len: 4, pitch: 64, vel: 80 }, { start: 4, len: 99, pitch: 57, vel: 70 }];
    s.patterns[1]!.parts[1]!.notes = [{ start: 15, len: 1, pitch: 33, vel: 127 }];
    s.patterns[0]!.drums.forEach((d, t) => (d[t] = 40 + t));
    Object.assign(s, { chain: [0, 1, 0], songMode: true });
    const file = parse(encodeMidi(s, 3));
    expect([file.format, file.division]).toEqual([1, PPQ]);
    const [synth, drums, bass] = file.tracks as [Track, Track, Track];
    const tempo = synth.metas.find((m) => m.type === 0x51)!.data;
    expect(60e6 / ((tempo[0]! << 16) | (tempo[1]! << 8) | tempo[2]!)).toBeCloseTo(97, 3);
    const a = (from: number) => [
      { channel: 0, pitch: 57, vel: 90, tick: from, len: 4 * STEP },
      { channel: 0, pitch: 64, vel: 80, tick: from, len: 4 * STEP },
      { channel: 0, pitch: 57, vel: 70, tick: from + 4 * STEP, len: 12 * STEP },
    ];
    expect(synth.notes).toEqual([...a(0), ...a(32 * STEP)]);
    expect(bass.notes).toEqual([{ channel: 1, pitch: 33, vel: 127, tick: 31 * STEP, len: STEP }]);
    expect(drums.notes.map((n) => [n.channel, n.pitch, n.vel, n.tick])).toEqual([0, 32].flatMap((bar) => GM_DRUMS.map((pitch, t) => [9, pitch, 40 + t, (bar + t) * STEP])));
    for (const t of file.tracks) expect(t.end).toBe(48 * STEP);
  });

  it('writes what is heard: swung, arpeggiated, and without muted tracks', () => {
    const s = song();
    s.master.swing = 0.5;
    s.patterns[0]!.parts[0]!.notes = [{ start: 0, len: 2, pitch: 60, vel: 100 }, { start: 0, len: 2, pitch: 67, vel: 100 }];
    Object.assign(s.parts[0]!.patch, { arpMode: 1, arpRate: 2, arpOctaves: 1, arpGate: 1 });
    s.patterns[0]!.parts[1]!.notes = [{ start: 0, len: 2, pitch: 40, vel: 100 }];
    s.parts[1]!.mute = true;
    s.patterns[0]!.drums[0]![1] = s.patterns[0]!.drums[1]![0] = 100;
    s.tracks[1]!.mute = true;
    const [synth, drums, bass] = parse(encodeMidi(s, 1)).tracks as [Track, Track, Track];
    expect(synth.notes.map((n) => [n.pitch, n.tick])).toEqual([[60, 0], [67, STEP * 1.25]]);
    expect(drums.notes.map((n) => [n.pitch, n.tick])).toEqual([[36, STEP * 1.25]]);
    expect(bass.notes).toEqual([]);
  });

  it.each(GROOVES.map((g) => [g.name, g] as const))('%s makes a well-formed file of its whole song', (_, g) => {
    const s = g.song();
    s.songMode = true;
    const { tracks } = parse(encodeMidi(s, 16));
    for (const t of tracks) expect(t.notes.length).toBeGreaterThan(20);
  });
});
