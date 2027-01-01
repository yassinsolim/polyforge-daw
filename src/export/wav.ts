/** Interleaved 16-bit PCM in a canonical 44-byte-header RIFF/WAVE file. */
export function encodeWav(channels: readonly Float32Array[], sampleRate: number): ArrayBuffer {
  const count = channels.length;
  const frames = channels[0]?.length ?? 0;
  if (!count || channels.some((c) => c.length !== frames)) throw new Error('WAV channels must exist and have one length');
  const blockAlign = count * 2;
  const bytes = frames * blockAlign;
  const buffer = new ArrayBuffer(44 + bytes);
  const view = new DataView(buffer);
  const tag = (at: number, text: string) => [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  tag(0, 'RIFF');
  view.setUint32(4, 36 + bytes, true);
  tag(8, 'WAVE');
  tag(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, count, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  tag(36, 'data');
  view.setUint32(40, bytes, true);
  for (let c = 0; c < count; c++) {
    const data = channels[c]!;
    for (let i = 0, at = 44 + c * 2; i < frames; i++, at += blockAlign) {
      const x = Math.max(-1, Math.min(1, data[i]!));
      view.setInt16(at, Math.round(x * 32767), true);
    }
  }
  return buffer;
}
