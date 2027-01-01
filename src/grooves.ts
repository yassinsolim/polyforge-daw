import type { Master, Patch, TrackParams } from './params';
import { COWBELL, PRESETS } from './presets';
import { emptyPartPattern, emptySong, MAX_BARS, NORMAL, STEPS, type Note, type Song } from './song';

/** One bar of a drum: x normal, X accent, o soft, - rest. */
const steps = (s: string) => Array.from({ length: STEPS }, (_, i) => ({ X: 122, x: NORMAL, o: 52 })[s.replaceAll(' ', '')[i]!] ?? 0);

/** Notes written as "start:length:pitch+pitch", relative to a bar; `!` marks an accent. */
function bar(index: number, text: string): Note[] {
  return text.trim().split(/\s+/).flatMap((word) => {
    const [start, len, pitches] = word.replace('!', '').split(':');
    return pitches!.split('+').map((p) => ({ start: index * STEPS + Number(start), len: Number(len), pitch: Number(p), vel: word.endsWith('!') ? 120 : 96 }));
  });
}
const bars = (...text: string[]) => text.flatMap((t, i) => bar(i, t));
const everyBar = <T>(one: T[]): T[] => Array.from({ length: MAX_BARS }, () => one).flat();
/** One bar of filter accents, a digit 0-9 per step. */
const levels = (s: string) => [...s.replaceAll(' ', '')].map((d) => Math.round((Number(d) / 9) * 127));

/** `slides` (x marks one) and `accents` are one bar, repeated. */
type PartSpec = { preset: string; base: number; notes: Note[]; tweak?: Partial<Patch>; slides?: string; accents?: string };
type GrooveSpec = {
  name: string;
  master: Partial<Master>;
  root: number;
  scale: number;
  drums: [pattern: string, params?: Partial<TrackParams>][];
  parts: PartSpec[];
};

const HATS = [3, 4];

/** Pattern A is the whole groove, B a break with only the hats and part 1, C the drums and part 2. D is left empty. */
function build(spec: GrooveSpec): Song {
  const song = emptySong(PRESETS[0]!.patch);
  Object.assign(song.master, spec.master);
  song.root = spec.root;
  song.scale = spec.scale;
  const a = song.patterns[0]!;
  spec.drums.forEach(([pattern, params], i) => {
    a.drums[i] = steps(pattern);
    Object.assign(song.tracks[i]!.params, params);
  });
  song.parts = spec.parts.map((p, i) => {
    const lane = a.parts[i]!;
    lane.notes = p.notes;
    if (p.slides) lane.slides = everyBar(steps(p.slides).map(Boolean));
    if (p.accents) lane.accents = everyBar(levels(p.accents));
    const preset = PRESETS.findIndex((x) => x.name === p.preset);
    return { preset, base: p.base, mute: false, patch: { ...PRESETS[preset]!.patch, ...p.tweak } };
  });
  const b = structuredClone(a);
  b.drums.forEach((d, i) => HATS.includes(i) || d.fill(0));
  b.parts[1] = emptyPartPattern();
  const c = structuredClone(a);
  c.parts[0] = emptyPartPattern();
  song.patterns.splice(1, 2, b, c);
  song.chain = [0, 0, 1, 2];
  return song;
}

const gallop = (low: number) => `0:1:${low}! 2:1:${low} 3:1:${low} 4:1:${low + 12} 6:1:${low} 7:1:${low} 8:1:${low}! 10:1:${low} 11:1:${low} 12:1:${low + 12} 14:1:${low} 15:1:${low + 7}`;

const SPECS: GrooveSpec[] = [
  {
    name: 'Synthwave Nightdrive',
    master: { bpm: 112, swing: 0, tape: 0.3, duck: 0.35, room: 0.16, delayTime: 3, delayFeedback: 0.42, reverbTime: 2.8 },
    root: 9,
    scale: 0,
    drums: [
      ['X--- x--- X--- x-x-', { tone: 0.45 }],
      ['---- X--- ---- X--o', { decay: 0.68, tone: 0.55 }],
      ['---- x--- ---- x---', { level: 0.6, decay: 0.65 }],
      ['x-o- x-o- x-o- x-oo', { level: 0.7 }],
      ['--x- --x- --x- --x-', { level: 0.55, decay: 0.35 }],
      ['---- ---- ---- ----'],
      ['---- ---- ---- --xx', { level: 0.6, tune: -3, pan: 0.3 }],
      ['---- ---- ---- ----', { level: 0.5 }],
    ],
    parts: [
      {
        preset: 'Midnight Brass', base: 55,
        notes: bars(
          '0:11:57+60+64! 0:6:76! 6:3:74 9:3:72 12:4:57+60+64 12:4:71',
          '0:11:57+60+65! 0:8:72! 8:4:69 12:4:57+60+65 12:4:67',
          '0:11:55+60+64! 0:6:67! 6:3:72 9:3:76 12:4:55+60+64 12:4:74',
          '0:10:55+59+62! 0:10:71! 10:2:74 12:4:55+59+62 12:4:79!',
        ),
      },
      { preset: 'Dark Reeses Bass', base: 24, notes: bars(gallop(33), gallop(29), gallop(36), gallop(31)), tweak: { envAmount: 0.3, filterD: 0.16, filterS: 0.1, ampS: 0.7, lfoDepth: 0 } },
    ],
  },
  {
    name: 'Tokyo Drift Phonk',
    master: { bpm: 128, swing: 0.08, tape: 0.75, duck: 0.45, room: 0.1, delayTime: 4, delayFeedback: 0.28, reverbTime: 1.4 },
    root: 5,
    scale: 0,
    drums: [
      ['X--x --X- --X- -x--', { tone: 0.95, decay: 0.6, level: 0.9 }],
      ['---- X--- ---- X---', { tone: 0.7, level: 0.75 }],
      ['---- X--- ---- X--x', { level: 0.75, tone: 0.7 }],
      ['x-xo x-xx x-xo xxxx', { level: 0.65, tone: 0.65, decay: 0.4 }],
      ['--x- ---- --x- ----', { level: 0.5, decay: 0.45 }],
      ['---- ---x ---- --x-', { level: 0.45, tune: 3, pan: -0.35 }],
      ['---- ---- ---- ----'],
      ['---- ---- ---- ----', { level: 0.5 }],
    ],
    parts: [
      {
        preset: 'Glass FM Bell', base: 60, tweak: COWBELL,
        notes: bars(
          '0:2:77! 3:2:77 6:2:80! 8:1:77 10:2:75! 12:1:72 14:2:75',
          '0:2:77! 3:2:77 6:2:84! 8:1:82 10:2:80! 12:1:77 14:2:75',
          '0:2:73! 3:2:73 6:2:77! 8:1:73 10:2:72! 12:1:68 14:2:72',
          '0:2:75! 3:2:75 6:2:79! 8:1:75 10:2:82! 12:2:80 14:2:79!',
        ),
      },
      {
        preset: 'Deep Sub 808 Bass', base: 24, tweak: { drive: 0.72, glide: 0.09, cutoff: 1500, level: 0.66 },
        notes: bars('0:4:29! 6:4:29! 10:3:29! 13:3:32', '0:4:29! 6:4:29! 10:4:29! 13:3:36', '0:4:25! 6:4:25! 10:3:25! 13:3:29', '0:4:27! 6:4:27! 10:4:27! 13:3:39!'),
      },
    ],
  },
  {
    name: 'Deep House',
    master: { bpm: 124, swing: 0.24, tape: 0.25, duck: 0.6, room: 0.14, delayTime: 3, delayFeedback: 0.5, delayTone: 2600, reverbTime: 2.4 },
    root: 0,
    scale: 0,
    drums: [
      ['X--- X--- X--- X---', { tone: 0.35, decay: 0.45 }],
      ['---- ---- ---- ---o', { level: 0.4 }],
      ['---- x--- ---- x---', { level: 0.75 }],
      ['o-oo o-ox o-oo o-xo', { level: 0.6, decay: 0.35 }],
      ['--X- --X- --X- --X-', { level: 0.7, decay: 0.42 }],
      ['---x --x- ---x ----', { level: 0.5, pan: 0.35 }],
      ['---- ---- ---- -o--', { level: 0.45, tune: 5, pan: -0.4 }],
      ['---- ---- ---- ----', { level: 0.5 }],
    ],
    parts: [
      {
        preset: 'Pluck Lead', base: 55, tweak: { cutoff: 900, envAmount: 0.45, filterD: 0.35, ampD: 0.7, reverb: 0.38, chorus: 0.45, delay: 0.36 },
        notes: bars(
          '0:2:58+60+63+67! 3:2:58+60+63+67 6:1:58+60+63+67 10:3:58+60+63+67!',
          '0:2:58+60+63+67! 3:2:58+60+63+67 6:1:58+60+63+70 11:2:58+60+63+70! 14:2:72',
          '0:2:56+60+63+67! 3:2:56+60+63+67 6:1:56+60+63+67 10:3:56+60+63+67!',
          '0:2:58+62+65+69! 3:2:58+62+65+69 6:1:58+62+65+69 11:2:58+62+65+70! 14:2:74',
        ),
      },
      {
        preset: 'Deep Sub 808 Bass', base: 24, tweak: { ampD: 0.9, drive: 0.6, cutoff: 1400 },
        notes: bars('2:2:36! 6:1:36 7:2:39 10:2:36! 14:2:34', '2:2:36! 6:1:36 7:2:43 10:2:36! 14:1:34 15:1:36', '2:2:29! 6:1:29 7:2:32 10:2:29! 14:2:36', '2:2:31! 6:1:31 7:2:34 10:2:31! 14:2:34'),
      },
    ],
  },
  {
    name: 'Lo-Fi Boom-Bap',
    master: { bpm: 88, swing: 0.5, tape: 0.85, duck: 0.25, room: 0.12, delayTime: 2, delayFeedback: 0.3, delayTone: 1600, reverbTime: 1.8, reverbTone: 0.25 },
    root: 2,
    scale: 3,
    drums: [
      ['X--- ---o --X- -o--', { tone: 0.55, decay: 0.38 }],
      ['---- X--o ---- X---', { tone: 0.45, decay: 0.42, tune: -2 }],
      ['---- ---- ---- ----'],
      ['x-o- x-oo x-o- x-o-', { level: 0.55, tone: 0.3, decay: 0.45 }],
      ['---- ---- ---- --o-', { level: 0.5, decay: 0.3 }],
      ['---- ---- ---o ----', { level: 0.4, tune: -4, pan: -0.3 }],
      ['---- ---- ---- ----'],
      ['---- ---- ---- ----', { level: 0.4 }],
    ],
    parts: [
      {
        preset: 'Warm Electric Keys', base: 53, tweak: { cutoff: 1700 },
        notes: bars(
          '0:7:53+57+60+64! 7:3:53+57+60+64 10:2:69 12:2:72 14:2:71',
          '0:7:53+59+62+64! 7:4:53+59+62+64 11:1:67 12:4:69!',
          '0:7:55+59+60+64! 7:3:55+59+60+64 10:2:67 12:2:71 14:2:67',
          '0:7:55+60+61+64! 7:5:55+60+61+64 12:2:69 14:2:73!',
        ),
      },
      {
        preset: 'Deep Sub 808 Bass', base: 24, tweak: { drive: 0.45, cutoff: 900, glide: 0.04, ampD: 1.4 },
        notes: bars('0:5:38! 7:2:38 10:4:38! 14:2:33', '0:5:31! 7:2:31 10:4:31! 14:2:35', '0:5:36! 7:2:36 10:4:36! 14:2:31', '0:5:33! 7:2:33 10:4:33! 14:2:37'),
      },
    ],
  },
  {
    name: 'Acid Warehouse',
    master: { bpm: 130, swing: 0.06, tape: 0.5, duck: 0.5, room: 0.12, delayTime: 3, delayFeedback: 0.38, delayTone: 3000, reverbTime: 1.8 },
    root: 9,
    scale: 0,
    drums: [
      ['X--- X--- X--- X---', { tone: 0.7, decay: 0.45 }],
      ['---- ---- ---- ---o', { level: 0.5 }],
      ['---- X--- ---- X---', { level: 0.7 }],
      ['x-o- x-o- x-o- x-oo', { level: 0.55, decay: 0.35 }],
      ['--X- --X- --X- --X-', { level: 0.65, decay: 0.4 }],
      ['---o --x- ---o -x--', { level: 0.4, tune: 2, pan: 0.3 }],
      ['---- ---- ---- ----'],
      ['---- ---- ---- ----', { level: 0.5 }],
    ],
    parts: [
      {
        preset: 'Acid 303 Squelch', base: 33,
        notes: bars(
          '0:1:33! 1:1:33 2:1:45 3:1:33 4:1:36! 6:1:33 7:1:45 8:1:33! 9:1:40 10:1:33 11:1:43 12:1:45! 14:1:33 15:1:36',
          '0:1:33! 1:1:33 2:1:45 3:1:33 4:1:36! 6:1:33 7:1:45 8:1:33! 9:1:40 10:1:33 11:1:43 12:1:48! 14:1:45 15:1:43',
          '0:1:33! 1:1:33 2:1:45 3:1:33 4:1:38! 6:1:33 7:1:45 8:1:33! 9:1:41 10:1:33 11:1:40 12:1:45! 14:1:33 15:1:36',
          '0:1:33! 1:1:33 2:1:45 3:1:33 4:1:36! 6:1:33 7:1:45 8:1:38! 9:1:43 10:1:38 11:1:43 12:1:50! 14:1:48 15:1:45',
        ),
        slides: '--x- ---x -x-- ---x',
        accents: '5020 7003 4060 9025',
      },
      {
        preset: 'Pluck Lead', base: 55, tweak: { reverb: 0.35, delay: 0.3 },
        notes: bars('3:1:57+60+64! 6:2:57+60+64', '3:1:57+60+64! 6:2:57+60+64 11:1:57+60+64', '3:1:57+60+65! 6:2:57+60+65', '3:1:55+59+62! 6:2:55+59+62 14:1:59+62+67'),
      },
    ],
  },
];

export const GROOVES = SPECS.map((s) => ({ name: s.name, bpm: s.master.bpm!, song: () => build(s) }));
