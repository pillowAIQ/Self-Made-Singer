// src/ui/pitch-curve.ts — Phase 3 Plan 02 Canvas 2D pitch-curve driver
// (VIS-01 scrolling curve + VIS-03 target overlay + D-06 per-segment color).
//
// Per CF-06 the redraw is driven ONLY from the existing startRafLoop tick in
// main.ts — PitchCurve NEVER registers its own requestAnimationFrame and NEVER
// uses a fixed-interval timer. The caller invokes `redraw(visible, nowTime)`
// ONCE per tick AFTER PitchResultBuffer.snapshotInto, on the SAME rAF tick
// that drains the audio frame queue (RESEARCH §Pitfall 1 / T-03-06 guard).
//
// Per CLAUDE.md "What NOT to Use": the streaming curve is rendered with Canvas
// 2D. No declarative vector markup, no third-party chart libs, no GPU-accelerated
// 3D surface — the forbidden-tech axis is enforced by the absence of those
// imports here.
//
// Design honored (see 03-CONTEXT.md / 03-RESEARCH.md):
//   - D-01 (right→left scroll): new data enters from the RIGHT (x ≈ w) and
//     flows left over time. The X mapping is `((r.time - t0) / windowSeconds) *
//     w` where `t0 = nowTime - windowSeconds`, so the newest entry lands near
//     the right edge and ages leftward.
//   - D-02 (piano-roll grid C3..C6): each semitone is an EQUAL vertical lane
//     via the Plan 01 log2 freqToY mapping. Naturals render with a faint line,
//     accidentals fainter still (visual hierarchy).
//   - D-03 (windowSeconds=10): only entries whose age `nowTime - r.time` is
//     < windowSeconds are drawn (the buffer already evicts older entries).
//   - D-04 (null breaks the curve): a null entry in `visible` CLOSES the
//     current sub-path (stroke + beginPath) and the next voiced entry starts a
//     fresh sub-path with a moveTo — NO lineTo is drawn across the gap. The
//     user SEES the silence as a broken line.
//   - D-05 (target line only when reference playing): when setTarget(hz) has a
//     non-null target, a dashed horizontal line is drawn at the target's Y. When
//     setTarget(null), NO target line is drawn (RESEARCH Anti-Pattern guard).
//   - D-06 (per-segment color via centsToColor): each voiced sub-path is
//     stroked with `centsToColor(centsOffTarget(pitch, targetHz))` when a
//     target is set (准 green / 偏高 blue / 偏低 orange), or COLOR_NEUTRAL when
//     no target is set.
//
// Privacy (T-01-08 / T-02-05 / T-03-01): PitchCurve logs NOTHING. It operates
// only on derived Hz scalars and the Canvas API — NEVER on raw audio samples.
//
// Structural shape mirrors src/ui/level-bar.ts: TC99 `#` private fields, the
// writer method (`redraw`) is driven from the rAF tick, `reset()` restores the
// idle appearance. The HiDPI resize mirrors MDN's canonical pattern.

import { freqToY, pianoRollLabels, type PianoRollViewport } from './piano-roll';
import { centsToColor, COLOR_NEUTRAL } from './feedback-color';
import { centsOffTarget } from '../audio/pitch/pitch-utils';
import type { PitchResult } from '../audio/pitch/pitch-engine';

/** Grid + target line color: faint white (reads on the dark canvas background). */
const GRID_NATURAL_COLOR = 'rgba(255, 255, 255, 0.18)';
/** Accidentals render fainter than naturals (D-02 Claude's Discretion hierarchy). */
const GRID_ACCIDENTAL_COLOR = 'rgba(255, 255, 255, 0.08)';
/** The dashed target line color (D-05 — semitransparent white). */
const TARGET_LINE_COLOR = 'rgba(255, 255, 255, 0.7)';
/** The dash pattern for the D-05 target line (6px dash, 4px gap). */
const TARGET_LINE_DASH: ReadonlyArray<number> = [6, 4];
/** The canvas background fill (alpha:false optimization — opaque dark slate). */
const BG_FILL = '#0f172a';

/**
 * Construction options for {@link PitchCurve}.
 *
 * The caller (main.ts startCapture) supplies BOTH the canvas element AND its 2D
 * context — this makes PitchCurve unit-testable with a mock ctx that records
 * method calls (no real browser needed). main.ts reads the 2D context via
 * `canvas.getContext('2d', { alpha: false })` BEFORE constructing PitchCurve.
 */
export interface PitchCurveOptions {
  /** The Canvas element. PitchCurve reads clientWidth/clientHeight + style. */
  canvas: HTMLCanvasElement;
  /** The 2D context. Passed in (not read inside PitchCurve) for testability. */
  ctx: CanvasRenderingContext2D;
  /** Lowest MIDI note visible (default C3 = 48 — D-02). */
  minNoteMidi: number;
  /** Highest MIDI note visible (default C6 = 84 — D-02). */
  maxNoteMidi: number;
  /** Visualization window in seconds (default 10 — D-03). */
  windowSeconds: number;
}

/**
 * Canvas 2D scrolling pitch-curve driver (VIS-01 / VIS-03).
 *
 * Lifecycle (mirror LevelBar):
 *   - Construct once per capture session (main.ts startCapture) AFTER the
 *     pipeline handle is available.
 *   - Call {@link resize} once at construction (HiDPI setup) and again on
 *     window resize (if/when a resize listener is added in a later plan).
 *   - Call {@link setTarget} when the reference tone's onTargetChange callback
 *     fires (D-05 — the reference frequency IS the target line).
 *   - Call {@link redraw} ONCE per rAF tick with the buffer's recent snapshot
 *     and the current audio-context time. This is the ONLY writer method.
 *   - Call {@link reset} on every release path (Stop click, tab-hide, pagehide,
 *     beforeunload) BEFORE `state = createIdleState()` (T-02-07 — see main.ts).
 */
export class PitchCurve {
  readonly #canvas: HTMLCanvasElement;
  readonly #ctx: CanvasRenderingContext2D;
  readonly #minNoteMidi: number;
  readonly #maxNoteMidi: number;
  readonly #windowSeconds: number;
  /** Current target frequency in Hz, or null when no reference is active (D-05). */
  #targetHz: number | null = null;

  constructor(opts: PitchCurveOptions) {
    this.#canvas = opts.canvas;
    this.#ctx = opts.ctx;
    this.#minNoteMidi = opts.minNoteMidi;
    this.#maxNoteMidi = opts.maxNoteMidi;
    this.#windowSeconds = opts.windowSeconds;
    // HiDPI setup on construction — the canvas element already has its layout
    // size by the time startCapture runs (the user clicked 开始, the layout is
    // settled). Subsequent window resizes are out of scope for v1.
    this.resize();
  }

  /**
   * HiDPI scaling: set the canvas backing-store size to `rect * dpr` and apply
   * a `setTransform(dpr, 0, 0, dpr, 0, 0)` so all subsequent drawing uses CSS
   * pixels (MDN canonical pattern, RESEARCH §Pattern 1 + Pitfall 5/6).
   *
   * Safe to call multiple times — the canvas state is fully replaced each call.
   */
  resize(): void {
    const dpr = (globalThis as { devicePixelRatio?: number }).devicePixelRatio ?? 1;
    const rect = this.#canvas.getBoundingClientRect();
    // Guard against a zero-size rect (layout not yet settled) — keep the
    // existing backing-store size in that case so we never write 0x0.
    const cssW = rect.width > 0 ? rect.width : this.#canvas.clientWidth;
    const cssH = rect.height > 0 ? rect.height : this.#canvas.clientHeight;
    this.#canvas.width = Math.floor(cssW * dpr);
    this.#canvas.height = Math.floor(cssH * dpr);
    this.#canvas.style.width = `${cssW}px`;
    this.#canvas.style.height = `${cssH}px`;
    this.#ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /**
   * Set the target frequency for the D-05 target line + D-06 per-segment color.
   *
   * Driven by ReferenceToneControl's onTargetChange callback: a non-null `hz`
   * enables the dashed target line + per-segment accuracy coloring; `null`
   * disables both (COLOR_NEUTRAL curve, no target line).
   */
  setTarget(hz: number | null): void {
    this.#targetHz = hz;
  }

  /**
   * Redraw the canvas. Called ONCE per rAF tick AFTER
   * PitchResultBuffer.snapshotInto — CF-06 (single rAF loop, no second rAF,
   * no fixed-interval timer).
   *
   * @param visible chronological (oldest→newest) snapshot from the buffer. Null
   *   entries are first-class gap markers (D-04) — the curve breaks at each.
   * @param nowTime current audio-context time in seconds (handle.ctx.currentTime).
   */
  redraw(visible: ReadonlyArray<PitchResult | null>, nowTime: number): void {
    const w = this.#canvas.clientWidth;
    const h = this.#canvas.clientHeight;
    // alpha:false optimization: instead of clearRect (which would leave the
    // canvas transparent and show whatever's behind it), fill with the opaque
    // dark slate background each tick. This both clears the previous frame AND
    // paints the canvas background in one call.
    const prevFill = this.#ctx.fillStyle;
    this.#ctx.fillStyle = BG_FILL;
    this.#ctx.fillRect(0, 0, w, h);
    this.#ctx.fillStyle = prevFill;

    this.#drawPianoRollGrid(w, h);
    this.#drawTargetLine(w, h);
    this.#drawPitchCurve(visible, nowTime, w, h);
  }

  /**
   * Reset to the idle appearance: clear the target + repaint the empty grid.
   *
   * Called on every release path BEFORE `state = createIdleState()` (T-02-07).
   * Note: ReferenceToneControl.reset() publishes onTargetChange(null) which
   * routes back into setTarget(null) via the callback — so by the time
   * PitchCurve.reset runs, #targetHz is already null in the normal release
   * flow. We null it explicitly here as a belt-and-suspenders guard.
   */
  reset(): void {
    this.#targetHz = null;
    this.redraw([], 0);
  }

  // ---- Private drawing helpers ------------------------------------------

  /**
   * D-02 piano-roll grid. Draws one horizontal line per semitone in
   * [minNoteMidi, maxNoteMidi] using the Plan 01 log2 freqToY mapping. Naturals
   * get GRID_NATURAL_COLOR; accidentals get the fainter GRID_ACCIDENTAL_COLOR.
   * Natural-note labels (C4, D4, ...) are filled at the left edge.
   *
   * Pitfall 5: each line's Y is `Math.floor(l.y) + 0.5` so the 1px stroke is
   * aligned to the pixel grid (crisp, not blurred).
   */
  #drawPianoRollGrid(w: number, h: number): void {
    const vp: PianoRollViewport = {
      minMidi: this.#minNoteMidi,
      maxMidi: this.#maxNoteMidi,
      height: h,
    };
    const labels = pianoRollLabels(vp);
    this.#ctx.lineWidth = 1;
    this.#ctx.textBaseline = 'middle';
    this.#ctx.textAlign = 'left';
    this.#ctx.font = '10px system-ui, sans-serif';

    // Two passes: naturals first (faint), then accidentals (fainter). Batching
    // by stroke style avoids alternating beginPath/stroke per line.
    for (const pass of [false, true]) {
      // pass=false → naturals (isAccidental===false); pass=true → accidentals.
      this.#ctx.strokeStyle = pass ? GRID_ACCIDENTAL_COLOR : GRID_NATURAL_COLOR;
      this.#ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
      this.#ctx.beginPath();
      for (const l of labels) {
        if (l.isAccidental !== pass) continue;
        const y = Math.floor(l.y) + 0.5; // Pitfall 5 — crisp 1px line.
        this.#ctx.moveTo(0, y);
        this.#ctx.lineTo(w, y);
      }
      this.#ctx.stroke();
      // Labels: naturals only (accidentals would clutter the left edge).
      if (!pass) {
        for (const l of labels) {
          if (l.isAccidental) continue;
          const y = Math.floor(l.y) + 0.5;
          this.#ctx.fillText(l.name, 2, y);
        }
      }
    }
  }

  /**
   * D-05 target line. If #targetHz is null, draws NOTHING (no target line
   * without a reference — RESEARCH Anti-Pattern). Otherwise draws a dashed
   * horizontal line at the target frequency's Y position.
   */
  #drawTargetLine(w: number, h: number): void {
    if (this.#targetHz === null) return;
    const vp: PianoRollViewport = {
      minMidi: this.#minNoteMidi,
      maxMidi: this.#maxNoteMidi,
      height: h,
    };
    const y = Math.floor(freqToY(this.#targetHz, vp)) + 0.5;
    this.#ctx.save();
    this.#ctx.setLineDash([...TARGET_LINE_DASH]);
    this.#ctx.strokeStyle = TARGET_LINE_COLOR;
    this.#ctx.lineWidth = 1.5;
    this.#ctx.beginPath();
    this.#ctx.moveTo(0, y);
    this.#ctx.lineTo(w, y);
    this.#ctx.stroke();
    this.#ctx.restore();
    // Reset dash to empty so the curve path is solid (not dashed).
    this.#ctx.setLineDash([]);
  }

  /**
   * D-01/D-04/D-06 live pitch curve.
   *
   * Iterates `visible` oldest→newest. For each voiced entry: computes its X
   * (right→left scroll — newest at x≈w) and Y (log-frequency). For each null:
   * closes the current sub-path (stroke + beginPath) so the next voiced entry
   * starts a fresh sub-path — D-04 (the curve BREAKS at gaps, never interpolates
   * across them).
   *
   * Per-segment color (D-06): each voiced sub-path is stroked with
   * `centsToColor(centsOffTarget(pitch, targetHz))` when a target is set, or
   * COLOR_NEUTRAL otherwise. The strokeStyle is set BEFORE the moveTo that
   * opens each sub-path, so the color is correct when stroke() fires.
   */
  #drawPitchCurve(
    visible: ReadonlyArray<PitchResult | null>,
    nowTime: number,
    w: number,
    h: number,
  ): void {
    if (visible.length === 0) return;
    const vp: PianoRollViewport = {
      minMidi: this.#minNoteMidi,
      maxMidi: this.#maxNoteMidi,
      height: h,
    };
    const t0 = nowTime - this.#windowSeconds;
    const hasTarget = this.#targetHz !== null;
    const targetHz = this.#targetHz;

    this.#ctx.lineWidth = 2;
    this.#ctx.lineJoin = 'round';
    this.#ctx.lineCap = 'round';
    this.#ctx.setLineDash([]); // solid curve (target line dashed in its own pass)

    let pathOpen = false;
    /** Color of the currently-open sub-path. Tracked so a color transition
     * closes the current sub-path and opens a fresh one — this is what lets
     * each frame's D-06 color appear at its own stroke() call (per Plan 02
     * Task 1 <behavior>: "the LAST strokeStyle assignment before each
     * segment's stroke() is the expected color"). */
    let subPathColor = '';
    this.#ctx.beginPath();
    for (const entry of visible) {
      if (entry === null) {
        // D-04: close the current sub-path at the gap. The next voiced entry
        // starts a fresh sub-path with its own moveTo + strokeStyle.
        if (pathOpen) {
          this.#ctx.stroke();
          this.#ctx.beginPath();
          pathOpen = false;
          subPathColor = '';
        }
        continue;
      }
      // D-06: compute this frame's color. With a target: centsToColor of the
      // cents deviation; without: COLOR_NEUTRAL.
      const color =
        hasTarget && targetHz !== null
          ? centsToColor(centsOffTarget(entry.pitch, targetHz))
          : COLOR_NEUTRAL;
      // D-01: X = age-fraction * w (newest → right edge).
      const x = Math.floor(((entry.time - t0) / this.#windowSeconds) * w);
      const y = Math.floor(freqToY(entry.pitch, vp));
      if (!pathOpen) {
        // Open a new sub-path. Set strokeStyle FIRST so the stroke() that
        // eventually fires inside this sub-path strokes with it.
        this.#ctx.strokeStyle = color;
        this.#ctx.moveTo(x, y);
        pathOpen = true;
        subPathColor = color;
      } else if (color !== subPathColor) {
        // D-06 color transition: close the current sub-path and open a fresh
        // one in the new color. Each frame's color thus appears at its own
        // stroke() call (Plan 02 Task 1 <behavior> assertion). Visually this
        // produces connected runs of same-color frames with clean breaks at
        // 准→偏高→偏低 transitions — the correct tuner-app appearance.
        this.#ctx.stroke();
        this.#ctx.beginPath();
        this.#ctx.strokeStyle = color;
        this.#ctx.moveTo(x, y);
        subPathColor = color;
      } else {
        // Same color as the current sub-path — extend it.
        this.#ctx.lineTo(x, y);
      }
    }
    if (pathOpen) {
      this.#ctx.stroke();
    }
  }
}
