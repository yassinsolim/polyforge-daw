import { clamp } from '../params';

/**
 * Decibel spectrum to `out.length` bands from 30 Hz to 16 kHz, evenly spaced in pitch, each 0-1. Low bands narrower
 * than one FFT bin are interpolated; wide high bands take their loudest bin. High frequencies are lifted 3 dB per
 * octave, as music falls off at about that rate.
 */
export function bands(db: Float32Array, sampleRate: number, out: Uint8Array) {
  const hzPerBin = sampleRate / 2 / db.length;
  const edge = (i: number) => (30 * (16000 / 30) ** (i / out.length)) / hzPerBin;
  for (let i = 0; i < out.length; i++) {
    const from = edge(i);
    const to = Math.min(edge(i + 1), db.length - 1);
    let level: number;
    if (to - from < 1) {
      const at = Math.min((from + to) / 2, db.length - 1.001);
      const k = Math.floor(at);
      level = db[k]! + (db[k + 1]! - db[k]!) * (at - k);
    } else {
      level = -Infinity;
      for (let k = Math.ceil(from); k <= to; k++) level = Math.max(level, db[k]!);
    }
    const lift = 3 * Math.log2(((from + to) / 2) * hzPerBin / 1000);
    const x = clamp((level + lift + 76) / 56, 0, 1);
    out[i] = Math.round(255 * (Number.isFinite(x) ? x : 0));
  }
}

/** Where a rising zero crossing starts, so that the waveform stands still; 0 if there is none in the first half. */
export function trigger(samples: Float32Array): number {
  for (let i = 1; i < samples.length / 2; i++) if (samples[i - 1]! < 0 && samples[i]! >= 0) return i;
  return 0;
}
