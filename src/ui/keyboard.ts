import { inScale, noteName } from '../sequencer/scale';
import { clamp } from '../params';
import { button } from './controls';
import { attr, h, text, type View } from './dom';
import type { Store } from './store';

/** Physical keys by semitone above the lowest C: Z to M with S D G H J, then Q to P with the number row. */
const ROW_1 = ['KeyZ', 'KeyS', 'KeyX', 'KeyD', 'KeyC', 'KeyV', 'KeyG', 'KeyB', 'KeyH', 'KeyN', 'KeyJ', 'KeyM'];
const ROW_2 = ['KeyQ', 'Digit2', 'KeyW', 'Digit3', 'KeyE', 'KeyR', 'Digit5', 'KeyT', 'Digit6', 'KeyY', 'Digit7', 'KeyU', 'KeyI', 'Digit9', 'KeyO', 'Digit0', 'KeyP'];
const SEMITONE = new Map([...ROW_1, ...ROW_2].map((code, i) => [code, i]));
const LABELS = [...ROW_1, ...ROW_2].map((c) => c.replace(/Key|Digit/, ''));
const KEYS = LABELS.length;
const BLACK = [1, 3, 6, 8, 10];

export type NoteInput = { down(key: string, pitch: number, vel: number): void; up(key: string): void; releaseAll(): void };

/** True while typing belongs to a form control. */
const typing = (e: KeyboardEvent) => e.target instanceof Element && e.target.closest('input, select, dialog') !== null;

export type Keyboard = View & { light(pitches: ReadonlySet<number>): void };

export function keyboard(store: Store, input: NoteInput): Keyboard {
  const base = () => store.octave * 12;
  const keys: HTMLElement[] = [];
  const whites: HTMLElement[] = [];
  for (let i = 0; i < KEYS; i++) {
    const black = BLACK.includes(i % 12);
    const key = h('div', { class: black ? 'key black' : 'key white', 'data-key': i }, h('span', { class: 'name' }), h('kbd', {}, LABELS[i]!));
    keys.push(key);
    if (black) whites.at(-1)!.append(key);
    else whites.push(key);
  }
  const bed = h('div', { class: 'keys', role: 'group', 'aria-label': 'Keyboard. Play with the Z to M and Q to P rows of your computer keyboard.' }, ...whites);

  /** Key under each pointer, so that several fingers play chords and a slide plays a glissando. */
  const under = new Map<number, number>();
  const touch = (e: PointerEvent) => {
    const key = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('.key');
    const i = key && bed.contains(key) ? Number(key.dataset.key) : -1;
    if (under.get(e.pointerId) === i) return;
    input.up(`pointer${e.pointerId}`);
    under.set(e.pointerId, i);
    if (i < 0) return;
    const box = key!.getBoundingClientRect();
    input.down(`pointer${e.pointerId}`, base() + i, clamp(0.45 + 0.6 * ((e.clientY - box.top) / box.height), 0.4, 1));
  };
  bed.addEventListener('pointerdown', (e) => {
    bed.setPointerCapture(e.pointerId);
    touch(e);
  });
  bed.addEventListener('pointermove', (e) => under.has(e.pointerId) && touch(e));
  bed.addEventListener('lostpointercapture', (e) => {
    under.delete(e.pointerId);
    input.up(`pointer${e.pointerId}`);
  });

  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
    if (e.code === 'Minus' || e.code === 'Equal') return shift(e.code === 'Minus' ? -1 : 1);
    const i = SEMITONE.get(e.code);
    if (i === undefined || e.repeat) return;
    input.down(e.code, base() + i, e.shiftKey ? 1 : 0.8);
  });
  addEventListener('keyup', (e) => input.up(e.code));
  addEventListener('blur', () => input.releaseAll());

  const shift = (by: number) => {
    input.releaseAll();
    store.select({ octave: clamp(store.octave + by, 1, 7) });
  };
  const range = h('output');
  const el = h('section', { class: 'keyboard', 'aria-label': 'Keyboard' },
    h('div', { class: 'octave' }, h('span', { class: 'label' }, 'Octave'), h('div', { class: 'choice' }, button('-', () => shift(-1), { 'aria-label': 'Octave down' }), button('+', () => shift(1), { 'aria-label': 'Octave up' })), range),
    bed,
  );
  return {
    el,
    update() {
      attr(el, 'data-part', store.part);
      const { root, scale } = store.song;
      text(range, `${noteName(base())} to ${noteName(base() + KEYS - 1)}`);
      keys.forEach((key, i) => {
        text(key.querySelector('.name')!, i % 12 === 0 ? noteName(base() + i) : '');
        key.classList.toggle('in', inScale(base() + i, root, scale));
      });
    },
    light(pitches) {
      keys.forEach((key, i) => key.classList.toggle('down', pitches.has(base() + i)));
    },
  };
}
