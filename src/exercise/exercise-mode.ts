// src/exercise/exercise-mode.ts
//
// Phase 4 practice-mode state machine — D-15 contract. PitchMatchMode owns
// startTime/duration/running state, composes a TargetProvider (pull, D-13)
// and a ScoringStrategy (streaming feed, D-14). The main.ts rAF tick calls
// ONLY start / tick / isFinished / getResult / reset — new modes require
// zero main.ts changes (EXER-01 / Pitfall 1: tick's first body line is
// `if (!this.#running) return;` so main.ts can call it unconditionally,
// even when no practice is active).
//
// Design honored (see 04-CONTEXT.md / 04-RESEARCH.md):
//   - D-06: 10s fixed practice duration (DEFAULT_DURATION_SEC=10). The
//     duration is the SCORING interval; it coincides with the visualization
//     buffer's 10s ROLLING VISUAL WINDOW but the two concepts are independent.
//   - D-07: abort-on-interrupt — reset() zeroes state + scorer so a stale
//     running=true cannot bleed into the next practice (interrupt-invalidate).
//   - D-13: tick internally calls provider.getTarget(time) (pull shape).
//   - D-14: tick internally calls scorer.onResult(r, target); start() calls
//     scorer.reset() so each practice counts from its own first voiced frame.
//     No visualization-clear dependency (CF-07 the visualization buffer stays
//     untouched, curve continues rolling unbroken across practices).
//   - D-15: the five-method surface main.ts polls. main.ts NEVER branches on
//     the concrete class (Pitfall 1 — new modes add new classes, not main.ts
//     edits).
//   - D-16: YAGNI — PitchMatchMode is the ONLY implementation. Future modes
//     (v1.x EXER-03 scale mode, v2 ADV-01 listen-and-repeat) reuse the
//     interface unchanged.
//   - CF-04: time = handle.ctx.currentTime (the same axis as PitchResult.time
//     and the same axis passed to provider.getTarget). System wall-clock
//     APIs are FORBIDDEN as the time source — they drift relative to the
//     AudioContext clock.
//   - CF-06: single rAF — no second loop, no fixed-interval timer. tick is
//     driven from main.ts's existing rAF tick's onResult chain.
//
// Privacy (T-01-08 / T-03): the state machine carries only running flag +
// startTime scalar + composed provider/scorer handles. No raw audio, no
// user strings — same posture as pitch-engine.ts:27-30.
//
// Structural shape mirrors src/audio/pitch/pitch-engine.ts (stateful class
// lifecycle + TC99 # private fields + reset JSDoc with T-02-07 ordering
// paragraph: pitch-engine.ts:93-167) + src/ui/reference-tone.ts (closure
// over mutable state + idempotency guard: reference-tone.ts:200-235).

import type { PitchResult } from '../audio/pitch/pitch-engine';
import type { TargetProvider } from './target-provider';
import type { ScoringStrategy } from './scoring-strategy';
import type { Score } from './types';

/**
 * D-06 fixed 10-second practice duration. Coexists with the visualization
 * buffer's 10s window by coincidence — the buffer window is the ROLLING VISUAL
 * RANGE; the practice duration is the SCORING INTERVAL. Different concepts,
 * same number.
 */
export const DEFAULT_DURATION_SEC = 10;

/**
 * Practice-mode state machine — D-15. The five methods main.ts polls every
 * rAF tick. New modes (v1.x EXER-03 scale, v2 ADV-01 listen-and-repeat)
 * implement this same interface so main.ts needs zero edits (EXER-01).
 *
 * The shape mirrors the existing PitchDetectorEngine push/emit/reset
 * lifecycle: main.ts constructs once per capture session, drives per rAF
 * tick, and resets on every release path.
 */
export interface ExerciseMode {
  /**
   * Begin a practice. Resets the composed scorer BEFORE setting startTime/
   * running so each practice counts from its own first voiced frame (D-14 —
   * self-contained state, no visualization-clear dependency, no need for the
   * caller to call reset() first).
   *
   * @param startTime wall-clock seconds from handle.ctx.currentTime (CF-04 —
   *   same axis as PitchResult.time, NEVER system wall-clock APIs).
   */
  start(startTime: number): void;
  /**
   * Advance the state machine by one frame. Called from main.ts inside the
   * rAF tick's onResult chain, AFTER OctaveSuppressor.process (CF-06 same
   * tick, CF-07 / Pitfall 8 post-suppression result).
   *
   * Pitfall 1 structural guarantee: returns immediately when running=false
   * so main.ts can call tick UNCONDITIONALLY — no per-mode branching in
   * main.ts (EXER-01). Free-mode ticks are a no-op.
   *
   * @param time wall-clock seconds from handle.ctx.currentTime (CF-04).
   * @param latestResult the post-suppression PitchResult (CF-07 — main.ts
   *   routes `suppressed`, NOT the raw `r`), or null for an below-gate frame.
   */
  tick(time: number, latestResult: PitchResult | null): void;
  /**
   * Practice-finished query. main.ts polls this every rAF tick (CF-06).
   * Returns true exactly when (time - startTime) >= durationSec (D-06
   * boundary inclusive — Pitfall 9). When running=false, always returns
   * false (no practice active).
   *
   * @param time wall-clock seconds from handle.ctx.currentTime (CF-04).
   */
  isFinished(time: number): boolean;
  /**
   * Current real-time rolling score snapshot (D-10). main.ts reads this
   * every rAF tick for live score display, and ONE LAST TIME before reset()
   * to freeze the final value (Pitfall 4 — getResult MUST precede reset,
   * otherwise the counters are zeroed and the score is lost).
   */
  getResult(): Score;
  /**
   * Abort the practice + zero the scorer (D-07 interrupt-invalidate). Wired
   * into releaseMicKeepCaptureFlag via main.ts T-02-07 ordering (BEFORE
   * state = createIdleState() — otherwise the optional-chain routing would
   * silently no-op the reset on the null state). Idempotent: safe to call
   * before any start() (mirror reference-tone.ts stopInternal guard).
   */
  reset(): void;
}

/**
 * D-15 / D-16: PitchMatchMode — the ONLY ExerciseMode implementation in
 * Phase 4. SC2's single-real-implementation validation of EXER-01.
 *
 * Composes a {@link TargetProvider} (D-13 pull) and a {@link ScoringStrategy}
 * (D-14 streaming). Holds the practice state machine (running / startTime /
 * durationSec).
 *
 * Lifecycle (mirror PitchDetectorEngine + ReferenceToneControl):
 *   - Construct once per capture session with a provider, a scorer, and
 *     optional durationSec (default DEFAULT_DURATION_SEC=10).
 *   - Call {@link start} on the 开始练习 click. Resets the scorer, records
 *     startTime, flips running=true.
 *   - Call {@link tick} for every post-suppression PitchResult drained from
 *     the rAF tick's onResult chain. The running-flag guard makes free-mode
 *     ticks a no-op (EXER-01 / Pitfall 1).
 *   - Poll {@link isFinished} every rAF tick — when true, read getResult()
 *     FIRST (Pitfall 4), THEN call reset() (D-08 return-to-free-mode).
 *   - Call {@link reset} on every release path (Stop click, tab-hide,
 *     pagehide, beforeunload) BEFORE state = createIdleState() (T-02-07).
 */
export class PitchMatchMode implements ExerciseMode {
  /** D-13 pull target source (composed). */
  readonly #provider: TargetProvider;
  /** D-14 streaming scorer (composed). */
  readonly #scorer: ScoringStrategy;
  /** D-06 fixed practice duration in seconds. Default 10. */
  readonly #durationSec: number;
  /** Start wall-clock seconds (handle.ctx.currentTime at start). Mutable. */
  #startTime = 0;
  /** Practice-running flag. False before start, between practices, and after reset. */
  #running = false;

  /**
   * @param provider D-13 pull target source (e.g. ConstantTargetProvider).
   * @param scorer D-14 streaming scorer (e.g. AccuracyScorer).
   * @param durationSec D-06 practice duration in seconds. Default
   *   DEFAULT_DURATION_SEC (10).
   */
  constructor(
    provider: TargetProvider,
    scorer: ScoringStrategy,
    durationSec: number = DEFAULT_DURATION_SEC,
  ) {
    this.#provider = provider;
    this.#scorer = scorer;
    this.#durationSec = durationSec;
  }

  /** @inheritDoc ExerciseMode.start */
  start(startTime: number): void {
    // D-14: scorer carries its own state — each practice starts from its own
    // first voiced frame; no visualization-clear dependency (CF-07 — the
    // visualization buffer stays untouched, curve continues rolling unbroken).
    this.#scorer.reset();
    this.#startTime = startTime;
    this.#running = true;
  }

  /** @inheritDoc ExerciseMode.tick */
  tick(time: number, latestResult: PitchResult | null): void {
    // EXER-01 / Pitfall 1: free-mode no-op — main.ts calls tick unconditionally;
    // the running flag is the only branch. A future mode's per-mode logic lives
    // in its own tick, never in main.ts.
    if (!this.#running) return;
    const target = this.#provider.getTarget(time); // D-13 pull
    if (target === null) return; // future SequenceTargetProvider gap — Phase 4 constant form never hits this
    this.#scorer.onResult(latestResult, target); // D-14 streaming feed — single O(1) call
  }

  /** @inheritDoc ExerciseMode.isFinished */
  isFinished(time: number): boolean {
    if (!this.#running) return false;
    // CF-04: time is on the same axis as startTime (handle.ctx.currentTime).
    // Boundary inclusive per Pitfall 9 (>=, not >).
    return time - this.#startTime >= this.#durationSec;
  }

  /** @inheritDoc ExerciseMode.getResult */
  getResult(): Score {
    return this.#scorer.getScore();
  }

  /** @inheritDoc ExerciseMode.reset */
  reset(): void {
    // D-07 abort-on-interrupt — wired into releaseMicKeepCaptureFlag via
    // main.ts T-02-07 ordering (BEFORE state = createIdleState()). Zeroes
    // the scorer's counters so a stale voicedFrames tally cannot bleed into
    // the next practice. Idempotent: safe to call before any start() (mirror
    // reference-tone.ts stopInternal guard at reference-tone.ts:200-207).
    this.#running = false;
    this.#startTime = 0;
    this.#scorer.reset();
  }
}
