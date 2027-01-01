import { defaults, legal, MASTER, PATCH, TRACK, type ParamDef, type Values } from '../params';
import { PRESETS } from '../presets';
import { addNote } from '../sequencer/pattern';
import { SCALES } from '../sequencer/scale';
import { emptySong, emptyTrack, MAX_BARS, STEPS, type Note, type Song } from '../song';

const VERSION = 1;
const PREFIX = '#p=';
const MAX_NOTES = 1024;

/** Values in table order, to four significant digits. */
const pack = (defs: Record<string, ParamDef>, v: Record<string, number>) => Object.keys(defs).map((k) => Number(v[k]!.toPrecision(4)));

function unpack<T extends Record<string, ParamDef>>(defs: T, list: unknown): Values<T> {
  const values = Array.isArray(list) ? list : [];
  const out = defaults(defs);
  Object.entries(defs).forEach(([k, def], i) => ((out as Record<string, number>)[k] = legal(def, values[i])));
  return out;
}

const int = (x: unknown, min: number, max: number, fallback: number) =>
  typeof x === 'number' && Number.isFinite(x) ? Math.round(Math.min(max, Math.max(min, x))) : fallback;
const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
function fromBase64Url(text: string): string {
  const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
  return new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
}

export function encodeSong(song: Song): string {
  return toBase64Url(JSON.stringify([
    VERSION,
    pack(MASTER, song.master),
    [song.bars, song.root, song.scale],
    song.tracks.map((t) => [t.steps.map((v) => v.toString(16).padStart(2, '0')).join(''), pack(TRACK, t.params), Number(t.mute) + 2 * Number(t.solo)]),
    song.parts.map((p) => [p.preset, p.base, Number(p.mute), pack(PATCH, p.patch), p.notes.flatMap((n) => [n.start, n.len, n.pitch, n.vel])]),
  ]));
}

/** Reads a shared song. The link is untrusted, so every value is checked; null if it is not a song at all. */
export function decodeSong(text: string): Song | null {
  let data: unknown;
  try {
    data = JSON.parse(fromBase64Url(text));
  } catch {
    return null;
  }
  if (!Array.isArray(data) || data[0] !== VERSION) return null;
  const [, master, form, tracks, parts] = data as unknown[];
  const song = emptySong(PRESETS[0]!.patch);
  song.master = unpack(MASTER, master);
  const [bars, root, scale] = list(form);
  song.bars = [1, 2, 4].includes(bars as number) ? (bars as number) : MAX_BARS;
  song.root = int(root, 0, 11, 0);
  song.scale = int(scale, 0, SCALES.length - 1, 0);
  song.tracks = song.tracks.map((_, i) => {
    const [steps, params, flags] = list(list(tracks)[i]);
    const hex = typeof steps === 'string' ? steps : '';
    const bits = int(flags, 0, 3, 0);
    return {
      ...emptyTrack(),
      steps: Array.from({ length: STEPS }, (_, s) => int(parseInt(hex.slice(s * 2, s * 2 + 2), 16), 0, 127, 0)),
      params: unpack(TRACK, params),
      mute: (bits & 1) > 0,
      solo: (bits & 2) > 0,
    };
  });
  song.parts = song.parts.map((part, i) => {
    const [preset, base, mute, patch, flat] = list(list(parts)[i]);
    const numbers = list(flat).slice(0, MAX_NOTES * 4);
    let notes: Note[] = [];
    for (let n = 0; n + 3 < numbers.length; n += 4) {
      const start = int(numbers[n], 0, MAX_BARS * STEPS - 1, 0);
      notes = addNote(notes, {
        start,
        len: int(numbers[n + 1], 1, MAX_BARS * STEPS - start, 1),
        pitch: int(numbers[n + 2], 0, 127, 60),
        vel: int(numbers[n + 3], 1, 127, 96),
      });
    }
    return { preset: int(preset, 0, PRESETS.length - 1, 0), base: int(base, 0, 103, part.base), mute: mute === 1, patch: unpack(PATCH, patch), notes };
  });
  return song;
}

export const shareUrl = (song: Song, page: string) => `${page.split('#')[0]}${PREFIX}${encodeSong(song)}`;
export const songFromHash = (hash: string) => (hash.startsWith(PREFIX) ? decodeSong(hash.slice(PREFIX.length)) : null);
