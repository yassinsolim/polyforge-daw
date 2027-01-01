export const LIMITER_LOOKAHEAD = 0.003;

/**
 * Look-ahead stereo peak limiter. The gain is a moving average of a sliding minimum over the look-ahead window, so it
 * is already down when a peak arrives and the output never passes the ceiling.
 */
export class Limiter {
  /** Smallest gain applied since it was last read. */
  reduction = 1;
  private readonly size: number;
  private readonly delayL: Float32Array;
  private readonly delayR: Float32Array;
  private readonly gains: Float64Array;
  private readonly minValue: Float64Array;
  private readonly minIndex: Float64Array;
  private head = 0;
  private tail = 0;
  private sum: number;
  private env = 1;
  private i = 0;
  private readonly release: number;

  constructor(sampleRate: number, private readonly ceiling = 0.966, lookahead = LIMITER_LOOKAHEAD, release = 0.09) {
    this.size = Math.max(2, Math.round(sampleRate * lookahead));
    this.delayL = new Float32Array(this.size);
    this.delayR = new Float32Array(this.size);
    this.gains = new Float64Array(this.size).fill(1);
    this.minValue = new Float64Array(this.size + 1);
    this.minIndex = new Float64Array(this.size + 1);
    this.sum = this.size;
    this.release = 1 - Math.exp(-1 / (release * sampleRate));
  }

  get latency() {
    return this.size - 1;
  }

  process(inL: Float32Array, inR: Float32Array, outL: Float32Array, outR: Float32Array) {
    const { size, minValue, minIndex } = this;
    const cap = size + 1;
    for (let n = 0; n < inL.length; n++) {
      const l = inL[n]!;
      const r = inR[n]!;
      const peak = Math.max(Math.abs(l), Math.abs(r));
      const want = peak > this.ceiling ? this.ceiling / peak : 1;
      // Ring buffer of increasing candidates: its head is the minimum of the last `size` samples.
      while (this.head !== this.tail && minValue[(this.tail + cap - 1) % cap]! >= want) this.tail = (this.tail + cap - 1) % cap;
      minValue[this.tail] = want;
      minIndex[this.tail] = this.i;
      this.tail = (this.tail + 1) % cap;
      if (minIndex[this.head]! <= this.i - size) this.head = (this.head + 1) % cap;
      const min = minValue[this.head]!;
      this.env = min < this.env ? min : this.env + (min - this.env) * this.release;

      const at = this.i % size;
      this.sum += this.env - this.gains[at]!;
      this.gains[at] = this.env;
      const gain = Math.min(1, this.sum / size);
      if (gain < this.reduction) this.reduction = gain;
      this.delayL[at] = l;
      this.delayR[at] = r;
      const oldest = (at + 1) % size;
      outL[n] = this.delayL[oldest]! * gain;
      outR[n] = this.delayR[oldest]! * gain;
      this.i++;
    }
  }
}
