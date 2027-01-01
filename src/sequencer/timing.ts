import { clamp } from '../params';

export const MAX_SWING = 0.65;

/** Seconds per sixteenth step. */
export const stepSeconds = (bpm: number) => 60 / bpm / 4;

/**
 * Moves a position, in steps, to where swing puts it. Every second step is late by half the swing amount, so 65% is
 * just short of a triplet shuffle; positions inside a step stretch or shrink with it. Bars keep their length.
 */
export function warp(pos: number, swing: number): number {
  const late = clamp(swing, 0, MAX_SWING) / 2;
  const pair = Math.floor(pos / 2) * 2;
  const x = pos - pair;
  return pair + (x < 1 ? x * (1 + late) : 1 + late + (x - 1) * (1 - late));
}

/** Seconds from step `from` to position `to`. */
export const span = (from: number, to: number, bpm: number, swing: number) => (warp(to, swing) - warp(from, swing)) * stepSeconds(bpm);
