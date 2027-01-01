import { clamp, TRACK, type TrackParams } from '../params';
import { ACCENT, NORMAL, STEPS, TRACK_NAMES } from '../song';
import { button, knob, stepLane } from './controls';
import { attr, h, text, type View } from './dom';
import type { Store } from './store';

export type DrumGrid = View & { playhead(step: number): void; flash(track: number): void };

export function drumGrid(store: Store, hit: (track: number, vel: number) => void): DrumGrid {
  const setStep = (key: string, track: number, step: number, vel: number) => store.edit(key, () => (store.currentPattern.drums[track]![step] = vel));
  const cells: HTMLButtonElement[][] = [];
  const names: HTMLButtonElement[] = [];
  const toggles: [HTMLButtonElement, HTMLButtonElement][] = [];
  /** Value the mouse paints while its button is down, or -1. */
  let paint = -1;
  let painted = false;

  const rows = TRACK_NAMES.map((name, t) => {
    const pad = h('button', { type: 'button', class: 'pad', 'aria-label': `Play ${name}`, onpointerdown: () => hit(t, NORMAL), onclick: () => store.select({ track: t }) }, h('i'), name);
    pad.addEventListener('keydown', (e) => e.key === 'Enter' && hit(t, NORMAL));
    names.push(pad);
    const flag = (key: 'mute' | 'solo') =>
      h('button', { type: 'button', class: key, 'aria-label': `${key === 'mute' ? 'Mute' : 'Solo'} ${name}`, onclick: () => store.edit(key, (s) => (s.tracks[t]![key] = !s.tracks[t]![key])) }, key[0]!.toUpperCase());
    toggles.push([flag('mute'), flag('solo')]);
    const steps = Array.from({ length: STEPS }, (_, s) => {
      const cell = h('button', { type: 'button', class: 'step', 'data-step': s }, h('i'));
      const value = () => store.currentPattern.drums[t]![s]!;
      const next = (shift: boolean) => (shift ? (value() >= ACCENT ? NORMAL : 122) : value() ? 0 : NORMAL);
      cell.addEventListener('pointerdown', (e) => {
        if (e.pointerType !== 'mouse' || e.button !== 0) return;
        painted = true;
        paint = next(e.shiftKey);
        setStep('steps', t, s, paint);
        store.select({ track: t });
      });
      cell.addEventListener('pointerenter', () => {
        if (paint >= 0 && value() !== paint) setStep('steps', t, s, paint);
      });
      cell.addEventListener('click', (e) => {
        // The mouse has already set the step on its way down; touch and keyboard have not.
        if (painted) return void (painted = false);
        setStep('step', t, s, next(e.shiftKey));
        store.select({ track: t });
      });
      cell.addEventListener('keydown', (e) => {
        const move = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key];
        if (!move) return;
        e.preventDefault();
        cells[clamp(t + move[0]!, 0, cells.length - 1)]![(s + move[1]! + STEPS) % STEPS]!.focus();
      });
      return cell;
    });
    cells.push(steps);
    return h('div', { class: 'drum-row' }, pad, ...toggles[t]!, h('div', { class: 'steps' }, ...steps));
  });
  addEventListener('pointerup', () => {
    paint = -1;
    // The click that follows belongs to this press; forget it if none comes.
    setTimeout(() => (painted = false));
  });

  const lane = stepLane({
    label: (s) => `Velocity of step ${s + 1}`,
    min: 1,
    get: (s) => store.currentPattern.drums[store.track]![s]!,
    set: (s, v) => setStep('vel', store.track, s, v),
    editable: (s) => store.currentPattern.drums[store.track]![s]! > 0,
  });

  const knobs = (Object.keys(TRACK) as (keyof TrackParams)[]).map((key) =>
    knob({
      def: TRACK[key],
      name: `Drum ${TRACK[key].label.toLowerCase()}`,
      get: () => store.currentTrack.params[key],
      set: (v) => store.edit(`track.${key}`, (s) => (s.tracks[store.track]!.params[key] = v)),
    }),
  );
  const selected = h('h3');
  const clear = button('Clear', () => store.edit('clear', () => store.currentPattern.drums.forEach((d) => d.fill(0))), { 'aria-label': 'Clear the drum pattern' });
  const el = h('section', { class: 'drums', 'aria-label': 'Drum machine' },
    h('div', { class: 'drum-scroll' }, h('div', { class: 'drum-rows' }, ...rows, h('div', { class: 'drum-row' }, h('span', { class: 'lane-label' }, 'Velocity'), lane.el))),
    h('div', { class: 'row drum-voice' }, selected, ...knobs.map((k) => k.el), clear),
  );

  let head = -1;
  return {
    el,
    update() {
      store.song.tracks.forEach((track, t) => {
        names[t]!.classList.toggle('selected', t === store.track);
        attr(toggles[t]![0], 'aria-pressed', track.mute);
        attr(toggles[t]![1], 'aria-pressed', track.solo);
        store.currentPattern.drums[t]!.forEach((v, s) => {
          const cell = cells[t]![s]!;
          if (cell.dataset.vel === String(v)) return;
          cell.dataset.vel = String(v);
          cell.style.setProperty('--v', String(v / 127));
          cell.classList.toggle('accent', v >= ACCENT);
          attr(cell, 'aria-pressed', v > 0);
          attr(cell, 'aria-label', `${TRACK_NAMES[t]} step ${s + 1}${v >= ACCENT ? ', accent' : ''}`);
        });
      });
      lane.update();
      text(selected, TRACK_NAMES[store.track]!);
      for (const k of knobs) k.update();
    },
    playhead(step) {
      if (step === head) return;
      for (const r of cells) {
        r[head]?.classList.remove('now');
        r[step]?.classList.add('now');
      }
      head = step;
    },
    flash(track) {
      names[track]!.firstElementChild!.animate([{ opacity: 1 }, { opacity: 0.18 }], { duration: 180, easing: 'ease-out' });
    },
  };
}
