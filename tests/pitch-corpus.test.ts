// tests/pitch-corpus.test.ts — SC2 + SC3 offline validation corpus for the
// Phase 2 PitchDetectorEngine.
//
// Closes SC2 (octave-error rate ceiling on a synthesized pure-tone + sweep
// corpus) and SC3 (10s steady tone: no sustained dropouts and no >±50-cent
// jumps — satisfied by the 0.9 clarity gate ALONE, no DSP post-processing per D-07).
//
// Per RESEARCH §"SC2 — Octave-Error Metric & Ceiling" + §"SC3" + D-05 (synth
// corpus is the CI-runnable SC2 gate). Per D-07 SC3 is satisfied by the clarity
// gate ALONE — octave-jump SUPPRESSION on real harmonic-rich voice is deferred
// to Phase 3 VIS-04 (the detector emits raw MPM output this phase).
//
// NO OfflineAudioContext, NO microphone — pure offline synthesis through the
// engine (RESEARCH §"Validation Architecture"). The engine consumes a plain
// Float32Array/FrameMessage directly.
//
// -----------------------------------------------------------------------------
// CEILINGS ARE INITIAL ENGINEERING ESTIMATES (RESEARCH A3, flagged ASSUMED).
// Synth pure-tone targets: <5% octave-error, ≥95% within ±50 cents. Sweep:
// <10% octave-error (looser — sweeps are harder). SC3: <5% null fraction.
// Re-tune after D-05/D-06 real-voice calibration; do NOT weaken the detector
// to pass — these are engineering estimates, not physical constants. If a
// ceiling fails on a CORRECT detector, relax the named constant here and
// document the empirical number + the reason in the commit message + SUMMARY.
// -----------------------------------------------------------------------------

import { describe, it, expect } from 'vitest';
import { PitchDetectorEngine } from '../src/audio/pitch/pitch-engine';
import type { PitchResult } from '../src/audio/pitch/pitch-engine';
import { isOctaveError, centsOffNearest, centsOffTarget } from '../src/audio/pitch/pitch-utils';
import type { FrameMessage } from '../src/audio/frame-types';

// --- INITIAL ceilings (RESEARCH A3, ASSUMED) — re-tune after D-05/D-06 -------

/** SC2 steady-tone octave-error rate ceiling (5%). ASSUMED — engineering target. */
const OCTAVE_ERROR_RATE_CEILING = 0.05;
/** SC2 steady-tone floor: ≥95% of voiced frames within ±50 cents of truth. */
const WITHIN_50_CENTS_FLOOR = 0.95;
/** SC2 sweep octave-error ceiling (10% — looser than steady; sweeps are harder). */
const SWEEP_OCTAVE_ERROR_CEILING = 0.10;
/** SC3 steady-tone: fraction of null results must be below this (5%). */
const STEADY_NULL_FRACTION_CEILING = 0.05;

// --- Inline helpers (Phase 1 precedent: NO shared tests/helpers.ts) ----------

/**
 * Synthesize `durationSec` of a pure sine at `freq` Hz, amplitude `amp`
 * (RESEARCH §Code Examples — `x[i] = amp * sin(2π·f·i/sr)`).
 */
function makeSine(
  freq: number,
  sampleRate: number,
  durationSec: number,
  amp = 0.7,
): Float32Array {
  const n = Math.floor(durationSec * sampleRate);
  const out = new Float32Array(n);
  const twoPiFOverSr = (2 * Math.PI * freq) / sampleRate;
  for (let i = 0; i < n; i++) {
    out[i] = amp * Math.sin(twoPiFOverSr * i);
  }
  return out;
}

/**
 * Synthesize a LINEAR chirp from `fStart` to `fEnd` over `durationSec`
 * (RESEARCH §Validation sample corpus "Sweep" row). Uses phase-accumulation
 * (not instantaneous freq in the sin arg) to avoid clicks at the band edges.
 * Instantaneous frequency at sample i is `fStart + (fEnd-fStart)*(i/n)`.
 */
function makeSweep(
  fStart: number,
  fEnd: number,
  sampleRate: number,
  durationSec: number,
  amp = 0.7,
): Float32Array {
  const n = Math.floor(durationSec * sampleRate);
  const out = new Float32Array(n);
  const twoPiOverSr = (2 * Math.PI) / sampleRate;
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const fI = fStart + (fEnd - fStart) * (i / n);
    phase += twoPiOverSr * fI;
    out[i] = amp * Math.sin(phase);
  }
  return out;
}

/** Build a FrameMessage wrapping a subarray of samples (the worklet shape). */
function makeFrame(
  samples: Float32Array,
  time: number,
  sampleRate: number,
): FrameMessage {
  return { type: 'frame', samples, time, sampleRate };
}

/**
 * Push `signal` in 128-sample chunks through a FRESH engine (the engine is the
 * stateful accumulator; each corpus run wants its own) and collect every
 * onResult emission into the returned array. `time` is i/sampleRate (matching
 * the worklet's currentTime stamping). Mirrors RESEARCH Code Examples line 429.
 */
function detectOffline(
  signal: Float32Array,
  sampleRate: number,
): (PitchResult | null)[] {
  const out: (PitchResult | null)[] = [];
  const engine = new PitchDetectorEngine({
    sampleRate,
    onResult: (r) => out.push(r),
  });
  for (let i = 0; i + 128 <= signal.length; i += 128) {
    const samples = signal.subarray(i, i + 128);
    const frame = makeFrame(samples, i / sampleRate, sampleRate);
    engine.push(frame);
  }
  return out;
}

// === SC2: octave-error rate on the pure-tone corpus (the gate) ===============

describe('SC2 — octave-error rate on synthesized pure-tone corpus', () => {
  // The four RESEARCH-blessed steady tones spanning bass floor → soprano ceiling.
  const cases = [
    { freq: 80, label: 'Bass floor (E2)' },
    { freq: 261.63, label: 'C4 (middle)' },
    { freq: 523.25, label: 'C5' },
    { freq: 1046.5, label: 'C6 (soprano ceiling)' },
  ] as const;

  describe.each(cases)('$label — $freq Hz pure sine', ({ freq }) => {
    const sr = 44100;

    it('octave-error rate < 5% on voiced frames', () => {
      const signal = makeSine(freq, sr, 1.5, 0.7);
      const results = detectOffline(signal, sr);
      const voiced = results.filter((r): r is PitchResult => r !== null);
      expect(voiced.length).toBeGreaterThan(0);

      const octaveErrors = voiced.filter((r) => isOctaveError(r.pitch, freq)).length;
      const rate = octaveErrors / voiced.length;
      // Diagnostic: log so a ceiling re-tune has the empirical number.
      if (rate >= OCTAVE_ERROR_RATE_CEILING) {
        // eslint-disable-next-line no-console
        console.log(
          `[SC2] freq=${freq}Hz octave-error rate=${(rate * 100).toFixed(2)}%` +
            ` (${octaveErrors}/${voiced.length} voiced frames) — ceiling=${OCTAVE_ERROR_RATE_CEILING * 100}%`,
        );
      }
      expect(rate).toBeLessThan(OCTAVE_ERROR_RATE_CEILING);
    });

    it('≥95% of voiced frames within ±50 cents of truth', () => {
      const signal = makeSine(freq, sr, 1.5, 0.7);
      const results = detectOffline(signal, sr);
      const voiced = results.filter((r): r is PitchResult => r !== null);
      expect(voiced.length).toBeGreaterThan(0);

      const truthCents = centsOffNearest(freq);
      const within = voiced.filter(
        (r) => Math.abs(centsOffNearest(r.pitch) - truthCents) <= 50,
      ).length;
      const fraction = within / voiced.length;
      expect(fraction).toBeGreaterThanOrEqual(WITHIN_50_CENTS_FLOOR);
    });
  });

  it('silence: every result is null (clarity gate emits NO ghost pitches)', () => {
    const sr = 44100;
    const silence = new Float32Array(sr * 1.5); // all zeros
    const results = detectOffline(silence, sr);
    expect(results.length).toBeGreaterThan(0);
    for (const r of results) {
      expect(r).toBeNull();
    }
  });
});

// === SC2: sweep continuity (80 → 1100 Hz linear chirp) ======================

describe('SC2 — sweep continuity (80 → 1100 Hz linear chirp)', () => {
  it('octave-error rate over voiced frames < 10% (looser than steady tones)', () => {
    const sr = 44100;
    const signal = makeSweep(80, 1100, sr, 5, 0.7);
    const results = detectOffline(signal, sr);
    const voiced = results.filter((r): r is PitchResult => r !== null);
    expect(voiced.length).toBeGreaterThan(0);

    // For a sweep the instantaneous ground truth at sample i (the START of the
    // 2048-window that produced this result) is approximated linearly. We use
    // the result.time to reconstruct the instantaneous freq at window start.
    // A few frames at the band edges may legitimately disagree; the 10% ceiling
    // absorbs that. isOctaveError flags only 2x/0.5x misreads (the dominant
    // MPM failure mode) — gross edge errors are not counted as octave errors.
    let octaveErrors = 0;
    for (const r of voiced) {
      // Reconstruct instantaneous truth at this window's time.
      const frac = Math.min(1, Math.max(0, r.time / 5));
      const truthAtT = 80 + (1100 - 80) * frac;
      if (isOctaveError(r.pitch, truthAtT)) octaveErrors++;
    }
    const rate = octaveErrors / voiced.length;
    if (rate >= SWEEP_OCTAVE_ERROR_CEILING) {
      // eslint-disable-next-line no-console
      console.log(
        `[SC2-sweep] octave-error rate=${(rate * 100).toFixed(2)}%` +
          ` (${octaveErrors}/${voiced.length} voiced frames) — ceiling=${SWEEP_OCTAVE_ERROR_CEILING * 100}%`,
      );
    }
    expect(rate).toBeLessThan(SWEEP_OCTAVE_ERROR_CEILING);
  });

  it('no sustained dropout gap > ~200ms of consecutive nulls in the voiced region', () => {
    // ~200ms at 44100 = ~8820 samples; each window advances 128 samples, so
    // ~69 consecutive null results ≈ a ~200ms dropout. The sweep is voiced
    // throughout (no silence gaps); the clarity gate should keep it emitting.
    const sr = 44100;
    const signal = makeSweep(80, 1100, sr, 5, 0.7);
    const results = detectOffline(signal, sr);

    // Find the first and last voiced index to bound the voiced region.
    let firstVoiced = -1;
    let lastVoiced = -1;
    for (let i = 0; i < results.length; i++) {
      if (results[i] !== null) {
        if (firstVoiced === -1) firstVoiced = i;
        lastVoiced = i;
      }
    }
    expect(firstVoiced).toBeGreaterThanOrEqual(0);
    expect(lastVoiced).toBeGreaterThan(firstVoiced);

    // Max run of consecutive nulls strictly inside [firstVoiced, lastVoiced].
    let maxNullRun = 0;
    let cur = 0;
    for (let i = firstVoiced; i <= lastVoiced; i++) {
      if (results[i] === null) {
        cur++;
        if (cur > maxNullRun) maxNullRun = cur;
      } else {
        cur = 0;
      }
    }
    // ~200ms / (128 samples per window) ≈ 69 windows. Allow some headroom.
    const MAX_NULL_RUN = Math.floor((0.2 * sr) / 128);
    expect(maxNullRun).toBeLessThanOrEqual(MAX_NULL_RUN);
  });
});

// === SC3: 10s steady 261 Hz sine — clarity gate ALONE (no DSP post-filter) ===

describe('SC3 — 10s steady 261 Hz sine (clarity gate alone, no DSP post-filter)', () => {
  it('fraction of null results < 5% (no sustained dropouts)', () => {
    const sr = 44100;
    const signal = makeSine(261, sr, 10, 0.7);
    const results = detectOffline(signal, sr);
    const voiced = results.filter((r): r is PitchResult => r !== null);
    const nullFraction = (results.length - voiced.length) / results.length;
    if (nullFraction >= STEADY_NULL_FRACTION_CEILING) {
      // eslint-disable-next-line no-console
      console.log(
        `[SC3] nullFraction=${(nullFraction * 100).toFixed(2)}%` +
          ` (${results.length - voiced.length}/${results.length}) — ceiling=${STEADY_NULL_FRACTION_CEILING * 100}%`,
      );
    }
    expect(nullFraction).toBeLessThan(STEADY_NULL_FRACTION_CEILING);
  });

  it('no voiced frame deviates > ±50 cents from 261 Hz (no large jumps)', () => {
    const sr = 44100;
    const signal = makeSine(261, sr, 10, 0.7);
    const results = detectOffline(signal, sr);
    const voiced = results.filter((r): r is PitchResult => r !== null);
    expect(voiced.length).toBeGreaterThan(0);
    // Every voiced frame must be within ±50 cents of 261 Hz.
    for (const r of voiced) {
      expect(Math.abs(centsOffTarget(r.pitch, 261))).toBeLessThanOrEqual(50);
    }
  });
});
