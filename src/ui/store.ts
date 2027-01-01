import { GROOVES } from '../grooves';
import { PRESETS } from '../presets';
import { emptyPartPattern, type Part, type PartPattern, type Pattern, type Song, type Track } from '../song';

const HISTORY = 100;

/** The song being edited, what is selected on screen, and undo. */
export class Store {
  song: Song;
  /** Synth part whose sound and notes are on the panel, and that the keyboard plays. */
  part = 0;
  track = 0;
  bar = 0;
  octave = 4;
  /** Index of the starter groove loaded last, or -1 for a shared song. */
  groove = 0;
  private readonly past: string[] = [];
  private readonly future: string[] = [];
  private lastKey = '';
  private lastAt = 0;

  constructor(song: Song, private readonly changed: () => void) {
    this.song = song;
  }

  get currentPart(): Part {
    return this.song.parts[this.part]!;
  }
  get currentTrack(): Track {
    return this.song.tracks[this.track]!;
  }
  /** The pattern on screen. */
  get currentPattern(): Pattern {
    return this.song.patterns[this.song.current]!;
  }
  /** What the selected part plays in it. */
  get currentLane(): PartPattern {
    return this.currentPattern.parts[this.part]!;
  }

  /** Changes the song. Edits with the same key in quick succession, such as one knob turn, undo as one. */
  edit(key: string, change: (song: Song) => void) {
    const now = performance.now();
    if (key !== this.lastKey || now - this.lastAt > 800) {
      this.past.push(this.snapshot());
      if (this.past.length > HISTORY) this.past.shift();
      this.future.length = 0;
    }
    this.lastKey = key;
    this.lastAt = now;
    change(this.song);
    this.touch();
  }

  /** Makes the next edit its own undo step, however soon it comes. */
  endGesture() {
    this.lastKey = '';
  }

  select(change: Partial<Pick<Store, 'part' | 'track' | 'bar' | 'octave'>>) {
    Object.assign(this, change);
    this.touch();
  }

  selectPattern(i: number) {
    this.song.current = i;
    this.lastKey = '';
    this.touch();
  }

  /** Copies the pattern on screen over another one and shows that, ready to be varied. */
  copyPattern(to: number) {
    this.edit('copy', (s) => {
      s.patterns[to] = structuredClone(this.currentPattern);
      s.current = to;
    });
    this.lastKey = '';
  }

  clearLane() {
    this.edit('clear', () => (this.currentPattern.parts[this.part] = emptyPartPattern()));
  }

  load(song: Song, groove = -1) {
    this.edit('load', () => (this.song = song));
    this.lastKey = '';
    this.groove = groove;
    this.bar = 0;
    this.touch();
  }

  loadGroove(i: number) {
    this.load(GROOVES[i]!.song(), i);
  }

  loadPreset(i: number) {
    this.edit('preset', (s) => {
      const part = s.parts[this.part]!;
      part.preset = i;
      part.patch = { ...PRESETS[i]!.patch };
    });
    this.lastKey = '';
  }

  get canUndo() {
    return this.past.length > 0;
  }
  get canRedo() {
    return this.future.length > 0;
  }
  undo() {
    this.travel(this.past, this.future);
  }
  redo() {
    this.travel(this.future, this.past);
  }

  private travel(from: string[], to: string[]) {
    const state = from.pop();
    if (!state) return;
    to.push(this.snapshot());
    [this.song, this.groove] = JSON.parse(state) as [Song, number];
    this.lastKey = '';
    this.touch();
  }

  private snapshot() {
    return JSON.stringify([this.song, this.groove]);
  }

  private touch() {
    this.bar = Math.min(this.bar, this.currentPattern.bars - 1);
    this.changed();
  }
}
