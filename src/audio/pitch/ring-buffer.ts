// src/audio/pitch/ring-buffer.ts
// Fixed-capacity Float32 ring buffer for the Phase 2 MPM pitch detector.
// Backs the 2048-sample analysis window the detector feeds to pitchy.
//
// This module is intentionally dependency-free and unit-testable. It owns only
// a fixed backing Float32Array plus a modular write index + filled count — no
// audio API, no npm deps, no relative imports.
//
// Design note (RESEARCH §"Don't Hand-Roll", ring-buffer row): a naive
// `Array.shift()` to slide the window is O(n) PER append and would burn the
// rAF hot path. This implementation appends in O(1) by writing at a modular
// write index and wrapping around — the OLDEST samples are overwritten in
// place, never shifted.
//
// Design note (RESEARCH §Pitfall 2): `pitchy.PitchDetector.findPitch` THROWS
// if the input Float32Array is not exactly `bufferSize` samples long. The
// constructor therefore REQUIRES `windowSize % 128 === 0` (2048/128 = 16
// frames, the AudioWorklet quantum) and `snapshotInto` only ever writes a
// full `windowSize`-length window — making the length-throw impossible by
// construction and covered by a test.

/**
 * Fixed-capacity Float32 ring buffer.
 *
 * Holds the most recent `windowSize` samples appended via {@link append}.
 * Once full, subsequent appends overwrite the oldest samples in O(1) (modular
 * write index, no per-append allocation or shift).
 *
 * Construct with a multiple of 128 (the AudioWorklet render quantum): the
 * Phase 2 engine uses 2048 (16 quanta). Other sizes throw to surface mis-use
 * at construction time rather than as a runtime `findPitch` length-throw
 * (RESEARCH §Pitfall 2).
 */
export class RingBuffer {
  /** The fixed window size this buffer was constructed with. */
  readonly windowSize: number;
  /** Backing store. Reused across clears — never reallocated. */
  readonly #buf: Float32Array;
  /** Modular write index: where the NEXT append writes its first sample. */
  #write = 0;
  /** Number of valid samples currently held (clamped to windowSize). */
  #filled = 0;

  /**
   * @param windowSize the fixed window capacity. MUST be a positive multiple
   *   of 128 (the AudioWorklet render quantum) — throws otherwise.
   */
  constructor(windowSize: number) {
    if (!Number.isInteger(windowSize) || windowSize <= 0 || windowSize % 128 !== 0) {
      throw new Error(
        `RingBuffer: windowSize must be a positive multiple of 128 (got ${windowSize})`,
      );
    }
    this.windowSize = windowSize;
    this.#buf = new Float32Array(windowSize);
  }

  /**
   * Append `samples` to the buffer in O(1). Writes at the modular write index
   * and wraps around if the block crosses the buffer boundary (two `set`
   * calls). The oldest previously-appended samples are overwritten once the
   * buffer is full.
   *
   * @param samples a contiguous block of PCM samples (typically a 128-sample
   *   AudioWorklet quantum). Empty input is a no-op (no throw) — matches the
   *   rms.ts `if (n === 0) return 0` precedent.
   */
  append(samples: Float32Array): void {
    const n = samples.length;
    if (n === 0) return; // rms.ts precedent: empty input is a no-op.

    const w = this.windowSize;
    const buf = this.#buf;

    if (this.#write + n <= w) {
      // Common case: the block fits without wrapping.
      buf.set(samples, this.#write);
    } else {
      // Wrap: split into [write..w) and [0..remainder).
      const head = w - this.#write;
      buf.set(samples.subarray(0, head), this.#write);
      buf.set(samples.subarray(head, n), 0);
    }

    this.#write = (this.#write + n) % w;
    this.#filled = Math.min(w, this.#filled + n);
  }

  /**
   * @returns true once at least `windowSize` samples have been appended since
   *   construction or the last {@link clear}.
   */
  isFull(): boolean {
    return this.#filled >= this.windowSize;
  }

  /**
   * @returns the number of valid samples currently held, in [0, windowSize].
   */
  length(): number {
    return this.#filled;
  }

  /**
   * Copy the live `windowSize`-sample window into `target` in READ order
   * (oldest-first, i.e. chronological). Used to hand pitchy exactly
   * `windowSize` samples so `findPitch` cannot throw on input length
   * (RESEARCH §Pitfall 2).
   *
   * The read starts at the sample that was written longest ago. Because
   * {@link append} advances `#write` to point just past the most-recently
   * written block, once the buffer is full the oldest sample lives exactly at
   * index `#write` (the wrap point), and the read wraps around to produce a
   * contiguous chronological view.
   *
   * @param target must be at least `windowSize` long; only the first
   *   `windowSize` cells are written.
   * @returns true if a full snapshot was written; false if the buffer is not
   *   yet full (no-op — target is left untouched). The engine always checks
   *   {@link isFull} first; this return is belt-and-suspenders.
   */
  snapshotInto(target: Float32Array): boolean {
    if (!this.isFull()) return false;

    const w = this.windowSize;
    const buf = this.#buf;
    // After a full fill, #write points at the oldest sample (the next cell to
    // be overwritten). Read windowSize samples starting there, wrapping.
    const start = this.#write;
    if (start === 0) {
      // No wrap needed: live window is [0, w) in natural order.
      target.set(buf.subarray(0, w), 0);
    } else {
      const head = w - start;
      target.set(buf.subarray(start, w), 0);
      target.set(buf.subarray(0, start), head);
    }
    return true;
  }

  /**
   * Reset the buffer to empty. The backing Float32Array is REUSED (not
   * reallocated) — wired to the releaseMic lifecycle in Plan 02 so a stopped
   * mic frees its analysis state without churning the heap.
   *
   * @returns void; {@link length} is 0 and {@link isFull} is false afterward.
   */
  clear(): void {
    this.#write = 0;
    this.#filled = 0;
  }
}
