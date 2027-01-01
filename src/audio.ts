import { engineParams, type EngineEvent } from './dsp/engine';
import { Graph, loadEngine } from './dsp/graph';
import { ARP_RATE_STEPS } from './params';
import { arpNote } from './sequencer/arp';
import { Cursor, locate, type Place } from './sequencer/arrange';
import { noteEvents, stepEvents, type PlayedNote } from './sequencer/pattern';
import { Scheduler } from './sequencer/scheduler';
import { span } from './sequencer/timing';
import type { Song } from './song';

type HeldKey = { part: number; pitch: number; vel: number; id: number };

/** What the screen needs to follow the sound: a place in the song or an event, and when it is heard. */
export type Cue = { time: number; place?: Place; event?: EngineEvent };

/** The live instrument: audio context, transport, and notes from the player's hands. */
export class Player {
  playing = false;
  /** The gain the limiter applies, 1 when idle. */
  reduction = 1;
  /** The gain the sidechain pump applies to the synths, 1 when idle. */
  pump = 1;
  readonly cues: Cue[] = [];
  spectrum: AnalyserNode | undefined;
  scope: [AnalyserNode, AnalyserNode] | undefined;
  private ctx: AudioContext | undefined;
  private graph: Graph | undefined;
  private starting: Promise<void> | undefined;
  private readonly held = new Map<string, HeldKey>();
  private sustain = false;
  private readonly sustained = new Set<string>();
  private nextId = -1;
  private arpFrom = 0;
  private readonly clock: Scheduler;
  private readonly cursor = new Cursor();

  constructor(private song: Song) {
    this.clock = new Scheduler(
      () => this.ctx!.currentTime,
      (step) => span(step, step + 1, this.song.master.bpm, this.song.master.swing),
      (step, time) => this.step(step, time),
    );
  }

  /** Seconds on the clock the cues use, allowing for the output device's delay. */
  get heardTime() {
    return this.ctx ? this.ctx.currentTime - (this.ctx.outputLatency || 0) : 0;
  }

  /** Starts audio. Browsers allow it only from a click or key press, so every gesture that makes sound calls this. */
  ready(): Promise<void> {
    if (this.ctx && this.ctx.state !== 'running') void this.ctx.resume();
    return (this.starting ??= this.create());
  }

  private async create() {
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    this.ctx = ctx;
    void ctx.resume();
    await loadEngine(ctx);
    const graph = new Graph(ctx, this.song);
    graph.onReduction = (gain) => (this.reduction = gain);
    graph.onPump = (gain) => (this.pump = gain);
    graph.output.connect(ctx.destination);
    this.spectrum = new AnalyserNode(ctx, { fftSize: 4096, smoothingTimeConstant: 0.35, minDecibels: -100, maxDecibels: -10 });
    graph.output.connect(this.spectrum);
    const split = new ChannelSplitterNode(ctx, { numberOfOutputs: 2 });
    graph.output.connect(split);
    this.scope = [0, 1].map((side) => {
      const a = new AnalyserNode(ctx, { fftSize: 2048 });
      split.connect(a, side);
      return a;
    }) as [AnalyserNode, AnalyserNode];
    this.graph = graph;
  }

  /** Takes a new or edited song. */
  update(song: Song) {
    this.song = song;
    this.graph?.update(song);
  }

  async play() {
    await this.ready();
    // The groove may have changed while the engine loaded.
    this.graph!.post({ type: 'params', params: engineParams(this.song) });
    this.playing = true;
    this.cues.length = 0;
    this.graph!.post({ type: 'flush' });
    this.send([{ t: this.ctx!.currentTime, k: 'sync' }]);
    this.arpFrom = 0;
    this.cursor.start();
    this.clock.start();
  }

  stop() {
    this.playing = false;
    this.clock.stop();
    this.cues.length = 0;
    this.graph?.post({ type: 'flush' });
    this.startArp();
  }

  /** Drops queued notes, for a song change in mid-play. */
  cut() {
    this.cues.length = 0;
    this.graph?.post({ type: 'flush' });
  }

  async keyDown(key: string, part: number, pitch: number, vel: number) {
    if (this.held.has(key)) this.release(key);
    const hold: HeldKey = { part, pitch, vel, id: this.nextId-- };
    this.held.set(key, hold);
    this.sustained.delete(key);
    await this.ready();
    // Let go while the engine was loading.
    if (this.held.get(key) !== hold) return;
    if (this.song.parts[part]!.patch.arpMode) {
      if (this.arpHeld(part).length === 1) this.arpFrom = this.clock.running ? this.clock.step : 0;
      this.startArp();
    } else {
      this.send([{ t: 0, k: 'on', part, id: hold.id, note: pitch, vel }]);
    }
  }

  keyUp(key: string) {
    if (!this.held.has(key)) return;
    if (this.sustain) this.sustained.add(key);
    else this.release(key);
  }

  setSustain(down: boolean) {
    this.sustain = down;
    if (down) return;
    for (const key of this.sustained) this.release(key);
    this.sustained.clear();
  }

  releaseAll() {
    this.sustain = false;
    this.sustained.clear();
    for (const key of [...this.held.keys()]) this.release(key);
  }

  bend(part: number, semitones: number) {
    this.graph?.post({ type: 'bend', part, semitones });
  }

  async hitDrum(track: number, vel: number) {
    await this.ready();
    this.send([{ t: 0, k: 'drum', track, vel: vel / 127 }]);
  }

  /** Plays a chord once, to hear a preset. */
  async audition(part: number, pitches: readonly number[]) {
    await this.ready();
    if (this.playing) return;
    const { patch } = this.song.parts[part]!;
    const t = this.ctx!.currentTime + 0.03;
    this.graph!.post({ type: 'flush' });
    const notes: PlayedNote[] = patch.arpMode
      ? Array.from({ length: 16 }, (_, i) => ({ part, pitch: arpNote(pitches, patch.arpMode, patch.arpOctaves, i), vel: 100, pos: i, len: patch.arpGate }))
      : patch.mono
        ? pitches.map((pitch, i) => ({ part, pitch, vel: 104, pos: i * 4, len: 3.6 }))
        : pitches.map((pitch) => ({ part, pitch, vel: 100, pos: 0, len: 7 }));
    this.send(notes.flatMap((n) => noteEvents(this.song, n, 0, t)));
  }

  /** Keys that are down, as "part:pitch". */
  get heldKeys() {
    return new Set([...this.held.values()].map((h) => `${h.part}:${h.pitch}`));
  }

  /** Peak level of the output, 0-1. */
  level(): number {
    if (!this.scope) return 0;
    let peak = 0;
    for (const a of this.scope) {
      a.getFloatTimeDomainData(samples);
      for (const x of samples) peak = Math.max(peak, Math.abs(x));
    }
    return peak;
  }

  private release(key: string) {
    const h = this.held.get(key)!;
    this.held.delete(key);
    this.send([{ t: 0, k: 'off', part: h.part, id: h.id }]);
    if (!this.playing && this.clock.running && this.held.size === 0) {
      this.clock.stop();
    }
  }

  private arpHeld(part: number) {
    return [...this.held.values()].filter((h) => h.part === part);
  }

  /** With the transport stopped, held keys drive the arpeggiator clock themselves. */
  private startArp() {
    if (this.clock.running || !this.graph) return;
    const wanted = [...this.held.values()].some((h) => this.song.parts[h.part]!.patch.arpMode);
    if (!wanted) return;
    this.arpFrom = 0;
    this.clock.start(0.01);
  }

  private step(step: number, time: number) {
    const events: EngineEvent[] = [];
    if (this.playing) {
      const pos = this.cursor.at(this.song, step);
      events.push(...stepEvents(this.song, pos, time));
      this.cues.push({ time, place: locate(this.song, pos) });
    }
    this.song.parts.forEach(({ patch }, part) => {
      const keys = patch.arpMode ? this.arpHeld(part) : [];
      if (!keys.length) return;
      const rate = ARP_RATE_STEPS[patch.arpRate]!;
      for (let pos = Math.ceil(step / rate) * rate; pos < step + 1; pos += rate) {
        const index = Math.max(0, Math.floor((pos - this.arpFrom) / rate));
        const pitch = arpNote(keys.map((k) => k.pitch), patch.arpMode, patch.arpOctaves, index);
        events.push(...noteEvents(this.song, { part, pitch, vel: 127 * Math.max(...keys.map((k) => k.vel)), pos, len: rate * patch.arpGate }, step, time));
      }
    });
    this.send(events);
  }

  private send(events: EngineEvent[]) {
    if (!this.graph || !events.length) return;
    this.graph.post({ type: 'events', events });
    for (const event of events) if (event.k !== 'sync' && event.k !== 'filter') this.cues.push({ time: event.t, event });
    this.cues.sort((a, b) => a.time - b.time);
    // A hidden tab keeps playing but draws nothing, so nobody reads the cues.
    if (this.cues.length > 2000) this.cues.splice(0, 1000);
  }
}

const samples = new Float32Array(2048);
