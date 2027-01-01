import { readFile } from 'node:fs/promises';
import { expect, test as base, type Page } from '@playwright/test';

/** Folder for proof screenshots, or unset for none. */
const SHOTS = process.env.SHOTS;
const shot = async (page: Page, name: string) => void (SHOTS && (await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true })));

// Every test fails on a console error, an exception or a failed request.
const test = base.extend<{ clean: void }>({
  clean: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text()}`));
      page.on('pageerror', (e) => problems.push(`exception: ${e.message}`));
      page.on('response', (r) => r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`));
      await use();
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});

const play = (page: Page) => page.locator('button.play');
const level = (page: Page) => page.getByRole('meter', { name: 'Output level' }).getAttribute('aria-valuenow').then(Number);

/** Share of display pixels brighter than the dark screen, and a hash of the picture. */
async function picture(page: Page) {
  const png = (await page.locator('canvas.display').screenshot()).toString('base64');
  return page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
    ctx.drawImage(image, 0, 0);
    const px = ctx.getImageData(0, 0, image.width, image.height).data;
    let lit = 0, hash = 0;
    for (let i = 0; i < px.length; i += 4) {
      const v = Math.max(px[i]!, px[i + 1]!, px[i + 2]!);
      if (v > 90) lit++;
      hash = (hash * 31 + v) | 0;
    }
    return { lit: lit / (px.length / 4), hash };
  }, png);
}

test('first click on Play sounds and moves the playhead; Stop ends both', async ({ page }) => {
  await page.goto('./');
  await play(page).click();
  await expect(play(page)).toHaveText('Stop');
  await expect.poll(() => level(page)).toBeGreaterThan(10);
  const at = () => page.locator('.step.now').first().getAttribute('data-step');
  const first = await at();
  await expect.poll(at).not.toBe(first);
  await page.keyboard.press('Space');
  await expect(play(page)).toHaveText('Play');
  await expect(page.locator('.step.now')).toHaveCount(0);
  await expect.poll(() => level(page), { timeout: 15_000 }).toBe(0);
});

test('both visualizers draw the sound', async ({ page }) => {
  await page.goto('./');
  await play(page).click();
  await expect.poll(() => level(page)).toBeGreaterThan(10);
  for (const [mode, name] of [['Spectrum 3D', 'spectrum'], ['Oscilloscope', 'oscilloscope']] as const) {
    await page.getByRole('button', { name: mode }).click();
    await page.waitForTimeout(2500);
    const a = await picture(page);
    await page.waitForTimeout(300);
    const b = await picture(page);
    expect(a.lit, mode).toBeGreaterThan(0.005);
    expect(a.hash, mode).not.toBe(b.hash);
    await shot(page, name);
  }
  // Software rendering in CI cannot hold a frame rate.
  if (process.env.GPU === '1') expect(parseFloat((await page.locator('.fps').textContent())!)).toBeGreaterThan(55);
});

test('grooves and presets switch while playing', async ({ page }) => {
  await page.goto('./');
  await play(page).click();
  const grooves = page.getByRole('group', { name: 'Starter grooves' }).getByRole('button');
  const tempo = page.getByLabel('Tempo in BPM');
  for (const [i, bpm] of ['112', '128', '124', '88', '130'].entries()) {
    await grooves.nth(i).click();
    await expect(tempo).toHaveValue(bpm);
    await expect(grooves.nth(i)).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => level(page)).toBeGreaterThan(10);
  }
  const presets = page.getByRole('group', { name: 'Synth presets' }).getByRole('button');
  await expect(presets).toHaveCount(10);
  const cutoff = page.getByRole('slider', { name: /^(filter )?cutoff$/i });
  const seen = new Set<string | null>();
  for (let i = 0; i < 10; i++) {
    await presets.nth(i).click();
    await expect(presets.nth(i)).toHaveAttribute('aria-pressed', 'true');
    seen.add(await cutoff.getAttribute('aria-valuetext'));
  }
  expect(seen.size).toBeGreaterThan(5);
});

test('drum steps toggle, take accents, and undo', async ({ page }) => {
  await page.goto('./');
  const step = page.getByRole('button', { name: /^Tom step 4/ });
  await expect(step).toHaveAttribute('aria-pressed', 'false');
  await step.click();
  await expect(step).toHaveAttribute('aria-pressed', 'true');
  await step.click({ modifiers: ['Shift'] });
  await expect(step).toHaveAccessibleName(/accent/);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(step).not.toHaveAccessibleName(/accent/);
  await expect(step).toHaveAttribute('data-vel', '92');
  await step.click();
  await expect(step).toHaveAttribute('aria-pressed', 'false');
});

test('piano roll notes can be painted by dragging, and removed', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Clear the notes of this part' }).click();
  const roll = page.locator('.roll');
  await expect(roll).toHaveAttribute('data-notes', '0');
  const grid = page.locator('.roll-grid');
  await grid.scrollIntoViewIfNeeded();
  const box = (await grid.boundingBox())!;
  const x = (s: number) => box.x + ((s + 0.5) / 16) * box.width;
  const y = box.y + box.height * 0.5;
  await page.mouse.move(x(2), y);
  await page.mouse.down();
  await page.mouse.move(x(5), y, { steps: 6 });
  await page.mouse.up();
  const count = Number(await roll.getAttribute('data-notes'));
  expect(count).toBeGreaterThan(0);
  await expect(page.locator('.note').first()).toHaveAttribute('data-start', '2');
  await page.mouse.click(x(2), y);
  await expect.poll(async () => Number(await roll.getAttribute('data-notes'))).toBeLessThan(count);
});

test('computer keys and the mouse play the keyboard', async ({ page }) => {
  await page.goto('./');
  await page.keyboard.down('z');
  await page.keyboard.down('c');
  await page.keyboard.down('b');
  await expect(page.locator('.key.down')).toHaveCount(3);
  await expect.poll(() => level(page)).toBeGreaterThan(3);
  for (const k of ['z', 'c', 'b']) await page.keyboard.up(k);
  await expect(page.locator('.key.down')).toHaveCount(0);
  const key = page.locator('.key.white').nth(3);
  await key.scrollIntoViewIfNeeded();
  const box = (await key.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.85);
  await page.mouse.down();
  await expect(key).toHaveClass(/down/);
  await page.mouse.up();
  await expect(key).not.toHaveClass(/down/);
});

test('a MIDI keyboard plays notes', async ({ page }) => {
  await page.addInitScript(() => {
    const input = Object.assign(new EventTarget(), { name: 'Test Keys', state: 'connected', onmidimessage: null as null | ((e: unknown) => void) });
    const access = Object.assign(new EventTarget(), { inputs: new Map([['1', input]]), onstatechange: null });
    Object.assign(window, {
      sendMidi: (data: number[]) => {
        const e = Object.assign(new Event('midimessage'), { data: Uint8Array.from(data) });
        input.dispatchEvent(e);
        input.onmidimessage?.(e);
      },
    });
    Object.defineProperty(navigator, 'requestMIDIAccess', { value: async () => access });
  });
  const send = (...data: number[]) => page.evaluate((d) => (window as unknown as { sendMidi(d: number[]): void }).sendMidi(d), data);
  await page.goto('./');
  await page.getByRole('button', { name: 'Connect MIDI' }).click();
  await expect(page.getByRole('button', { name: 'MIDI: Test Keys' })).toBeVisible();
  await send(0x90, 60, 110);
  await expect(page.locator('.key.down')).toHaveCount(1);
  await expect.poll(() => level(page)).toBeGreaterThan(3);
  await send(0x80, 60, 0);
  await expect(page.locator('.key.down')).toHaveCount(0);
});

test('Export WAV downloads real stereo audio of the right length', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await page.getByLabel('2 bars').check();
  await page.getByRole('checkbox').uncheck();
  await shot(page, 'export');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Render WAV' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('polyforge-112bpm-2bars.wav');
  const wav = await readFile(await file.path());
  expect(wav.toString('latin1', 0, 4) + wav.toString('latin1', 8, 16)).toBe('RIFFWAVEfmt ');
  expect([wav.readUInt16LE(20), wav.readUInt16LE(22), wav.readUInt32LE(24), wav.readUInt16LE(34)]).toEqual([1, 2, 44100, 16]);
  expect(wav.readUInt32LE(40)).toBe(wav.length - 44);
  expect((wav.length - 44) / 4).toBe(Math.round(2 * 4 * (60 / 112) * 44100));
  const pcm = new Int16Array(wav.buffer.slice(wav.byteOffset + 44, wav.byteOffset + wav.length));
  const rms = (from: number) => Math.sqrt(pcm.reduce((s, v, i) => (i % 2 === from ? s + v * v : s), 0) / (pcm.length / 2)) / 32768;
  expect(rms(0)).toBeGreaterThan(0.03);
  expect(rms(1)).toBeGreaterThan(0.03);
  expect(pcm.some((v, i) => i % 2 === 0 && v !== pcm[i + 1])).toBe(true);
  // The kick on the first beat starts at once.
  expect(pcm.subarray(0, 2 * 441).some((v) => Math.abs(v) > 1000)).toBe(true);
});

test('a shared link opens the same track', async ({ page, context }) => {
  await page.goto('./');
  await page.getByRole('button', { name: /^Tom step 4/ }).click();
  await page.getByLabel('Tempo in BPM').fill('97');
  await page.getByLabel('Tempo in BPM').press('Enter');
  await page.getByRole('button', { name: 'Copy link' }).click();
  await expect(page).toHaveURL(/#p=[\w-]+$/);
  const other = await context.newPage();
  await other.goto(page.url());
  await expect(other.getByLabel('Tempo in BPM')).toHaveValue('97');
  await expect(other.getByRole('button', { name: /^Tom step 4/ })).toHaveAttribute('aria-pressed', 'true');
});

test('the display keeps its height when the window changes', async ({ page }) => {
  const height = async () => (await page.locator('canvas.display').boundingBox())!.height;
  await page.goto('./');
  await page.waitForTimeout(300);
  const before = await height();
  for (const width of [700, 1800, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(300);
  }
  expect(await height()).toBe(before);
  expect(before).toBeLessThan(450);
});

test('patterns are separate, copy with one click, and undo', async ({ page }) => {
  await page.goto('./');
  const tab = (name: string) => page.getByRole('button', { name: `Pattern ${name}`, exact: true });
  const tom = page.getByRole('button', { name: /^Tom step 4/ });
  await tom.click();
  await page.getByRole('button', { name: 'Copy pattern A to D' }).click();
  await expect(tab('D')).toHaveAttribute('aria-pressed', 'true');
  await expect(tom).toHaveAttribute('aria-pressed', 'true');
  await tom.click();
  await expect(tom).toHaveAttribute('aria-pressed', 'false');
  const undo = page.getByRole('button', { name: 'Undo' });
  await undo.click();
  await expect(tom).toHaveAttribute('aria-pressed', 'true');
  await undo.click();
  await expect(tab('D')).toHaveClass(/empty/);
  await tab('A').click();
  await expect(tom).toHaveAttribute('aria-pressed', 'true');
  await tab('B').click();
  await expect(tom).toHaveAttribute('aria-pressed', 'false');
});

/** Makes A, B and C one bar long at 200 BPM and chains A A B C. */
async function shortSong(page: Page) {
  await page.goto('./');
  await page.getByLabel('Tempo in BPM').fill('200');
  await page.getByLabel('Tempo in BPM').press('Enter');
  for (const name of ['C', 'B', 'A']) {
    await page.getByRole('button', { name: `Pattern ${name}`, exact: true }).click();
    await page.getByRole('group', { name: 'Loop length in bars' }).getByRole('button', { name: '1', exact: true }).click();
  }
  const chain = page.getByRole('list', { name: 'Song chain' }).getByRole('button');
  for (let n = await chain.count(); n > 1; n--) {
    await chain.first().click();
    await expect(chain).toHaveCount(n - 1);
  }
  for (const name of ['A', 'A', 'B', 'C']) await page.getByRole('button', { name: `Add pattern ${name} to the chain` }).click();
  await chain.first().click();
  await expect(chain).toHaveText(['A', 'A', 'B', 'C']);
  await page.getByRole('button', { name: 'Song mode' }).click();
}

test('song mode plays the chain in order', async ({ page }) => {
  await shortSong(page);
  await expect(page.getByLabel('Song length')).toHaveText('4 bars');
  await page.evaluate(() => {
    const heard: number[] = [];
    const look = () => {
      const slot = [...document.querySelectorAll('.chain li')].findIndex((li) => li.classList.contains('now'));
      if (slot >= 0 && slot !== heard.at(-1)) heard.push(slot);
      document.body.dataset.heard = heard.slice(0, 6).join(' ');
      requestAnimationFrame(look);
    };
    look();
  });
  await play(page).click();
  await expect(page.locator('body')).toHaveAttribute('data-heard', '0 1 2 3 0 1', { timeout: 30_000 });
  await shot(page, 'song-mode');
});

test('a chained song exports as MIDI and WAV at its full length', async ({ page }) => {
  await shortSong(page);
  const save = async (kind: string) => {
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await expect(page.getByRole('radio', { name: 'Whole song, 4 bars' })).toBeChecked();
    await page.getByRole('checkbox').uncheck();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: kind }).click();
    const file = await download;
    return { name: file.suggestedFilename(), data: await readFile(await file.path()) };
  };
  const midi = await save('Save MIDI');
  expect(midi.name).toBe('polyforge-200bpm-4bars.mid');
  expect(midi.data.toString('latin1', 0, 4)).toBe('MThd');
  expect([4, 8, 10, 12].map((at) => (at === 4 ? midi.data.readUInt32BE(at) : midi.data.readUInt16BE(at)))).toEqual([6, 1, 3, 480]);
  let at = 14;
  for (let track = 0; track < 3; track++) {
    expect(midi.data.toString('latin1', at, at + 4)).toBe('MTrk');
    at += 8 + midi.data.readUInt32BE(at + 4);
    expect([...midi.data.subarray(at - 3, at)]).toEqual([0xff, 0x2f, 0]);
  }
  expect(at).toBe(midi.data.length);
  // 200 BPM is 300,000 microseconds per beat.
  expect(midi.data.includes(Buffer.from([0xff, 0x51, 3, 0x04, 0x93, 0xe0]))).toBe(true);
  const wav = await save('Render WAV');
  expect(wav.name).toBe('polyforge-200bpm-4bars.wav');
  expect((wav.data.length - 44) / 4).toBe(4 * 1.2 * 44100);
});

test('the pump slider ducks the synths on the kick and its LEDs follow', async ({ page }) => {
  await page.goto('./');
  const slider = page.getByRole('slider', { name: 'Sidechain pump' });
  const meter = page.getByRole('meter', { name: /pump/i });
  const deepest = () => page.evaluate(async () => {
    let most = 0;
    const until = performance.now() + 2500;
    while (performance.now() < until) {
      await new Promise(requestAnimationFrame);
      most = Math.max(most, document.querySelectorAll('.leds .lit').length);
    }
    return most;
  });
  await slider.fill('0');
  await play(page).click();
  await expect.poll(() => level(page)).toBeGreaterThan(10);
  await page.waitForTimeout(700);
  expect(await deepest()).toBe(0);
  await slider.scrollIntoViewIfNeeded();
  const box = (await slider.boundingBox())!;
  await page.mouse.move(box.x + 6, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 1, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(slider).toHaveValue('1');
  expect(await deepest()).toBeGreaterThan(5);
  await expect.poll(async () => Number(await meter.getAttribute('aria-valuenow'))).toBeGreaterThan(20);
});

test('the morph pad sweeps two knobs at once and can be reassigned', async ({ page }) => {
  await page.goto('./');
  await play(page).click();
  const pad = page.locator('.xy-pad');
  await pad.scrollIntoViewIfNeeded();
  const box = (await pad.boundingBox())!;
  const to = (x: number, y: number) => [box.x + x * box.width, box.y + (1 - y) * box.height] as const;
  const value = (name: RegExp) => page.locator('.synth').getByRole('slider', { name }).getAttribute('aria-valuenow').then(Number);
  await page.mouse.move(...to(0.1, 0.1));
  await page.mouse.down();
  // Cutoff runs from 30 Hz to 18 kHz on a logarithmic scale.
  const near = (name: RegExp, v: number, by: number) => expect.poll(async () => Math.abs((await value(name)) - v)).toBeLessThan(by);
  await near(/cutoff$/i, 30 * 600 ** 0.1, 3);
  await near(/^(filter )?reso/i, 0.1, 0.02);
  await page.mouse.move(...to(0.9, 0.8), { steps: 30 });
  await near(/cutoff$/i, 30 * 600 ** 0.9, 400);
  await near(/^(filter )?reso/i, 0.8, 0.02);
  await shot(page, 'morph-pad');
  await page.mouse.up();
  await page.getByLabel('Morph pad Y axis').selectOption('Reverb send');
  await page.mouse.click(...to(0.5, 0.95));
  await near(/reverb/i, 0.95, 0.02);
  await near(/^(filter )?reso/i, 0.8, 0.02);
  if (process.env.GPU === '1') {
    await page.waitForTimeout(1500);
    expect(parseFloat((await page.locator('.fps').textContent())!)).toBeGreaterThan(55);
  }
});

test('slides and filter accents are set per step', async ({ page }) => {
  await page.goto('./');
  const slide = page.getByRole('button', { name: 'Slide into step 7', exact: true });
  const before = await slide.getAttribute('aria-pressed');
  await slide.click();
  await expect(slide).toHaveAttribute('aria-pressed', before === 'true' ? 'false' : 'true');
  const lane = page.locator('.automation .lane');
  await lane.scrollIntoViewIfNeeded();
  const box = (await lane.boundingBox())!;
  await page.mouse.move(box.x + box.width * (2.5 / 16), box.y + box.height * 0.75);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * (9.5 / 16), box.y + box.height * 0.1, { steps: 20 });
  await page.mouse.up();
  const values = () => lane.getByRole('slider').evaluateAll((all) => all.map((b) => Number(b.getAttribute('aria-valuenow'))));
  await expect.poll(async () => (await values())[9]).toBeGreaterThan(105);
  const drawn = (await values()).slice(2, 10);
  expect(drawn[0]).toBeGreaterThan(20);
  expect(drawn.every((v, i) => i === 0 || v > drawn[i - 1]!)).toBe(true);
  await page.getByRole('button', { name: /^Acid Warehouse/ }).click();
  await play(page).click();
  await expect.poll(() => level(page)).toBeGreaterThan(10);
  await page.waitForTimeout(1500);
  await shot(page, 'acid');
});

test('fits a phone without sideways page scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./');
  await play(page).click();
  await expect.poll(() => level(page)).toBeGreaterThan(10);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expect(play(page)).toHaveText('Stop');
  await shot(page, 'phone');
});
