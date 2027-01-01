import { describe, expect, it } from 'vitest';
import { decodeSong, encodeSong, shareUrl, songFromHash } from '../export/share';
import { encodeWav } from '../export/wav';
import { GROOVES } from '../grooves';
import { format, fromNorm, legal, MASTER, PATCH, toNorm, TRACK } from '../params';
import { PRESETS } from '../presets';

describe('WAV encoder', () => {
  const l = Float32Array.from([0, 1, -1, 0.5, 2]);
  const r = Float32Array.from([0.25, -0.5, 0, -3, 1e-9]);
  const view = new DataView(encodeWav([l, r], 44100));
  const tag = (at: number) => String.fromCharCode(...new Uint8Array(view.buffer, at, 4));

  it('writes a canonical 16-bit PCM stereo header', () => {
    expect([tag(0), tag(8), tag(12), tag(36)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data']);
    expect(view.byteLength).toBe(44 + 5 * 4);
    expect(view.getUint32(4, true)).toBe(view.byteLength - 8);
    expect(view.getUint32(16, true)).toBe(16);
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(2);
    expect(view.getUint32(24, true)).toBe(44100);
    expect(view.getUint32(28, true)).toBe(176400);
    expect(view.getUint16(32, true)).toBe(4);
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getUint32(40, true)).toBe(20);
  });
  it('interleaves little-endian samples, rounding and clipping instead of wrapping', () => {
    const samples = Array.from({ length: 10 }, (_, i) => view.getInt16(44 + i * 2, true));
    expect(samples).toEqual([0, 8192, 32767, -16383, -32767, 0, 16384, -32767, 32767, 0]);
  });
  it('rejects channels of different lengths', () => {
    expect(() => encodeWav([new Float32Array(3), new Float32Array(2)], 44100)).toThrow();
    expect(() => encodeWav([], 44100)).toThrow();
  });
});

describe('share links', () => {
  it.each(GROOVES.map((g) => [g.name, g] as const))('%s survives the trip through a URL', (_, g) => {
    const song = g.song();
    song.tracks[2]!.mute = true;
    song.tracks[5]!.solo = true;
    song.parts[1]!.mute = true;
    song.bars = 2;
    const url = shareUrl(song, 'https://example.test/app/?x=1#old');
    expect(url).toMatch(/^https:\/\/example\.test\/app\/\?x=1#p=[\w-]+$/);
    expect(url.length).toBeLessThan(8000);
    expect(songFromHash(new URL(url).hash)).toEqual(song);
  });
  it('keeps every preset exactly', () => {
    for (const p of PRESETS) {
      const song = GROOVES[0]!.song();
      song.parts[0]!.patch = { ...p.patch };
      expect(decodeSong(encodeSong(song))!.parts[0]!.patch).toEqual(p.patch);
    }
  });
  it('returns null for what is not a song', () => {
    for (const bad of ['', '%%%', 'aGVsbG8', btoa('[]'), btoa('[99]'), btoa('{"a":1}'), btoa('null')]) expect(decodeSong(bad)).toBeNull();
    expect(songFromHash('#other')).toBeNull();
  });
  it('makes hostile values legal', () => {
    const evil = btoa(JSON.stringify([1, [1e9, -5, 'x', null, {}], [3, 99, -4], [['zz-1ffff', [1e99], 77]], [[999, 1e9, 1, [NaN, 'a', 1e9], [-5, 1e9, 999, 0, 63.4, 0, -3, 5000, 1, 2]], 'nope']]));
    const song = decodeSong(evil)!;
    const check = (defs: Record<string, { min: number; max: number }>, v: Record<string, number>) => {
      for (const [k, d] of Object.entries(defs)) {
        expect(v[k], k).toBeGreaterThanOrEqual(d.min);
        expect(v[k], k).toBeLessThanOrEqual(d.max);
      }
    };
    check(MASTER, song.master);
    expect([song.bars, song.root, song.scale]).toEqual([4, 11, 0]);
    expect(song.tracks).toHaveLength(8);
    for (const t of song.tracks) {
      check(TRACK, t.params);
      expect(t.steps).toHaveLength(16);
      for (const s of t.steps) expect(s).toBeLessThanOrEqual(127);
    }
    expect(song.parts).toHaveLength(2);
    for (const p of song.parts) {
      check(PATCH, p.patch);
      expect(PRESETS[p.preset]).toBeDefined();
      for (const n of p.notes) {
        expect(n.start + n.len).toBeLessThanOrEqual(64);
        expect(n.len).toBeGreaterThanOrEqual(1);
        expect(n.pitch).toBeLessThanOrEqual(127);
      }
    }
  });
});

describe('parameters', () => {
  it('knob positions and values convert both ways', () => {
    for (const def of [...Object.values(PATCH), ...Object.values(MASTER), ...Object.values(TRACK)]) {
      expect(toNorm(def, def.min)).toBeCloseTo(0, 9);
      expect(toNorm(def, def.max)).toBeCloseTo(1, 9);
      expect(fromNorm(def, toNorm(def, def.def))).toBeCloseTo(def.def, 6);
    }
  });
  it('there are ten presets and every value in them is legal', () => {
    expect(PRESETS).toHaveLength(10);
    for (const p of PRESETS) for (const [k, def] of Object.entries(PATCH)) {
      const v = p.patch[k as keyof typeof PATCH];
      expect(legal(def, v), `${p.name} ${k}`).toBe(v);
    }
  });
  it('shows values in readable units', () => {
    expect(format(PATCH.cutoff, 1234)).toBe('1.2 kHz');
    expect(format(PATCH.ampA, 0.0023)).toBe('2.3 ms');
    expect(format(PATCH.envAmount, 0.5)).toBe('+50%');
    expect(format(PATCH.lfoSync, 3)).toBe('1/4');
  });
});
