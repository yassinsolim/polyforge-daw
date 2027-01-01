import type { Patch, TrackParams } from '../params';
import { audible, type Song } from '../song';
import { DrumKit } from './drums';
import { Pump } from './pump';
import { Synth } from './synth';

/** A glide into a note from the pitch `from`. With `tie`, the voice that just played it carries on without a new attack. */
export type Slide = { from: number; tie: boolean };

/** Times are in seconds on the audio clock; a time already past plays at once. */
export type EngineEvent =
  | { t: number; k: 'on'; part: number; id: number; note: number; vel: number; slide?: Slide | undefined }
  | { t: number; k: 'off'; part: number; id: number }
  | { t: number; k: 'drum'; track: number; vel: number }
  /** Opens the part's filter until the next such event; `accent` is 0-1. */
  | { t: number; k: 'filter'; part: number; accent: number }
  | { t: number; k: 'sync' };

export type EngineParams = {
  bpm: number;
  /** How deep a kick pushes the synths down: 0 not at all, 1 to silence. */
  duck: number;
  patches: Patch[];
  on: boolean[];
  drums: TrackParams[];
  drumsOn: boolean[];
};

export const engineParams = (s: Song): EngineParams => ({
  bpm: s.master.bpm,
  duck: s.master.duck,
  patches: s.parts.map((p) => p.patch),
  on: s.parts.map((p) => !p.mute),
  drums: s.tracks.map((t) => t.params),
  drumsOn: audible(s.tracks),
});

/** At the same instant, releases come before attacks so that a repeated note is struck again. */
const order = { sync: 0, off: 1, filter: 2, drum: 3, on: 4 } as const;

/** Notes the sequencer plays have positive ids; notes from the player's hands are negative. */
export class Engine {
  /** The lowest gain the pump has applied; whoever reads it sets it back to 1. */
  pumped = 1;
  private readonly pump: Pump;
  private readonly synths: Synth[];
  private readonly kit: DrumKit;
  private readonly gains: number[];
  private params: EngineParams;
  private queue: EngineEvent[] = [];

  constructor(private readonly sampleRate: number, params: EngineParams) {
    this.params = params;
    this.synths = params.patches.map((p, i) => new Synth(sampleRate, p, 1009 + i * 7919));
    this.kit = new DrumKit(sampleRate, params.drums, params.drumsOn);
    this.pump = new Pump(sampleRate);
    this.gains = params.on.map(Number);
  }

  setParams(params: EngineParams) {
    this.params = params;
    this.synths.forEach((s, i) => s.setPatch(params.patches[i]!));
    this.kit.set(params.drums, params.drumsOn);
  }

  schedule(events: readonly EngineEvent[]) {
    this.queue.push(...events);
    this.queue.sort((a, b) => a.t - b.t || order[a.k] - order[b.k]);
  }

  /** Stops the sequencer's notes, both sounding and queued. Held keys keep sounding. */
  flush() {
    this.queue = this.queue.filter((e) => e.k === 'off' && e.id < 0);
    for (const s of this.synths) {
      s.releaseAll((id) => id > 0);
      s.accent = 0;
    }
  }

  bend(part: number, semitones: number) {
    this.synths[part]!.bend = semitones;
  }

  /** Fills three stereo pairs (part 1, part 2, drums), which must be zeroed, splitting the block at every event. */
  process(out: readonly Float32Array[][], frame: number, n: number) {
    let at = 0;
    while (at < n) {
      let end = n;
      while (this.queue.length) {
        const due = Math.round(this.queue[0]!.t * this.sampleRate) - frame;
        if (due > at) {
          end = Math.min(n, due);
          break;
        }
        this.apply(this.queue.shift()!);
      }
      this.render(out, at, end - at);
      at = end;
    }
  }

  private apply(e: EngineEvent) {
    switch (e.k) {
      case 'on': return this.synths[e.part]!.noteOn(e.id, e.note, e.vel, e.slide);
      case 'off': return this.synths[e.part]!.noteOff(e.id);
      case 'filter': return void (this.synths[e.part]!.accent = e.accent);
      case 'drum':
        if (e.track === 0 && this.params.drumsOn[0]) this.pump.kick();
        return this.kit.hit(e.track, e.vel);
      case 'sync': for (const s of this.synths) s.syncLfo();
    }
  }

  private render(out: readonly Float32Array[][], at: number, n: number) {
    this.synths.forEach((s, i) => s.render(out[i]![0]!, out[i]![1]!, at, n, this.params.bpm));
    const drums = out[this.synths.length]!;
    this.kit.render(drums[0]!, drums[1]!, at, n);
    const { duck, on, bpm } = this.params;
    for (let i = at; i < at + n; i++) {
      const d = 1 - duck * this.pump.next(bpm);
      if (d < this.pumped) this.pumped = d;
      for (let p = 0; p < this.synths.length; p++) {
        const g = (this.gains[p]! += ((on[p] ? 1 : 0) - this.gains[p]!) * 0.004);
        out[p]![0]![i]! *= d * g;
        out[p]![1]![i]! *= d * g;
      }
    }
  }
}
