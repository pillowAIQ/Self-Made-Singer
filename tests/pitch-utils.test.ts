// tests/pitch-utils.test.ts — Phase 2 Plan 01 pure-fn pitch math tests.
//
// Per RESEARCH §"Don't Hand-Roll" (frequency↔note-name/cents row): the
// cents / octave-error / note-name math is a tiny pure-fn module (trivially
// tested). These fns take Hz in, return cents/note-name out — no sample rate
// is involved (CF-03 does not apply; the file is sample-rate-free by design).
//
// isOctaveError is the SC2 scorer: the Phase 2 corpus test (Plan 02) calls it
// to compute the detector's raw octave-error RATE. Its classification rules
// (2x/0.5x within tol = octave error; correct-or-gross = not) are pinned here.

import { describe, it, expect } from 'vitest';
import {
  centsOffNearest,
  centsOffTarget,
  isOctaveError,
  frequencyToNoteName,
} from '../src/audio/pitch/pitch-utils';

describe('centsOffNearest', () => {
  it('returns ~0 for A4 (440Hz) — exactly on a semitone', () => {
    expect(centsOffNearest(440)).toBeCloseTo(0, 6);
  });

  it('returns a value in (-50, +50] for C4 (~261.63Hz)', () => {
    const cents = centsOffNearest(261.63);
    expect(cents).toBeGreaterThan(-50);
    expect(cents).toBeLessThanOrEqual(50);
  });

  it('is always in the bounded range (-50, +50] across a frequency sweep', () => {
    // Sweep several octaves; the nearest-semitone deviation never exceeds a
    // half-semitone in magnitude.
    const values = [80, 110, 146.83, 220, 300, 440, 523.25, 880, 1760, 3520];
    for (const f of values) {
      const cents = centsOffNearest(f);
      expect(cents).toBeGreaterThan(-50);
      expect(cents).toBeLessThanOrEqual(50);
    }
  });

  it('returns NaN for f0 <= 0 (documented edge contract)', () => {
    expect(Number.isNaN(centsOffNearest(0))).toBe(true);
    expect(Number.isNaN(centsOffNearest(-100))).toBe(true);
  });
});

describe('centsOffTarget', () => {
  it('returns ~+100 cents for A#4 (466.16Hz) vs A4 (440Hz) — one semitone above', () => {
    expect(centsOffTarget(466.16, 440)).toBeCloseTo(100, 1);
  });

  it('returns 0 when f0 === target', () => {
    expect(centsOffTarget(440, 440)).toBeCloseTo(0, 6);
  });

  it('returns -1200 cents for 220Hz vs 440Hz — exactly one octave below (CAN exceed ±50)', () => {
    expect(centsOffTarget(220, 440)).toBeCloseTo(-1200, 6);
  });

  it('returns NaN for f0 <= 0 or target <= 0 (documented edge contract)', () => {
    expect(Number.isNaN(centsOffTarget(0, 440))).toBe(true);
    expect(Number.isNaN(centsOffTarget(440, 0))).toBe(true);
    expect(Number.isNaN(centsOffTarget(-10, 440))).toBe(true);
  });
});

describe('isOctaveError (SC2 octave-error scorer)', () => {
  it('returns true for a 2x misread (522 vs 261, within tol 0.02)', () => {
    expect(isOctaveError(522, 261)).toBe(true);
  });

  it('returns true for a 0.5x misread (130 vs 261)', () => {
    expect(isOctaveError(130, 261)).toBe(true);
  });

  it('returns false for a correct detection within tol (262 vs 261)', () => {
    expect(isOctaveError(262, 261)).toBe(false);
  });

  it('returns false for a gross error that is neither 1x/2x/0.5x (300 vs 261)', () => {
    expect(isOctaveError(300, 261)).toBe(false);
  });

  it('honors the default tol (0.02) — a 2x just outside tol returns false', () => {
    // 2*261 = 522. At tol=0.02 the band is 522 ± 2% = [511.56, 532.44].
    // 540 is 540/522 = 1.034 -> outside tol -> NOT an octave error.
    expect(isOctaveError(540, 261)).toBe(false);
  });

  it('honors an explicit, looser tol arg', () => {
    // With a 0.05 tol, 540 vs 261 IS within 2x band (540/522 = 1.034 < 1.05).
    expect(isOctaveError(540, 261, 0.05)).toBe(true);
  });

  it('is symmetric in shape for the 0.5x case (130 vs 261, and 261 vs 522)', () => {
    // 130 is 0.5x of 261; 261 is 0.5x of 522. Both should register.
    expect(isOctaveError(130, 261)).toBe(true);
    expect(isOctaveError(261, 522)).toBe(true);
  });
});

describe('frequencyToNoteName', () => {
  it('returns "A4" for 440Hz', () => {
    expect(frequencyToNoteName(440)).toBe('A4');
  });

  it('returns "C4" for ~261.63Hz (middle C)', () => {
    expect(frequencyToNoteName(261.63)).toBe('C4');
  });

  it('returns "C5" for ~523.25Hz', () => {
    expect(frequencyToNoteName(523.25)).toBe('C5');
  });

  it('returns "A5" for 880Hz (one octave above A4)', () => {
    expect(frequencyToNoteName(880)).toBe('A5');
  });

  it('returns "A3" for 220Hz (one octave below A4)', () => {
    expect(frequencyToNoteName(220)).toBe('A3');
  });

  it('returns a sharped note name for e.g. A#4 / Bb4 region (~466.16Hz)', () => {
    expect(frequencyToNoteName(466.16)).toBe('A#4');
  });

  it('returns a value for f0 <= 0 that does not throw (documented graceful behavior)', () => {
    // The documented edge contract: handle f<=0 without throwing. Whatever it
    // returns, the call must not throw.
    expect(() => frequencyToNoteName(0)).not.toThrow();
    expect(() => frequencyToNoteName(-100)).not.toThrow();
  });
});
