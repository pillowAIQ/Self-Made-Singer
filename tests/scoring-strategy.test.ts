// @vitest-environment node
//
// tests/scoring-strategy.test.ts — Phase 4 Plan 01 EXER-01 ScoringStrategy
// streaming contract + D-09 (±10 boundary) + D-11 (null-not-denominator +
// MIN_VOICED_FRAMES=15 sample floor) + D-14 (O(1) streaming counters) tests.
//
// Per RESEARCH §Code Examples §纯函数单测面 + 04-CONTEXT.md D-09/D-11/D-14,
// AccuracyScorer maintains O(1) integer counters incremented per onResult
// call; null PitchResult inputs (clarity < 0.9 frames per Phase 2 D-04) do
// NOT enter the denominator — silent/breath frames don't penalize the
// player. classifyGrade exposes the D-09 thresholds (GRADE_EXCELLENT=0.90,
// GRADE_GOOD=0.70, boundary inclusive — Pitfall 9) and the D-11 min-sample
// gate (voicedFrames < MIN_VOICED_FRAMES → '采样不足'). isInTune reuses
// Phase 2 centsOffTarget with the same ±10 inclusive boundary as Phase 3
// centsToColor (D-09 + VIS-03 single-source).
//
// Test shape mirrors tests/feedback-color.test.ts:22-41 (boundary-value
// describe/it with decision numbers in titles) + tests/reference-tone.test.ts
// (stateful-class streaming + reset lifecycle). NO DOM needed.

import { describe, it, expect } from 'vitest';
import {
  isInTune,
  classifyGrade,
  AccuracyScorer,
  IN_TUNE_CENTS,
  GRADE_EXCELLENT,
  GRADE_GOOD,
  MIN_VOICED_FRAMES,
} from '../src/exercise/scoring-strategy';
import type { PitchResult } from '../src/audio/pitch/pitch-engine';
import type { Target } from '../src/exercise/types';

/** Build a synthetic voiced PitchResult (mirror tests/pitch-readout.test.ts:28-30). */
function makePitchResult(pitch: number, time = 0, clarity = 0.95): PitchResult {
  return { pitch, clarity, time };
}

const A4_TARGET: Target = { hz: 440, label: 'A4' };

describe('isInTune — D-09 ±10 inclusive boundary (matches feedback-color centsToColor)', () => {
  it('isInTune(440, 440) === true (cents=0 — center, in tune)', () => {
    expect(isInTune(440, 440)).toBe(true);
  });

  it('isInTune(442.5, 440) === true (|cents| ≈ 9.8 — just inside +10 boundary, D-09)', () => {
    // 1200 * log2(442.5/440) ≈ 9.81 cents — just inside the same ±10 edge
    // feedback-color paints green (COLOR_IN_TUNE per Phase 3 D-06). Note: the
    // plan's suggested 442.55Hz is actually 10.004 cents off (just OVER the
    // boundary); 442.5Hz is the closest safely-inside test value.
    expect(isInTune(442.5, 440)).toBe(true);
  });

  it('isInTune(415, 440) === false (about a semitone flat — |cents| ≈ 101)', () => {
    expect(isInTune(415, 440)).toBe(false);
  });

  it('isInTune(444, 440) === false (|cents| ≈ 15.5 — just past +10 boundary)', () => {
    expect(isInTune(444, 440)).toBe(false);
  });

  it('isInTune exposes IN_TUNE_CENTS=10 (D-09 boundary constant exported)', () => {
    expect(IN_TUNE_CENTS).toBe(10);
  });
});

describe('classifyGrade — D-09 grade + D-11 采样不足 boundary', () => {
  it('classifyGrade(0.95, 100, 15) === 优秀 (above 优秀 threshold)', () => {
    expect(classifyGrade(0.95, 100, 15)).toBe('优秀');
  });

  it('classifyGrade(0.90, 100, 15) === 优秀 (boundary inclusive at GRADE_EXCELLENT=0.90)', () => {
    expect(classifyGrade(0.9, 100, 15)).toBe('优秀');
  });

  it('classifyGrade(0.8999, 100, 15) === 良好 (just below 优秀 — Pitfall 9 >= check)', () => {
    expect(classifyGrade(0.8999, 100, 15)).toBe('良好');
  });

  it('classifyGrade(0.70, 100, 15) === 良好 (boundary inclusive at GRADE_GOOD=0.70)', () => {
    expect(classifyGrade(0.7, 100, 15)).toBe('良好');
  });

  it('classifyGrade(0.69, 100, 15) === 再练 (below 良好 threshold)', () => {
    expect(classifyGrade(0.69, 100, 15)).toBe('再练');
  });

  it('classifyGrade(1.0, 10, 15) === 采样不足 (D-11 min-sample floor wins over accuracy)', () => {
    // Even with perfect accuracy, voicedFrames < minVoiced → '采样不足'.
    expect(classifyGrade(1.0, 10, 15)).toBe('采样不足');
  });

  it('classifyGrade exposes GRADE_EXCELLENT=0.9 / GRADE_GOOD=0.7 / MIN_VOICED_FRAMES=15', () => {
    expect(GRADE_EXCELLENT).toBe(0.9);
    expect(GRADE_GOOD).toBe(0.7);
    expect(MIN_VOICED_FRAMES).toBe(15);
  });
});

describe('AccuracyScorer — D-14 O(1) streaming + D-11 null-not-denominator + reset', () => {
  it('voiced inTune + voiced out-of-tune: counters track separately (accuracy=0.5)', () => {
    const s = new AccuracyScorer(15);
    s.onResult(makePitchResult(440, 0, 0.95), A4_TARGET);    // inTune (0 cents)
    s.onResult(makePitchResult(466, 0.05, 0.95), A4_TARGET); // out-of-tune (~100 cents sharp)
    const score = s.getScore();
    expect(score.voicedFrames).toBe(2);
    expect(score.inTuneFrames).toBe(1);
    expect(score.accuracy).toBeCloseTo(0.5, 6);
    // voicedFrames < default minVoiced=15 → 采样不足 regardless of accuracy.
    expect(score.grade).toBe('采样不足');
  });

  it('null PitchResult does NOT enter the denominator (D-11 null-not-denominator)', () => {
    const s = new AccuracyScorer(1);
    s.onResult(null, A4_TARGET);
    s.onResult(makePitchResult(440, 0, 0.95), A4_TARGET);
    const score = s.getScore();
    expect(score.voicedFrames).toBe(1); // null did NOT increment
    expect(score.inTuneFrames).toBe(1);
    expect(score.accuracy).toBe(1);
    expect(score.grade).toBe('优秀'); // meets both minVoiced=1 AND 优秀 threshold
  });

  it('reset() zeroes voicedFrames and inTuneFrames (D-14 self-state)', () => {
    const s = new AccuracyScorer(1);
    s.onResult(makePitchResult(440, 0, 0.95), A4_TARGET);
    expect(s.getScore().voicedFrames).toBe(1);
    s.reset();
    const score = s.getScore();
    expect(score.voicedFrames).toBe(0);
    expect(score.inTuneFrames).toBe(0);
    expect(score.accuracy).toBe(0);
  });

  it('default-minVoiced scorer stays 采样不足 until 15 voiced frames cross the floor', () => {
    // Feed 14 voiced in-tune frames — still under MIN_VOICED_FRAMES=15.
    const s = new AccuracyScorer(); // default minVoiced=15
    for (let i = 0; i < 14; i++) {
      s.onResult(makePitchResult(440, i * 0.05, 0.95), A4_TARGET);
    }
    let score = s.getScore();
    expect(score.voicedFrames).toBe(14);
    expect(score.accuracy).toBeCloseTo(1.0, 6);
    expect(score.grade).toBe('采样不足'); // under the floor
    // 15th voiced frame crosses the floor — grade now reflects accuracy.
    s.onResult(makePitchResult(440, 14 * 0.05, 0.95), A4_TARGET);
    score = s.getScore();
    expect(score.voicedFrames).toBe(15);
    expect(score.grade).toBe('优秀');
  });
});

describe('ScoringStrategy interface — EXER-01 contract shape', () => {
  it('AccuracyScorer instance exposes onResult / getScore / reset (structural interface)', () => {
    const s = new AccuracyScorer();
    expect(typeof s.onResult).toBe('function');
    expect(typeof s.getScore).toBe('function');
    expect(typeof s.reset).toBe('function');
  });
});
