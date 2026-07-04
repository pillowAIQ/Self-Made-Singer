// src/exercise/types.ts
//
// Phase 4 shared internal line-format types for the exercise framework —
// Target is the TargetProvider pull result, Score is the ScoringStrategy
// getScore result, Grade is the union label set. These types are the wire
// format crossing ExerciseMode ↔ TargetProvider ↔ ScoringStrategy ↔
// ScoreDisplay inside one process. There is no trust boundary here (single
// process, single trust domain) — Phase 2's PitchResult is the upstream
// boundary; types.ts is downstream-internal only (CF-02).
//
// Design honored (see 04-CONTEXT.md / 04-RESEARCH.md):
//   - D-13: Target.hz is the ONLY field the ScoringStrategy reads;
//     Target.label is UI-only (ScoreDisplay renders it, scoring logic does not).
//   - D-09: Score.accuracy ∈ [0,1] = inTuneFrames / voicedFrames; Score.grade
//     derives from accuracy via the GRADE_EXCELLENT (0.90) / GRADE_GOOD (0.70)
//     thresholds (boundary inclusive — Pitfall 9).
//   - D-11: Score.voicedFrames / inTuneFrames expose the raw counts so the
//     min-sample gate (MIN_VOICED_FRAMES = 15) can decide '采样不足'.
//   - CF-02: PitchResult is already the upstream wire format; types.ts is
//     internal-only — Phase 4 does NOT redefine PitchResult here.
//
// Privacy (T-01-08 / T-03): these types carry only derived numerical data —
// derived Hz target, derived accuracy %, integer counts, fixed Chinese union
// labels. No raw audio samples, no user strings, no PII. Same posture as
// pitch-engine.ts:27-30 and frame-types.ts.
//
// Structural shape mirrors src/audio/frame-types.ts: interface + JSDoc +
// module-head comment style. No runtime type guard is exported (no
// cross-thread trust boundary — PitchResult's trust posture is enforced at
// frame-types.ts:isFrameMessage, NOT here).

/**
 * The practice target returned by a TargetProvider (D-13 pull result).
 *
 * `hz` is the ONLY field the ScoringStrategy reads — centsOffTarget(pitch,
 * target.hz) is the D-09 scoring primitive. `label` is UI-only: ScoreDisplay
 * renders it (e.g. 'A4'); scoring logic never reads it.
 *
 * Mirrors the design of ReferenceToneControl's onTargetChange payload but
 * decoupled (Phase 4 target ≠ Phase 3 reference per D-03 silent-matching).
 */
export interface Target {
  /**
   * Target frequency in Hz (e.g. 440 for A4). The ONLY field ScoringStrategy
   * consumes — centsOffTarget(r.pitch, target.hz) is the D-09 primitive.
   */
  readonly hz: number;
  /**
   * Optional display label (e.g. 'A4', 'C4'). UI-only — ScoreDisplay renders
   * it; scoring logic never reads it. Optional because some future targets
   * (e.g. non-note frequencies) may not have a name.
   */
  readonly label?: string;
}

/**
 * Grade label union (CF-08 Chinese UI strings, mirror feedback-color.ts
 * '准'/'偏高'/'偏低' literal-in-union style).
 *
 * - '优秀' — accuracy >= GRADE_EXCELLENT (0.90) boundary inclusive (D-09/D-12)
 * - '良好' — accuracy >= GRADE_GOOD (0.70) boundary inclusive (D-09/D-12)
 * - '再练' — accuracy < GRADE_GOOD (0.70) (D-09/D-12)
 * - '采样不足' — voicedFrames < MIN_VOICED_FRAMES (15), the D-11 min-sample
 *   floor: too little voiced singing to compute a meaningful accuracy.
 */
export type Grade = '优秀' | '良好' | '再练' | '采样不足';

/**
 * Score snapshot returned by ScoringStrategy.getScore() (D-14 streaming,
 * D-10 real-time rolling + frozen-at-finish).
 *
 * All four fields are derived integer counts or single-shot derived ratios —
 * no raw audio, no user strings. Same T-01-08 posture as PitchResult.
 */
export interface Score {
  /**
   * Accuracy ∈ [0,1] = inTuneFrames / voicedFrames. Defined as 0 when
   * voicedFrames = 0 (no voiced frames in the practice). D-09 main formula.
   */
  readonly accuracy: number;
  /**
   * Grade label derived from accuracy + voicedFrames via classifyGrade.
   * D-09/D-12 grade derivation, D-11 '采样不足' min-sample override.
   */
  readonly grade: Grade;
  /**
   * Voiced-frame count (D-11 denominator). Null PitchResult inputs do NOT
   * increment this counter (silent/breath frames don't penalize the player).
   */
  readonly voicedFrames: number;
  /**
   * In-tune voiced-frame count (D-11 numerator): voiced frames whose
   * |centsOffTarget(pitch, target.hz)| <= IN_TUNE_CENTS (10, inclusive).
   * Always <= voicedFrames.
   */
  readonly inTuneFrames: number;
}
