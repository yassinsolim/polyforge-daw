import { patternSteps } from '../sequencer/arrange';
import { isEmpty, MAX_CHAIN, PATTERN_NAMES, STEPS } from '../song';
import { attr, h, text, type View } from './dom';
import type { Store } from './store';

export type Arranger = View & { playhead(slot: number, pattern: number): void };

/** The pattern bank and the order the patterns play in. */
export function arranger(store: Store): Arranger {
  const letters = (make: (name: string, i: number) => HTMLElement) => PATTERN_NAMES.map(make);
  const tabs = letters((name, i) => h('button', { type: 'button', 'aria-label': `Pattern ${name}`, onclick: () => store.selectPattern(i) }, name));
  const copies = letters((name, i) => h('button', { type: 'button', onclick: () => store.copyPattern(i) }, name)) as HTMLButtonElement[];
  const adds = letters((name, i) =>
    h('button', { type: 'button', 'aria-label': `Add pattern ${name} to the chain`, onclick: () => store.edit('chain', (s) => s.chain.push(i)) }, `+${name}`),
  ) as HTMLButtonElement[];
  const mode = h('button', { type: 'button', class: 'song-mode', title: 'Play the chain instead of looping one pattern', onclick: () => store.edit('songMode', (s) => (s.songMode = !s.songMode)) }, 'Song mode');
  const chain = h('ol', { class: 'chain', 'aria-label': 'Song chain' });
  const length = h('output', { class: 'chain-length', 'aria-label': 'Song length' });
  const group = (label: string, cls: string, ...els: Node[]) =>
    h('div', { class: 'picker' }, h('div', { class: `choice ${cls}`, role: 'group', 'aria-label': label }, ...els), h('span', { class: 'label' }, label));
  const copyLabel = h('span', { class: 'label' });
  const el = h('section', { class: 'arranger bar', 'aria-label': 'Patterns and song' },
    group('Pattern', 'bank', ...tabs),
    h('div', { class: 'picker' }, h('div', { class: 'choice', role: 'group', 'aria-label': 'Copy this pattern to' }, ...copies), copyLabel),
    mode,
    chain,
    group('Add to chain', '', ...adds),
    length,
  );

  let drawn = '';
  let heard = [-1, -1];
  const mark = () => {
    const [slot, pattern] = heard;
    [...chain.children].forEach((c, i) => c.classList.toggle('now', i === slot));
    tabs.forEach((t, i) => t.classList.toggle('now', i === pattern));
  };
  return {
    el,
    update() {
      const { song } = store;
      attr(el, 'data-song', song.songMode);
      tabs.forEach((t, i) => {
        attr(t, 'aria-pressed', i === song.current);
        t.classList.toggle('empty', isEmpty(song.patterns[i]!));
      });
      const from = PATTERN_NAMES[song.current]!;
      text(copyLabel, `Copy ${from} to`);
      copies.forEach((c, i) => {
        c.disabled = i === song.current;
        attr(c, 'aria-label', `Copy pattern ${from} to ${PATTERN_NAMES[i]}`);
      });
      attr(mode, 'aria-pressed', song.songMode);
      const key = song.chain.join();
      if (key !== drawn) {
        drawn = key;
        chain.replaceChildren(...song.chain.map((p, slot) => {
          const name = PATTERN_NAMES[p]!;
          const remove = h('button', { type: 'button', title: 'Remove from the chain', 'aria-label': `Remove pattern ${name} at position ${slot + 1}`, onclick: () => store.edit('chain', (s) => s.chain.splice(slot, 1)) }, name);
          remove.disabled = song.chain.length === 1;
          return h('li', {}, remove);
        }));
        mark();
      }
      for (const a of adds) a.disabled = song.chain.length >= MAX_CHAIN;
      const bars = song.chain.reduce((sum, p) => sum + patternSteps(song.patterns[p]!), 0) / STEPS;
      text(length, `${bars} ${bars === 1 ? 'bar' : 'bars'}`);
    },
    playhead(slot, pattern) {
      if (slot === heard[0] && pattern === heard[1]) return;
      heard = [slot, pattern];
      mark();
    },
  };
}
