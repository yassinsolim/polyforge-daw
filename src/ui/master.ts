import { MASTER, type Master } from '../params';
import { knob, picker } from './controls';
import { h, type View } from './dom';
import type { Store } from './store';

export const masterBinding = (store: Store, key: keyof Master, name?: string) => ({
  def: MASTER[key],
  name,
  get: () => store.song.master[key],
  set: (v: number) => store.edit(`master.${key}`, (s) => (s.master[key] = v)),
});

/** Effects shared by everything: saturation, pumping, delay, reverb and the limiter. */
export function masterRack(store: Store): View & { reduction(gain: number): void } {
  const views: View[] = [];
  const k = (key: keyof Master, name: string) => {
    const v = knob(masterBinding(store, key, name));
    views.push(v);
    return v.el;
  };
  const time = picker(masterBinding(store, 'delayTime', 'Delay time'));
  views.push(time);
  const bar = h('i');
  const module = (title: string, ...els: Node[]) => h('section', { class: 'module', 'aria-label': title }, h('h3', {}, title), h('div', { class: 'row' }, ...els));
  const el = h('div', { class: 'rack', role: 'group', 'aria-label': 'Master effects' },
    module('Tape', k('tape', 'Tape saturation')),
    module('Kick duck', k('duck', 'Kick ducks the synths')),
    module('Ping-pong delay', time.el, k('delayFeedback', 'Delay feedback'), k('delayTone', 'Delay tone')),
    module('Reverb', k('reverbTime', 'Reverb decay'), k('reverbTone', 'Reverb brightness'), k('room', 'Drum room')),
    module('Limiter', h('div', { class: 'gr', role: 'img', 'aria-label': 'Limiter gain reduction' }, h('div', {}, bar), h('span', { class: 'label' }, 'Reduction'))),
  );
  return {
    el,
    update: () => views.forEach((v) => v.update()),
    reduction(gain) {
      // Full scale is 12 dB.
      bar.style.transform = `scaleX(${Math.min(1, (-20 * Math.log10(Math.max(gain, 0.01))) / 12)})`;
    },
  };
}
