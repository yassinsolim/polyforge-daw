/** Spreads 32-bit integers, so that "random" is the same in playback, in the export and after a reload. */
function hash(n: number): number {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** The notes one arpeggio cycle plays, in order. `mode` indexes ARP_MODES; Random has the order of Up. */
export function arpCycle(held: readonly number[], mode: number, octaves: number): number[] {
  const chord = [...new Set(held)].sort((a, b) => a - b);
  const up = Array.from({ length: octaves }, (_, o) => chord.map((n) => n + 12 * o)).flat();
  const unique = [...new Set(up)].sort((a, b) => a - b);
  if (mode === 2) return unique.reverse();
  // The ends are not repeated: C E G E, not C E G G E C.
  if (mode === 3) return [...unique, ...unique.slice(1, -1).reverse()];
  return unique;
}

/** The note of tick `index`. */
export function arpNote(held: readonly number[], mode: number, octaves: number, index: number): number {
  const cycle = arpCycle(held, mode, octaves);
  const at = mode === 4 ? hash(index) % cycle.length : ((index % cycle.length) + cycle.length) % cycle.length;
  return cycle[at]!;
}
