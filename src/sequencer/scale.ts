export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

export const SCALES = [
  { name: 'Minor', steps: [0, 2, 3, 5, 7, 8, 10] },
  { name: 'Major', steps: [0, 2, 4, 5, 7, 9, 11] },
  { name: 'Pentatonic', steps: [0, 3, 5, 7, 10] },
  { name: 'Dorian', steps: [0, 2, 3, 5, 7, 9, 10] },
] as const;

export const noteName = (midi: number) => `${NOTE_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;

export function inScale(midi: number, root: number, scale: number): boolean {
  return (SCALES[scale]!.steps as readonly number[]).includes((((midi - root) % 12) + 12) % 12);
}

/** The nearest pitch in the scale; of two equally near, the lower. */
export function quantize(midi: number, root: number, scale: number): number {
  for (let d = 0; d < 12; d++) {
    if (inScale(midi - d, root, scale)) return midi - d;
    if (inScale(midi + d, root, scale)) return midi + d;
  }
  return midi;
}

/** A chord of `size` notes stacked in thirds (every second scale note) on a pitch. */
export function stack(midi: number, root: number, scale: number, size: number): number[] {
  const out = [midi];
  let skip = true;
  for (let n = midi + 1; out.length < size && n <= 127; n++) {
    if (!inScale(n, root, scale)) continue;
    if (!skip) out.push(n);
    skip = !skip;
  }
  return out;
}
