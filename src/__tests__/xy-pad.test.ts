import { describe, expect, it } from 'vitest';
import { legal, PATCH } from '../params';
import { morph, XY_TARGETS } from '../ui/xy-pad';

describe('morph pad', () => {
  it('maps the corners to the ends of both parameters', () => {
    expect(morph(0, 0, 'cutoff', 'reso')).toEqual({ cutoff: 30, reso: 0 });
    const top = morph(1, 1, 'cutoff', 'reso');
    expect(top.cutoff).toBeCloseTo(18000, 6);
    expect(top.reso).toBe(1);
  });
  it('sweeps cutoff by equal ratios and resonance by equal steps', () => {
    const at = (v: number) => morph(v, v, 'cutoff', 'reso');
    expect(at(0.5).cutoff! / at(0.25).cutoff!).toBeCloseTo(at(0.75).cutoff! / at(0.5).cutoff!, 6);
    expect(at(0.25).reso).toBeCloseTo(0.25, 6);
  });
  it('centres detune, and changes nothing but its two targets', () => {
    expect(morph(0.5, 0.25, 'osc2Fine', 'reverb')).toEqual({ osc2Fine: 0, reverb: 0.25 });
  });
  it.each(XY_TARGETS)('%s stays legal even past the edge', (target) => {
    for (const v of [-0.2, 0, 0.37, 1, 1.2]) {
      const value = morph(v, 0, target, target === 'reso' ? 'cutoff' : 'reso')[target]!;
      expect(legal(PATCH[target], value)).toBeCloseTo(value, 9);
    }
  });
});
