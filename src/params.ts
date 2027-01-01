/** Parameter tables. Order is the share-link wire order: append new entries, never reorder. */

export type ParamDef = {
  label: string;
  min: number;
  max: number;
  def: number;
  kind: 'lin' | 'exp' | 'int' | 'enum';
  unit?: 'Hz' | 's' | '%' | 'st' | 'ct' | 'x';
  options?: readonly string[];
};

const pct = (label: string, def: number, min = 0, max = 1): ParamDef => ({ label, min, max, def, kind: 'lin', unit: '%' });
const time = (label: string, def: number, min: number, max: number): ParamDef => ({ label, min, max, def, kind: 'exp', unit: 's' });
const pick = (label: string, options: readonly string[], def = 0): ParamDef => ({ label, min: 0, max: options.length - 1, def, kind: 'enum', options });
const int = (label: string, min: number, max: number, def = 0, unit?: ParamDef['unit']): ParamDef => ({ label, min, max, def, kind: 'int', unit });

export const WAVES = ['Saw', 'Square', 'Triangle', 'Sine', 'SuperSaw', 'FM'] as const;
export const Wave = { Saw: 0, Square: 1, Triangle: 2, Sine: 3, SuperSaw: 4, FM: 5 } as const;
export const FILTERS = ['LP', 'BP', 'HP'] as const;
export const LFO_WAVES = ['Sine', 'Triangle', 'Saw', 'Square', 'Random'] as const;
export const LFO_DESTS = ['Cutoff', 'Pitch', 'Amp'] as const;
export const ARP_MODES = ['Off', 'Up', 'Down', 'Up-Down', 'Random'] as const;

/** Tempo-synced lengths, in quarter-note beats. */
export const DIVISIONS = ['1/1', '1/2', '1/4', '1/8D', '1/8', '1/8T', '1/16'] as const;
export const DIVISION_BEATS = [4, 2, 1, 0.75, 0.5, 1 / 3, 0.25] as const;
/** Arpeggiator rates, in sequencer steps (sixteenths). */
export const ARP_RATES = ['1/4', '1/8', '1/16', '1/32'] as const;
export const ARP_RATE_STEPS = [4, 2, 1, 0.5] as const;

export const PATCH = {
  osc1Wave: pick('Wave', WAVES),
  osc1Oct: int('Octave', -2, 2),
  osc1Semi: int('Semi', -12, 12, 0, 'st'),
  osc1Fine: { label: 'Fine', min: -50, max: 50, def: 0, kind: 'lin', unit: 'ct' },
  osc1Level: pct('Osc 1', 0.8),
  osc2Wave: pick('Wave', WAVES),
  osc2Oct: int('Octave', -2, 2),
  osc2Semi: int('Semi', -12, 12, 0, 'st'),
  osc2Fine: { label: 'Fine', min: -50, max: 50, def: 7, kind: 'lin', unit: 'ct' },
  osc2Level: pct('Osc 2', 0.6),
  pulseWidth: pct('Pulse', 0.5, 0.05, 0.95),
  spread: pct('Spread', 0.4),
  fmRatio: { label: 'FM ratio', min: 0.5, max: 12, def: 2, kind: 'lin', unit: 'x' },
  fmAmount: pct('FM amt', 0.4),
  sub: pct('Sub', 0),
  noise: pct('Noise', 0),
  noiseColor: pick('Noise', ['White', 'Pink']),
  filterType: pick('Filter', FILTERS),
  cutoff: { label: 'Cutoff', min: 30, max: 18000, def: 4000, kind: 'exp', unit: 'Hz' },
  reso: pct('Reso', 0.15),
  envAmount: pct('Env', 0.3, -1, 1),
  keyTrack: pct('Key trk', 0.4),
  filterA: time('A', 0.005, 0.001, 5),
  filterD: time('D', 0.4, 0.005, 8),
  filterS: pct('S', 0.4),
  filterR: time('R', 0.3, 0.005, 8),
  ampA: time('A', 0.005, 0.001, 5),
  ampD: time('D', 0.5, 0.005, 8),
  ampS: pct('S', 0.7),
  ampR: time('R', 0.25, 0.005, 8),
  lfoWave: pick('Shape', LFO_WAVES),
  lfoRate: { label: 'Rate', min: 0.05, max: 20, def: 4, kind: 'exp', unit: 'Hz' },
  lfoSync: pick('Sync', ['Free', ...DIVISIONS]),
  lfoDepth: pct('Depth', 0),
  lfoDest: pick('To', LFO_DESTS),
  mono: pick('Voices', ['Poly', 'Mono']),
  glide: time('Glide', 0.001, 0.001, 1),
  width: pct('Width', 0.4),
  drive: pct('Drive', 0),
  chorus: pct('Chorus', 0),
  chorusRate: { label: 'Rate', min: 0.1, max: 6, def: 0.7, kind: 'exp', unit: 'Hz' },
  delay: pct('Delay', 0),
  reverb: pct('Reverb', 0.1),
  level: pct('Level', 0.7),
  arpMode: pick('Mode', ARP_MODES),
  arpRate: pick('Rate', ARP_RATES, 2),
  arpOctaves: int('Octaves', 1, 3, 1),
  arpGate: pct('Gate', 0.6, 0.1, 1),
} satisfies Record<string, ParamDef>;

export const MASTER = {
  bpm: int('BPM', 60, 200, 112),
  swing: pct('Swing', 0, 0, 0.65),
  volume: pct('Volume', 0.8),
  tape: pct('Tape', 0.2),
  duck: pct('Pump', 0),
  room: pct('Room', 0.1),
  delayTime: pick('Time', DIVISIONS, 3),
  delayFeedback: pct('Feedbk', 0.4, 0, 0.9),
  delayTone: { label: 'Tone', min: 400, max: 12000, def: 3500, kind: 'exp', unit: 'Hz' },
  reverbTime: time('Decay', 2.2, 0.3, 8),
  reverbTone: pct('Bright', 0.5),
} satisfies Record<string, ParamDef>;

export const TRACK = {
  level: pct('Level', 0.8),
  tune: int('Tune', -12, 12, 0, 'st'),
  decay: pct('Decay', 0.5),
  tone: pct('Tone', 0.5),
  pan: pct('Pan', 0, -1, 1),
} satisfies Record<string, ParamDef>;

export type Values<T> = { [K in keyof T]: number };
export type Patch = Values<typeof PATCH>;
export type Master = Values<typeof MASTER>;
export type TrackParams = Values<typeof TRACK>;

export const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);

export function defaults<T extends Record<string, ParamDef>>(defs: T): Values<T> {
  return Object.fromEntries(Object.entries(defs).map(([k, d]) => [k, d.def])) as Values<T>;
}

/** Any number to a legal value of this parameter; anything else to its default. */
export function legal(def: ParamDef, value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return def.def;
  const v = clamp(value, def.min, def.max);
  return def.kind === 'int' || def.kind === 'enum' ? Math.round(v) : v;
}

export function toNorm(def: ParamDef, value: number): number {
  return def.kind === 'exp'
    ? Math.log(value / def.min) / Math.log(def.max / def.min)
    : (value - def.min) / (def.max - def.min);
}

export function fromNorm(def: ParamDef, norm: number): number {
  const n = clamp(norm, 0, 1);
  return legal(def, def.kind === 'exp' ? def.min * (def.max / def.min) ** n : def.min + n * (def.max - def.min));
}

export function format(def: ParamDef, v: number): string {
  if (def.options) return def.options[v] ?? '';
  const sign = def.min < 0 && v > 0 ? '+' : '';
  switch (def.unit) {
    case '%': return `${sign}${Math.round(v * 100)}%`;
    case 'Hz': return v >= 1000 ? `${(v / 1000).toFixed(1)} kHz` : v >= 100 ? `${Math.round(v)} Hz` : `${v.toFixed(v < 10 ? 2 : 0)} Hz`;
    case 's': return v >= 1 ? `${v.toFixed(2)} s` : `${v < 0.01 ? (v * 1000).toFixed(1) : Math.round(v * 1000)} ms`;
    case 'st': return `${sign}${v} st`;
    case 'ct': return `${sign}${v.toFixed(1)} ct`;
    case 'x': return `${v.toFixed(2)}:1`;
    default: return `${sign}${v}`;
  }
}
