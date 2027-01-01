import { adsrLevel, type Adsr } from '../dsp/envelope';
import { usesFm } from '../dsp/synth';
import { PATCH, Wave, type Patch } from '../params';
import { PRESETS } from '../presets';
import { choice, knob, picker } from './controls';
import { attr, h, svg, text, type View } from './dom';
import type { Store } from './store';

const wave = (d: string) => `<svg viewBox="0 0 24 14" aria-hidden="true"><path d="${d}"/></svg>`;
const WAVE_FACES = [
  wave('M2 12 11 2V12L22 2V12'),
  wave('M2 12V2H9V12H16V2H22V12'),
  wave('M2 7 6 2 13 12 20 2 22 5'),
  wave('M2 7C4 0 8 0 10 7S16 14 18 7C19 3 21 1 22 2'),
  wave('M2 12 9 2V12M5 12 13 2V12M9 12 17 2V12M13 12 21 2V12'),
  wave('M2 7C3 0 4 0 5 7S7 14 8 7C8.5 3 9.500 3 10 7S11 11 12 7C13 0 14 0 15 7S17 14 18 7C18.500 3 19.500 3 20 7S21 10 22 7'),
];

const PART_NAMES = ['Part 1', 'Part 2'];

/** Part tabs, used by the synth panel and the piano roll. */
export function partTabs(store: Store): View {
  const tabs = PART_NAMES.map((name, i) =>
    h('button', { type: 'button', class: `part-tab p${i}`, onclick: () => store.select({ part: i }) }, h('b', {}, name), h('span')),
  );
  return {
    el: h('div', { class: 'part-tabs', role: 'group', 'aria-label': 'Synth part' }, ...tabs),
    update: () =>
      tabs.forEach((t, i) => {
        attr(t, 'aria-pressed', store.part === i);
        text(t.lastElementChild!, PRESETS[store.song.parts[i]!.preset]!.name);
      }),
  };
}

function curve(read: () => Adsr): View {
  const picture = svg('<svg class="curve" viewBox="0 0 120 34" preserveAspectRatio="none" aria-hidden="true"><path/></svg>');
  const path = picture.firstElementChild!;
  return {
    el: picture as unknown as HTMLElement,
    update() {
      const env = read();
      // Square-root widths keep a 2 ms attack visible beside a 2 s release.
      const widths = [env.a, env.d, 0.25, env.r].map((t) => Math.sqrt(t) + 0.03);
      const scale = 118 / widths.reduce((a, b) => a + b);
      const gate = env.a + env.d + 0.25;
      const ends = [env.a, env.a + env.d, gate, gate + env.r];
      let x = 1;
      let t0 = 0;
      let d = 'M1 33';
      widths.forEach((w, i) => {
        for (let k = 1; k <= 12; k++) {
          const level = adsrLevel(env, t0 + ((ends[i]! - t0) * k) / 12, gate);
          d += `L${(x + (w * scale * k) / 12).toFixed(1)} ${(33 - level * 31).toFixed(1)}`;
        }
        x += w * scale;
        t0 = ends[i]!;
      });
      attr(path, 'd', d);
    },
  };
}

export function synthPanel(store: Store, onPreset: () => void): View {
  const views: View[] = [];
  const add = (v: View) => (views.push(v), v.el);
  const bind = (key: keyof Patch, name?: string) => ({
    def: PATCH[key],
    name,
    get: () => store.currentPart.patch[key],
    set: (v: number) => store.edit(`patch.${key}`, (s) => (s.parts[store.part]!.patch[key] = v)),
  });
  const k = (key: keyof Patch, name?: string, size?: string) => add(knob(bind(key, name), size));
  const c = (key: keyof Patch, name?: string, faces?: readonly string[]) => add(choice(bind(key, name), faces));
  const p = (key: keyof Patch, name?: string) => add(picker(bind(key, name)));
  const module = (title: string, cls: string, ...rows: Node[]) => h('section', { class: `module ${cls}`, 'aria-label': title }, h('h3', {}, title), ...rows);
  const row = (...els: Node[]) => h('div', { class: 'row' }, ...els);
  const env = (key: 'amp' | 'filter', title: string) => {
    const at = (s: 'A' | 'D' | 'S' | 'R') => `${key}${s}` as keyof Patch;
    const read = () => {
      const { patch } = store.currentPart;
      return { a: patch[at('A')], d: patch[at('D')], s: patch[at('S')], r: patch[at('R')] };
    };
    return module(title, 'env', add(curve(read)), row(k(at('A'), `${title} attack`), k(at('D'), `${title} decay`), k(at('S'), `${title} sustain`), k(at('R'), `${title} release`)));
  };

  const presets = PRESETS.map((preset, i) =>
    h('button', { type: 'button', onclick: () => { store.loadPreset(i); onPreset(); } }, preset.name),
  );
  const mute = h('button', { type: 'button', class: 'mute', 'aria-label': 'Mute this part', onclick: () => store.edit('mute', (s) => { const part = s.parts[store.part]!; part.mute = !part.mute; }) }, 'Mute');

  const shapeModule = module('Shape', 'shape', row(k('pulseWidth', 'Pulse width'), k('spread', 'SuperSaw spread')), row(k('fmRatio'), k('fmAmount', 'FM amount')));
  const [pulse, spread, ratio, amount] = shapeModule.querySelectorAll('.knob');
  const el = h('section', { class: 'synth', 'aria-label': 'Synthesizer' },
    h('div', { class: 'bar' }, add(partTabs(store)), mute, h('div', { class: 'presets', role: 'group', 'aria-label': 'Synth presets' }, ...presets)),
    h('div', { class: 'modules voice-path' },
      module('Osc 1', 'osc', c('osc1Wave', 'Oscillator 1 wave', WAVE_FACES), row(k('osc1Oct', 'Oscillator 1 octave'), k('osc1Semi', 'Oscillator 1 semitones'), k('osc1Fine', 'Oscillator 1 fine tune'))),
      module('Osc 2', 'osc', c('osc2Wave', 'Oscillator 2 wave', WAVE_FACES), row(k('osc2Oct', 'Oscillator 2 octave'), k('osc2Semi', 'Oscillator 2 semitones'), k('osc2Fine', 'Oscillator 2 fine tune'))),
      shapeModule,
      module('Mixer', 'mixer', row(k('osc1Level'), k('osc2Level')), row(k('sub'), k('noise')), c('noiseColor', 'Noise color')),
      module('Filter', 'filter', c('filterType', 'Filter type'), row(k('cutoff', 'Filter cutoff', 'big'), k('reso', 'Resonance', 'big')), row(k('envAmount', 'Filter envelope amount'), k('keyTrack', 'Key tracking'))),
      env('filter', 'Filter env'),
      env('amp', 'Amp env'),
    ),
    h('div', { class: 'modules' },
      module('LFO', 'lfo', row(c('lfoDest', 'LFO destination'), p('lfoWave', 'LFO shape'), p('lfoSync', 'LFO tempo sync'), k('lfoRate', 'LFO rate'), k('lfoDepth', 'LFO depth'))),
      module('Arpeggiator', 'arp', row(p('arpMode', 'Arpeggiator mode'), p('arpRate', 'Arpeggiator rate'), k('arpOctaves', 'Arpeggiator octaves'), k('arpGate', 'Arpeggiator gate'))),
      module('Voice', 'voice', row(c('mono', 'Voice mode'), k('glide'), k('width', 'Stereo width'), k('level', 'Part level'))),
      module('Effects', 'fx', row(k('drive'), k('chorus'), k('chorusRate', 'Chorus rate'), k('delay', 'Delay send'), k('reverb', 'Reverb send'))),
    ),
  );
  return {
    el,
    update() {
      const { preset, patch, mute: muted } = store.currentPart;
      attr(el, 'data-part', store.part);
      const original = PRESETS[preset]!.patch;
      const edited = (Object.keys(original) as (keyof Patch)[]).some((key) => original[key] !== patch[key]);
      presets.forEach((b, i) => {
        attr(b, 'aria-pressed', i === preset);
        b.classList.toggle('edited', i === preset && edited);
        attr(b, 'title', i === preset && edited ? 'Edited: click to reload the preset' : '');
      });
      attr(mute, 'aria-pressed', muted);
      const waves = [patch.osc1Wave, patch.osc2Wave] as number[];
      pulse!.classList.toggle('idle', !waves.includes(Wave.Square));
      spread!.classList.toggle('idle', !waves.includes(Wave.SuperSaw));
      ratio!.classList.toggle('idle', !usesFm(patch));
      amount!.classList.toggle('idle', !usesFm(patch));
      for (const v of views) v.update();
    },
  };
}
