import { STEPS, type Pattern, type Song } from '../song';

/** A point in the song: which entry of the sequence, the pattern there, and the step inside it. */
export type Place = { slot: number; pattern: number; local: number };

export const patternSteps = (p: Pattern) => p.bars * STEPS;

/** Pattern indexes in playing order: the chain in song mode, otherwise the pattern on screen. */
export const sequence = (song: Song): readonly number[] => (song.songMode ? song.chain : [song.current]);

/** Steps until the song repeats. */
export const songSteps = (song: Song) => sequence(song).reduce((sum, p) => sum + patternSteps(song.patterns[p]!), 0);

/** What plays at song position `pos`, in steps; the song repeats for ever. */
export function locate(song: Song, pos: number): Place {
  const order = sequence(song);
  let local = pos % songSteps(song);
  let slot = 0;
  for (let len; local >= (len = patternSteps(song.patterns[order[slot]!]!)); slot++) local -= len;
  return { slot, pattern: order[slot]!, local };
}

/**
 * Turns the steady clock of live playback into song positions. It remembers its place in the chain, so that editing
 * the chain or switching patterns during playback carries on from there instead of jumping.
 */
export class Cursor {
  private slot = 0;
  private local = 0;
  private step = 0;
  private songMode: boolean | undefined;

  start() {
    this.slot = this.local = this.step = 0;
    this.songMode = undefined;
  }

  /** The song position of clock step `step`. Steps may be skipped but never go back. */
  at(song: Song, step: number): number {
    const order = sequence(song);
    this.local += step - this.step;
    this.step = step;
    if (this.songMode !== undefined && this.songMode !== song.songMode) {
      // Turning song mode on starts the chain from the top, in time with the bar.
      this.slot = 0;
      this.local %= STEPS;
    }
    this.songMode = song.songMode;
    if (this.slot >= order.length) this.slot = 0;
    for (let len; this.local >= (len = patternSteps(song.patterns[order[this.slot]!]!)); this.slot = (this.slot + 1) % order.length) this.local -= len;
    const pos = order.slice(0, this.slot).reduce((sum, p) => sum + patternSteps(song.patterns[p]!), this.local);
    // Position 0 has nothing before it; a repeat of the song does, and a slide may need it.
    return pos === 0 && step > 0 ? songSteps(song) : pos;
  }
}
