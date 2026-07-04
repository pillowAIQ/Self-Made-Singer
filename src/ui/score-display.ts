// src/ui/score-display.ts — Phase 4 EXER-02 DOM driver for the practice
// score display. Structural multi-element extension of PitchReadout
// (constructor stores HTMLElement references, writer methods driven from
// the rAF tick, reset() wired into releaseMicKeepCaptureFlag alongside
// pitchReadout.reset per T-02-07).
//
// Design honored (see 04-CONTEXT.md / 04-RESEARCH.md / 04-PATTERNS.md):
//   - D-10 (real-time rolling accuracy + grade): setScore is called every
//     rAF tick during the practice (gated by practiceActive in main.ts);
//     the accuracy percentage is Math.round(accuracy * 100), the grade is
//     the literal Chinese union label from the Score type.
//   - D-06 (countdown integer seconds): setCountdown writes a positive
//     integer or the PLACEHOLDER; the display may briefly show — for one
//     frame at the 0/finish boundary (Pitfall 10) — this is expected, not
//     a bug.
//   - D-08 (setFinal signals return-to-free-mode): the countdown slot is
//     flipped to '完成' to indicate the practice ended and the score is
//     frozen. main.ts's isFinished block owns the
//     getResult-then-reset-then-setFinal ordering (Pitfall 4 — the caller
//     MUST call mode.getResult() BEFORE mode.reset(); ScoreDisplay itself
//     has no such constraint, it just renders whatever Score it receives).
//   - CF-06 (single rAF — driven from the existing startRafLoop tick):
//     ScoreDisplay adds zero new render loops and zero fixed-interval
//     timers. setScore/setCountdown are called from inside the existing
//     tick; setFinal is called once from the isFinished branch inside the
//     same tick.
//   - CF-08 (Chinese prefixes + language-neutral digits): '准确率：' prefix
//     on the accuracy, '完成' literal on the finished countdown slot. The
//     percentage uses ASCII digits and % — both language-neutral.
//
// T-03-04 (XSS defense-in-depth): every writer assigns via the textContent
// property ONLY — every other HTML-parsing assignment path is FORBIDDEN.
// Even though accuracy and grade come from internal numerical computation
// and a fixed Grade union (no user string input, no injection vector), the
// rule is enforced defensively — mirrors pitch-readout.ts:29-34 exactly.
// The score-display.test.ts T-03-04 describe block enforces this by
// asserting the makeEl stub objects gain no HTML-parsing property after any
// writer call.
//
// Structural shape mirrors src/ui/pitch-readout.ts:40-82 (module-head
// comment + PLACEHOLDER constant + readonly #el fields + writer methods +
// reset). Only the field count (1 -> 3) and the writer-method count
// (1 -> 3 + setFinal) differ. No new dependency: a single type-only
// import from ../exercise/types keeps ScoreDisplay a pure DOM writer.

import type { Score } from '../exercise/types';

/**
 * Placeholder shown when no practice is active or when reset (D-04 — never
 * holds a stale value; same semantic as PitchReadout PLACEHOLDER).
 */
const PLACEHOLDER = '—';

/**
 * Phase 4 EXER-02 DOM writer for the practice score display. Structural
 * multi-element extension of {@link PitchReadout}: constructor stores three
 * HTMLElement references (accuracy / grade / countdown), writer methods are
 * driven from the existing rAF tick (CF-06), and reset() is wired into
 * releaseMicKeepCaptureFlag BEFORE state = createIdleState() (T-02-07).
 *
 * Lifecycle (mirror PitchReadout):
 *   - Construct once per capture session with the three score-display
 *     elements from getElements (main.ts: startCapture).
 *   - Call {@link setScore} every rAF tick during the practice for the live
 *     rolling accuracy + grade (D-10).
 *   - Call {@link setCountdown} every rAF tick during the practice for the
 *     integer-second countdown (D-06).
 *   - Call {@link setFinal} ONCE from the isFinished branch (after
 *     mode.getResult, before mode.reset — Pitfall 4 ordering owned by
 *     main.ts) to freeze the display + flip the countdown slot to '完成'.
 *   - Call {@link reset} on every release path (Stop click, tab-hide,
 *     pagehide, beforeunload) BEFORE state = createIdleState() (T-02-07).
 */
export class ScoreDisplay {
  /** Accuracy slot — written as '准确率：N%' (CF-08 Chinese prefix). */
  readonly #accuracyEl: HTMLElement;
  /** Grade slot — written as the literal Chinese union label. */
  readonly #gradeEl: HTMLElement;
  /** Countdown slot — written as integer seconds, '—' at 0, or '完成' at finish. */
  readonly #countdownEl: HTMLElement;

  /**
   * @param accuracyEl element that displays the rolling accuracy percentage.
   * @param gradeEl element that displays the rolling grade label.
   * @param countdownEl element that displays the integer-second countdown
   *   (and '完成' after the practice finishes).
   */
  constructor(accuracyEl: HTMLElement, gradeEl: HTMLElement, countdownEl: HTMLElement) {
    this.#accuracyEl = accuracyEl;
    this.#gradeEl = gradeEl;
    this.#countdownEl = countdownEl;
  }

  /**
   * Write the rolling accuracy + grade (D-10). Called every rAF tick during
   * the practice from main.ts's startRafLoop tick body (gated by
   * practiceActive). Accuracy is formatted as `准确率：${Math.round(accuracy
   * * 100)}%` (CF-08 Chinese prefix + language-neutral digits and %); grade
   * is the literal Score.grade union label.
   *
   * @param score the current Score snapshot from exerciseMode.getResult().
   */
  setScore(score: Score): void {
    const pct = Math.round(score.accuracy * 100);
    this.#accuracyEl.textContent = `准确率：${pct}%`;
    this.#gradeEl.textContent = score.grade;
  }

  /**
   * Write the integer-second countdown (D-06). Writes the integer when
   * secondsLeft > 0; writes PLACEHOLDER ('—') at 0 (Pitfall 10 — the
   * display may briefly show — for one frame when secondsLeft reaches 0
   * before isFinished fires; this is expected, not a bug).
   *
   * @param secondsLeft integer seconds remaining in the practice.
   */
  setCountdown(secondsLeft: number): void {
    this.#countdownEl.textContent = secondsLeft > 0 ? String(secondsLeft) : PLACEHOLDER;
  }

  /**
   * Freeze the display at practice finish (D-08). Writes the same content
   * as {@link setScore} PLUS flips the countdown slot to '完成' (CF-08 —
   * signals the practice ended and the score is frozen).
   *
   * Pitfall 4 (caller-owned ordering): the caller — main.ts's isFinished
   * block — MUST call `exerciseMode.getResult()` BEFORE
   * `exerciseMode.reset()` and pass the frozen Score here. ScoreDisplay
   * cannot enforce this; main.ts owns the ordering. A reset-then-getResult
   * sequence would read 0/采样不足 and freeze the wrong value.
   *
   * @param score the FINAL frozen Score (read from exerciseMode.getResult()
   *   BEFORE exerciseMode.reset()).
   */
  setFinal(score: Score): void {
    this.setScore(score);
    this.#countdownEl.textContent = '完成';
  }

  /**
   * Reset all three slots to PLACEHOLDER (T-02-07 — wired into
   * releaseMicKeepCaptureFlag BEFORE state = createIdleState(), alongside
   * pitchCurve.reset and exerciseMode.reset so a stale value cannot bleed
   * into the next capture session).
   */
  reset(): void {
    this.#accuracyEl.textContent = PLACEHOLDER;
    this.#gradeEl.textContent = PLACEHOLDER;
    this.#countdownEl.textContent = PLACEHOLDER;
  }
}
