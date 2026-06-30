// tests/pitch-engine.test.ts — SC1 / AUDIO-03 behavior tests for PitchDetectorEngine.
//
// Per RESEARCH §"Validation Architecture": Phase 2's detector needs NEITHER
// jsdom NOR OfflineAudioContext — the engine consumes a plain
// Float32Array/FrameMessage directly. This test file therefore uses vitest's
// default environment (matches rms.test.ts) and synthesizes pure sines inline,
// feeding them to the engine in 128-sample FrameMessage chunks the same way the
// rAF tick will in main.ts.
//
// Behaviors asserted (each maps to a Phase 2 success criterion):
//   - AUDIO-03 / SC1: push accumulates 128-sample frames into a 2048 window and
//     fires onResult ONLY when ≥2048 samples are present (D-02).
//   - D-03 / D-04: below the 0.9 clarity threshold the engine fires onResult(null)
//     — it NEVER holds the last voiced value.
//   - CF-03: sampleRate is read from opts (never hardcoded) — proven by a
//     two-rate regression test (44100 vs 48000 on the SAME 261.63 Hz sine).
//   - reset(): clears the buffer; <2048 samples after a reset do not fire.

import { describe, it, expect } from 'vitest';
import { PitchDetectorEngine } from '../src/audio/pitch/pitch-engine';
import type { FrameMessage } from '../src/audio/frame-types';
import type { PitchResult } from '../src/audio/pitch/pitch-engine';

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

describe('PitchDetectorEngine — window accumulation (D-02 / AUDIO-03)', () => {
  it('does NOT fire onResult before 2048 samples are present (15 frames silence)', () => {
    const results: (PitchResult | null)[] = [];
    const engine = new PitchDetectorEngine({
      sampleRate: 44100,
      onResult: (r) => results.push(r),
    });
    // 15 frames * 128 = 1920 samples (< 2048) — buffer not full yet.
    const silence = new Float32Array(128);
    for (let i = 0; i < 15; i++) {
      engine.push(makeFrame(silence, i / 44100, 44100));
    }
    expect(results.length).toBe(0);
  });

  it('fires onResult EXACTLY once on the 16th frame (2048 samples reached)', () => {
    const results: (PitchResult | null)[] = [];
    const engine = new PitchDetectorEngine({
      sampleRate: 44100,
      onResult: (r) => results.push(r),
    });
    const silence = new Float32Array(128);
    for (let i = 0; i < 16; i++) {
      engine.push(makeFrame(silence, i / 44100, 44100));
    }
    expect(results.length).toBe(1);
    // Silence should yield a null result (clarity < 0.9) per D-04.
    expect(results[0]).toBeNull();
  });

  it('fires once per subsequent full window when frames keep arriving', () => {
    const results: (PitchResult | null)[] = [];
    const engine = new PitchDetectorEngine({
      sampleRate: 44100,
      onResult: (r) => results.push(r),
    });
    const silence = new Float32Array(128);
    for (let i = 0; i < 18; i++) {
      engine.push(makeFrame(silence, i / 44100, 44100));
    }
    // 16th frame → 1st fire; 17th → 2nd; 18th → 3rd.
    expect(results.length).toBe(3);
  });
});

describe('PitchDetectorEngine — voiced detection (SC1 / AUDIO-03)', () => {
  it('reports ≈261.63 Hz (C4) within ±2% and clarity ≥0.9 on a pure sine', () => {
    const sr = 44100;
    const signal = makeSine(261.63, sr, 1.5, 0.7);
    const results = detectOffline(signal, sr);
    const voiced = results.filter((r): r is PitchResult => r !== null);
    expect(voiced.length).toBeGreaterThan(0);
    for (const r of voiced) {
      expect(r.clarity).toBeGreaterThanOrEqual(0.9);
      // ±2% of 261.63 Hz.
      expect(r.pitch).toBeGreaterThan(261.63 * 0.98);
      expect(r.pitch).toBeLessThan(261.63 * 1.02);
    }
  });

  it('reports ≈523.25 Hz (C5) within ±2% and clarity ≥0.9 on a pure sine', () => {
    const sr = 44100;
    const signal = makeSine(523.25, sr, 1.5, 0.7);
    const results = detectOffline(signal, sr);
    const voiced = results.filter((r): r is PitchResult => r !== null);
    expect(voiced.length).toBeGreaterThan(0);
    for (const r of voiced) {
      expect(r.clarity).toBeGreaterThanOrEqual(0.9);
      expect(r.pitch).toBeGreaterThan(523.25 * 0.98);
      expect(r.pitch).toBeLessThan(523.25 * 1.02);
    }
  });
});

describe('PitchDetectorEngine — D-04 (emit null below threshold, never hold)', () => {
  it('emits null for EVERY silence window (clarity < 0.9)', () => {
    const sr = 44100;
    const silence = new Float32Array(sr * 1.5); // all zeros
    const results = detectOffline(silence, sr);
    expect(results.length).toBeGreaterThan(0);
    for (const r of results) {
      expect(r).toBeNull();
    }
  });

  it('after a voiced segment, PURE-silence windows emit null (NOT the held previous pitch)', () => {
    // D-04 regression guard: after the engine has been detecting a real pitch,
    // a window that is ENTIRELY silence (not a voiced→silence transition window
    // that still contains residual sine energy) must emit null — NOT the last
    // detected 261.63 Hz. The engine never holds the last voiced value.
    //
    // To reach a pure-silence window we must flush the 2048-sample window with
    // ≥2048 silence samples (16 frames) AFTER the last voiced sample. During the
    // transition (windows still partially populated with voiced samples) MPM
    // correctly reports the residual pitch — that is expected DSP behavior, not
    // a D-04 violation. We therefore feed enough silence to clear the window
    // and assert on the trailing pure-silence results only.
    const sr = 44100;
    const results: (PitchResult | null)[] = [];
    const engine = new PitchDetectorEngine({
      sampleRate: sr,
      onResult: (r) => results.push(r),
    });
    // Voiced: 0.3s of C4 sine (>> windowSize so several voiced windows fire).
    const voiced = makeSine(261.63, sr, 0.3, 0.7);
    for (let i = 0; i + 128 <= voiced.length; i += 128) {
      engine.push(makeFrame(voiced.subarray(i, i + 128), i / sr, sr));
    }
    const voicedCount = results.filter((r) => r !== null).length;
    expect(voicedCount).toBeGreaterThan(0);
    const resultCountAfterVoiced = results.length;

    // Now feed silence. Use enough to fully flush the window multiple times
    // (2048 samples = 16 frames; feed ~0.2s = ~87 frames → ~5 pure-silence
    // windows AFTER the transition windows drain).
    const silence = new Float32Array(sr * 0.2);
    const offset = voiced.length;
    for (let i = 0; i + 128 <= silence.length; i += 128) {
      engine.push(makeFrame(silence.subarray(i, i + 128), (offset + i) / sr, sr));
    }
    const postVoicedResults = results.slice(resultCountAfterVoiced);
    expect(postVoicedResults.length).toBeGreaterThan(0);

    // Skip the transition windows (those still contain voiced samples and
    // correctly report the residual pitch). A pure-silence window is reached
    // after 2048/128 = 16 frames of silence. Each frame fires one onResult, so
    // skip the first 16 post-voiced results and assert the rest are null.
    const TRANSITION_FRAMES = 2048 / 128; // 16
    const pureSilenceResults = postVoicedResults.slice(TRANSITION_FRAMES);
    expect(pureSilenceResults.length).toBeGreaterThan(0);
    for (const r of pureSilenceResults) {
      expect(r).toBeNull();
    }
  });
});

describe('PitchDetectorEngine — reset()', () => {
  it('clears the buffer: after reset, <2048 samples do NOT fire onResult', () => {
    const results: (PitchResult | null)[] = [];
    const engine = new PitchDetectorEngine({
      sampleRate: 44100,
      onResult: (r) => results.push(r),
    });
    const silence = new Float32Array(128);
    // Fill the buffer once (16 frames = 2048 samples) → 1 fire.
    for (let i = 0; i < 16; i++) {
      engine.push(makeFrame(silence, i / 44100, 44100));
    }
    expect(results.length).toBe(1);

    engine.reset();

    // 15 frames after reset → 0 fires (buffer cleared; need a full 2048 again).
    for (let i = 0; i < 15; i++) {
      engine.push(makeFrame(silence, i / 44100, 44100));
    }
    expect(results.length).toBe(1); // unchanged
  });

  it('refires only after a full 2048 re-accumulate post-reset', () => {
    const results: (PitchResult | null)[] = [];
    const engine = new PitchDetectorEngine({
      sampleRate: 44100,
      onResult: (r) => results.push(r),
    });
    const silence = new Float32Array(128);
    for (let i = 0; i < 16; i++) {
      engine.push(makeFrame(silence, i / 44100, 44100));
    }
    engine.reset();
    // Need exactly 16 more frames to refill to 2048.
    for (let i = 0; i < 15; i++) {
      engine.push(makeFrame(silence, i / 44100, 44100));
    }
    expect(results.length).toBe(1); // still only the pre-reset fire
    engine.push(makeFrame(silence, 15 / 44100, 44100));
    expect(results.length).toBe(2); // 16th post-reset frame → 2nd fire
  });
});

describe('PitchDetectorEngine — CF-03 (sampleRate from opts, never hardcoded)', () => {
  it('two engines (44100 vs 48000) on rate-matched 261.63 Hz sines BOTH report ≈261.63', () => {
    // CF-03 regression: a hardcoded 44100 would make the 48000 engine report
    // ~239 Hz (~1.5 semitones flat). Both must report ≈261.63 within ±2%.
    const sr1 = 44100;
    const sr2 = 48000;
    const signal1 = makeSine(261.63, sr1, 1.5, 0.7);
    const signal2 = makeSine(261.63, sr2, 1.5, 0.7);

    const r1 = detectOffline(signal1, sr1);
    const r2 = detectOffline(signal2, sr2);

    const voiced1 = r1.filter((r): r is PitchResult => r !== null);
    const voiced2 = r2.filter((r): r is PitchResult => r !== null);
    expect(voiced1.length).toBeGreaterThan(0);
    expect(voiced2.length).toBeGreaterThan(0);

    for (const r of voiced1) {
      expect(r.pitch).toBeGreaterThan(261.63 * 0.98);
      expect(r.pitch).toBeLessThan(261.63 * 1.02);
    }
    for (const r of voiced2) {
      expect(r.pitch).toBeGreaterThan(261.63 * 0.98);
      expect(r.pitch).toBeLessThan(261.63 * 1.02);
    }
  });
});
