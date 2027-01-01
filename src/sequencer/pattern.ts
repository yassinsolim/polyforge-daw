import { ARP_RATE_STEPS } from '../params';
import { STEPS, type Note, type Song } from '../song';
import type { EngineEvent } from '../dsp/engine';
import { arpNote } from './arp';
import { span, stepSeconds } from './timing';

export const loopSteps = (song: Song) => song.bars * STEPS;

export type PlayedNote = { part: number; pitch: number; vel: number; pos: number; len: number };

/** The notes one part plays from `step` (counted from the start of playback) up to the next step, arpeggiated if it is on. */
export function partNotes(song: Song, part: number, step: number): PlayedNote[] {
  const { notes, patch } = song.parts[part]!;
  const loop = loopSteps(song);
  const local = step % loop;
  if (!patch.arpMode) {
    return notes.filter((n) => n.start === local).map((n) => ({ part, pitch: n.pitch, vel: n.vel, pos: step, len: Math.min(n.len, loop - n.start) }));
  }
  const rate = ARP_RATE_STEPS[patch.arpRate]!;
  const out: PlayedNote[] = [];
  for (let pos = Math.ceil(step / rate) * rate; pos < step + 1; pos += rate) {
    const at = pos % loop;
    const sounding = notes.filter((n) => n.start <= at && at < n.start + n.len);
    if (!sounding.length) continue;
    // The pattern starts again with every new chord.
    const from = Math.max(...sounding.map((n) => n.start));
    const pitch = arpNote(sounding.map((n) => n.pitch), patch.arpMode, patch.arpOctaves, Math.floor((at - from) / rate));
    out.push({ part, pitch, vel: Math.max(...sounding.map((n) => n.vel)), pos, len: rate * patch.arpGate });
  }
  return out;
}

let nextId = 1;

/** Engine events for one played note, `time` being when step `step` starts. */
export function noteEvents(song: Song, n: PlayedNote, step: number, time: number): EngineEvent[] {
  const { bpm, swing } = song.master;
  const id = nextId++;
  return [
    { t: time + span(step, n.pos, bpm, swing), k: 'on', part: n.part, id, note: n.pitch, vel: n.vel / 127 },
    { t: time + span(step, n.pos + n.len, bpm, swing), k: 'off', part: n.part, id },
  ];
}

/** Everything the song plays in one step. Playback and the WAV export both call this. */
export function stepEvents(song: Song, step: number, time: number): EngineEvent[] {
  const events: EngineEvent[] = [];
  song.tracks.forEach((t, track) => {
    const vel = t.steps[step % STEPS]!;
    if (vel > 0) events.push({ t: time, k: 'drum', track, vel: vel / 127 });
  });
  song.parts.forEach((_, part) => {
    for (const n of partNotes(song, part, step)) events.push(...noteEvents(song, n, step, time));
  });
  return events;
}

/** The whole song from time 0, and how long it lasts. */
export function renderEvents(song: Song, bars: number): { events: EngineEvent[]; seconds: number } {
  const { bpm, swing } = song.master;
  const steps = bars * STEPS;
  const seconds = steps * stepSeconds(bpm);
  const events: EngineEvent[] = [{ t: 0, k: 'sync' }];
  for (let s = 0; s < steps; s++) events.push(...stepEvents(song, s, span(0, s, bpm, swing)));
  return { events: events.map((e) => (e.k === 'off' && e.t > seconds ? { ...e, t: seconds } : e)), seconds };
}

/** Adds a note, cutting or replacing what it covers at the same pitch. */
export function addNote(notes: readonly Note[], note: Note): Note[] {
  const end = note.start + note.len;
  const kept = notes.flatMap((n) => {
    if (n.pitch !== note.pitch || n.start + n.len <= note.start || n.start >= end) return [n];
    return n.start < note.start ? [{ ...n, len: note.start - n.start }] : [];
  });
  return [...kept, note].sort((a, b) => a.start - b.start || a.pitch - b.pitch);
}

export const noteAt = (notes: readonly Note[], step: number, pitch: number) =>
  notes.find((n) => n.pitch === pitch && n.start <= step && step < n.start + n.len);
