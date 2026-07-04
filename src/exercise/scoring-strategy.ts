// src/exercise/scoring-strategy.ts
//
// Phase 4 streaming scoring strategy + pure-function grade/classification
// helpers — D-14 (O(1) increment counters fed by per-frame onResult),
// D-09 (±10 in-tune boundary reused from feedback-color.ts centsToColor so
// the visualization and the score agree on what '准' means), D-11
// (null-not-denominator + voiced-sample floor).
//
// Design honored (see 04-CONTEXT.md / 04-RESEARCH.md):
//   - D-09: |centsOffTarget(pitch, target.hz)| <= 10 (inclusive) → in-tune.
//     Boundary MUST match feedback-color.ts centsToColor's ±10 inclusive edge
//     so VIS-03 visualization and D-09 score stay single-source.
//   - D-11: null PitchResult (clarity < 0.9 per Phase 2 D-04) does NOT
//     increment voicedFrames or inTuneFrames — silent/breath frames don't
//     enter the denominator. voicedFrames < MIN_VOICED_FRAMES → '采样不足'.
//   - D-14: scorer maintains its own O(1) integer counters, starting from
//     mode.start(). DECOUPLED from the visualization buffer (the rolling
//     visual range is NOT the scoring source — Pitfall 3).
//   - D-16: YAGNI — only AccuracyScorer ships. The interface is reusable for
//     future scorers (e.g. pitch-stability scorer) unchanged.
//   - CF-07: scorer consumes the POST-suppression PitchResult — Phase 4 does
//     NOT re-suppress; the upstream OctaveSuppressor already sits before
//     buffer.append in main.ts (SC3 path, Pitfall 8 ordering). Whether a
//     result is pre- or post-suppression is the caller's responsibility.
//
// This module is intentionally dependency-light: allowed imports are
// `./types` (type-only), `../audio/pitch/pitch-engine` (PitchResult type,
// Phase 2 reuse per D-09 "no new algorithm"), and `../audio/pitch/pitch-utils`
// (centsOffTarget, Phase 2 reuse per D-09 / RESEARCH §Don't Hand-Roll).
//
// Privacy (T-01-08 / T-03): counters carry only derived frame counts and a
// derived ratio; no raw audio samples, no user strings — same posture as
// pitch-engine.ts:27-30.
//
// Structural shape mirrors src/audio/pitch/pitch-engine.ts (stateful class
// with TC99 # private fields + onResult + reset lifecycle: pitch-engine.ts
// :109-167) and src/ui/feedback-color.ts (pure functions + boundary
// constants + Chinese label literals: feedback-color.ts:24-81).

import type { PitchResult } from '../audio/pitch/pitch-engine';
import { centsOffTarget } from '../audio/pitch/pitch-utils';
import type { Grade, Score, Target } from './types';

/**
 * D-09 in-tune boundary, |cents| <= 10 inclusive. MUST match feedback-color.ts
 * centsToColor's boundary so the visualization (Phase 3 VIS-03) and the score
 * (Phase 4 D-09) agree on what '准' means. Single source of truth for the
 * ±10 edge — Phase 3 reads its own copy, Phase 4 reads this one; the test
 * (tests/scoring-strategy.test.ts:isInTune boundary) pins the equality.
 */
export const IN_TUNE_CENTS = 10;

/**
 * D-09 / D-12 优秀 threshold (boundary inclusive). accuracy >= GRADE_EXCELLENT
 * → '优秀'. Exposed as a module constant so the planner/user can tune without
 * code edits (D-12 'thresholds adjustable').
 */
export const GRADE_EXCELLENT = 0.9;

/**
 * D-09 / D-12 良好 threshold (boundary inclusive). GRADE_GOOD <= accuracy <
 * GRADE_EXCELLENT → '良好'. Below GRADE_GOOD → '再练'.
 */
export const GRADE_GOOD = 0.7;

/**
 * D-11 minimum voiced-sample floor. ≈ 0.65s of voiced singing at the ~23 Hz
 * emit rate (DEFAULT_WINDOW_SIZE=2048 / 48 kHz per Phase 2 D-08). Exposed as
 * a constructor parameter so the planner/user can tune without code edits
 * (D-12 'thresholds adjustable'). Below this floor, classifyGrade returns
 * '采样不足' regardless of accuracy.
 */
export const MIN_VOICED_FRAMES = 15;

/**
 * Streaming scoring strategy — D-14. The interface is isomorphic to the
 * PitchDetectorEngine.onResult callback shape so main.ts can invoke
 * `scorer.onResult(r, target)` inside the SAME rAF tick's onResult chain as
 * `engine.push(frame)` (CF-06 — single rAF, no second timer).
 */
export interface ScoringStrategy {
  /**
   * Per-frame incremental update (O(1) — at most two integer increments).
   * Called from ExerciseMode.tick in the same rAF tick's onResult chain
   * (CF-06), AFTER OctaveSuppressor.process (CF-07 / SC3 — post-suppression
   * PitchResult is the caller's responsibility, see Pitfall 8).
   *
   * Null `r` (clarity < 0.9 per Phase 2 D-04) does NOT increment either
   * counter (D-11 null-not-denominator — silent/breath frames don't
   * penalize the player).
   *
   * @param r the post-suppression PitchResult, or null for an below-gate
   *   frame. NEVER a raw pre-suppression result (CF-07).
   * @param target the practice target for this frame (non-null — ExerciseMode
   *   filters out null-target gaps before calling onResult).
   */
  onResult(r: PitchResult | null, target: Target): void;
  /**
   * Current real-time rolling score snapshot (D-10). Called from
   * ExerciseMode.getResult — main.ts reads this every rAF tick during the
   * practice for live score display, and ONE LAST TIME before mode.reset()
   * to freeze the final value (Pitfall 4 — getResult must precede reset).
   */
  getScore(): Score;
  /**
   * Zero the counters. Called by PitchMatchMode.start (D-14 — each practice
   * counts from its own first voiced frame; no visualization-clear dependency)
   * and by PitchMatchMode.reset (D-07 interrupt-invalidate). Idempotent: safe
   * to call before any onResult.
   *
   * Wired into releaseMicKeepCaptureFlag via ExerciseMode.reset (T-02-07 —
   * BEFORE createIdleState so the optional-chain routing doesn't silently
   * no-op). Also wired into PitchMatchMode.start so each practice counts
   * from its own first frame.
   */
  reset(): void;
}

/**
 * D-14 accuracy scorer — O(1) integer counters. The only ScoringStrategy
 * implementation in Phase 4 (D-16 YAGNI).
 *
 * Lifecycle: construct once per capture session (main.ts: startCapture,
 * alongside PitchMatchMode). mode.start() calls reset() so each practice
 * begins from zero; mode.reset() (interrupt-invalidate, D-07) also calls
 * reset() to prevent stale counters bleeding into the next practice.
 */
export class AccuracyScorer implements ScoringStrategy {
  /** D-11 voiced-frame count (denominator). */
  #voicedFrames = 0;
  /** D-11 in-tune voiced-frame count (numerator). */
  #inTuneFrames = 0;
  /** D-11 min-sample floor. Default MIN_VOICED_FRAMES (15). */
  readonly #minVoiced: number;

  /**
   * @param minVoiced D-11 minimum voiced-sample floor. Default
   *   MIN_VOICED_FRAMES (15). Below this, classifyGrade returns '采样不足'
   *   regardless of accuracy.
   */
  constructor(minVoiced: number = MIN_VOICED_FRAMES) {
    this.#minVoiced = minVoiced;
  }

  /** @inheritDoc ScoringStrategy.onResult */
  onResult(r: PitchResult | null, target: Target): void {
    // D-11: null (clarity < 0.9 per Phase 2 D-03) does NOT enter the
    // denominator — silent/noise frames do not penalize the player.
    if (r === null) return;
    this.#voicedFrames++;
    // D-09: |centsOffTarget(pitch, target.hz)| <= 10 → in-tune (boundary
    // inclusive, matches feedback-color centsToColor ±10).
    if (isInTune(r.pitch, target.hz)) this.#inTuneFrames++;
  }

  /** @inheritDoc ScoringStrategy.getScore */
  getScore(): Score {
    const accuracy = this.#voicedFrames > 0 ? this.#inTuneFrames / this.#voicedFrames : 0;
    return {
      accuracy,
      grade: classifyGrade(accuracy, this.#voicedFrames, this.#minVoiced),
      voicedFrames: this.#voicedFrames,
      inTuneFrames: this.#inTuneFrames,
    };
  }

  /** @inheritDoc ScoringStrategy.reset */
  reset(): void {
    this.#voicedFrames = 0;
    this.#inTuneFrames = 0;
  }
}

/**
 * Pure function — D-09 in-tune decision. Returns true iff
 * `|centsOffTarget(pitch, targetHz)| <= IN_TUNE_CENTS` (boundary inclusive).
 *
 * Boundary MUST match feedback-color.ts centsToColor's ±10 inclusive edge so
 * the curve color (VIS-03) and the in-tune frame count (D-09 score) agree on
 * the exact same set of frames. Phase 2 centsOffTarget is reused per RESEARCH
 * §Don't Hand-Roll (no new algorithm).
 *
 * @param pitch detected frequency in Hz (must be > 0 — caller guards via
 *   the clarity gate upstream; if pitch <= 0, centsOffTarget returns NaN and
 *   Math.abs(NaN) <= 10 is false, so isInTune returns false safely).
 * @param targetHz target frequency in Hz.
 */
export function isInTune(pitch: number, targetHz: number): boolean {
  return Math.abs(centsOffTarget(pitch, targetHz)) <= IN_TUNE_CENTS;
}

/**
 * Pure function — D-09 grade thresholds + D-11 sample floor. Boundary
 * inclusive at GRADE_EXCELLENT (0.90) and GRADE_GOOD (0.70) per Pitfall 9
 * (use `>=`, never `>`). The D-11 floor is checked FIRST so a perfect
 * accuracy with too few voiced frames returns '采样不足' (no score yet).
 *
 * @param accuracy ∈ [0,1] = inTuneFrames / voicedFrames (0 when voicedFrames=0)
 * @param voicedFrames total voiced-frame count for this practice
 * @param minVoiced D-11 minimum voiced-sample floor (default 15)
 * @returns one of '优秀' | '良好' | '再练' | '采样不足'
 */
export function classifyGrade(
  accuracy: number,
  voicedFrames: number,
  minVoiced: number,
): Grade {
  // D-11 floor first — '采样不足' wins regardless of accuracy.
  if (voicedFrames < minVoiced) return '采样不足';
  // D-09 thresholds — boundary inclusive (Pitfall 9: >= not >).
  if (accuracy >= GRADE_EXCELLENT) return '优秀';
  if (accuracy >= GRADE_GOOD) return '良好';
  return '再练';
}
