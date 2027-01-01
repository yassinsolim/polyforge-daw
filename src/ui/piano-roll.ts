import { clamp } from '../params';
import { patternSteps } from '../sequencer/arrange';
import { addNote, noteAt } from '../sequencer/pattern';
import { inScale, NOTE_NAMES, noteName, SCALES, stack } from '../sequencer/scale';
import { STEPS, type Note } from '../song';
import { button, choice, picker, stepLane } from './controls';
import { attr, h, svg, text, type View } from './dom';
import type { Store } from './store';
import { partTabs } from './synth-panel';

/** Two octaves and the top root. */
export const ROWS = 25;
const LENGTHS = [1, 2, 4, 8, 16];
const STACKS = [1, 3, 4];

export type PianoRoll = View & { playhead(step: number): void };

export function pianoRoll(store: Store, preview: (pitches: number[]) => void): PianoRoll {
  let length = 1;
  let size = 0;
  let cursor = { step: 0, row: 12 };
  let follow = true;
  const pitchOf = (row: number) => store.currentPart.base + ROWS - 1 - row;
  const limit = () => patternSteps(store.currentPattern);
  const setNotes = (key: string, notes: Note[]) => store.edit(key, () => (store.currentLane.notes = notes));

  const keys = h('div', { class: 'roll-keys', 'aria-hidden': 'true' });
  const lanes = h('div', { class: 'roll-lanes' });
  const layer = h('div', { class: 'roll-notes' });
  const head = h('div', { class: 'roll-head', hidden: true });
  const cross = h('div', { class: 'roll-cursor' });
  const grid = h('div', { class: 'roll-grid', tabindex: 0, role: 'application', 'aria-label': 'Piano roll. Arrow keys move, Enter adds or removes a note.' }, lanes, layer, head, cross);

  const paint = (step: number, pitch: number, len: number) => {
    const { root, scale } = store.song;
    const pitches = stack(pitch, root, scale, STACKS[size]!).filter((p) => p <= 127);
    let { notes } = store.currentLane;
    for (const p of pitches) notes = addNote(notes, { start: step, len: Math.min(len, limit() - step), pitch: p, vel: 100 });
    setNotes('notes', notes);
    return pitches;
  };
  const toggle = (step: number, pitch: number) => {
    const at = noteAt(store.currentLane.notes, step, pitch);
    if (at) setNotes('erase', store.currentLane.notes.filter((n) => n !== at));
    else preview(paint(step, pitch, LENGTHS[length]!));
  };
  const cellAt = (e: PointerEvent) => {
    const box = grid.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * STEPS;
    return { x: store.bar * STEPS + clamp(x, 0, STEPS - 0.001), row: clamp(Math.floor(((e.clientY - box.top) / box.height) * ROWS), 0, ROWS - 1) };
  };

  type Drag = { kind: 'draw' | 'resize' | 'move'; before: Note[]; notes: Note[]; x: number; row: number; moved: boolean };
  let drag: Drag | null = null;
  grid.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const { x, row } = cellAt(e);
    const step = Math.floor(x);
    cursor = { step: step % STEPS, row };
    // Touch also scrolls, so it acts on release, in the click handler below.
    if (e.pointerType === 'touch') return;
    grid.setPointerCapture(e.pointerId);
    const { notes } = store.currentLane;
    const hit = noteAt(notes, step, pitchOf(row));
    if (hit) {
      const edge = hit.start + hit.len - x < Math.min(0.35, hit.len * 0.35);
      drag = { kind: edge ? 'resize' : 'move', before: notes.filter((n) => n !== hit), notes: [hit], x, row, moved: false };
      return;
    }
    const pitches = paint(step, pitchOf(row), LENGTHS[length]!);
    preview(pitches);
    const added = store.currentLane.notes.filter((n) => n.start === step && pitches.includes(n.pitch));
    drag = { kind: 'draw', before: store.currentLane.notes.filter((n) => !added.includes(n)), notes: added, x, row, moved: false };
  });
  grid.addEventListener('pointermove', (e) => {
    if (!drag) {
      if (e.pointerType === 'mouse') {
        const { x, row } = cellAt(e);
        const hit = noteAt(store.currentLane.notes, Math.floor(x), pitchOf(row));
        grid.style.cursor = !hit ? 'crosshair' : hit.start + hit.len - x < Math.min(0.35, hit.len * 0.35) ? 'ew-resize' : 'grab';
      }
      return;
    }
    const { x, row } = cellAt(e);
    const dx = Math.floor(x) - Math.floor(drag.x);
    const dy = drag.row - row;
    if (!drag.moved && !dx && !dy) return;
    drag.moved = true;
    const { kind } = drag;
    let result = drag.before;
    for (const n of drag.notes) {
      const note =
        kind === 'move'
          ? { ...n, start: clamp(n.start + dx, 0, limit() - n.len), pitch: clamp(n.pitch + dy, 0, 127) }
          : { ...n, len: clamp(kind === 'draw' ? Math.max(n.len, dx + 1) : n.len + dx, 1, limit() - n.start) };
      result = addNote(result, note);
    }
    setNotes(kind === 'draw' ? 'notes' : kind, result);
  });
  grid.addEventListener('pointerup', () => {
    // A press on a note that never moved removes it.
    if (drag && drag.kind !== 'draw' && !drag.moved) setNotes('erase', drag.before);
    drag = null;
  });
  grid.addEventListener('pointercancel', () => (drag = null));
  grid.addEventListener('click', (e) => {
    if ((e as PointerEvent).pointerType !== 'touch') return;
    const { x, row } = cellAt(e as PointerEvent);
    toggle(Math.floor(x), pitchOf(row));
  });
  grid.addEventListener('keydown', (e) => {
    const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (move) cursor = { step: (cursor.step + move[0]! + STEPS) % STEPS, row: clamp(cursor.row + move[1]!, 0, ROWS - 1) };
    else if (e.key === 'Enter') toggle(store.bar * STEPS + cursor.step, pitchOf(cursor.row));
    else return;
    e.preventDefault();
    view.update();
  });

  // Automation of the bar shown, one column per step.
  const shown = (s: number) => store.bar * STEPS + s;
  const slides = Array.from({ length: STEPS }, (_, s) =>
    h('button', { type: 'button', class: 'slide', 'aria-label': `Slide into step ${s + 1}`, onclick: () => store.edit('slide', () => (store.currentLane.slides[shown(s)] = !store.currentLane.slides[shown(s)])) }),
  );
  const accents = stepLane({
    label: (s) => `Filter accent of step ${s + 1}`,
    min: 0,
    get: (s) => store.currentLane.accents[shown(s)]!,
    set: (s, v) => store.edit('accent', () => (store.currentLane.accents[shown(s)] = v)),
  });

  const pages = [0, 1, 2, 3].map((i) =>
    h('button', { type: 'button', 'aria-label': `Bar ${i + 1}`, onclick: () => { follow = false; store.select({ bar: i }); } }, h('b', {}, String(i + 1)), svg('<svg viewBox="0 0 16 25" preserveAspectRatio="none" aria-hidden="true"><path/></svg>')),
  );
  const followButton = button('Follow', () => { follow = !follow; view.update(); }, { title: 'Turn the page with playback' });
  const option = (label: string, options: readonly string[], get: () => number, set: (v: number) => void, name = label) => ({ def: { label, min: 0, max: options.length - 1, def: 0, kind: 'enum' as const, options }, name, get, set });
  const local = (set: (v: number) => void) => (v: number) => { set(v); view.update(); };
  const tools = [
    partTabs(store),
    choice(option('Loop', ['1', '2', '4'], () => [1, 2, 4].indexOf(store.currentPattern.bars), (i) => store.edit('bars', () => (store.currentPattern.bars = [1, 2, 4][i]!)), 'Loop length in bars')),
    choice(option('Paint', ['Note', 'Triad', '7th'], () => size, local((v) => (size = v)), 'Notes painted per click')),
    picker(option('Length', ['1/16', '1/8', '1/4', '1/2', '1 bar'], () => length, local((v) => (length = v)), 'Length of new notes')),
    picker(option('Key', NOTE_NAMES, () => store.song.root, (v) => store.edit('root', (s) => (s.root = v)))),
    picker(option('Scale', SCALES.map((s) => s.name), () => store.song.scale, (v) => store.edit('scale', (s) => (s.scale = v)))),
  ];
  const shift = (by: number) => store.edit('base', (s) => { const p = s.parts[store.part]!; p.base = clamp(p.base + by, 0, 103); });
  const labelled = (label: string, el: HTMLElement) => h('div', { class: 'picker' }, el, h('span', { class: 'label' }, label));

  const el = h('section', { class: 'roll', 'aria-label': 'Piano roll' },
    h('div', { class: 'bar' },
      tools[0]!.el,
      labelled('Bar', h('div', { class: 'pages', role: 'group', 'aria-label': 'Bar shown' }, ...pages)),
      followButton,
      labelled('Loop bars', tools[1]!.el), labelled('Paint', tools[2]!.el), tools[3]!.el, tools[4]!.el, tools[5]!.el,
      labelled('View', h('div', { class: 'choice' }, button('-8ve', () => shift(-12), { 'aria-label': 'Show an octave lower' }), button('+8ve', () => shift(12), { 'aria-label': 'Show an octave higher' }))),
      button('Clear', () => store.clearLane(), { 'aria-label': 'Clear the notes of this part' }),
    ),
    h('div', { class: 'roll-scroll' },
      h('div', { class: 'roll-body' }, keys, grid),
      h('div', { class: 'automation' },
        h('span', { class: 'label', title: 'The note glides in from the one before' }, 'Slide'), h('div', { class: 'steps' }, ...slides),
        h('span', { class: 'label', title: 'How far the step opens the filter' }, 'Accent'), accents.el,
      ),
    ),
  );

  const laneRows = Array.from({ length: ROWS }, () => h('div'));
  lanes.append(...laneRows);
  const keyRows = Array.from({ length: ROWS }, () => h('div'));
  keys.append(...keyRows);
  let drawn = '';
  const view: PianoRoll = {
    el,
    update() {
      const { root, scale } = store.song;
      const { bars } = store.currentPattern;
      const { base } = store.currentPart;
      const { notes } = store.currentLane;
      attr(el, 'data-part', store.part);
      for (let row = 0; row < ROWS; row++) {
        const pitch = pitchOf(row);
        const black = NOTE_NAMES[pitch % 12]!.includes('#');
        attr(laneRows[row]!, 'class', `${inScale(pitch, root, scale) ? 'in' : ''} ${pitch % 12 === root ? 'root' : ''}`);
        attr(keyRows[row]!, 'class', black ? 'black' : '');
        text(keyRows[row]!, pitch % 12 === root || pitch % 12 === 0 ? noteName(pitch) : '');
      }
      const from = store.bar * STEPS;
      const key = JSON.stringify([store.part, base, from, notes]);
      if (key !== drawn) {
        drawn = key;
        layer.replaceChildren(
          ...notes.filter((n) => n.start < from + STEPS && n.start + n.len > from && n.pitch >= base && n.pitch < base + ROWS).map((n) => {
            const a = Math.max(0, n.start - from);
            const b = Math.min(STEPS, n.start + n.len - from);
            const block = h('div', { class: `note${n.start < from ? ' cut' : ''}`, 'data-pitch': n.pitch, 'data-start': n.start, 'data-len': n.len });
            Object.assign(block.style, { left: `${(a / STEPS) * 100}%`, width: `${((b - a) / STEPS) * 100}%`, top: `${((ROWS - 1 - n.pitch + base) / ROWS) * 100}%`, opacity: String(0.55 + (n.vel / 127) * 0.45) });
            return block;
          }),
        );
        pages.forEach((page, i) => {
          const marks = notes.filter((n) => Math.floor(n.start / STEPS) === i).map((n) => `M${n.start % STEPS} ${clamp(ROWS - 0.5 - (n.pitch - base), 0.5, ROWS - 0.5)}h${Math.min(n.len, STEPS - (n.start % STEPS))}`);
          attr(page.querySelector('path')!, 'd', marks.join('') || 'M0 0');
        });
      }
      cross.style.left = `${(cursor.step / STEPS) * 100}%`;
      cross.style.top = `${(cursor.row / ROWS) * 100}%`;
      pages.forEach((p, i) => {
        attr(p, 'aria-pressed', i === store.bar);
        p.hidden = i >= bars;
      });
      attr(followButton, 'aria-pressed', follow);
      attr(el, 'data-notes', notes.length);
      slides.forEach((b, s) => {
        attr(b, 'aria-pressed', store.currentLane.slides[shown(s)]!);
        b.classList.toggle('idle', !notes.some((n) => n.start === shown(s)));
      });
      accents.update();
      for (const t of tools) t.update();
    },
    playhead(step) {
      const bar = Math.floor(step / STEPS);
      if (step >= 0 && follow && bar !== store.bar && !drag) store.select({ bar });
      head.hidden = step < 0 || bar !== store.bar;
      head.style.left = `${((step % STEPS) / STEPS) * 100}%`;
    },
  };
  return view;
}
