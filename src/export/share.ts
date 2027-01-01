import { defaults, legal, MASTER, PATCH, TRACK, type ParamDef, type Values } from '../params';
import { PRESETS } from '../presets';
import { addNote } from '../sequencer/pattern';
import { SCALES } from '../sequencer/scale';
import { emptySong, emptyTrack, MAX_BARS, MAX_CHAIN, PATTERN_NAMES, STEPS, type Note, type Part, type PartPattern, type Pattern, type Song, type Track } from '../song';

const VERSION = 2;
const PREFIX = '#p=';
const MAX_NOTES = 1024;
const MAX_STEPS = MAX_BARS * STEPS;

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
const str = (x: unknown) => (typeof x === 'string' ? x : '');

/** Bytes as two hex digits each; nothing at all if every one is zero. */
const hex = (bytes: readonly number[]) => (bytes.some(Boolean) ? bytes.map((v) => v.toString(16).padStart(2, '0')).join('') : '');
const unhex = (x: unknown, count: number) => Array.from({ length: count }, (_, i) => int(parseInt(str(x).slice(i * 2, i * 2 + 2), 16), 0, 127, 0));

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
    [song.root, song.scale, song.current, Number(song.songMode), song.chain],
    song.tracks.map((t) => [pack(TRACK, t.params), Number(t.mute) + 2 * Number(t.solo)]),
    song.parts.map((p) => [p.preset, p.base, Number(p.mute), pack(PATCH, p.patch)]),
    song.patterns.map((p) => [
      p.bars,
      p.drums.map(hex),
      p.parts.map((part) => [
        hex(part.notes.flatMap((n) => [n.start, n.len, n.pitch, n.vel])),
        part.slides.some(Boolean) ? part.slides.map(Number).join('') : '',
        hex(part.accents),
      ]),
    ]),
  ]));
}

/** Notes from start, length, pitch and velocity in turn. */
function readNotes(numbers: readonly unknown[]): Note[] {
  let notes: Note[] = [];
  for (let n = 0; n + 3 < Math.min(numbers.length, MAX_NOTES * 4); n += 4) {
    const start = int(numbers[n], 0, MAX_STEPS - 1, 0);
    notes = addNote(notes, {
      start,
      len: int(numbers[n + 1], 1, MAX_STEPS - start, 1),
      pitch: int(numbers[n + 2], 0, 127, 60),
      vel: int(numbers[n + 3], 1, 127, 96),
    });
  }
  return notes;
}
const readBars = (x: unknown) => ([1, 2, 4].includes(x as number) ? (x as number) : MAX_BARS);
function readTrack(params: unknown, flags: unknown): Track {
  const bits = int(flags, 0, 3, 0);
  return { ...emptyTrack(), params: unpack(TRACK, params), mute: (bits & 1) > 0, solo: (bits & 2) > 0 };
}
const readPart = (part: Part, [preset, base, mute, patch]: unknown[]): Part => ({
  preset: int(preset, 0, PRESETS.length - 1, 0),
  base: int(base, 0, 103, part.base),
  mute: mute === 1,
  patch: unpack(PATCH, patch),
});

/** Version 1 had a single pattern, which becomes pattern A. */
function readV1(song: Song, [form, tracks, parts]: unknown[]) {
  const [bars, root, scale] = list(form);
  song.root = int(root, 0, 11, 0);
  song.scale = int(scale, 0, SCALES.length - 1, 0);
  const a = song.patterns[0]!;
  a.bars = readBars(bars);
  song.tracks = song.tracks.map((_, i) => {
    const [steps, params, flags] = list(list(tracks)[i]);
    a.drums[i] = unhex(steps, STEPS);
    return readTrack(params, flags);
  });
  song.parts = song.parts.map((part, i) => {
    const fields = list(list(parts)[i]);
    a.parts[i]!.notes = readNotes(list(fields[4]));
    return readPart(part, fields);
  });
}

function readV2(song: Song, [form, tracks, parts, patterns]: unknown[]) {
  const last = PATTERN_NAMES.length - 1;
  const [root, scale, current, songMode, chain] = list(form);
  song.root = int(root, 0, 11, 0);
  song.scale = int(scale, 0, SCALES.length - 1, 0);
  song.current = int(current, 0, last, 0);
  song.songMode = songMode === 1;
  const slots = list(chain).slice(0, MAX_CHAIN).map((p) => int(p, 0, last, 0));
  if (slots.length) song.chain = slots;
  song.tracks = song.tracks.map((_, i) => {
    const [params, flags] = list(list(tracks)[i]);
    return readTrack(params, flags);
  });
  song.parts = song.parts.map((part, i) => readPart(part, list(list(parts)[i])));
  song.patterns = song.patterns.map((empty, i): Pattern => {
    const [bars, drums, lanes] = list(list(patterns)[i]);
    return {
      bars: readBars(bars),
      drums: empty.drums.map((_, t) => unhex(list(drums)[t], STEPS)),
      parts: empty.parts.map((_, p): PartPattern => {
        const [notes, slides, accents] = list(list(lanes)[p]);
        return {
          notes: readNotes(unhex(notes, Math.min(MAX_NOTES * 4, str(notes).length >> 1))),
          slides: Array.from({ length: MAX_STEPS }, (_, s) => str(slides)[s] === '1'),
          accents: unhex(accents, MAX_STEPS),
        };
      }),
    };
  });
}

/** Reads a shared song. The link is untrusted, so every value is checked; null if it is not a song at all. */
export function decodeSong(text: string): Song | null {
  let data: unknown;
  try {
    data = JSON.parse(fromBase64Url(text));
  } catch {
    return null;
  }
  const [version, master, ...rest] = list(data);
  const read = version === 1 ? readV1 : version === VERSION ? readV2 : null;
  if (!read) return null;
  const song = emptySong(PRESETS[0]!.patch);
  song.master = unpack(MASTER, master);
  read(song, rest);
  return song;
}

export const shareUrl = (song: Song, page: string) => `${page.split('#')[0]}${PREFIX}${encodeSong(song)}`;
export const songFromHash = (hash: string) => (hash.startsWith(PREFIX) ? decodeSong(hash.slice(PREFIX.length)) : null);
