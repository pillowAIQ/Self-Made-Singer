// @vitest-environment node
//
// tests/exercise-mode.test.ts — Phase 4 Plan 01 EXER-01 ExerciseMode state
// machine + SC2 single-real-implementation validation tests.
//
// Per RESEARCH §Code Examples §纯函数单测面 + 04-CONTEXT.md D-06/D-07/D-14/D-15,
// PitchMatchMode composes a real ConstantTargetProvider + AccuracyScorer
// behind the ExerciseMode interface. main.ts polls ONLY start/tick/
// isFinished/getResult/reset — new modes require zero main.ts changes
// (EXER-01 / Pitfall 1: tick returns immediately when running=false, so
// main.ts can call it unconditionally).
//
// Coverage (Plan 01 Task 3 <behavior>):
//   - Pre-start tick is a no-op (EXER-01 pluggability structural guarantee).
//   - isFinished D-06 10s boundary inclusive.
//   - reset aborts practice + zeros scorer (D-07 interrupt-invalidate).
//   - start() resets composed scorer (D-14 — no buffer.clear dependency).
//   - SC2 full composition (provider + scorer + state machine end-to-end).
//
// Test shape mirrors tests/reference-tone.test.ts:208-249 (one describe per
// behavior branch) + tests/pitch-readout.test.ts:28-30 (makePitchResult
// factory). NO DOM needed.

import { describe, it, expect } from 'vitest';
import { PitchMatchMode, DEFAULT_DURATION_SEC } from '../src/exercise/exercise-mode';
import { ConstantTargetProvider } from '../src/exercise/target-provider';
import { AccuracyScorer } from '../src/exercise/scoring-strategy';
import type { PitchResult } from '../src/audio/pitch/pitch-engine';

/** Build a synthetic voiced PitchResult (mirror tests/pitch-readout.test.ts:28-30). */
function makePitchResult(pitch: number, time = 0, clarity = 0.95): PitchResult {
  return { pitch, clarity, time };
}

describe('PitchMatchMode — D-15/EXER-01 pre-start tick is a no-op (Pitfall 1 structural guarantee)', () => {
  it('tick BEFORE start does not feed the scorer (voicedFrames stays 0)', () => {
    const mode = new PitchMatchMode(new ConstantTargetProvider(), new AccuracyScorer());
    // main.ts can call tick unconditionally — the running-flag guard returns
    // immediately when no practice is active. This is the EXER-01 structural
    // guarantee (new modes require zero main.ts changes).
    mode.tick(0, makePitchResult(440, 0, 0.95));
    expect(mode.getResult().voicedFrames).toBe(0);
  });

  it('tick BEFORE start leaves isFinished false (no practice running)', () => {
    const mode = new PitchMatchMode(new ConstantTargetProvider(), new AccuracyScorer());
    mode.tick(1000, makePitchResult(440, 1000, 0.95)); // would be finished if running
    expect(mode.isFinished(1000)).toBe(false);
  });

  it('getResult BEFORE start returns zeroed score (no scorer activity)', () => {
    const mode = new PitchMatchMode(new ConstantTargetProvider(), new AccuracyScorer());
    const score = mode.getResult();
    expect(score.voicedFrames).toBe(0);
    expect(score.inTuneFrames).toBe(0);
    expect(score.accuracy).toBe(0);
  });
});

describe('PitchMatchMode — D-06 isFinished 10s boundary (inclusive)', () => {
  it('isFinished(14) after start(5) === false (9s elapsed, 1s to go)', () => {
    const mode = new PitchMatchMode(new ConstantTargetProvider(), new AccuracyScorer());
    mode.start(5);
    expect(mode.isFinished(14)).toBe(false);
  });

  it('isFinished(15) after start(5) === true (exactly 10s elapsed — boundary inclusive)', () => {
    const mode = new PitchMatchMode(new ConstantTargetProvider(), new AccuracyScorer());
    mode.start(5);
    expect(mode.isFinished(15)).toBe(true);
  });

  it('isFinished(16) after start(5) === true (past 10s)', () => {
    const mode = new PitchMatchMode(new ConstantTargetProvider(), new AccuracyScorer());
    mode.start(5);
    expect(mode.isFinished(16)).toBe(true);
  });

  it('DEFAULT_DURATION_SEC=10 (D-06 fixed 10-second practice duration)', () => {
    expect(DEFAULT_DURATION_SEC).toBe(10);
  });

  it('custom durationSec constructor arg honored (isFinished boundary tracks it)', () => {
    const mode = new PitchMatchMode(
      new ConstantTargetProvider(),
      new AccuracyScorer(),
      5, // 5-second practice
    );
    mode.start(0);
    expect(mode.isFinished(4)).toBe(false);
    expect(mode.isFinished(5)).toBe(true); // boundary inclusive
  });
});

describe('PitchMatchMode — D-07 reset aborts + zeros scorer (interrupt invalidate)', () => {
  it('reset() after some ticks: isFinished returns false even past wall-clock duration', () => {
    const mode = new PitchMatchMode(new ConstantTargetProvider(), new AccuracyScorer());
    mode.start(0);
    mode.tick(1, makePitchResult(440, 1, 0.95));
    expect(mode.getResult().voicedFrames).toBe(1);
    mode.reset();
    // After reset, running=false → isFinished returns false EVEN THOUGH wall
    // clock is way past duration. D-07: a stale running=true cannot bleed.
    expect(mode.isFinished(100)).toBe(false);
    expect(mode.getResult().voicedFrames).toBe(0); // scorer reset
  });

  it('reset() is idempotent — safe to call before any start()', () => {
    const mode = new PitchMatchMode(new ConstantTargetProvider(), new AccuracyScorer());
    // Mirror reference-tone.ts stopInternal idempotency: safe to call before play().
    expect(() => mode.reset()).not.toThrow();
    expect(mode.isFinished(0)).toBe(false);
  });

  it('reset() then start() begins a fresh practice from zero (no stale state)', () => {
    const mode = new PitchMatchMode(new ConstantTargetProvider(), new AccuracyScorer(1));
    mode.start(0);
    mode.tick(1, makePitchResult(440, 1, 0.95));
    mode.tick(2, makePitchResult(440, 2, 0.95));
    expect(mode.getResult().voicedFrames).toBe(2);
    mode.reset();
    mode.start(10);
    // Fresh practice — counters start from zero again.
    expect(mode.getResult().voicedFrames).toBe(0);
    mode.tick(11, makePitchResult(440, 11, 0.95));
    expect(mode.getResult().voicedFrames).toBe(1);
  });
});

describe('PitchMatchMode — D-14 start() resets composed scorer (no buffer.clear dependency)', () => {
  it('second start() zeros the scorer without an explicit reset() call', () => {
    const mode = new PitchMatchMode(new ConstantTargetProvider(), new AccuracyScorer(1));
    mode.start(0);
    mode.tick(1, makePitchResult(440, 1, 0.95));
    expect(mode.getResult().voicedFrames).toBe(1);
    // The user starts another practice — start() must reset the scorer so
    // the new practice counts from its own first voiced frame (D-14
    // self-contained state, no buffer.clear dependency).
    mode.start(10);
    expect(mode.getResult().voicedFrames).toBe(0);
  });

  it('start() does NOT depend on a prior reset() (each practice self-contained)', () => {
    const mode = new PitchMatchMode(new ConstantTargetProvider(), new AccuracyScorer(1));
    // First practice
    mode.start(0);
    mode.tick(1, makePitchResult(466, 1, 0.95)); // voiced out-of-tune
    expect(mode.getResult().voicedFrames).toBe(1);
    expect(mode.getResult().inTuneFrames).toBe(0);
    // Second practice — no reset() in between; start() must zero the scorer.
    mode.start(10);
    mode.tick(11, makePitchResult(440, 11, 0.95)); // voiced in-tune
    const score = mode.getResult();
    expect(score.voicedFrames).toBe(1); // ONLY the second practice's frame
    expect(score.inTuneFrames).toBe(1);
    expect(score.accuracy).toBe(1);
  });
});

describe('PitchMatchMode — SC2 full composition (provider + scorer + state machine)', () => {
  it('the SC2 end-to-end sequence: all three interfaces compose correctly', () => {
    // SC2: validate EXER-01 with ONE real implementation, not empty abstraction.
    // The PitchMatchMode instance composes a real ConstantTargetProvider +
    // real AccuracyScorer; the start → tick(inTune) → tick(out-of-tune) →
    // tick(null) → getResult sequence must produce voicedFrames=2,
    // inTuneFrames=1, accuracy=0.5 (the null did NOT enter the denominator).
    const mode = new PitchMatchMode(
      new ConstantTargetProvider(440, 'A4'),
      new AccuracyScorer(1), // minVoiced=1 so grade reflects accuracy, not 采样不足
    );
    mode.start(0);
    mode.tick(1, makePitchResult(440, 1, 0.95));    // voiced in-tune
    mode.tick(2, makePitchResult(466, 2, 0.95));    // voiced out-of-tune (~100 cents sharp)
    mode.tick(3, null);                             // silent frame — does NOT enter denominator
    mode.tick(4, makePitchResult(440, 4, 0.95));    // voiced in-tune again

    const score = mode.getResult();
    expect(score.voicedFrames).toBe(3);  // 3 voiced (null excluded)
    expect(score.inTuneFrames).toBe(2);  // 2 in-tune
    expect(score.accuracy).toBeCloseTo(2 / 3, 6);
    // accuracy ≈ 0.667 < GRADE_GOOD (0.70) → '再练'.
    expect(score.grade).toBe('再练');
  });

  it('SC2 sequence with inTune ratio exactly at 0.5 → 再练', () => {
    // Pin the grade-derivation path with a clean 1/2 ratio.
    const mode = new PitchMatchMode(
      new ConstantTargetProvider(),
      new AccuracyScorer(1),
    );
    mode.start(0);
    mode.tick(1, makePitchResult(440, 1, 0.95));    // in-tune
    mode.tick(2, makePitchResult(466, 2, 0.95));    // out-of-tune
    const score = mode.getResult();
    expect(score.voicedFrames).toBe(2);
    expect(score.inTuneFrames).toBe(1);
    expect(score.accuracy).toBeCloseTo(0.5, 6);
    expect(score.grade).toBe('再练'); // 0.5 < 0.70
  });

  it('ExerciseMode interface contract: instance exposes start/tick/isFinished/getResult/reset', () => {
    const mode = new PitchMatchMode(new ConstantTargetProvider(), new AccuracyScorer());
    // EXER-01 contract: these five methods are the ONLY surface main.ts polls.
    // New modes must implement the same surface — main.ts never branches on
    // the concrete class (Pitfall 1).
    expect(typeof mode.start).toBe('function');
    expect(typeof mode.tick).toBe('function');
    expect(typeof mode.isFinished).toBe('function');
    expect(typeof mode.getResult).toBe('function');
    expect(typeof mode.reset).toBe('function');
  });
});
