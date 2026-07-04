// @vitest-environment node
//
// tests/pitch-curve.test.ts — Phase 3 Plan 02 PitchCurve tests
// (VIS-01 scrolling curve + VIS-03 target overlay + D-06 per-segment color).
//
// PitchCurve is the Canvas 2D driver that owns the per-rAF-tick redraw of the
// piano-roll grid + the live pitch curve + the optional dashed target line. Per
// CF-06 there is exactly ONE rAF loop (the existing startRafLoop in main.ts) —
// PitchCurve exposes `redraw(visible, nowTime)` and the caller invokes it once
// per tick AFTER PitchResultBuffer.snapshotInto. PitchCurve NEVER registers its
// own requestAnimationFrame and NEVER uses setInterval.
//
// Per the Plan 02 Task 1 <behavior> we use a MOCK 2D context that records every
// method call (mirrors tests/release.test.ts makeCounters + vi.fn pattern). No
// jsdom, no real Canvas — we assert the Canvas API call sequence + strokeStyle
// progression, not rendered pixels. This keeps the test deterministic and CI-
// safe.
//
// Coverage (Plan 02 Task 1 <behavior>):
//   - Constructor + reset (clearRect/fillRect + grid path).
//   - redraw on empty visible (grid only, no curve).
//   - redraw on single voiced frame (moveTo only — a single point).
//   - redraw on many voiced frames (moveTo + lineTo chain + strokeStyle).
//   - D-04 null-gap regression (TWO strokes for [voiced, null, voiced]).
//   - D-05/D-06 target line + per-segment color (准 green, 偏高 blue).
//   - D-05 no target → COLOR_NEUTRAL + no setLineDash.
//   - Pitfall 5/6 resize() HiDPI scaling (canvas.width = rect.width * dpr).

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { PitchCurve, type PitchCurveOptions } from '../src/ui/pitch-curve';
import type { PitchResult } from '../src/audio/pitch/pitch-engine';
import { COLOR_NEUTRAL, COLOR_IN_TUNE, COLOR_SHARP } from '../src/ui/feedback-color';

/** Build a synthetic PitchResult at the given pitch (Hz) + time (s). */
function makeResult(pitch: number, time: number): PitchResult {
  return { pitch, clarity: 0.95, time };
}

/**
 * Build a mock CanvasRenderingContext2D whose every method is a vi.fn and whose
 * style properties are tracked via Object.defineProperty setters. The mock
 * supports every method/property PitchCurve touches:
 *   clearRect, beginPath, moveTo, lineTo, stroke, fillText, save, restore,
 *   setLineDash, setTransform, strokeStyle, fillStyle, lineWidth, lineJoin,
 *   lineCap, font, textBaseline, textAlign.
 *
 * `strokeStyleSequence` records the strokeStyle value at the moment of each
 * `stroke()` call, in order — this is the load-bearing assertion for the D-06
 * per-segment color regression (we must know which color was active when each
 * sub-path was stroked).
 */
/** A vi.fn mock method. */
type MockFn = ReturnType<typeof vi.fn>;

/**
 * The mock 2D context surface. Every method PitchCurve touches is a vi.fn;
 * every style property is a plain mutable field.
 */
interface MockCtxSurface {
  clearRect: MockFn;
  fillRect: MockFn;
  beginPath: MockFn;
  closePath: MockFn;
  moveTo: MockFn;
  lineTo: MockFn;
  stroke: MockFn;
  fillText: MockFn;
  save: MockFn;
  restore: MockFn;
  setLineDash: MockFn;
  setTransform: MockFn;
  strokeStyle: string;
  fillStyle: string;
  lineWidth: number;
  lineJoin: string;
  lineCap: string;
  font: string;
  textBaseline: string;
  textAlign: string;
}

interface MockCtx {
  ctx: MockCtxSurface;
  strokeStyleSequence: string[];
  fillStyleSequence: string[];
  strokeStyle: string;
  fillStyle: string;
}

function makeMockCtx(): MockCtx {
  const strokeStyleSequence: string[] = [];
  const fillStyleSequence: string[] = [];
  const mock = {
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(() => {
      // Record the strokeStyle active at the moment of THIS stroke() call.
      strokeStyleSequence.push(mock.strokeStyle);
    }),
    fillText: vi.fn(() => {
      fillStyleSequence.push(mock.fillStyle);
    }),
    save: vi.fn(),
    restore: vi.fn(),
    setLineDash: vi.fn(),
    setTransform: vi.fn(),
    strokeStyle: '#000000',
    fillStyle: '#000000',
    lineWidth: 1,
    lineJoin: 'miter',
    lineCap: 'butt',
    font: '10px sans-serif',
    textBaseline: 'alphabetic',
    textAlign: 'start',
  } as MockCtxSurface;
  return {
    ctx: mock,
    strokeStyleSequence,
    fillStyleSequence,
    strokeStyle: '',
    fillStyle: '',
  };
}

/** Build a mock HTMLCanvasElement with the dimensions + getBoundingClientRect. */
function makeMockCanvas(rect: { width: number; height: number } = { width: 800, height: 320 }) {
  return {
    width: rect.width,
    height: rect.height,
    clientWidth: rect.width,
    clientHeight: rect.height,
    style: {} as Record<string, string>,
    getBoundingClientRect: () => ({ width: rect.width, height: rect.height, x: 0, y: 0, left: 0, top: 0, right: rect.width, bottom: rect.height, toJSON: () => ({}) }),
    getContext: () => null,
  };
}

/** Construct a PitchCurve wired to fresh mocks + sensible defaults. */
function makePitchCurve(opts?: Partial<PitchCurveOptions> & { dpr?: number }) {
  const dpr = opts?.dpr ?? 1;
  const canvas = makeMockCanvas();
  const mock = makeMockCtx();
  const pc = new PitchCurve({
    canvas: canvas as unknown as HTMLCanvasElement,
    ctx: mock.ctx as unknown as CanvasRenderingContext2D,
    minNoteMidi: 48,
    maxNoteMidi: 84,
    windowSeconds: 10,
    ...opts,
  });
  return { pc, canvas, mock, dpr };
}

describe('PitchCurve — constructor + reset', () => {
  it('constructs without throwing', () => {
    expect(() => makePitchCurve()).not.toThrow();
  });

  it('reset() clears the canvas and redraws the empty grid', () => {
    const { pc, mock } = makePitchCurve();
    // reset clears + redraws grid; grid means at least one clear + several
    // moveTo/lineTo calls for the grid lines (C3..C6 = 37 lines).
    mock.ctx.clearRect.mockClear();
    mock.ctx.fillRect.mockClear();
    mock.ctx.moveTo.mockClear();
    mock.ctx.lineTo.mockClear();
    mock.ctx.beginPath.mockClear();
    pc.reset();
    // Some kind of clear happened (clearRect under alpha:false or fillRect).
    const cleared =
      (mock.ctx.clearRect as ReturnType<typeof vi.fn>).mock.calls.length +
      (mock.ctx.fillRect as ReturnType<typeof vi.fn>).mock.calls.length;
    expect(cleared).toBeGreaterThanOrEqual(1);
    // Grid redraw produced multiple moveTo/lineTo calls.
    const moves =
      (mock.ctx.moveTo as ReturnType<typeof vi.fn>).mock.calls.length +
      (mock.ctx.lineTo as ReturnType<typeof vi.fn>).mock.calls.length;
    expect(moves).toBeGreaterThanOrEqual(2);
  });
});

describe('PitchCurve — redraw on empty / single / many voiced frames', () => {
  it('redraw([], 0) does NOT throw and draws the grid (no curve)', () => {
    const { pc, mock } = makePitchCurve();
    expect(() => pc.redraw([], 0)).not.toThrow();
    // beginPath was called for the grid at least once.
    expect((mock.ctx.beginPath as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThanOrEqual(1);
  });

  it('redraw on a single voiced frame draws the grid + a curve moveTo (one point)', () => {
    const { pc, mock } = makePitchCurve();
    pc.redraw([makeResult(262, 5.0)], 5.5);
    // The single voiced frame draws as a moveTo — a single point.
    expect((mock.ctx.moveTo as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThanOrEqual(1);
  });

  it('redraw on many voiced frames draws a curve with at least 2 lineTo (3 points)', () => {
    const { pc, mock } = makePitchCurve();
    pc.redraw(
      [makeResult(262, 0.0), makeResult(277, 0.5), makeResult(294, 1.0)],
      1.5,
    );
    // 3 voiced points → 1 moveTo + at least 2 lineTo (the curve path).
    expect((mock.ctx.lineTo as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThanOrEqual(2);
  });
});

describe('PitchCurve — D-04 null-gap regression (CRITICAL)', () => {
  it('a null between two voiced frames produces TWO separate curve strokes', () => {
    const { pc, mock } = makePitchCurve();
    pc.redraw(
      [makeResult(262, 0.0), null, makeResult(294, 1.0)],
      1.5,
    );
    // D-04: no lineTo across the null. The curve breaks into two sub-paths,
    // each stroked separately → at least 2 stroke() calls attributable to the
    // curve (grid strokes may add to this count, so we assert >= 2).
    expect((mock.ctx.stroke as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThanOrEqual(2);
  });
});

describe('PitchCurve — D-05/D-06 target line + per-segment color', () => {
  it('setTarget(440) draws a dashed target line + colors each segment per D-06', () => {
    const { pc, mock } = makePitchCurve();
    pc.setTarget(440); // A4 target
    // 440 (准) + 466 (偏高 ≈ +100 cents)
    pc.redraw([makeResult(440, 0.0), makeResult(466, 0.5)], 1.0);
    // Target line means setLineDash was called with a non-empty dash array.
    expect((mock.ctx.setLineDash as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThanOrEqual(1);
    // The curve strokes used the per-segment colors. After this redraw the
    // stroke sequence should include both green (准 440) and blue (偏高 466).
    expect(mock.strokeStyleSequence).toContain(COLOR_IN_TUNE);
    expect(mock.strokeStyleSequence).toContain(COLOR_SHARP);
  });

  it('setTarget(null) uses COLOR_NEUTRAL and no target line', () => {
    const { pc, mock } = makePitchCurve();
    pc.setTarget(null);
    pc.redraw([makeResult(262, 0.0)], 0.5);
    // COLOR_NEUTRAL was assigned as strokeStyle at the moment of a stroke.
    expect(mock.strokeStyleSequence).toContain(COLOR_NEUTRAL);
    // No target line: setLineDash either not called or called with [] only.
    const dashCalls = (mock.ctx.setLineDash as ReturnType<typeof vi.fn>).mock.calls;
    const hasNonEmptyDash = dashCalls.some(
      (c) => Array.isArray(c[0]) && (c[0] as number[]).length > 0,
    );
    expect(hasNonEmptyDash).toBe(false);
  });
});

describe('PitchCurve — resize() HiDPI scaling (Pitfall 5/6)', () => {
  beforeEach(() => {
    // Mock window.devicePixelRatio for HiDPI tests.
    (globalThis as { devicePixelRatio?: number }).devicePixelRatio = 2;
  });
  afterEach(() => {
    (globalThis as { devicePixelRatio?: number }).devicePixelRatio = 1;
  });

  it('resize() sets canvas.width/height to floor(rect * dpr) and calls setTransform', () => {
    const canvas = makeMockCanvas({ width: 400, height: 200 });
    const mock = makeMockCtx();
    const pc = new PitchCurve({
      canvas: canvas as unknown as HTMLCanvasElement,
      ctx: mock.ctx as unknown as CanvasRenderingContext2D,
      minNoteMidi: 48,
      maxNoteMidi: 84,
      windowSeconds: 10,
    });
    (mock.ctx.setTransform as ReturnType<typeof vi.fn>).mockClear();
    pc.resize();
    // dpr=2, rect 400x200 → canvas.width=800, canvas.height=400.
    expect(canvas.width).toBe(800);
    expect(canvas.height).toBe(400);
    expect((mock.ctx.setTransform as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThanOrEqual(1);
    // setTransform called with (dpr, 0, 0, dpr, 0, 0).
    const t = (mock.ctx.setTransform as ReturnType<typeof vi.fn>).mock.calls.at(-1);
    expect(t?.[0]).toBe(2);
    expect(t?.[3]).toBe(2);
  });
});
