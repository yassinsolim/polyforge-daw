import { DIVISION_BEATS } from '../params';
import { PARTS, type Song } from '../song';
import { engineParams, type EngineEvent } from './engine';
import { impulseResponse } from './reverb';
import type { EngineMessage, EngineOptions } from './worklet';
import workletUrl from './worklet.ts?worker&url';

const CURVE_RANGE = 8;
const curve = Float32Array.from({ length: 4097 }, (_, i) => Math.tanh((i / 2048 - 1) * CURVE_RANGE));

/** Tape-style saturation: unity gain for a half-scale signal at every drive setting, near linear at zero. */
class Saturator {
  readonly input: GainNode;
  readonly output: GainNode;
  constructor(ctx: BaseAudioContext) {
    this.input = new GainNode(ctx);
    this.output = new GainNode(ctx);
    const shaper = new WaveShaperNode(ctx, { curve, oversample: '4x' });
    this.input.connect(shaper).connect(this.output);
  }
  set(amount: number, apply: Apply) {
    const g = 0.4 * 30 ** amount;
    apply(this.input.gain, g / CURVE_RANGE);
    apply(this.output.gain, 0.5 / Math.tanh(0.5 * g));
  }
}

/** Two modulated delay lines swinging in opposite directions, one per side. */
class Chorus {
  readonly input: GainNode;
  readonly output: GainNode;
  private readonly wet: GainNode;
  private readonly lfo: OscillatorNode;
  constructor(ctx: BaseAudioContext) {
    this.input = new GainNode(ctx, { channelCount: 2, channelCountMode: 'explicit' });
    this.output = new GainNode(ctx);
    this.wet = new GainNode(ctx, { gain: 0 });
    this.lfo = new OscillatorNode(ctx, { frequency: 0.7 });
    const split = new ChannelSplitterNode(ctx, { numberOfOutputs: 2 });
    const merge = new ChannelMergerNode(ctx, { numberOfInputs: 2 });
    this.input.connect(this.output);
    this.input.connect(split);
    [0.0028, -0.0028].forEach((depth, side) => {
      const line = new DelayNode(ctx, { delayTime: 0.011 + side * 0.004, maxDelayTime: 0.05 });
      this.lfo.connect(new GainNode(ctx, { gain: depth })).connect(line.delayTime);
      split.connect(line, side);
      // Crossed sides widen the image.
      line.connect(merge, 0, 1 - side);
    });
    merge.connect(this.wet).connect(this.output);
    this.lfo.start();
  }
  set(amount: number, rate: number, apply: Apply) {
    apply(this.wet.gain, amount * 0.9);
    apply(this.output.gain, 1 / (1 + amount * 0.35));
    apply(this.lfo.frequency, rate);
  }
}

/** Echoes that alternate left and right, darker each time. */
class PingPong {
  readonly input: GainNode;
  readonly output: ChannelMergerNode;
  private readonly lines: DelayNode[];
  private readonly feedback: GainNode;
  private readonly tone: BiquadFilterNode;
  constructor(ctx: BaseAudioContext) {
    this.input = new GainNode(ctx, { channelCount: 1, channelCountMode: 'explicit' });
    this.output = new ChannelMergerNode(ctx, { numberOfInputs: 2 });
    this.lines = [0, 1].map(() => new DelayNode(ctx, { maxDelayTime: 4.1 }));
    this.feedback = new GainNode(ctx);
    this.tone = new BiquadFilterNode(ctx, { type: 'lowpass', Q: 0 });
    const cut = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 180, Q: 0 });
    const [l, r] = this.lines as [DelayNode, DelayNode];
    this.input.connect(cut).connect(this.tone).connect(l);
    l.connect(r);
    r.connect(this.feedback).connect(this.tone);
    l.connect(this.output, 0, 0);
    r.connect(this.output, 0, 1);
  }
  set(seconds: number, feedback: number, tone: number, apply: Apply) {
    for (const line of this.lines) apply(line.delayTime, seconds);
    apply(this.feedback.gain, feedback);
    apply(this.tone.frequency, tone);
  }
}

type Apply = (param: AudioParam, value: number) => void;

type Channel = { drive: Saturator; chorus: Chorus; delay: GainNode; reverb: GainNode };

export async function loadEngine(ctx: BaseAudioContext) {
  await ctx.audioWorklet.addModule(workletUrl);
}

/** The whole signal path. Live playback and the WAV render build the same one. */
export class Graph {
  readonly output: AudioWorkletNode;
  onReduction?: (gain: number) => void;
  /** The lowest gain the pump has applied since the last call. */
  onPump?: (gain: number) => void;
  private readonly engine: AudioWorkletNode;
  private readonly channels: Channel[];
  private readonly room: GainNode;
  private readonly tape: Saturator;
  private readonly volume: GainNode;
  private readonly echo: PingPong;
  private readonly reverb: ConvolverNode;
  private irKey = '';
  private irTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly ctx: BaseAudioContext, song: Song, events: EngineEvent[] = []) {
    const processorOptions: EngineOptions = { params: engineParams(song), events };
    this.engine = new AudioWorkletNode(ctx, 'polyforge-engine', { numberOfInputs: 0, numberOfOutputs: PARTS + 1, outputChannelCount: new Array(PARTS + 1).fill(2), processorOptions });
    this.engine.port.onmessage = ({ data }: MessageEvent<number>) => this.onPump?.(data);
    this.output = new AudioWorkletNode(ctx, 'polyforge-limiter', { channelCount: 2, channelCountMode: 'explicit', outputChannelCount: [2] });
    this.output.port.onmessage = ({ data }: MessageEvent<number>) => this.onReduction?.(data);

    this.echo = new PingPong(ctx);
    this.reverb = new ConvolverNode(ctx);
    this.tape = new Saturator(ctx);
    this.volume = new GainNode(ctx);
    this.tape.output.connect(this.volume).connect(this.output);
    this.echo.output.connect(this.tape.input);
    this.echo.output.connect(new GainNode(ctx, { gain: 0.2 })).connect(this.reverb);
    this.reverb.connect(this.tape.input);

    this.channels = Array.from({ length: PARTS }, (_, i) => {
      const c: Channel = { drive: new Saturator(ctx), chorus: new Chorus(ctx), delay: new GainNode(ctx), reverb: new GainNode(ctx) };
      this.engine.connect(c.drive.input, i);
      c.drive.output.connect(c.chorus.input);
      c.chorus.output.connect(this.tape.input);
      c.chorus.output.connect(c.delay).connect(this.echo.input);
      c.chorus.output.connect(c.reverb).connect(this.reverb);
      return c;
    });
    this.room = new GainNode(ctx);
    this.engine.connect(this.tape.input, PARTS);
    this.engine.connect(new BiquadFilterNode(ctx, { type: 'highpass', frequency: 300, Q: 0 }), PARTS).connect(this.room).connect(this.reverb);
    this.apply(song, (param, value) => (param.value = value));
  }

  post(message: EngineMessage) {
    this.engine.port.postMessage(message);
  }

  /** Moves every control to the song's settings without clicks. */
  update(song: Song) {
    this.post({ type: 'params', params: engineParams(song) });
    this.apply(song, (param, value) => param.setTargetAtTime(value, this.ctx.currentTime, 0.015));
  }

  private apply(song: Song, apply: Apply) {
    const m = song.master;
    this.channels.forEach((c, i) => {
      const p = song.parts[i]!.patch;
      c.drive.set(p.drive, apply);
      c.chorus.set(p.chorus, p.chorusRate, apply);
      apply(c.delay.gain, p.delay * 0.8);
      apply(c.reverb.gain, p.reverb * 1.4);
    });
    apply(this.room.gain, m.room);
    this.tape.set(m.tape * 0.7, apply);
    apply(this.volume.gain, m.volume * m.volume * 1.6);
    this.echo.set((60 / m.bpm) * DIVISION_BEATS[m.delayTime]!, m.delayFeedback, m.delayTone, apply);
    this.setRoom(m.reverbTime, m.reverbTone);
  }

  private setRoom(seconds: number, tone: number) {
    const key = `${seconds.toFixed(2)}/${tone.toFixed(2)}`;
    if (key === this.irKey) return;
    const first = this.irKey === '';
    this.irKey = key;
    const build = () => {
      const [l, r] = impulseResponse(this.ctx.sampleRate, seconds, tone);
      const buffer = new AudioBuffer({ length: l.length, numberOfChannels: 2, sampleRate: this.ctx.sampleRate });
      buffer.copyToChannel(l as Float32Array<ArrayBuffer>, 0);
      buffer.copyToChannel(r as Float32Array<ArrayBuffer>, 1);
      this.reverb.buffer = buffer;
    };
    clearTimeout(this.irTimer);
    // Building a room takes tens of milliseconds, so wait for a turning knob to settle.
    if (first) build();
    else this.irTimer = setTimeout(build, 180);
  }
}
