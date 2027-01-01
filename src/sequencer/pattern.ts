import { ARP_RATE_STEPS } from '../params';
import { STEPS, type Note, type Song } from '../song';
import type { EngineEvent, Slide } from '../dsp/engine';
import { arpNote } from './arp';
import { locate, patternSteps } from './arrange';
import { span, stepSeconds } from './timing';

export type PlayedNote = { part: number; pitch: number; vel: number; pos: number; len: number; slide?: Slide };

/** Where the `k`th lowest of the notes at `step` slides in from, if anything was played before it. */
function slideInto(song: Song, part: number, step: number, k: number): Slide | undefined {
  if (step === 0) return undefined;
  const before = locate(song, step - 1);
  const pattern = song.patterns[before.pattern]!;
  const played = pattern.parts[part]!.notes.filter((n) => n.start <= before.local);
  const ending = played.filter((n) => Math.min(n.start + n.len, patternSteps(pattern)) === before.local + 1).sort((a, b) => a.pitch - b.pitch);
  if (ending.length) return { from: ending[Math.min(k, ending.length - 1)]!.pitch, tie: k < ending.length };
  const latest = played.reduce<Note | undefined>((a, n) => (a && a.start > n.start ? a : n), undefined);
  return latest && { from: latest.pitch, tie: false };
}

/** The notes one part plays from song position `step` up to the next step, arpeggiated if it is on. */
export function partNotes(song: Song, part: number, step: number): PlayedNote[] {
  const { patch } = song.parts[part]!;
  const { pattern, local } = locate(song, step);
  const loop = patternSteps(song.patterns[pattern]!);
  const { notes, slides } = song.patterns[pattern]!.parts[part]!;
  if (!patch.arpMode) {
    return notes.filter((n) => n.start === local).sort((a, b) => a.pitch - b.pitch).map((n, k) => {
      const slide = slides[local] ? slideInto(song, part, step, k) : undefined;
      return { part, pitch: n.pitch, vel: n.vel, pos: step, len: Math.min(n.len, loop - n.start), ...(slide && { slide }) };
    });
  }
  const rate = ARP_RATE_STEPS[patch.arpRate]!;
  const out: PlayedNote[] = [];
  for (let pos = Math.ceil(step / rate) * rate; pos < step + 1; pos += rate) {
    const at = local + pos - step;
    const sounding = notes.filter((n) => n.start <= at && at < n.start + n.len);
    if (!sounding.length) continue;
    // The pattern starts again with every new chord.
    const from = Math.max(...sounding.map((n) => n.start));
    const index = Math.floor((at - from) / rate);
    const pitch = (i: number) => arpNote(sounding.map((n) => n.pitch), patch.arpMode, patch.arpOctaves, i);
    const slide = slides[local] && index > 0 ? { from: pitch(index - 1), tie: patch.arpGate === 1 } : undefined;
    out.push({ part, pitch: pitch(index), vel: Math.max(...sounding.map((n) => n.vel)), pos, len: rate * patch.arpGate, ...(slide && { slide }) });
  }
  return out;
}

let nextId = 1;

/** Engine events for one played note, `time` being when step `step` starts. */
export function noteEvents(song: Song, n: PlayedNote, step: number, time: number): EngineEvent[] {
  const { bpm, swing } = song.master;
  const id = nextId++;
  return [
    { t: time + span(step, n.pos, bpm, swing), k: 'on', part: n.part, id, note: n.pitch, vel: n.vel / 127, slide: n.slide },
    { t: time + span(step, n.pos + n.len, bpm, swing), k: 'off', part: n.part, id },
  ];
}

/** Everything the song plays in the step at song position `step`. Playback and the WAV export both call this. */
export function stepEvents(song: Song, step: number, time: number): EngineEvent[] {
  const { pattern, local } = locate(song, step);
  const { drums, parts } = song.patterns[pattern]!;
  const events: EngineEvent[] = [];
  drums.forEach((steps, track) => {
    const vel = steps[local % STEPS]!;
    if (vel > 0) events.push({ t: time, k: 'drum', track, vel: vel / 127 });
  });
  parts.forEach(({ accents }, part) => {
    events.push({ t: time, k: 'filter', part, accent: accents[local]! / 127 });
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
