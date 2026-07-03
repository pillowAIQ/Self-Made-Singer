// src/audio/pitch/pitch-result-buffer.ts
//
// Phase 3 Plan 01 — Fixed-capacity ring buffer of recent PitchResult | null
// tuples for the visualizer (VIS-01 / D-03 / D-04).
//
// Holds the most recent `windowSeconds`-worth of PitchResults emitted by the
// Phase 2 engine (post-octave-suppression — Plan 02-02 wires the suppressor
// BEFORE this buffer's append, per Pitfall 8). Plan 02-02's PitchCurve reads a
// snapshot once per rAF tick via snapshotInto(out, nowTime) — zero allocations
// on the hot path (the caller supplies the `out` array).
//
// Design honored (see 03-CONTEXT.md / 03-RESEARCH.md):
//   - D-03 (windowSeconds=10): the visualizer shows the most-recent 10 seconds
//     of pitch. Entries older than windowSeconds are dropped AT READ TIME
//     (snapshotInto), NOT at append — append is O(1).
//   - D-04 (断线留空): nulls are FIRST-CLASS gap markers. They are RETAINED in
//     the snapshot unconditionally (a null has no .time to evict by) so the
//     curve can render visible gaps where the user stopped singing. They must
//     NEVER be coalesced or skipped.
//   - RESEARCH §Pattern 2 + Pitfall 7: the buffer is fixed-capacity
//     (cap=512 — ~22s headroom at ~23 Hz emit). The write index wraps forever;
//     `#filled` is clamped to `#cap`. The buffer CANNOT grow unbounded.
//
// Privacy (T-01-08 / T-02-05 / T-03-01): the buffer logs NOTHING. It stores
// derived Hz/clarity/time scalars (or null), NEVER raw audio samples. Privacy
// posture inherited from Phase 1/2.
//
// Structural shape mirrors src/audio/pitch/ring-buffer.ts EXACTLY: TC99 `#`
// private fields, modular write index, snapshotInto(out, ...), clear().
// Differences: backing array is (PitchResult | null)[] (not Float32Array);
// capacity 512 (not a 128-multiple); snapshotInto evicts by time, not by
// write-pointer wrap.

import type { PitchResult } from './pitch-engine';

/** Default visualization window: the most recent 10 seconds (D-03). */
const DEFAULT_WINDOW_SECONDS = 10;

/** Default capacity: 512 entries ≈ 22 s headroom at ~23 Hz emit (RESEARCH §Pattern 2). */
const DEFAULT_CAPACITY = 512;

/**
 * Fixed-capacity ring buffer of recent PitchResult | null tuples.
 *
 * Construct with {@link windowSeconds} (the visualization window) and
 * {@link cap} (the maximum entries held). Both have Phase-3-blessed defaults
 * (D-03 / RESEARCH §Pattern 2). Call {@link append} per engine onResult
 * callback (voiced OR null — nulls are first-class gap markers per D-04).
 * Call {@link snapshotInto} once per rAF tick to read the most-recent window
 * into a caller-supplied array (zero allocation). Call {@link clear} on the
 * release path.
 */
export class PitchResultBuffer {
  readonly #windowSeconds: number;
  readonly #cap: number;
  /** Backing store. Reused across clears — never reallocated. */
  readonly #buf: (PitchResult | null)[];
  /** Modular write index: where the NEXT append writes. */
  #write = 0;
  /** Number of valid entries currently held (clamped to #cap). */
  #filled = 0;

  /**
   * @param windowSeconds visualization window in seconds (default 10 — D-03).
   *   Must be > 0 — throws otherwise.
   * @param cap maximum entries held (default 512 — RESEARCH §Pattern 2).
   *   Must be ≥ 1 — throws otherwise.
   */
  constructor(windowSeconds: number = DEFAULT_WINDOW_SECONDS, cap: number = DEFAULT_CAPACITY) {
    if (!(windowSeconds > 0)) {
      throw new Error(
        `PitchResultBuffer: windowSeconds must be > 0 (got ${windowSeconds})`,
      );
    }
    if (!Number.isInteger(cap) || cap < 1) {
      throw new Error(
        `PitchResultBuffer: cap must be an integer >= 1 (got ${cap})`,
      );
    }
    this.#windowSeconds = windowSeconds;
    this.#cap = cap;
    this.#buf = new Array(cap).fill(null);
  }

  /**
   * Append one entry (voiced PitchResult OR null gap marker) in O(1).
   *
   * Writes at the modular write index and wraps around. The OLDEST entry is
   * overwritten in place once the buffer is full (RESEARCH §Pattern 2 —
   * Pitfall 7 mitigation: the buffer never grows unbounded).
   *
   * @param r the voiced PitchResult, or null to mark a gap (D-04 — nulls are
   *   retained as first-class gap markers in the snapshot).
   */
  append(r: PitchResult | null): void {
    this.#buf[this.#write] = r;
    this.#write = (this.#write + 1) % this.#cap;
    this.#filled = Math.min(this.#cap, this.#filled + 1);
  }

  /**
   * Write the most recent `windowSeconds`-worth of entries (chronological
   * order, oldest -> newest) into `out`, return the count written.
   *
   * Reads from the oldest live cell `(this.#write - this.#filled + this.#cap)
   * % this.#cap` and iterates `min(this.#filled, out.length)` cells. For each:
   *   - null entries are KEPT unconditionally (D-04 — gap markers have no
   *     .time to evict by; they stay within the window regardless of nowTime).
   *   - voiced entries whose age `nowTime - entry.time` has REACHED
   *     `windowSeconds` are SKIPPED (D-03 time-based eviction — at the boundary
   *     the entry is considered older-than-window; e.g. windowSeconds=10,
   *     entry.time=0, nowTime=10 → age 10 >= 10 → evicted).
   *   - everything else is written to `out[n++]`.
   *
   * Zero-alloc contract: writes into the caller's `out`, never allocates. If
   * `out.length < liveCount`, only `out.length` entries are written (the MOST
   * RECENT ones — read order is preserved; no throw, no allocation).
   *
   * @param out caller-supplied scratch array. Only indices [0, n) are written.
   * @param nowTime current audio-context time in seconds (the rAF tick's
   *   performance.now-relative or ctx.currentTime — Plan 02-02 picks one).
   * @returns the number of entries written to `out`.
   */
  snapshotInto(out: (PitchResult | null)[], nowTime: number): number {
    const cap = this.#cap;
    const buf = this.#buf;
    const windowSeconds = this.#windowSeconds;

    // If the caller's out array is smaller than what we hold, we still walk
    // the live window oldest->newest but cap the write count at out.length.
    // To keep the MOST RECENT entries when truncating, we walk the live window
    // and write only the last out.length entries that survive eviction.
    // Simplest correct approach: count survivors first by walking the window,
    // then write the trailing out.length of them.
    const liveCount = this.#filled;
    if (liveCount === 0) return 0;

    const start = (this.#write - liveCount + cap) % cap;

    // First pass: collect surviving indices (oldest -> newest).
    // We avoid an intermediate array by doing two passes over the live window:
    //   pass 1 — count survivors; pass 2 — write the trailing out.length.
    let survivorCount = 0;
    for (let i = 0; i < liveCount; i++) {
      const idx = (start + i) % cap;
      const entry = buf[idx];
      if (entry === null) {
        survivorCount++;
      } else if (nowTime - entry.time < windowSeconds) {
        survivorCount++;
      } // else evicted (age >= windowSeconds — at or beyond the window boundary)
    }

    const writeCount = Math.min(survivorCount, out.length);
    if (writeCount === 0) return 0;

    // We want the MOST RECENT `writeCount` survivors. Walk the live window
    // oldest->newest, track how many survivors we've seen, and start writing
    // once we've passed (survivorCount - writeCount) survivors.
    const skipCount = survivorCount - writeCount;
    let seenSurvivors = 0;
    let n = 0;
    for (let i = 0; i < liveCount; i++) {
      const idx = (start + i) % cap;
      const entry = buf[idx];
      let isSurvivor: boolean;
      if (entry === null) {
        isSurvivor = true;
      } else {
        isSurvivor = nowTime - entry.time < windowSeconds;
      }
      if (!isSurvivor) continue;
      if (seenSurvivors < skipCount) {
        seenSurvivors++;
        continue;
      }
      out[n++] = entry;
      if (n === writeCount) break;
    }
    return n;
  }

  /**
   * Reset the buffer to empty. The backing array is REUSED (cells set back to
   * null) — wired to the releaseMic lifecycle in Plan 02-02 so a stopped mic
   * frees its visualization state without churning the heap.
   */
  clear(): void {
    this.#buf.fill(null);
    this.#write = 0;
    this.#filled = 0;
  }
}
