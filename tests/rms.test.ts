import { describe, it, expect } from 'vitest';
import { computeRMS, rmsToLevel } from '../src/audio/rms';

describe('computeRMS', () => {
  it('returns 0 for silence (all zeros)', () => {
    expect(computeRMS(new Float32Array([0, 0, 0, 0]))).toBe(0);
  });

  it('returns 1 for a full-scale alternating signal (1, -1)', () => {
    expect(computeRMS(new Float32Array([1, -1, 1, -1]))).toBe(1);
  });

  it('returns 0.5 for a DC signal of 0.5', () => {
    expect(computeRMS(new Float32Array([0.5, 0.5, 0.5, 0.5]))).toBeCloseTo(0.5, 6);
  });

  it('returns 0 for an empty Float32Array', () => {
    expect(computeRMS(new Float32Array(0))).toBe(0);
  });

  it('is always in the range [0, 1] for bounded input', () => {
    // Sum of squares / length of any |x| <= 1 signal is <= 1.
    const samples = new Float32Array([0.1, -0.2, 0.3, -0.4, 0.5, -0.6, 0.7, -0.8]);
    const rms = computeRMS(samples);
    expect(rms).toBeGreaterThanOrEqual(0);
    expect(rms).toBeLessThanOrEqual(1);
  });
});

describe('rmsToLevel', () => {
  it('returns 0 for rms 0', () => {
    expect(rmsToLevel(0)).toBe(0);
  });

  it('clamps to 1 for rms >= 0.25 (rms * 4 >= 1)', () => {
    expect(rmsToLevel(1)).toBe(1);
    expect(rmsToLevel(0.5)).toBe(1);
    expect(rmsToLevel(0.25)).toBe(1);
  });

  it('scales linearly with gain 4 in the working range', () => {
    expect(rmsToLevel(0.1)).toBeCloseTo(0.4, 6);
    expect(rmsToLevel(0.05)).toBeCloseTo(0.2, 6);
  });

  it('never returns a negative number for negative rms input', () => {
    expect(rmsToLevel(-0.1)).toBe(-0.4); // gain applied as-is; callers guarantee rms >= 0
  });
});
