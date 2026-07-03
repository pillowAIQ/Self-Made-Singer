// tests/feedback-color.test.ts — Phase 3 Plan 01 feedback-color pure-fn tests
// (VIS-03 / D-06).
//
// feedback-color.ts maps a cents deviation to one of three D-06-locked hex
// colors (准 ±10 green #22c55e / 偏高 +10~+inf blue #3b82f6 / 偏低 -inf~-10
// orange #f59e0b) and to a Chinese status label. The ±10 boundary is INCLUSIVE
// (green) — D-06 is a locked decision, gated by these exact tests.
//
// Test shape mirrors tests/pitch-utils.test.ts: one describe per fn + one for
// the constants. toBe('#xxxxxx') for exact hex asserts (the values are locked).

import { describe, it, expect } from 'vitest';
import {
  centsToColor,
  centsToLabel,
  COLOR_IN_TUNE,
  COLOR_SHARP,
  COLOR_FLAT,
  COLOR_NEUTRAL,
} from '../src/ui/feedback-color';

describe('centsToColor — D-06 boundary (±10 inclusive -> green)', () => {
  it("centsToColor(0) === '#22c55e' (准 green — center)", () => {
    expect(centsToColor(0)).toBe('#22c55e');
  });

  it("centsToColor(+9) === '#22c55e' (just inside +10 boundary — green)", () => {
    expect(centsToColor(9)).toBe('#22c55e');
  });

  it("centsToColor(-9) === '#22c55e' (just inside -10 boundary — green)", () => {
    expect(centsToColor(-9)).toBe('#22c55e');
  });

  it("centsToColor(+10) === '#22c55e' (boundary INCLUSIVE — green per D-06)", () => {
    expect(centsToColor(10)).toBe('#22c55e');
  });

  it("centsToColor(-10) === '#22c55e' (boundary INCLUSIVE — green)", () => {
    expect(centsToColor(-10)).toBe('#22c55e');
  });

  it("centsToColor(+11) === '#3b82f6' (偏高 blue — just past +10 boundary)", () => {
    expect(centsToColor(11)).toBe('#3b82f6');
  });

  it("centsToColor(-11) === '#f59e0b' (偏低 orange — just past -10 boundary)", () => {
    expect(centsToColor(-11)).toBe('#f59e0b');
  });

  it("centsToColor(+50) === '#3b82f6' (still direction's color at +50)", () => {
    expect(centsToColor(50)).toBe('#3b82f6');
  });

  it("centsToColor(-50) === '#f59e0b' (still direction's color at -50)", () => {
    expect(centsToColor(-50)).toBe('#f59e0b');
  });

  it("centsToColor(+100) === '#3b82f6' (beyond ±50 keeps direction per D-06)", () => {
    expect(centsToColor(100)).toBe('#3b82f6');
  });

  it("centsToColor(-100) === '#f59e0b' (beyond ±50 keeps direction)", () => {
    expect(centsToColor(-100)).toBe('#f59e0b');
  });
});

describe('COLOR_* constants — D-06 color-blind-friendly distinctness', () => {
  it('COLOR_IN_TUNE, COLOR_SHARP, COLOR_FLAT are pairwise distinct', () => {
    expect(new Set([COLOR_IN_TUNE, COLOR_SHARP, COLOR_FLAT]).size).toBe(3);
  });

  it('COLOR_NEUTRAL is a valid 7-char hex string (used by PitchCurve when targetHz is null)', () => {
    expect(typeof COLOR_NEUTRAL).toBe('string');
    expect(COLOR_NEUTRAL).toMatch(/^#[0-9a-fA-F]{6}$/);
  });

  it('COLOR_IN_TUNE / COLOR_SHARP / COLOR_FLAT are valid 7-char hex strings', () => {
    expect(COLOR_IN_TUNE).toMatch(/^#[0-9a-fA-F]{6}$/);
    expect(COLOR_SHARP).toMatch(/^#[0-9a-fA-F]{6}$/);
    expect(COLOR_FLAT).toMatch(/^#[0-9a-fA-F]{6}$/);
  });
});

describe('centsToLabel — Chinese status label (CF-05 / status.ts convention)', () => {
  it("centsToLabel(0) === '准'", () => {
    expect(centsToLabel(0)).toBe('准');
  });

  it("centsToLabel(+30) === '偏高'", () => {
    expect(centsToLabel(30)).toBe('偏高');
  });

  it("centsToLabel(-30) === '偏低'", () => {
    expect(centsToLabel(-30)).toBe('偏低');
  });

  it("centsToLabel(+10) === '准' (boundary inclusive)", () => {
    expect(centsToLabel(10)).toBe('准');
  });

  it("centsToLabel(-10) === '准' (boundary inclusive)", () => {
    expect(centsToLabel(-10)).toBe('准');
  });

  it("centsToLabel(+11) === '偏高'", () => {
    expect(centsToLabel(11)).toBe('偏高');
  });

  it("centsToLabel(-11) === '偏低'", () => {
    expect(centsToLabel(-11)).toBe('偏低');
  });
});
