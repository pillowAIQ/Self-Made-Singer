// src/audio/pitch/octave-suppressor.ts
//
// Phase 3 Plan 01 — Octave-error suppression layer (VIS-04 / D-08).
//
// Sits between Phase 2's PitchDetectorEngine.onResult and Plan 02-02's
// PitchResultBuffer.append. MPM (the McLeod Pitch Method Phase 2 uses) is the
// octave-error-dominant failure mode on the monophonic voice: a single frame
// is sometimes reported at 2x or 0.5x the true f0. The fix is a rolling
// median-of-5 reference: when an incoming voiced frame looks like a 2x or 0.5x
// misread of the recent median, fold it back toward the median. Correct voiced
// frames and genuine octave leaps pass through once the median shifts.
//
// Design honored (see 03-CONTEXT.md / 03-RESEARCH.md):
//   - D-08: REUSES Phase 2's `isOctaveError(detected, truth, tol=0.02)` from
//     pitch-utils.ts — ZERO new octave math lives in this module. Phase 2
//     D-07 deferred octave suppression to Phase 3; it lands here.
//   - RESEARCH §Pattern 3 + Pitfall 3: a SHORT median window of 5 voiced
//     frames tunes the hysteresis recovery on a real C4->C5 leap. The first
//     1-4 frames after the leap may legitimately fold back (median has not
//     yet shifted); by the 5th frame the median catches up. A longer window
//     over-suppresses real leaps (feels broken); a shorter window
//     under-suppresses the misreads.
//   - CF-02 (PitchResult wire format unchanged): process() returns the SAME
//     PitchResult reference when no fold occurs (callers can identity-check),
//     and a NEW `{...r, pitch: folded}` only when it folds (clarity + time
//     preserved).
//   - D-04 (断线留空): nulls pass through unchanged AND do NOT pollute the
//     rolling window — nulls have no pitch to contribute to the median, and
//     pushing 0/NaN would corrupt the reference. Plan 02-02's PitchCurve
//     still sees the gap downstream via PitchResultBuffer's null retention.
//
// Privacy (T-01-08 / T-02-05 / T-03-01): the suppressor logs NOTHING. It
// operates only on derived Hz/clarity scalars from PitchResult — NEVER on raw
// audio samples. Privacy posture inherited from Phase 1/2.
//
// Structural shape mirrors src/audio/pitch/ring-buffer.ts: TC39 `#` private
// fields, modular writer, reset() that reuses the backing array (does NOT
// reallocate). The mutable-state pattern mirrors src/audio/release.ts's
// closure-over-state — OctaveSuppressor closes over `#window`.

import { isOctaveError } from './pitch-utils';
import type { PitchResult } from './pitch-engine';

/** Default rolling-median window size: 5 voiced frames (RESEARCH A2 — Pitfall 3). */
const DEFAULT_WINDOW_SIZE = 5;

/** Default octave-error tolerance: matches Phase 2 isOctaveError default (D-08). */
const DEFAULT_TOLERANCE = 0.02;

/** Construction options for {@link OctaveSuppressor}. */
export interface OctaveSuppressorOptions {
  /** Rolling-median window size in voiced frames (default 5 — RESEARCH A2). */
  windowSize?: number;
  /** Relative tolerance for the 2x/0.5x fold test (default 0.02 = ±2%). */
  tolerance?: number;
}

/**
 * Octave-error suppression layer (VIS-04 / D-08).
 *
 * Wraps a rolling median-of-`windowSize` window of recent voiced-frame pitches.
 * Call {@link process} on every PitchResult the engine emits (voiced OR null).
 * The method:
 *   - Returns null immediately for null inputs (D-04 — nulls do NOT pollute
 *     the window).
 *   - On a cold window (no reference yet), pushes the incoming pitch and
 *     returns the result unchanged.
 *   - Otherwise computes the median of the window, tests whether the incoming
 *     pitch is a 2x/0.5x misread of that median via Phase 2's
 *     {@link isOctaveError} (tolerance `tol`), and folds the pitch toward the
 *     median if so (choosing `/2` or `*2` by whichever lands closer).
 *   - Pushes the (possibly folded) pitch into the window — feeding the
 *     corrected value back is what lets the median shift on a real leap.
 *   - Returns the SAME PitchResult reference when unchanged, or a NEW
 *     `{...r, pitch: folded}` when folded (CF-02 — wire format unchanged).
 *
 * Use {@link reset} to clear the window on the release path (mirror
 * RingBuffer.clear / PitchDetectorEngine.reset).
 */
export class OctaveSuppressor {
  /** Recent voiced-frame pitches (medioid source). Bounded to #windowSize. */
  readonly #window: number[] = [];
  readonly #windowSize: number;
  readonly #tol: number;

  constructor(opts: OctaveSuppressorOptions = {}) {
    const ws = opts.windowSize ?? DEFAULT_WINDOW_SIZE;
    if (!Number.isInteger(ws) || ws <= 0) {
      throw new Error(
        `OctaveSuppressor: windowSize must be a positive integer (got ${ws})`,
      );
    }
    this.#windowSize = ws;
    this.#tol = opts.tolerance ?? DEFAULT_TOLERANCE;
  }

  /**
   * Fold an incoming voiced/null frame toward the rolling median reference.
   *
   * @param r the PitchResult from the engine's onResult (voiced), or null when
   *   the 0.9 clarity gate is not met (D-04 — nulls pass through and do NOT
   *   pollute the window).
   * @returns the SAME `r` reference when no fold is applied; a NEW
   *   `{...r, pitch: folded}` when the incoming pitch is a 2x/0.5x misread of
   *   the median (CF-02 — clarity/time preserved); or null when `r` is null.
   */
  process(r: PitchResult | null): PitchResult | null {
    // D-04: nulls pass through AND do not pollute the window. Pushing 0 or NaN
    // here would corrupt the median reference for the next voiced frame.
    if (r === null) return null;

    // Cold start: no reference to fold against — seed the window and return
    // the result unchanged (identity).
    if (this.#window.length === 0) {
      this.#window.push(r.pitch);
      if (this.#window.length > this.#windowSize) this.#window.shift();
      return r;
    }

    const ref = median(this.#window);

    // D-08: REUSE Phase 2's isOctaveError (zero new octave math). When the
    // incoming pitch is NOT a 2x/0.5x misread of the median reference, pass
    // through unchanged.
    let folded = r.pitch;
    if (isOctaveError(r.pitch, ref, this.#tol)) {
      // Choose the closer of /2 or *2 (one of them is the fold target).
      const down = r.pitch / 2;
      const up = r.pitch * 2;
      folded = Math.abs(down - ref) <= Math.abs(up - ref) ? down : up;
    }

    // Feed the RAW incoming pitch (NOT `folded`) into the window. The median
    // is robust to a single 1-in-5 misread outlier (one stray 524 among four
    // 262s does not move the median off 262), so occasional MPM octave errors
    // cannot drift the reference. But on a GENUINE leap (five 524s in a row),
    // the median MUST be able to shift to the new octave — and that only
    // happens if we push the raw value the singer actually produced. Pushing
    // `folded` instead would lock the median at the old octave forever
    // (Pitfall 3 regression — the test "5th frame at 524 returns ~524" gates
    // this).
    this.#window.push(r.pitch);
    if (this.#window.length > this.#windowSize) this.#window.shift();

    // CF-02: return the SAME reference when unchanged so callers can
    // identity-check; return a NEW object only when folded (clarity/time kept).
    return folded === r.pitch ? r : { ...r, pitch: folded };
  }

  /**
   * Reset the suppressor to the cold-start state (empty window). The backing
   * array is REUSED — `length = 0` clears it in place, mirroring
   * RingBuffer.clear / PitchDetectorEngine.reset. Wire this to the release
   * path in Plan 02-02 alongside the engine's reset.
   */
  reset(): void {
    this.#window.length = 0;
  }
}

/**
 * Median of a non-empty numeric array. Returns NaN for empty input
 * (defensive — call sites guard on `#window.length > 0`).
 *
 * Sorts a COPY (the source array's insertion order is preserved so the
 * rolling-window shift logic stays predictable).
 */
function median(xs: number[]): number {
  if (xs.length === 0) return NaN;
  const sorted = xs.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}
