import { Random } from './math';

/**
 * A synthetic room: a few early reflections, then decorrelated stereo noise that falls 60 dB in `seconds` and loses
 * its top end as it fades. `tone` 0-1 is the brightness.
 */
export function impulseResponse(sampleRate: number, seconds: number, tone: number, seed = 4242): [Float32Array, Float32Array] {
  const length = Math.ceil(sampleRate * (seconds * 1.1 + 0.03));
  const rnd = new Random(seed);
  const predelay = Math.round(sampleRate * 0.012);
  const channel = () => {
    const ir = new Float32Array(length);
    for (let i = 0; i < 9; i++) {
      const at = predelay + Math.round(sampleRate * (0.002 + 0.055 * rnd.next()));
      if (at < length) ir[at]! += rnd.bipolar() * (1 - i / 12) * 0.9;
    }
    let low = 0;
    let rumble = 0;
    const bright = 1500 * 9 ** tone;
    for (let i = predelay; i < length; i++) {
      const t = (i - predelay) / sampleRate;
      const hz = 500 + bright * Math.exp((-2.5 * t) / seconds);
      const c = 1 - Math.exp((-2 * Math.PI * hz) / sampleRate);
      low += (rnd.bipolar() - low) * c;
      rumble += (low - rumble) * 0.018;
      const build = Math.min(1, t / 0.025);
      ir[i]! += (low - rumble) * build * Math.exp((-6.908 * t) / seconds);
    }
    return ir;
  };
  return [channel(), channel()];
}
