import { defaults, MASTER, TRACK, type Master, type Patch, type TrackParams } from './params';

export const STEPS = 16;
export const MAX_BARS = 4;
export const PARTS = 2;
export const PATTERN_NAMES = ['A', 'B', 'C', 'D'] as const;
export const MAX_CHAIN = 16;
export const TRACK_NAMES = ['808 Kick', 'Snare', 'Clap', 'Closed Hat', 'Open Hat', 'Rimshot', 'Tom', 'Crash'] as const;
/** Steps at or above this velocity are accents: louder and brighter. */
export const ACCENT = 112;
export const NORMAL = 92;

/** Start and length in sixteenth steps, MIDI pitch, velocity 1-127. */
export type Note = { start: number; len: number; pitch: number; vel: number };
export type Track = { params: TrackParams; mute: boolean; solo: boolean };
export type Part = { preset: number; base: number; patch: Patch; mute: boolean };
/**
 * What one part plays in a pattern. The lanes have one entry per step of the longest pattern: `slides` marks steps
 * whose notes glide in from the note before, `accents` (0-127) is how far each step opens the filter.
 */
export type PartPattern = { notes: Note[]; slides: boolean[]; accents: number[] };
/** `drums` holds one bar of velocities per track, repeated through the `bars` the synth parts last. */
export type Pattern = { bars: number; drums: number[][]; parts: PartPattern[] };
export type Song = {
  master: Master;
  root: number;
  scale: number;
  tracks: Track[];
  parts: Part[];
  patterns: Pattern[];
  /** Index of the pattern on screen, which is also the one that loops outside song mode. */
  current: number;
  /** Pattern indexes in playing order, never empty. Played only in song mode. */
  chain: number[];
  songMode: boolean;
};

export const emptyTrack = (): Track => ({ params: defaults(TRACK), mute: false, solo: false });

export const emptyPartPattern = (): PartPattern => ({
  notes: [],
  slides: new Array<boolean>(MAX_BARS * STEPS).fill(false),
  accents: new Array<number>(MAX_BARS * STEPS).fill(0),
});

export const emptyPattern = (): Pattern => ({
  bars: MAX_BARS,
  drums: TRACK_NAMES.map(() => new Array<number>(STEPS).fill(0)),
  parts: Array.from({ length: PARTS }, emptyPartPattern),
});

export const isEmpty = (p: Pattern) => p.drums.every((d) => d.every((v) => !v)) && p.parts.every((part) => !part.notes.length);

export function emptySong(patch: Patch): Song {
  return {
    master: defaults(MASTER),
    root: 9,
    scale: 0,
    tracks: TRACK_NAMES.map(emptyTrack),
    parts: [48, 24].map((base) => ({ preset: 0, base, patch: { ...patch }, mute: false })),
    patterns: PATTERN_NAMES.map(emptyPattern),
    current: 0,
    chain: [0],
    songMode: false,
  };
}

/** Whether each drum track sounds, given mutes and solos. */
export function audible(tracks: readonly Track[]): boolean[] {
  const solo = tracks.some((t) => t.solo);
  return tracks.map((t) => (solo ? t.solo : !t.mute));
}
