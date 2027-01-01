import '@fontsource-variable/archivo/wdth.css';
import './style.css';
import { Player } from './audio';
import { GROOVES } from './grooves';
import { PRESETS } from './presets';
import { bounce } from './export/bounce';
import { encodeMidi } from './export/midi';
import { shareUrl, songFromHash } from './export/share';
import { songSteps } from './sequencer/arrange';
import { connectMidi } from './sequencer/midi';
import { PATTERN_NAMES, STEPS } from './song';
import { arranger } from './ui/arranger';
import { button, knob } from './ui/controls';
import { attr, h, text } from './ui/dom';
import { drumGrid } from './ui/drum-grid';
import { keyboard } from './ui/keyboard';
import { masterBinding, masterRack } from './ui/master';
import { pianoRoll } from './ui/piano-roll';
import { Store } from './ui/store';
import { synthPanel } from './ui/synth-panel';
import { xyPad } from './ui/xy-pad';
import { Visualizer, type AudioTap, type VisualMode } from './visuals/visualizer';

const shared = songFromHash(location.hash);
let dirty = true;
const store = new Store(shared ?? GROOVES[0]!.song(), () => {
  if (!dirty) queueMicrotask(() => player.update(store.song));
  dirty = true;
});
if (shared) store.groove = -1;
const player = new Player(store.song);

const status = h('p', { class: 'status', role: 'status' });
let statusTimer = 0;
function say(message: string, seconds = 5) {
  text(status, message);
  clearTimeout(statusTimer);
  if (seconds) statusTimer = window.setTimeout(() => text(status, ''), seconds * 1000);
}
const attempt = (work: Promise<unknown>) => void work.catch((e: unknown) => {
  console.error(e);
  say(`Audio could not start: ${e instanceof Error ? e.message : String(e)}`, 0);
});

// Transport
const play = h('button', { type: 'button', class: 'play', onclick: () => toggle() }, h('i'), h('span'));
function toggle() {
  if (player.playing) player.stop();
  else attempt(player.play().then(() => (dirty = true)));
  dirty = true;
}
const bpm = h('input', { type: 'number', min: 60, max: 200, step: 1, 'aria-label': 'Tempo in BPM' });
bpm.addEventListener('change', () => {
  const v = bpm.valueAsNumber;
  if (Number.isFinite(v)) store.edit('bpm', (s) => (s.master.bpm = Math.round(Math.min(200, Math.max(60, v)))));
  dirty = true;
});
bpm.addEventListener('keydown', (e) => e.key === 'Enter' && bpm.blur());
const swing = knob(masterBinding(store, 'swing'));
const volume = knob(masterBinding(store, 'volume', 'Master volume'));
const grooves = GROOVES.map((g, i) =>
  h('button', { type: 'button', onclick: () => { player.cut(); store.loadGroove(i); } }, h('b', {}, g.name), h('span', {}, `${g.bpm} BPM`)),
);

// Files and links
const undo = button('Undo', () => store.undo());
const redo = button('Redo', () => store.redo());
const share = button('Copy link', () => {
  const url = shareUrl(store.song, location.href);
  history.replaceState(null, '', url);
  navigator.clipboard.writeText(url).then(
    () => say('Link copied. It holds your whole track.'),
    () => say('Your track is in the address bar: copy the link from there.'),
  );
});
addEventListener('hashchange', () => {
  const song = songFromHash(location.hash);
  if (!song) return say('That link does not hold a track.');
  player.cut();
  store.load(song);
});
if (location.hash.startsWith('#p=') && !shared) say('That link does not hold a track, so here is the first groove.', 8);

const midi = button('Connect MIDI', () => {
  if (!navigator.requestMIDIAccess) return say('This browser has no Web MIDI. Chrome, Edge and Firefox do.');
  connectMidi(
    (e) => {
      switch (e.type) {
        case 'on': return attempt(player.keyDown(`midi${e.note}`, store.part, e.note, e.vel));
        case 'off': return player.keyUp(`midi${e.note}`);
        case 'sustain': return player.setSustain(e.down);
        case 'bend': return player.bend(store.part, e.semitones);
      }
    },
    (names) => {
      text(midi, names.length ? `MIDI: ${names.length === 1 ? names[0] : `${names.length} inputs`}` : 'MIDI: waiting');
      say(names.length ? `Playing from ${names.join(', ')}.` : 'No MIDI keyboard found yet. Plug one in and it connects by itself.');
    },
  ).catch(() => say('MIDI access was blocked. Allow it in the site settings of your browser.'));
});

const exportDialog = h('dialog', { class: 'export', 'aria-labelledby': 'export-title' });
const barsInput = (n: number) => h('label', {}, h('input', { type: 'radio', name: 'bars', value: n }), `${n} bars`);
const whole = h('span');
const wholeBars = () => songSteps(store.song) / STEPS;
const tail = h('input', { type: 'checkbox', checked: true });
const render = h('button', { type: 'submit', class: 'primary' }, 'Render WAV');
const saveMidi = h('button', { type: 'submit' }, 'Save MIDI');
const form = h('form', {},
  h('h2', { id: 'export-title' }, 'Export'),
  h('p', {}, 'WAV is the finished sound, 16-bit stereo at 44.1 kHz. MIDI is the notes, for Ableton Live, FL Studio, Logic Pro and others.'),
  h('fieldset', {}, h('legend', {}, 'Length'), h('label', {}, h('input', { type: 'radio', name: 'bars', value: 'whole', checked: true }), whole), barsInput(2), barsInput(4), barsInput(8)),
  h('label', {}, tail, 'Let the echo and reverb of the WAV ring out (off for a seamless loop length)'),
  h('div', { class: 'actions' }, button('Cancel', () => exportDialog.close()), saveMidi, render),
);
exportDialog.append(form);
function openExport() {
  const { song } = store;
  const n = wholeBars();
  text(whole, `${song.songMode ? 'Whole song' : `Pattern ${PATTERN_NAMES[song.current]}`}, ${n} ${n === 1 ? 'bar' : 'bars'}`);
  exportDialog.showModal();
}
function save(blob: Blob, name: string, size: string) {
  const url = URL.createObjectURL(blob);
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  say(`Saved ${name}, ${size}.`);
}
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const length = new FormData(form).get('bars');
  const bars = length === 'whole' ? wholeBars() : Number(length);
  const name = `polyforge-${store.song.master.bpm}bpm-${bars}${bars === 1 ? 'bar' : 'bars'}`;
  render.disabled = saveMidi.disabled = true;
  try {
    if (e.submitter === saveMidi) {
      const blob = new Blob([encodeMidi(store.song, bars)], { type: 'audio/midi' });
      save(blob, `${name}.mid`, `${(blob.size / 1e3).toFixed(1)} kB`);
    } else {
      text(render, 'Rendering');
      const blob = new Blob([await bounce(store.song, bars, tail.checked)], { type: 'audio/wav' });
      save(blob, `${name}.wav`, `${(blob.size / 1e6).toFixed(1)} MB`);
    }
  } catch (error) {
    console.error(error);
    say(`The export failed: ${error instanceof Error ? error.message : String(error)}`, 0);
  } finally {
    exportDialog.close();
    render.disabled = saveMidi.disabled = false;
    text(render, 'Render WAV');
  }
});

// Screen
const canvas = h('canvas', { class: 'display', role: 'img', 'aria-label': 'Audio visualizer' });
const hint = h('p', { class: 'hint' }, 'Press Play, or play the keys Z to M and Q to P');
const fps = h('output', { class: 'fps', 'aria-label': 'Frames per second' });
const visual = new Visualizer(canvas);
if (!visual.supported) text(hint, 'The visualizer needs WebGL2. Sound works without it.');
const modes = (['terrain', 'scope'] as VisualMode[]).map((mode) =>
  h('button', { type: 'button', onclick: () => { visual.mode = mode; dirty = true; } }, mode === 'terrain' ? 'Spectrum 3D' : 'Oscilloscope'),
);

// Panels
const input = {
  down: (key: string, pitch: number, vel: number) => attempt(player.keyDown(key, store.part, pitch, vel)),
  up: (key: string) => player.keyUp(key),
  releaseAll: () => player.releaseAll(),
};
const drums = drumGrid(store, (track, vel) => attempt(player.hitDrum(track, vel)));
const synth = synthPanel(store, () => attempt(player.audition(store.part, PRESETS[store.currentPart.preset]!.demo)));
const roll = pianoRoll(store, (pitches) => {
  if (player.playing) return;
  pitches.forEach((p, i) => input.down(`preview${i}`, p, 0.8));
  setTimeout(() => pitches.forEach((_, i) => input.up(`preview${i}`)), 220);
});
const keys = keyboard(store, input);
const rack = masterRack(store);
const pad = xyPad(store);
const arrange = arranger(store);
const meter = h('div', { class: 'meter', role: 'meter', 'aria-label': 'Output level', 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('i'));
const views = [arrange, drums, synth, roll, keys, rack, pad, swing, volume];

document.getElementById('app')!.append(
  h('header', {},
    h('div', { class: 'title' },
      h('h1', {}, 'POLY', h('span', {}, 'FORGE')),
      h('div', { class: 'files' }, undo, redo, midi, share, button('Export', openExport, { class: 'primary' })),
    ),
    h('div', { class: 'deck' },
      h('div', { class: 'transport' }, play, h('label', { class: 'picker bpm' }, bpm, h('span', { class: 'label' }, 'BPM')), swing.el),
      h('div', { class: 'grooves', role: 'group', 'aria-label': 'Starter grooves' }, ...grooves),
      h('div', { class: 'output' }, volume.el, meter),
    ),
    status,
  ),
  h('main', {},
    arrange.el,
    h('section', { class: 'screen', 'aria-label': 'Visualizer' }, canvas, hint, h('div', { class: 'screen-bar' }, h('div', { class: 'choice', role: 'group', 'aria-label': 'Visualizer mode' }, ...modes), fps)),
    drums.el, synth.el, h('div', { class: 'perform' }, rack.el, pad.el), roll.el, keys.el,
  ),
  exportDialog,
);

addEventListener('keydown', (e) => {
  if (e.target instanceof Element && e.target.closest('input, select, dialog')) return;
  if (e.code === 'Space') {
    e.preventDefault();
    if (!e.repeat) toggle();
  } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'z' || e.key.toLowerCase() === 'y')) {
    e.preventDefault();
    if (e.shiftKey || e.key.toLowerCase() === 'y') store.redo();
    else store.undo();
  }
});
// Space plays and stops everywhere, so it must not also press the focused button.
addEventListener('keyup', (e) => {
  if (e.code === 'Space' && e.target instanceof HTMLButtonElement && !e.target.closest('dialog')) e.preventDefault();
});

// Two quick clicks are two edits; a drag is one.
addEventListener('pointerdown', () => store.endGesture(), true);

function refresh() {
  for (const v of views) v.update();
  attr(play, 'aria-pressed', player.playing);
  text(play.lastElementChild!, player.playing ? 'Stop' : 'Play');
  if (document.activeElement !== bpm) bpm.value = String(store.song.master.bpm);
  grooves.forEach((g, i) => attr(g, 'aria-pressed', i === store.groove));
  modes.forEach((m, i) => attr(m, 'aria-pressed', (i === 0) === (visual.mode === 'terrain')));
  undo.disabled = !store.canUndo;
  redo.disabled = !store.canRedo;
}

const sounding = new Map<number, number>();
let tap: AudioTap | null = null;
let level = 0;
let fpsAt = 0;
function frame(now: number) {
  if (dirty) {
    dirty = false;
    refresh();
  }
  const heard = player.heardTime;
  while (player.cues[0] && player.cues[0].time <= heard) {
    const { place, event } = player.cues.shift()!;
    if (place) {
      const visible = place.pattern === store.song.current;
      drums.playhead(visible ? place.local % STEPS : -1);
      roll.playhead(visible ? place.local : -1);
      arrange.playhead(store.song.songMode ? place.slot : -1, place.pattern);
    }
    if (event?.k === 'drum') drums.flash(event.track);
    if (event?.k === 'on' && event.part === store.part && event.id > 0) sounding.set(event.id, event.note);
    if (event?.k === 'off') sounding.delete(event.id);
  }
  if (!player.playing) {
    drums.playhead(-1);
    roll.playhead(-1);
    arrange.playhead(-1, -1);
    if (!player.cues.length) sounding.clear();
  }
  const lit = new Set(sounding.values());
  for (const k of player.heldKeys) if (k.startsWith(`${store.part}:`)) lit.add(Number(k.split(':')[1]));
  keys.light(lit);

  if (!tap && player.spectrum && player.scope) {
    tap = { spectrum: player.spectrum, scope: player.scope };
    hint.hidden = true;
  }
  level = Math.max(player.level(), level * 0.9);
  (meter.firstElementChild as HTMLElement).style.transform = `scaleY(${level ** 0.6})`;
  attr(meter, 'aria-valuenow', Math.round(level * 100));
  rack.reduction(player.reduction);
  rack.pump(player.pump);
  visual.frame(now, tap);
  if (now - fpsAt > 500) {
    fpsAt = now;
    text(fps, `${Math.round(visual.fps)} FPS`);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
