import { defaults, MASTER, TRACK, type Master, type Patch, type TrackParams } from './params';

export const STEPS = 16;
export const MAX_BARS = 4;
export const PARTS = 2;
export const TRACK_NAMES = ['808 Kick', 'Snare', 'Clap', 'Closed Hat', 'Open Hat', 'Rimshot', 'Tom', 'Crash'] as const;
/** Steps at or above this velocity are accents: louder and brighter. */
export const ACCENT = 112;
export const NORMAL = 92;

/** Start and length in sixteenth steps, MIDI pitch, velocity 1-127. */
export type Note = { start: number; len: number; pitch: number; vel: number };
export type Track = { steps: number[]; params: TrackParams; mute: boolean; solo: boolean };
export type Part = { preset: number; base: number; patch: Patch; notes: Note[]; mute: boolean };
export type Song = {
  master: Master;
  /** Loop length of the synth parts. The drum pattern repeats every bar. */
  bars: number;
  root: number;
  scale: number;
  tracks: Track[];
  parts: Part[];
};

export function emptyTrack(): Track {
  return { steps: new Array<number>(STEPS).fill(0), params: defaults(TRACK), mute: false, solo: false };
}

export function emptySong(patch: Patch): Song {
  return {
    master: defaults(MASTER),
    bars: MAX_BARS,
    root: 9,
    scale: 0,
    tracks: TRACK_NAMES.map(emptyTrack),
    parts: [48, 24].map((base) => ({ preset: 0, base, patch: { ...patch }, notes: [], mute: false })),
  };
}

/** Whether each drum track sounds, given mutes and solos. */
export function audible(tracks: readonly Track[]): boolean[] {
  const solo = tracks.some((t) => t.solo);
  return tracks.map((t) => (solo ? t.solo : !t.mute));
}
