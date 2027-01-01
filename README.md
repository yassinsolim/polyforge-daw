# POLYFORGE

A polyphonic synthesizer, drum machine and piano-roll groovebox that runs in the browser.

**Play it: https://yassinsolim.github.io/polyforge-daw/**

![POLYFORGE playing a groove](docs/screenshot.png)

There are no audio samples in this repository. Every oscillator, drum hit and reverb tail is computed while you listen.

## What it does

- **Synth:** two parts with eight voices each. Two oscillators per voice (saw, square with pulse width, triangle, sine, five-voice supersaw, FM), a sub oscillator, white or pink noise, a 24 dB/octave low-pass, band-pass or high-pass filter with its own envelope, and an LFO that can follow the tempo. Ten presets.
- **Drums:** kick, snare, clap, closed and open hat, rimshot, tom and crash, on a 16-step grid with a velocity for every step, accents, swing, mute and solo.
- **Piano roll:** two octaves in view, up to four bars, scale highlighting, chord painting and an arpeggiator. Under it, each step has a slide switch and a filter accent for acid bass lines.
- **Patterns and songs:** four patterns, A to D, each with its own drums and notes, and one click to copy one to another. Song mode plays a chain of them, such as A A B C.
- **Sidechain pump:** every kick ducks the synths, and they swell back within a beat. LEDs show how far.
- **Morph pad:** one finger sweeps two of cutoff, resonance, FM amount, detune, reverb send and delay send.
- **Effects:** saturation, chorus, ping-pong delay in time with the tempo, convolution reverb with a generated impulse response, and a look-ahead limiter.
- **Display:** a 3D spectrum terrain and a stereo XY oscilloscope, drawn with WebGL2.
- **Export:** the pattern, the whole song, or 2, 4 or 8 bars. WAV is 16-bit, 44.1 kHz stereo, rendered through the same signal path you hear. MIDI is a format 1 file with a track for each synth part and the drums on channel 10. It holds notes, velocities and tempo, not slides or filter accents.
- **Share:** "Copy link" puts the whole track in the URL. Nothing is uploaded.

## Controls

| Action | Input |
| --- | --- |
| Play or stop | `Space` |
| Play notes | `Z` to `M` and `Q` to `P`; the keys between them are the black keys |
| Change octave | `-` and `=` |
| Turn a knob | Drag up or down, or use the arrow keys. Double-click resets it |
| Set a drum step | Click or drag. `Shift` makes an accent |
| Add or remove notes | Click or drag in the piano roll |
| Slide into a note | Click the Slide row under its first step |
| Open the filter on a step | Drag in the Accent row |
| Add to or remove from the chain | Click `+A` to `+D`, or an entry in the chain |
| Sweep two parameters | Drag on the morph pad, or use the arrow keys. `Shift` moves in small steps |
| Undo, redo | `Ctrl+Z`, `Ctrl+Shift+Z` |

"Connect MIDI" listens to every connected MIDI keyboard, including sustain and pitch bend. Your browser needs Web MIDI for that; Chrome, Edge and Firefox have it.

## Development

Needs Node 24.

```sh
npm ci
npm run dev
npm test                                 # DSP, sequencer and export tests
npx playwright install chromium
npm run build && npm run test:e2e        # browser tests against dist/
```

`GPU=1` runs the browser tests on the real graphics card and also checks the frame rate. `BASE_URL=https://…/` runs them against a deployed copy.

| Folder | Contents |
| --- | --- |
| `src/dsp` | Synth, drums, sidechain pump, limiter and the effects graph. The engine runs in one AudioWorklet |
| `src/sequencer` | Timing, look-ahead scheduler, song chain, arpeggiator, scales, MIDI input |
| `src/export` | WAV and MIDI file encoders, offline render, share links |
| `src/visuals` | WebGL2 display |
| `src/ui` | Controls and panels |

Share links store parameters by position, so add new ones at the end of the tables in `src/params.ts`. Links made by version 1 still open, as pattern A.

## License

MIT. The interface uses the [Archivo](https://github.com/Omnibus-Type/Archivo) typeface under the SIL Open Font License 1.1.
