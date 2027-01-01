import { defaults, PATCH, Wave, type Patch } from './params';

/** `demo` is the phrase played when the preset is picked while stopped. */
export type Preset = { name: string; patch: Patch; demo: number[] };

const preset = (name: string, demo: number[], patch: Partial<Patch>): Preset => ({ name, demo, patch: { ...defaults(PATCH), ...patch } });
const { Saw, Square, Triangle, Sine, SuperSaw, FM } = Wave;
const [LP, BP] = [0, 1];
const [CUTOFF, PITCH, AMP] = [0, 1, 2];

export const PRESETS: readonly Preset[] = [
  preset('Midnight Brass', [57, 60, 64, 69], {
    osc1Wave: Saw, osc2Wave: Saw, osc1Fine: -6, osc2Fine: 7, osc1Level: 0.8, osc2Level: 0.75, sub: 0.15,
    filterType: LP, cutoff: 420, reso: 0.12, envAmount: 0.52, keyTrack: 0.5, filterA: 0.09, filterD: 1.1, filterS: 0.5, filterR: 0.5,
    ampA: 0.035, ampD: 0.8, ampS: 0.82, ampR: 0.45, lfoDest: PITCH, lfoRate: 5.2, lfoDepth: 0.2,
    width: 0.6, drive: 0.12, chorus: 0.35, chorusRate: 0.6, delay: 0.14, reverb: 0.32, level: 0.6,
  }),
  preset('Tokyo Drift SuperSaw', [60, 63, 67, 70], {
    osc1Wave: SuperSaw, osc2Wave: SuperSaw, osc2Oct: 1, osc1Level: 0.9, osc2Level: 0.5, osc2Fine: 4, spread: 0.52, sub: 0.18, noise: 0.03,
    cutoff: 2600, reso: 0.08, envAmount: 0.32, keyTrack: 0.5, filterA: 0.003, filterD: 0.6, filterS: 0.4, filterR: 0.35,
    ampA: 0.006, ampD: 0.6, ampS: 0.78, ampR: 0.32, width: 0.9, drive: 0.15, chorus: 0.2, delay: 0.22, reverb: 0.3, level: 0.56,
  }),
  preset('Acid 303 Squelch', [36, 48, 39], {
    osc1Wave: Saw, osc1Level: 0.95, osc2Level: 0, mono: 1, glide: 0.07, width: 0,
    cutoff: 420, reso: 0.82, envAmount: 0.56, keyTrack: 0.3, filterA: 0.001, filterD: 0.32, filterS: 0.02, filterR: 0.12,
    ampA: 0.002, ampD: 1.2, ampS: 0.45, ampR: 0.06, drive: 0.5, delay: 0.16, reverb: 0.06, level: 0.92,
  }),
  preset('Neon Cyber Arp', [57, 60, 64, 67], {
    osc1Wave: Square, osc2Wave: Saw, osc2Oct: 1, osc1Level: 0.7, osc2Level: 0.45, pulseWidth: 0.32, osc2Fine: 6,
    cutoff: 900, reso: 0.35, envAmount: 0.42, keyTrack: 0.6, filterA: 0.001, filterD: 0.22, filterS: 0.1, filterR: 0.2,
    ampA: 0.002, ampD: 0.3, ampS: 0.35, ampR: 0.18, lfoDest: CUTOFF, lfoSync: 1, lfoDepth: 0.25,
    width: 0.7, chorus: 0.3, delay: 0.4, reverb: 0.22, level: 0.95, arpMode: 1, arpOctaves: 2, arpRate: 2, arpGate: 0.55,
  }),
  preset('Warm Electric Keys', [55, 60, 63, 67, 70], {
    osc1Wave: FM, osc2Wave: Sine, osc1Level: 0.8, osc2Level: 0.5, osc2Fine: 2, fmRatio: 1, fmAmount: 0.2, sub: 0.08,
    cutoff: 2600, reso: 0.05, envAmount: 0.15, keyTrack: 0.5, filterD: 0.9, filterS: 0.3,
    ampA: 0.003, ampD: 2.8, ampS: 0.22, ampR: 0.35, lfoDest: AMP, lfoRate: 4.6, lfoDepth: 0.25,
    width: 0.5, drive: 0.16, chorus: 0.38, chorusRate: 0.8, reverb: 0.2, delay: 0.05, level: 0.69,
  }),
  preset('Deep Sub 808 Bass', [29, 36], {
    osc1Wave: Sine, osc2Wave: Triangle, osc1Level: 1, osc2Level: 0.25, osc2Fine: 0, mono: 1, glide: 0.06, width: 0,
    cutoff: 900, reso: 0.02, envAmount: 0.25, keyTrack: 0.2, filterA: 0.001, filterD: 0.09, filterS: 0, filterR: 0.1,
    ampA: 0.002, ampD: 2.6, ampS: 0.25, ampR: 0.14, drive: 0.62, reverb: 0, level: 0.87,
  }),
  preset('Glass FM Bell', [72, 76, 79, 83], {
    osc1Wave: FM, osc2Wave: FM, osc2Oct: 1, osc1Level: 0.75, osc2Level: 0.3, osc2Fine: 5, fmRatio: 3.5, fmAmount: 0.38,
    cutoff: 9000, reso: 0, envAmount: 0.1, keyTrack: 0.3, ampA: 0.001, ampD: 3.2, ampS: 0, ampR: 1.6,
    filterD: 1, width: 0.8, chorus: 0.2, delay: 0.3, reverb: 0.5, level: 0.63,
  }),
  preset('Dreamy Tape Pad', [57, 60, 64, 71], {
    osc1Wave: SuperSaw, osc2Wave: Triangle, osc1Level: 0.6, osc2Level: 0.6, spread: 0.35, osc2Fine: -5, sub: 0.15, noise: 0.05, noiseColor: 1,
    cutoff: 750, reso: 0.1, envAmount: 0.18, keyTrack: 0.4, filterA: 0.9, filterD: 2.5, filterS: 0.6, filterR: 1.5,
    ampA: 0.45, ampD: 1.5, ampS: 0.85, ampR: 1.6, lfoDest: PITCH, lfoRate: 0.6, lfoDepth: 0.28,
    width: 0.9, drive: 0.2, chorus: 0.6, chorusRate: 0.35, delay: 0.15, reverb: 0.55, level: 0.63,
  }),
  preset('Pluck Lead', [72, 75, 79], {
    osc1Wave: Saw, osc2Wave: Square, osc2Fine: 8, osc1Level: 0.75, osc2Level: 0.5, pulseWidth: 0.4, sub: 0.1,
    cutoff: 500, reso: 0.25, envAmount: 0.55, keyTrack: 0.6, filterA: 0.001, filterD: 0.28, filterS: 0.05, filterR: 0.25,
    ampA: 0.001, ampD: 0.55, ampS: 0.1, ampR: 0.25, width: 0.6, chorus: 0.2, delay: 0.32, reverb: 0.25, level: 1,
  }),
  preset('Dark Reeses Bass', [33, 31], {
    osc1Wave: Saw, osc2Wave: Saw, osc1Fine: -14, osc2Fine: 14, osc1Level: 0.8, osc2Level: 0.8, sub: 0.4, mono: 1, glide: 0.04, width: 0.15,
    filterType: LP, cutoff: 850, reso: 0.18, envAmount: 0.2, keyTrack: 0.2, filterA: 0.002, filterD: 0.3, filterS: 0.3, filterR: 0.15,
    ampA: 0.003, ampD: 0.5, ampS: 0.85, ampR: 0.09, lfoDest: CUTOFF, lfoSync: 2, lfoDepth: 0.15, drive: 0.34, chorus: 0.08, reverb: 0.03, level: 0.78,
  }),
];

/** The Glass FM Bell is also the phonk cowbell: two clashing squares a fifth apart through a band-pass. */
export const COWBELL: Partial<Patch> = {
  osc1Wave: Square, osc2Wave: Square, osc1Oct: 0, osc2Oct: 0, osc2Semi: 7, osc2Fine: -14, osc1Level: 0.8, osc2Level: 0.75, pulseWidth: 0.5,
  filterType: BP, cutoff: 1500, reso: 0.18, envAmount: 0.1, keyTrack: 0.7, filterD: 0.12, filterS: 0,
  ampD: 0.42, ampS: 0, ampR: 0.12, width: 0.15, drive: 0.5, chorus: 0, delay: 0.12, reverb: 0.22, level: 0.87,
};
