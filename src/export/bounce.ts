import { Graph, loadEngine } from '../dsp/graph';
import { renderEvents } from '../sequencer/pattern';
import { LIMITER_LOOKAHEAD } from '../dsp/limiter';
import type { Song } from '../song';
import { encodeWav } from './wav';

const SAMPLE_RATE = 44100;

/** Renders the song through the live signal path, faster than real time. `tail` lets echoes and reverb ring out. */
export async function bounce(song: Song, bars: number, tail: boolean): Promise<ArrayBuffer> {
  const { events, seconds } = renderEvents(song, bars);
  const length = seconds + (tail ? Math.min(6, song.master.reverbTime + 0.5) : 0);
  const latency = Math.round(SAMPLE_RATE * LIMITER_LOOKAHEAD) - 1;
  const frames = Math.round(length * SAMPLE_RATE);
  const ctx = new OfflineAudioContext({ numberOfChannels: 2, length: frames + latency, sampleRate: SAMPLE_RATE });
  await loadEngine(ctx);
  const graph = new Graph(ctx, song, events);
  graph.output.connect(ctx.destination);
  const audio = await ctx.startRendering();
  // The limiter looks ahead, which delays everything: cut that off so the first beat is at zero.
  return encodeWav([0, 1].map((c) => audio.getChannelData(c).subarray(latency)), SAMPLE_RATE);
}
