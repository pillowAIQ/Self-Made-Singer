// src/audio/pitch/pitch-engine.ts
//
// Phase 2 stateful push/emit MPM pitch detector — the heart of the app.
// Consumes Phase 1's 128-sample FrameMessage stream (the frameQueue drained by
// the rAF tick in main.ts), accumulates it into a 2048-sample analysis window,
// runs pitchy's McLeod Pitch Method (MPM) detector on each full window, applies
// the 0.9 clarity gate, and emits a PitchResult (Hz, clarity, time) per window.
//
// Design decisions honored (see 02-CONTEXT.md / 02-RESEARCH.md):
//   - D-01: main-thread this phase. Phase 3 migrates the push/accumulate/detect
//     logic into an AudioWorkletProcessor; D-02's push/emit shape mirrors the
//     future worklet postMessage so the consumer side is unchanged.
//   - D-02: push→onResult stateful model. The caller calls push(frame) per
//     drained frame; the engine fires onResult only when a full window is ready.
//   - D-03: clarity gate fixed at 0.9 (DEFAULT_CLARITY_THRESHOLD). Configurable
//     via PitchDetectorEngineOptions.clarityThreshold for calibration spikes.
//   - D-04: emit null below the gate — the engine NEVER holds the last voiced
//     value. A silence window after a voiced window must produce null, not the
//     previous Hz. This is the D-04 regression guard tested in pitch-engine.test.
//   - D-08: window default 2048 (DEFAULT_WINDOW_SIZE = 16 AudioWorklet quanta).
//     Configurable via PitchDetectorEngineOptions.windowSize.
//   - CF-03: sampleRate is REQUIRED (not optional) and read from opts ONCE at
//     construction. NEVER hardcode 44100 — the engine threads opts.sampleRate
//     into every findPitch call. A hardcoded rate would cause ~8% pitch errors
//     (44100 vs 48000), tested by the CF-03 two-rate regression.
//
// Privacy (T-01-08 / T-02-05): Do NOT log raw audio samples — only derived
// (Hz, clarity) values and timing deltas. The onResult callback receives only
// {pitch, clarity, time} — derived scalars, NEVER the 2048-sample window or
// frame.samples. This is the release.ts/audio-pipeline.ts privacy rule.
//
// Structural guarantee for Pitfall 2 (T-02-04): pitchy's findPitch THROWS if
// the input Float32Array length !== inputLength. The RingBuffer (Plan 01)
// enforces windowSize % 128 === 0 AND snapshotInto writes exactly windowSize
// samples — so findPitch cannot throw on input length. No try/catch is needed
// around findPitch; the guarantee is by construction.

import { PitchDetector } from 'pitchy';
import type { FrameMessage } from '../frame-types';
import { RingBuffer } from './ring-buffer';

/** Default analysis window size: 2048 samples = 16 AudioWorklet quanta (D-08). */
const DEFAULT_WINDOW_SIZE = 2048;

/** Default clarity gate: 0.9 (D-03 — MPM clarity above this is a voiced frame). */
const DEFAULT_CLARITY_THRESHOLD = 0.9;

/**
 * One pitch detection result. Emitted by the engine per full 2048-sample
 * window when the MPM clarity is ≥ the configured threshold; `null` is emitted
 * in place of this object when clarity is below the threshold (D-04).
 */
export interface PitchResult {
  /** Detected fundamental frequency in Hz (MPM f0 estimate). */
  pitch: number;
  /** MPM clarity ∈ [0,1]. Higher = more periodic / more confident. */
  clarity: number;
  /** AudioWorkletGlobalScope.currentTime of the triggering FrameMessage. */
  time: number;
}

/**
 * Construction options for {@link PitchDetectorEngine}.
 *
 * `sampleRate` is REQUIRED (CF-03 — never hardcode; source it from
 * `handle.sampleRate` in main.ts). `windowSize` and `clarityThreshold` have
 * Phase-2-blessed defaults (D-08 / D-03) and exist for calibration spikes.
 */
export interface PitchDetectorEngineOptions {
  /**
   * The AudioContext sample rate. Threaded into every findPitch call.
   * NEVER hardcode 44100 — read from the Phase 1 handle.sampleRate (CF-03).
   */
  sampleRate: number;
  /**
   * Analysis window size in samples. Default 2048 (D-08). MUST be a positive
   * multiple of 128 (the AudioWorklet render quantum) — RingBuffer enforces this.
   */
  windowSize?: number;
  /**
   * MPM clarity gate. A window with clarity ≥ threshold emits a PitchResult;
   * below it emits null (D-03/D-04). Default 0.9.
   */
  clarityThreshold?: number;
  /**
   * Per-window callback. Fires EXACTLY once per full window (after ≥ windowSize
   * samples have accumulated). Receives the PitchResult on voiced windows, null
   * on below-threshold windows. Registered once at construction (D-02).
   */
  onResult: (r: PitchResult | null) => void;
}

/**
 * Stateful MPM pitch detector — the Phase 2 heart of the app.
 *
 * Lifecycle:
 *   - Construct once per capture session with the AudioContext sampleRate and
 *     an onResult callback (main.ts constructs it after pipeline.start()).
 *   - Call push(frame) for every 128-sample FrameMessage drained from the rAF
 *     tick. The engine accumulates samples into a fixed RingBuffer; when the
 *     buffer holds a full window, it runs MPM and fires onResult.
 *   - Call reset() on every release path (Stop click, tab-hide, pagehide,
 *     beforeunload) so a stale 2048 window never bleeds into the next capture.
 *
 * The push/emit shape mirrors the future AudioWorklet postMessage (D-02): Phase
 * 3 moves the push/accumulate/detect logic into the worklet processor and swaps
 * "call push()" for "listen to port message" with no consumer-logic change.
 */
export class PitchDetectorEngine {
  /** pitchy MPM detector — reused across every findPitch call (zero alloc). */
  readonly #detector: PitchDetector<Float32Array>;
  /** Fixed-capacity ring buffer backing the analysis window (Plan 01). */
  readonly #buffer: RingBuffer;
  /** Pre-allocated snapshot target — findPitch reads this; never reallocated. */
  readonly #window: Float32Array;
  /** Clarity gate (D-03). A window at/above this emits a PitchResult. */
  readonly #threshold: number;
  /** AudioContext sampleRate — threaded into every findPitch (CF-03). */
  readonly #sampleRate: number;
  /** Per-window callback (D-02). Fires once per full window. */
  readonly #onResult: (r: PitchResult | null) => void;

  constructor(opts: PitchDetectorEngineOptions) {
    const windowSize = opts.windowSize ?? DEFAULT_WINDOW_SIZE; // D-08
    this.#detector = PitchDetector.forFloat32Array(windowSize);
    this.#buffer = new RingBuffer(windowSize);
    this.#window = new Float32Array(windowSize); // pre-allocated snapshot target
    this.#threshold = opts.clarityThreshold ?? DEFAULT_CLARITY_THRESHOLD; // D-03
    this.#sampleRate = opts.sampleRate; // CF-03 — sampleRate from opts, never a hardcoded constant
    this.#onResult = opts.onResult;
  }

  /**
   * Accumulate one 128-sample FrameMessage into the analysis window. Fires
   * {@link PitchDetectorEngineOptions.onResult} ONCE when the buffer reaches a
   * full window (≥ windowSize samples). Below the clarity threshold, fires
   * `null` (D-04 — never holds the last voiced value).
   *
   * @param frame a 128-sample FrameMessage drained from the rAF tick (the same
   *   frame computeRMS sees — RESEARCH Pattern 2, same tick, same frame).
   */
  push(frame: FrameMessage): void {
    this.#buffer.append(frame.samples);
    if (!this.#buffer.isFull()) return; // only fire when ≥ windowSize present (D-02)

    // Zero-alloc copy into the pre-allocated Float32Array. Pitfall 2 prevented
    // structurally: RingBuffer.snapshotInto writes exactly windowSize samples.
    this.#buffer.snapshotInto(this.#window);

    // The pitchy MPM call. Input length === inputLength by construction (above).
    const [pitch, clarity] = this.#detector.findPitch(this.#window, this.#sampleRate);

    // D-03 gate + D-04 emit null below — NEVER hold the last voiced value.
    this.#onResult(clarity >= this.#threshold ? { pitch, clarity, time: frame.time } : null);
  }

  /**
   * Reset the analysis state — clears the ring buffer so a stale 2048 window
   * cannot bleed into the next capture (T-02-07 / RESEARCH §Runtime State
   * Inventory). The detector + window Float32Array are REUSED (not nulled).
   *
   * Wired into EVERY release path in main.ts (Stop click, visibilitychange hide,
   * pagehide, beforeunload) via releaseMicKeepCaptureFlag.
   */
  reset(): void {
    this.#buffer.clear();
  }
}
