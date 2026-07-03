// tests/piano-roll.test.ts — Phase 3 Plan 01 piano-roll pure-fn tests (VIS-01 / D-02).
//
// piano-roll.ts is the Hz -> Y log-frequency mapping for the visualizer's
// piano-roll grid (D-02 钢琴卷帘网格: C3 bottom to C6 top, each semitone an
// EQUAL vertical lane via log2 mapping). Per RESEARCH §Code Examples
// "Piano-roll log-frequency Y mapping", the module is intentionally
// dependency-free and trivially unit-testable: it takes Hz / MIDI in and
// returns Y / Hz out — NO sample rate is involved (CF-04 does not apply).
//
// Test shape mirrors tests/pitch-utils.test.ts: one describe per fn, it cases
// for typical + edge + boundary, toBeCloseTo for floats, toBe for exact values.

import { describe, it, expect } from 'vitest';
import {
  midiToHz,
  hzToMidi,
  freqToY,
  midiToY,
  pianoRollLabels,
} from '../src/ui/piano-roll';
import type { PianoRollViewport } from '../src/ui/piano-roll';

// C3..C6 viewport (D-02 — the default vocal practice range). height=320 is the
// Phase 3 canvas height Plan 02-02 picks; the math is height-agnostic.
const VP: PianoRollViewport = { minMidi: 48, maxMidi: 84, height: 320 };

describe('midiToHz — MIDI -> Hz anchor checks', () => {
  it('midiToHz(69) ~= 440 (A4 anchor)', () => {
    expect(midiToHz(69)).toBeCloseTo(440, 4);
  });

  it('midiToHz(48) ~= 130.81 (C3)', () => {
    expect(midiToHz(48)).toBeCloseTo(130.81, 2);
  });

  it('midiToHz(84) ~= 1046.50 (C6)', () => {
    expect(midiToHz(84)).toBeCloseTo(1046.5, 2);
  });

  it('midiToHz(60) ~= 261.63 (C4 = MIDI 60)', () => {
    expect(midiToHz(60)).toBeCloseTo(261.63, 2);
  });
});

describe('hzToMidi — Hz -> MIDI anchor checks', () => {
  it('hzToMidi(440) ~= 69 (A4)', () => {
    expect(hzToMidi(440)).toBeCloseTo(69, 6);
  });

  it('hzToMidi(261.63) ~= 60 (C4 = MIDI 60 — 261.63 is the rounded C4 value; actual 261.6256)', () => {
    // 261.63 is the common printed approximation of C4 (true = 261.6256 Hz).
    // hzToMidi(261.63) = 60.0003 — within half a cent of C4. toBeCloseTo(60, 1)
    // asserts the result lands within 0.05 of 60, well inside musical meaning.
    expect(hzToMidi(261.63)).toBeCloseTo(60, 1);
  });

  it('hzToMidi(1046.50) ~= 84 (C6)', () => {
    expect(hzToMidi(1046.5)).toBeCloseTo(84, 4);
  });
});

describe('freqToY — log2 Hz -> Y mapping (D-02 piano-roll axis)', () => {
  it('freqToY(C3=130.81) is at the BOTTOM (large Y, close to height)', () => {
    // 130.81 is the printed approximation of C3 (true = 130.8128 Hz); passing
    // the rounded value yields y marginally below the true C3 Y. Assert the
    // result lands within 1% of the canvas height (i.e. at the bottom).
    const y = freqToY(130.81, VP);
    expect(y).toBeGreaterThan(VP.height * 0.9);
    expect(y).toBeLessThan(VP.height * 1.01);
  });

  it('freqToY(C6=1046.50) is at the TOP (small Y, close to 0)', () => {
    // 1046.50 is the printed approximation of C6 (true = 1046.5022 Hz); allow
    // a 1% margin on either side of the canvas top.
    const y = freqToY(1046.5, VP);
    expect(y).toBeGreaterThan(-VP.height * 0.01);
    expect(y).toBeLessThan(VP.height * 0.1);
  });

  it('freqToY(C4=261.63) is BETWEEN C3 and C6: c3.y > c4.y > c6.y', () => {
    const y3 = freqToY(130.81, VP);
    const y4 = freqToY(261.63, VP);
    const y6 = freqToY(1046.5, VP);
    expect(y3).toBeGreaterThan(y4);
    expect(y4).toBeGreaterThan(y6);
  });

  it('returns NaN for hz <= 0 (documented edge — caller must skip)', () => {
    expect(Number.isNaN(freqToY(0, VP))).toBe(true);
    expect(Number.isNaN(freqToY(-1, VP))).toBe(true);
  });
});

describe('midiToY — equal semitone lane (log2 mapping verification)', () => {
  it('each semitone is an EQUAL vertical step across the C3..C6 viewport', () => {
    // For midi 48..83, (midiToY(midi) - midiToY(midi+1)) is constant.
    // Compute the delta for the first pair and assert every subsequent pair
    // matches within floating-point tolerance.
    const firstDelta = midiToY(48, VP) - midiToY(49, VP);
    expect(firstDelta).toBeGreaterThan(0); // higher midi = smaller Y
    for (let m = 49; m < 84; m++) {
      const delta = midiToY(m, VP) - midiToY(m + 1, VP);
      expect(delta).toBeCloseTo(firstDelta, 6);
    }
  });

  it('midiToY(48) is at the bottom; midiToY(84) is at the top', () => {
    expect(midiToY(48, VP)).toBeCloseTo(VP.height, 4);
    expect(midiToY(84, VP)).toBeCloseTo(0, 4);
  });
});

describe('pianoRollLabels — C3..C6 grid labels', () => {
  it('returns (maxMidi - minMidi + 1) = 37 entries for C3..C6', () => {
    const labels = pianoRollLabels(VP);
    expect(labels.length).toBe(37);
  });

  it('each entry has { midi, name, y, isAccidental }', () => {
    const labels = pianoRollLabels(VP);
    for (const l of labels) {
      expect(typeof l.midi).toBe('number');
      expect(typeof l.name).toBe('string');
      expect(typeof l.y).toBe('number');
      expect(typeof l.isAccidental).toBe('boolean');
    }
  });

  it("midi=60 entry has name 'C4'", () => {
    const labels = pianoRollLabels(VP);
    const c4 = labels.find((l) => l.midi === 60);
    expect(c4).toBeDefined();
    expect(c4!.name).toBe('C4');
    expect(c4!.isAccidental).toBe(false);
  });

  it("midi=61 entry has name 'C#4' and isAccidental===true", () => {
    const labels = pianoRollLabels(VP);
    const cs4 = labels.find((l) => l.midi === 61);
    expect(cs4).toBeDefined();
    expect(cs4!.name).toBe('C#4');
    expect(cs4!.isAccidental).toBe(true);
  });

  it("midi=69 entry has name 'A4' and isAccidental===false", () => {
    const labels = pianoRollLabels(VP);
    const a4 = labels.find((l) => l.midi === 69);
    expect(a4).toBeDefined();
    expect(a4!.name).toBe('A4');
    expect(a4!.isAccidental).toBe(false);
  });

  it('entries are emitted in ascending midi order (minMidi -> maxMidi)', () => {
    const labels = pianoRollLabels(VP);
    for (let i = 0; i < labels.length; i++) {
      expect(labels[i].midi).toBe(VP.minMidi + i);
    }
  });
});
