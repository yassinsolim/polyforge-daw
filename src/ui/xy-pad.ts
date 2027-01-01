import { usesFm } from '../dsp/synth';
import { clamp, format, fromNorm, PATCH, toNorm, type Patch } from '../params';
import { picker } from './controls';
import { attr, h, text, type View } from './dom';
import type { Store } from './store';

/** What an axis can move. */
export const XY_TARGETS = ['cutoff', 'reso', 'fmAmount', 'osc2Fine', 'reverb', 'delay'] as const satisfies readonly (keyof Patch)[];
const NAMES = ['Cutoff', 'Resonance', 'FM amount', 'Detune', 'Reverb send', 'Delay send'];
export type XyTarget = (typeof XY_TARGETS)[number];

/** The two parameter values at a point of the pad, `x` from left to right and `y` from bottom to top, both 0-1. */
export const morph = (x: number, y: number, xTarget: XyTarget, yTarget: XyTarget): Partial<Patch> => ({
  [xTarget]: fromNorm(PATCH[xTarget], x),
  [yTarget]: fromNorm(PATCH[yTarget], y),
});

/** Sweeps two parameters of the selected part with one finger. */
export function xyPad(store: Store): View {
  // X, then Y, as indexes into XY_TARGETS.
  const axes = [0, 1];
  const target = (axis: number) => XY_TARGETS[axes[axis]!]!;
  const position = (axis: number) => toNorm(PATCH[target(axis)], store.currentPart.patch[target(axis)]);
  const move = (x: number, y: number) =>
    store.edit('xy', (s) => Object.assign(s.parts[store.part]!.patch, morph(x, y, target(0), target(1))));

  const dot = h('i');
  const pad = h('div', { class: 'xy-pad', tabindex: 0, role: 'application', 'aria-label': 'Morph pad. Drag, or use the arrow keys.' }, dot);
  const readout = h('output', { class: 'xy-values' });
  const hint = h('p', { class: 'xy-hint' }, 'This sound has no FM oscillator, so FM amount does nothing.');
  const drag = (e: PointerEvent) => {
    const box = pad.getBoundingClientRect();
    move(clamp((e.clientX - box.left) / box.width, 0, 1), clamp(1 - (e.clientY - box.top) / box.height, 0, 1));
  };
  pad.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    pad.setPointerCapture(e.pointerId);
    pad.classList.add('live');
    drag(e);
  });
  pad.addEventListener('pointermove', (e) => pad.hasPointerCapture(e.pointerId) && drag(e));
  pad.addEventListener('lostpointercapture', () => pad.classList.remove('live'));
  pad.addEventListener('keydown', (e) => {
    const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowDown: [0, -1], ArrowUp: [0, 1] }[e.key];
    if (!by) return;
    e.preventDefault();
    const unit = e.shiftKey ? 0.005 : 0.03;
    move(position(0) + by[0]! * unit, position(1) + by[1]! * unit);
  });

  const pickers = ['X', 'Y'].map((label, axis) =>
    picker({
      def: { label, min: 0, max: XY_TARGETS.length - 1, def: axis, kind: 'enum', options: NAMES },
      name: `Morph pad ${label} axis`,
      get: () => axes[axis]!,
      set: (v) => {
        // Both axes on one parameter would fight, so they trade places.
        if (axes[1 - axis] === v) axes[1 - axis] = axes[axis]!;
        axes[axis] = v;
        view.update();
      },
    }),
  );
  const el = h('section', { class: 'xy', 'aria-label': 'XY morph pad' }, h('div', { class: 'xy-side' }, h('h3', {}, 'Morph pad'), ...pickers.map((p) => p.el), readout), h('div', { class: 'xy-field' }, pad, hint));
  const view: View = {
    el,
    update() {
      attr(el, 'data-part', store.part);
      const { patch } = store.currentPart;
      pad.style.setProperty('--x', `${position(0) * 100}%`);
      pad.style.setProperty('--y', `${(1 - position(1)) * 100}%`);
      text(readout, [0, 1].map((a) => format(PATCH[target(a)], patch[target(a)])).join(' / '));
      hint.hidden = usesFm(patch) || (target(0) !== 'fmAmount' && target(1) !== 'fmAmount');
      for (const p of pickers) p.update();
    },
  };
  return view;
}
