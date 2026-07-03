// @vitest-environment node
//
// tests/octave-suppressor.test.ts — Phase 3 Plan 01 OctaveSuppressor tests (VIS-04 / D-08).
//
// OctaveSuppressor is the rolling-median octave-error suppression layer that
// sits between Phase 2's PitchDetectorEngine.onResult and Plan 02-02's
// PitchResultBuffer.append. Per RESEARCH §Pattern 3 + Pitfall 3, a SHORT
// median-of-5 window over recent voiced frames is the reference the Phase 2
// `isOctaveError` detector folds 2x/0.5x MPM misreads toward. The 5-frame
// window tunes the hysteresis recovery on a real C4->C5 leap: the first 1-4
// frames after the leap may legitimately fold back (the median has not yet
// shifted), but by the 5th frame the median catches up and the frame passes
// through unchanged (Pitfall 3 documented trade-off).
//
// Per D-08 (RESEARCH Pattern 3): the suppressor REUSES Phase 2's
// `isOctaveError(detected, truth, tol=0.02)` from pitch-utils.ts — zero new
// octave math lives in this module. CF-02 (PitchResult wire format unchanged):
// process() returns the SAME PitchResult reference when no fold occurs, and a
// NEW `{...r, pitch: folded}` only when it folds. D-04 still applies downstream:
// nulls pass through unchanged AND do NOT pollute the rolling window.
//
// Test shape mirrors tests/ring-buffer.test.ts (pure stateful data structure):
// drive a sequence of `process()` calls, then assert on the returned values.
// NO jsdom, NO AudioContext — pure stateful pipeline fed by synthetic
// PitchResults via an inline `makePitchResult` helper (the
// tests/pitch-engine.test.ts inline-helper convention — NO shared tests/helpers/).

import { describe, it, expect } from 'vitest';
import { OctaveSuppressor } from '../src/audio/pitch/octave-suppressor';
import type { PitchResult } from '../src/audio/pitch/pitch-engine';

/** Build a synthetic voiced PitchResult for the suppressor under test. */
function makePitchResult(pitch: number, time: number, clarity = 0.95): PitchResult {
  return { pitch, clarity, time };
}

describe('OctaveSuppressor — constructor invariant', () => {
  it('constructs with no options (defaults: windowSize=5, tolerance=0.02)', () => {
    expect(() => new OctaveSuppressor()).not.toThrow();
  });

  it('constructs with explicit options', () => {
    expect(() => new OctaveSuppressor({ windowSize: 7, tolerance: 0.03 })).not.toThrow();
  });

  it('throws on non-positive windowSize', () => {
    expect(() => new OctaveSuppressor({ windowSize: 0 })).toThrow();
    expect(() => new OctaveSuppressor({ windowSize: -3 })).toThrow();
  });

  it('throws on non-integer windowSize', () => {
    expect(() => new OctaveSuppressor({ windowSize: 2.5 })).toThrow();
  });
});

describe('OctaveSuppressor — cold start (no reference to fold against)', () => {
  it('process(makeResult(261.63, 0)) on a FRESH suppressor returns the result UNCHANGED', () => {
    const s = new OctaveSuppressor();
    const r = makePitchResult(261.63, 0);
    const out = s.process(r);
    expect(out).toBe(r); // identity — same reference returned
    expect(out?.pitch).toBeCloseTo(261.63, 2);
  });
});

describe('OctaveSuppressor — 2x octave-error fold (the canonical MPM misread)', () => {
  it('after priming 5 voiced frames at ~262 Hz, a 524 Hz frame folds DOWN to ~262', () => {
    const s = new OctaveSuppressor();
    // Prime the rolling window with 5 voiced C4 frames.
    for (let i = 0; i < 5; i++) {
      const out = s.process(makePitchResult(262, i * 0.04));
      expect(out?.pitch).toBeCloseTo(262, 1);
    }
    // Push a 524 Hz frame (2x C4 — the canonical MPM octave error).
    const folded = s.process(makePitchResult(524, 5 * 0.04));
    expect(folded).not.toBeNull();
    expect(folded!.pitch).toBeCloseTo(262, 1); // folded down within ±2%
  });

  it('preserves clarity + time fields through the fold', () => {
    const s = new OctaveSuppressor();
    for (let i = 0; i < 5; i++) s.process(makePitchResult(262, i * 0.04));
    const folded = s.process(makePitchResult(524, 0.5, 0.88));
    expect(folded).not.toBeNull();
    expect(folded!.clarity).toBeCloseTo(0.88, 6);
    expect(folded!.time).toBeCloseTo(0.5, 6);
  });
});

describe('OctaveSuppressor — 0.5x octave-error fold (low-octave misread)', () => {
  it('after priming 5 voiced frames at ~524 Hz, a 262 Hz frame folds UP to ~524', () => {
    const s = new OctaveSuppressor();
    for (let i = 0; i < 5; i++) s.process(makePitchResult(524, i * 0.04));
    const folded = s.process(makePitchResult(262, 5 * 0.04));
    expect(folded).not.toBeNull();
    expect(folded!.pitch).toBeCloseTo(524, 1); // folded up
  });
});

describe('OctaveSuppressor — correct voiced frame passes through (no fold)', () => {
  it('primed at 262 Hz, a 277 Hz frame (C#4 — semitone away, NOT an octave error) is unchanged', () => {
    const s = new OctaveSuppressor();
    for (let i = 0; i < 5; i++) s.process(makePitchResult(262, i * 0.04));
    const r = makePitchResult(277, 5 * 0.04);
    const out = s.process(r);
    expect(out).toBe(r); // identity — same reference, no fold
    expect(out?.pitch).toBeCloseTo(277, 1);
  });
});

describe('OctaveSuppressor — vibrato does NOT trigger a fold', () => {
  it('primed at 262 Hz, vibrato swing 250/270/245/275 Hz all pass through unchanged', () => {
    const s = new OctaveSuppressor();
    for (let i = 0; i < 5; i++) s.process(makePitchResult(262, i * 0.04));
    // ±~50 cents vibrato swing — well inside the 1200-cent octave threshold.
    const vibrato = [250, 270, 245, 275];
    for (let i = 0; i < vibrato.length; i++) {
      const r = makePitchResult(vibrato[i], (5 + i) * 0.04);
      const out = s.process(r);
      expect(out).toBe(r); // identity — no fold
      expect(out?.pitch).toBeCloseTo(vibrato[i], 1);
    }
  });
});

describe('OctaveSuppressor — genuine octave leap recovers within ~5 frames (Pitfall 3)', () => {
  it('primed at 262 Hz, 5 consecutive 524 Hz frames: the 5th returns ~524 (median shifted)', () => {
    const s = new OctaveSuppressor();
    for (let i = 0; i < 5; i++) s.process(makePitchResult(262, i * 0.04));
    // Real C4 -> C5 leap. The first 1-4 frames may legitimately fold back down
    // (the median is still 262 — documented hysteresis trade-off per Pitfall 3).
    // By the 5th frame the median has shifted to ~524 and the frame passes.
    const outs: (PitchResult | null)[] = [];
    for (let i = 0; i < 5; i++) {
      outs.push(s.process(makePitchResult(524, (5 + i) * 0.04)));
    }
    // The 5th (last) frame MUST pass through unchanged (~524).
    expect(outs[4]).not.toBeNull();
    expect(outs[4]!.pitch).toBeCloseTo(524, 1);
  });
});

describe('OctaveSuppressor — null passthrough WITHOUT window pollution (D-04)', () => {
  it('primed with 5 voiced frames, a single null returns null', () => {
    const s = new OctaveSuppressor();
    for (let i = 0; i < 5; i++) s.process(makePitchResult(262, i * 0.04));
    expect(s.process(null)).toBeNull();
  });

  it('after a null, a voiced 262 Hz frame returns ~262 UNCHANGED (null did not pollute the window)', () => {
    const s = new OctaveSuppressor();
    for (let i = 0; i < 5; i++) s.process(makePitchResult(262, i * 0.04));
    expect(s.process(null)).toBeNull();
    const r = makePitchResult(262, 6 * 0.04);
    const out = s.process(r);
    expect(out).toBe(r); // identity — window reference intact
    expect(out?.pitch).toBeCloseTo(262, 1);
  });

  it('5 nulls in a row all return null; voiced 262 Hz still returns ~262 (window unchanged)', () => {
    const s = new OctaveSuppressor();
    for (let i = 0; i < 5; i++) s.process(makePitchResult(262, i * 0.04));
    for (let i = 0; i < 5; i++) {
      expect(s.process(null)).toBeNull();
    }
    const r = makePitchResult(262, 11 * 0.04);
    const out = s.process(r);
    expect(out).toBe(r); // identity — window reference still intact after 5 nulls
    expect(out?.pitch).toBeCloseTo(262, 1);
  });
});

describe('OctaveSuppressor — reset() clears the window', () => {
  it('after reset, a 524 Hz frame returns ~524 UNCHANGED (no reference to fold against)', () => {
    const s = new OctaveSuppressor();
    for (let i = 0; i < 5; i++) s.process(makePitchResult(262, i * 0.04));
    s.reset();
    // Window is now empty — cold-start behavior.
    const r = makePitchResult(524, 5 * 0.04);
    const out = s.process(r);
    expect(out).toBe(r); // identity — no reference, no fold
    expect(out?.pitch).toBeCloseTo(524, 1);
  });
});
