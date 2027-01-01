import { clamp, format, fromNorm, toNorm, type ParamDef } from '../params';
import { attr, h, svg, text, type View } from './dom';

type Binding = { def: ParamDef; get: () => number; set: (v: number) => void; name?: string };

const ARC = 75.4;
const DIAL = `<svg viewBox="0 0 40 40" aria-hidden="true">
<path class="rail" d="M8.69 31.31A16 16 0 1 1 31.31 31.31"/><path class="fill" d="M8.69 31.31A16 16 0 1 1 31.31 31.31"/>
<circle class="cap" cx="20" cy="20" r="11.5"/><path class="mark" d="M20 9.5V16"/></svg>`;

/** Rotary control: drag up or down, arrow keys, double-click for the default. Shift is fine. */
export function knob({ def, get, set, name = def.label }: Binding, size = ''): View {
  const dial = svg(DIAL);
  const fill = dial.querySelector<SVGPathElement>('.fill')!;
  const mark = dial.querySelector<SVGPathElement>('.mark')!;
  const label = h('span', { class: 'label' }, def.label);
  const value = h('span', { class: 'value' });
  const el = h('div', { class: `knob ${size}`, role: 'slider', tabindex: 0, 'aria-label': name, 'aria-valuemin': def.min, 'aria-valuemax': def.max }, dial, label, value);
  const zero = def.min < 0 ? toNorm(def, 0) : 0;
  let norm = -1;
  let drag = 0;
  let lastY = 0;

  const turn = (n: number) => {
    drag = clamp(n, 0, 1);
    set(fromNorm(def, drag));
  };
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    el.setPointerCapture(e.pointerId);
    drag = toNorm(def, get());
    lastY = e.clientY;
    el.classList.add('live');
  });
  el.addEventListener('pointermove', (e) => {
    if (!el.hasPointerCapture(e.pointerId) || e.clientY === lastY) return;
    turn(drag + (lastY - e.clientY) / (e.shiftKey ? 900 : 180));
    lastY = e.clientY;
  });
  el.addEventListener('lostpointercapture', () => el.classList.remove('live'));
  el.addEventListener('dblclick', () => set(def.def));
  el.addEventListener('keydown', (e) => {
    const whole = def.kind === 'int' || def.kind === 'enum';
    const unit = whole ? 1 / (def.max - def.min) : e.shiftKey ? 0.002 : 0.02;
    const move = { ArrowUp: unit, ArrowRight: unit, ArrowDown: -unit, ArrowLeft: -unit, PageUp: 0.1, PageDown: -0.1, Home: -1, End: 1 }[e.key];
    if (move === undefined) return;
    e.preventDefault();
    turn(toNorm(def, get()) + move);
  });

  return {
    el,
    update() {
      const v = get();
      const n = toNorm(def, v);
      if (n === norm) return;
      norm = n;
      const from = Math.min(zero, n);
      fill.style.strokeDasharray = `0 ${from * ARC} ${Math.abs(n - zero) * ARC} 100`;
      mark.style.transform = `rotate(${n * 270 - 135}deg)`;
      attr(el, 'aria-valuenow', Number(v.toPrecision(4)));
      attr(el, 'aria-valuetext', format(def, v));
      text(value, format(def, v));
    },
  };
}

/** A row of buttons of which one is down. `faces` replaces the option names with pictures. */
export function choice({ def, get, set, name = def.label }: Binding, faces?: readonly string[]): View {
  const buttons = def.options!.map((option, i) =>
    h('button', { type: 'button', title: option, 'aria-label': option, onclick: () => set(i) }, faces ? svg(faces[i]!) : option),
  );
  const el = h('div', { class: 'choice', role: 'group', 'aria-label': name }, ...buttons);
  return { el, update: () => buttons.forEach((b, i) => attr(b, 'aria-pressed', i === get())) };
}

/** Drop-down list. Gives the keyboard back to the synth after a choice. */
export function picker({ def, get, set, name = def.label }: Binding): View {
  const select = h('select', { 'aria-label': name }, ...def.options!.map((o, i) => h('option', { value: i }, o)));
  select.addEventListener('change', () => {
    set(Number(select.value));
    select.blur();
  });
  const el = h('label', { class: 'picker' }, select, h('span', { class: 'label' }, def.label));
  return {
    el,
    update() {
      if (Number(select.value) !== get()) select.value = String(get());
    },
  };
}

export const button = (label: string, onclick: () => void, props: Record<string, string> = {}) => h('button', { type: 'button', onclick, ...props }, label);
