// src/exercise/target-provider.ts
//
// Phase 4 pull-based target provider — D-13 contract. getTarget(time) returns
// the current practice target given wall-clock time; the constant
// implementation ignores time per D-01 (single constant target) / D-02
// (system-fixed A4). The pull shape is isomorphic to
// PitchResultBuffer.snapshotInto(out, nowTime): main.ts will call
// provider.getTarget(ctx.currentTime) inside the rAF tick, in the same
// ExerciseMode.tick where scorer.onResult is also called (CF-06 single rAF).
//
// Design honored (see 04-CONTEXT.md / 04-RESEARCH.md):
//   - D-01: single constant target. The constant implementation returns the
//     same { hz, label } for every time input (the simplest real
//     TargetProvider — SC2 minimal but valid).
//   - D-02: system-fixed A4 = 440Hz (ISO 16 standard), not user-chosen, not
//     random. User-selectable targets are deferred (CONTEXT.md Deferred).
//   - D-13: pull shape (the time axis is handle.ctx.currentTime, same axis as
//     PitchResult.time per CF-04). Null is the future SequenceTargetProvider
//     gap return value — Phase 4's constant form NEVER returns null per D-16.
//   - D-16: YAGNI — only the constant implementation ships. A future
//     SequenceTargetProvider (v1.x EXER-03) implements the SAME interface
//     unchanged; main.ts wires `provider.getTarget(time)` once and reuses.
//
// This module is intentionally dependency-light: zero npm imports, two
// relative imports — `./types` (type-only) and `../ui/reference-tone` for
// the single source of truth of A4=440Hz (planner open-decision 5 option A —
// one-line `export` addition to reference-tone.ts:30).
//
// Privacy (T-01-08 / T-03): the provider publishes only a derived scalar
// (Hz) and a fixed UI label. No raw audio, no user strings. Same posture as
// reference-tone.ts:20-23 onTargetChange.
//
// Structural shape mirrors src/audio/pitch/pitch-utils.ts (zero-dependency
// module template) + src/audio/frame-types.ts (interface + JSDoc) + the TC99
// `#` private field convention from pitch-engine.ts:109-122 and
// reference-tone.ts:103-122.

import { A4_HZ } from '../ui/reference-tone';
import type { Target } from './types';

/**
 * Pull-based practice target source (D-13).
 *
 * `getTarget(time)` returns the target the user should be singing AT the
 * given wall-clock time, or null when no target applies (e.g. a future
 * SequenceTargetProvider's inter-note gap). The pull shape is isomorphic to
 * PitchResultBuffer.snapshotInto(out, nowTime) — main.ts drives it from the
 * same rAF tick that drains frames (CF-06) and uses the same time axis as
 * PitchResult.time (CF-04: handle.ctx.currentTime).
 *
 * Implementations:
 *   - {@link ConstantTargetProvider} — D-01/D-02 fixed A4 (Phase 4 only).
 *   - (future) SequenceTargetProvider — v1.x EXER-03 scale mode, same
 *     interface, table lookup by time.
 */
export interface TargetProvider {
  /**
   * Return the practice target active at wall-clock `time`, or null when no
   * target applies. The constant implementation NEVER returns null (D-16 —
   * the future sequence gap return is documented in the interface but not
   * exercised in Phase 4).
   *
   * @param time wall-clock seconds from `handle.ctx.currentTime` (CF-04 —
   *   same axis as PitchResult.time, NEVER system wall-clock APIs).
   */
  getTarget(time: number): Target | null;
}

/**
 * Constant-target provider — D-01 (single constant target) / D-02
 * (system-fixed A4). `getTarget(_time)` ignores time and returns the same
 * `Target` for every call.
 *
 * A4 = 440Hz is imported from `../ui/reference-tone` (single source of truth
 * per planner open-decision 5 option A) so the exercise target and the
 * free-mode reference tone cannot drift.
 *
 * Lifecycle: construct once per capture session (main.ts: startCapture),
 * reuse across the entire mic-on period. The same instance serves every
 * `mode.start()` practice attempt — the target does not change between
 * attempts (D-02 system-fixed).
 */
export class ConstantTargetProvider implements TargetProvider {
  /** The fixed target returned by every getTarget() call. */
  readonly #target: Target;

  /**
   * @param hz target frequency in Hz. Default A4_HZ (440, ISO 16) — imported
   *   from reference-tone.ts as the single source of truth for A4.
   * @param label UI display label. Default 'A4'.
   */
  constructor(hz: number = A4_HZ, label: string = 'A4') {
    this.#target = { hz, label };
  }

  /**
   * Return the constant target — ignores `time` per D-01 (single constant
   * target form). The constant implementation NEVER returns null.
   */
  getTarget(_time: number): Target {
    return this.#target;
  }
}
