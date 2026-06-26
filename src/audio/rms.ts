// src/audio/rms.ts
// Pure RMS helpers for the Phase 1 level-meter proof-of-life (D-01).
// These are intentionally dependency-free and trivially unit-testable.
//
// Design note: RMS is computed on the MAIN thread in Phase 1, not inside the
// AudioWorklet. This keeps the worklet trivially simple (copy + postMessage)
// and lets Phase 2 reuse the same raw-frame stream for MPM detection without
// changing the wire format. See RESEARCH §Frame Data Contract.

/**
 * Compute the root-mean-square of a block of mono PCM samples.
 *
 * @param samples mono Float32Array, values nominally in [-1, 1]
 * @returns RMS amplitude in [0, 1] for bounded input; 0 for an empty buffer
 */
export function computeRMS(samples: Float32Array): number {
  const n = samples.length;
  if (n === 0) return 0;

  let sumOfSquares = 0;
  for (let i = 0; i < n; i++) {
    const s = samples[i];
    sumOfSquares += s * s;
  }
  return Math.sqrt(sumOfSquares / n);
}

/**
 * Map an RMS amplitude (linear, nominally 0..~0.3 for speech) to a 0..1 level
 * suitable for driving a DOM level bar's width percentage.
 *
 * Applies a fixed gain of 4 then clamps to [0, 1]. Tunable empirically with a
 * real mic once we have real voices on a real device (plan 02 Task 4).
 *
 * NOTE: callers guarantee rms >= 0 (it is a magnitude). For rms in [0, 0.25]
 * the output equals rms * 4; for rms >= 0.25 the output is clamped to 1.
 */
export function rmsToLevel(rms: number): number {
  return Math.min(1, rms * 4);
}
