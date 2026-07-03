# Phase 3: 可视化与反馈（Visualization + Feedback） - Pattern Map

**Mapped:** 2026-07-04
**Files analyzed:** 13 (5 new pure-fn/stateful modules + 1 upgraded module + 1 new UI driver + 1 reference-tone module + 1 modified main.ts + 1 modified index.html + 5 new test files + 1 extended test file)
**Analogs found:** 13 / 13 (every new file has a strong same-role/same-data-flow analog in the codebase)

---

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|-------------------|------|-----------|----------------|---------------|
| `src/audio/pitch/octave-suppressor.ts` (NEW) | service (stateful pure pipeline) | transform (stream) | `src/audio/pitch/ring-buffer.ts` (class shape) + `src/audio/pitch/pitch-utils.ts#isOctaveError` (reused fn) | exact |
| `src/audio/pitch/pitch-result-buffer.ts` (NEW) | model (data structure) | ring-buffer transform | `src/audio/pitch/ring-buffer.ts` | exact (same class shape, different tuple type) |
| `src/ui/piano-roll.ts` (NEW) | utility (pure fn) | transform | `src/audio/pitch/pitch-utils.ts` | exact (pure-fn module template) |
| `src/ui/feedback-color.ts` (NEW) | utility (pure fn) | transform (lookup) | `src/audio/pitch/pitch-utils.ts` | exact (pure-fn module template) |
| `src/ui/pitch-curve.ts` (NEW) | component (Canvas driver) | streaming render | `src/ui/level-bar.ts` (driver-class shape) + `src/audio/pitch/ring-buffer.ts#snapshotInto` (read pattern) | role-match (DOM→Canvas, same lifecycle) |
| `src/ui/reference-tone.ts` (NEW) | service (factory-closed Web Audio) | request-response (gesture → audio graph) | `src/audio/release.ts` (factory-closed-mutable-state pattern) | exact (same pattern, different domain) |
| `src/ui/note-selector.ts` (NEW, optional) | component (DOM control builder) | event-driven | `src/main.ts#wireUi` (DOM wiring style) + `src/ui/status.ts` (Chinese UI strings) | role-match |
| `src/ui/pitch-readout.ts` (MODIFIED) | component (DOM readout) | streaming DOM write | `src/ui/pitch-readout.ts` (itself) + `src/audio/pitch/pitch-utils.ts#frequencyToNoteName, centsOffTarget` (new imports) | exact (in-place extension) |
| `src/main.ts` (MODIFIED) | controller (integration) | streaming + event-driven | `src/main.ts#startRafLoop, startCapture, releaseMicKeepCaptureFlag` (itself) | exact (in-place extension) |
| `index.html` (MODIFIED) | config (markup) | n/a | `index.html` (itself — comment style + element IDs) | exact (in-place extension) |
| `tests/octave-suppressor.test.ts` (NEW) | test | unit transform | `tests/pitch-engine.test.ts` (synthetic-frame feeding) + `tests/ring-buffer.test.ts` (clear/fill progression) | exact |
| `tests/pitch-result-buffer.test.ts` (NEW) | test | unit | `tests/ring-buffer.test.ts` | exact |
| `tests/piano-roll.test.ts` (NEW) | test | unit | `tests/pitch-utils.test.ts` | exact |
| `tests/feedback-color.test.ts` (NEW) | test | unit | `tests/pitch-utils.test.ts` | exact |
| `tests/reference-tone.test.ts` (NEW) | test | unit (mocked deps) | `tests/release.test.ts` (stub-counter / vi.fn pattern) | exact (same mock-deps style) |
| `tests/pitch-readout.test.ts` (NEW — extension) | test | unit | `tests/pitch-utils.test.ts` | exact |

---

## Pattern Assignments

### `src/audio/pitch/octave-suppressor.ts` (service, transform-stream)

**Analogs:** `src/audio/pitch/ring-buffer.ts` (class shape — `readonly #` fields + writer + `reset()`) AND `src/audio/pitch/pitch-utils.ts` (header/JSDoc style + zero-deps module template; also the literal source of the reused `isOctaveError`).

**Module header template** (copy from `src/audio/pitch/pitch-utils.ts` lines 1-14):
```typescript
// src/audio/pitch/octave-suppressor.ts
// Pure-function octave-error suppression layer (VIS-04 / D-08). Sits between the
// Phase 2 PitchDetectorEngine's onResult and the Phase 3 pitch-result ring
// buffer / Canvas redraw. Maintains a rolling median of recent voiced frames;
// if a new voiced frame is a 2x/0.5x misread of the reference (per Phase 2's
// isOctaveError), folds it into the reference's octave.
//
// This module imports ONLY from sibling pitch modules (isOctaveError, type
// PitchResult). Zero npm deps, zero DOM. Mirrors the pitch-utils.ts pure-fn
// module template (header + JSDoc'd exports + bounded-return contracts).
```

**Class shape** (copy from `src/audio/pitch/ring-buffer.ts` lines 22-56 — the `readonly #` field + constructor + writer + `reset()` lifecycle):
```typescript
export class RingBuffer {                                  // ← OctaveSuppressor mirrors this shape
  readonly windowSize: number;
  readonly #buf: Float32Array;                              // ← OctaveSuppressor: readonly #window: number[] = [];
  #write = 0;                                               // ← OctaveSuppressor: mutable state is the rolling window
  #filled = 0;

  constructor(windowSize: number) {
    // ... validate / assign readonly # fields
  }
  append(samples: Float32Array): void { /* O(1) writer */ }
  // ...
  clear(): void { /* reset() lifecycle, called on release path */ }
}
```

**Reused Phase 2 fn import** (the entire point — no new octave math):
```typescript
import { isOctaveError } from './pitch-utils';
import type { PitchResult } from './pitch-engine';
```

**`reset()` convention** (mirrors `src/audio/pitch/pitch-engine.ts#reset` lines 165-168 and `ring-buffer.ts#clear` lines 148-151 — wired into the release path):
```typescript
reset(): void {
  this.#window.length = 0;   // mirror ring-buffer.clear() — reuse the backing array, do not reallocate
}
```

---

### `src/audio/pitch/pitch-result-buffer.ts` (model/data-structure, ring-buffer)

**Analog:** `src/audio/pitch/ring-buffer.ts` (exact same shape — modular write index, O(1) append, `snapshotInto(out)` zero-alloc read, `clear()` reset).

**Differences from analog** (per RESEARCH §"Don't Hand-Roll" ring-buffer-row §632 and §Pattern 2 §374-442): backing array is `(PitchResult | null)[]` not `Float32Array`; capacity 512 (not 2048/128-multiple); eviction is **time-based** (drop entries where `nowTime - entry.time > windowSeconds`), not write-pointer-wrap; nulls are first-class gap markers (D-04) and must be retained within the window.

**Header** (copy the `ring-buffer.ts` style — `src/audio/pitch/ring-buffer.ts` lines 1-21):
```typescript
// src/audio/pitch/pitch-result-buffer.ts
// Fixed-capacity ring buffer of (PitchResult | null) covering the most recent
// `windowSeconds` (default 10s, D-03). null entries are first-class — they are
// the source of the curve's broken-line gaps (D-04): they are NOT coalesced.
//
// Mirrors src/audio/pitch/ring-buffer.ts semantics (O(1) append, snapshotInto,
// clear) but stores tuples + null gap markers + time-based eviction. The shapes
// differ enough that generic reuse would be awkward; this is the right level.
//
// Anti-pattern (RESEARCH §Pitfall 7): a naive push-only buffer grows unbounded
// over a long session. Fixed-capacity ring with modular write index → the write
// index wraps forever; the snapshot walk also drops entries older than the window.
```

**Class skeleton — direct copy of the `RingBuffer` field/method shape** (from `src/audio/pitch/ring-buffer.ts` lines 34-152):
```typescript
export class RingBuffer {                                // PitchResultBuffer mirrors verbatim
  readonly windowSize: number;                           // ← windowSeconds + cap
  readonly #buf: Float32Array;                           // ← #buf: (PitchResult | null)[]
  #write = 0;                                            // ← identical
  #filled = 0;                                           // ← identical
  constructor(...) { /* assign readonly # */ }
  append(samples): void { /* modular write, mirror lines 68-87 */ }
  // isFull() NOT needed — replaced by time-based eviction in snapshotInto
  snapshotInto(target: Float32Array): boolean {          // ← snapshotInto(out, nowTime): number
    // copy the wraparound read math (lines 122-139), but evict by time
  }
  clear(): void { /* lines 148-151 verbatim — reuse #buf.fill(null) */ }
}
```

**Constructor validation precedent** (from `ring-buffer.ts` lines 48-56 — throw on misuse at construction):
```typescript
constructor(windowSize: number) {
  if (!Number.isInteger(windowSize) || windowSize <= 0 || windowSize % 128 !== 0) {
    throw new Error(`RingBuffer: windowSize must be a positive multiple of 128 (got ${windowSize})`);
  }
  // PitchResultBuffer: validate windowSeconds > 0 and cap >= 1 (same throw-on-misuse style)
}
```

---

### `src/ui/piano-roll.ts` (utility, pure transform)

**Analog:** `src/audio/pitch/pitch-utils.ts` (exact pure-fn module template — header + zero imports + JSDoc'd exports with bounded-return contracts).

**Header template** (copy from `pitch-utils.ts` lines 1-14):
```typescript
// src/ui/piano-roll.ts
// Pure piano-roll frequency→Y log mapping (D-02). One horizontal line + label
// per semitone (C3..C6); each semitone occupies an EQUAL vertical lane because
// the mapping is log2.
//
// This module is intentionally dependency-free: zero npm imports, zero relative
// imports. It mirrors the pitch-utils.ts pure-fn module template (header +
// JSDoc'd exports + bounded-return contracts).
```

**Constants block** (mirror `pitch-utils.ts` lines 16-36):
```typescript
const A4 = 440;                  // ← identical to pitch-utils.ts line 17
const MIDI_A4 = 69;              // ← identical to pitch-utils.ts line 20
const NOTE_NAMES = ['C','C#',...] as const;   // ← identical to pitch-utils.ts lines 23-36
// Add: const IS_ACCIDENTAL = [false, true, ...] as const;
```

**JSDoc + bounded-return contract** (mirror `pitch-utils.ts#centsOffNearest` lines 38-51 — the `@param` + `@returns ∈ (lo, hi]` + edge-case return):
```typescript
/**
 * Map a frequency to a Y coordinate. log2 so each semitone is one equal lane.
 * @param hz frequency in Hz; must be > 0
 * @returns Y in [0, vp.height]; returns NaN for hz <= 0 (caller must skip —
 *   never happens inside a voiced frame; null gaps handle silence).
 */
export function freqToY(hz: number, vp: PianoRollViewport): number {
  if (hz <= 0) return NaN;       // ← mirror centsOffNearest's `if (f0 <= 0) return NaN;` line 47
  // ...
}
```

---

### `src/ui/feedback-color.ts` (utility, pure transform)

**Analog:** `src/audio/pitch/pitch-utils.ts` (exact pure-fn module template).

**Header** (same template as piano-roll above — copy `pitch-utils.ts` lines 1-14).

**Constants block** (mirror `pitch-utils.ts` lines 16-36 — but constants are CSS color strings):
```typescript
export const COLOR_IN_TUNE = '#22c55e';   // 准  green   (D-06)
export const COLOR_SHARP    = '#3b82f6';   // 偏高 blue   (D-06)
export const COLOR_FLAT     = '#f59e0b';   // 偏低 orange (D-06)
export const COLOR_NEUTRAL  = '#e5e7eb';   // no target line — neutral curve
```

**Pure-fn export with JSDoc** (mirror `pitch-utils.ts#isOctaveError` lines 70-90 — the predicate style):
```typescript
/**
 * D-06 cents→color. ±10 = green; ±10..50 = blue/orange by direction; >±50
 * keeps the direction's color.
 * @param cents deviation from target (from Phase 2 centsOffTarget)
 * @returns one of the COLOR_* hex strings.
 */
export function centsToColor(cents: number): string {
  if (cents >= -10 && cents <= 10) return COLOR_IN_TUNE;
  return cents > 0 ? COLOR_SHARP : COLOR_FLAT;
}
```

---

### `src/ui/pitch-curve.ts` (component, Canvas streaming render)

**Analogs:** `src/ui/level-bar.ts` (driver-class lifecycle template — `readonly #el`, writer, `reset()`) — Canvas is the DOM analog; plus the read pattern from `ring-buffer.ts#snapshotInto`.

**Driver-class lifecycle** (copy from `src/ui/level-bar.ts` lines 13-34):
```typescript
export class LevelBar {                                  // ← PitchCurve mirrors this exactly
  readonly #fill: HTMLElement;                           // ← readonly #ctx: CanvasRenderingContext2D
                                                         //    + readonly #canvas: HTMLCanvasElement
                                                         //    + readonly #opts: Required<PitchCurveOptions>
                                                         //    + #targetHz: number | null = null
  constructor(fill: HTMLElement) {                       // ← constructor(canvas, opts)
    this.#fill = fill;                                   // ← store canvas + getContext('2d', { alpha: false })
  }
  setLevel(level: number): void { /* writer */ }         // ← redraw(visible, nowTime): void
  reset(): void {                                        // ← reset(): void (clear canvas, leave grid, drop #targetHz)
    this.#fill.style.width = `${MIN_PERCENT}%`;
  }
}
```

**Module header** (mirror `src/ui/level-bar.ts` lines 1-9 — comment style + CF-05/CF-06 justification):
```typescript
// src/ui/pitch-curve.ts — Canvas 2D scrolling pitch-curve + piano-roll grid +
// target-line overlay driver (VIS-01 / VIS-03 / D-01 / D-02).
//
// Per CF-06 redraw is driven ONLY from the existing startRafLoop tick (after the
// pitch-result buffer append). NEVER a second rAF loop, NEVER setInterval (CF-05).
// Per CLAUDE.md the streaming curve is Canvas 2D, not SVG/D3/PixiJS.
```

**`reset()` on release path** (mirrors `level-bar.ts#reset` lines 30-34 AND `pitch-engine.ts#reset` lines 165-168 — the universal project convention):
```typescript
reset(): void {
  const w = this.#canvas.clientWidth, h = this.#canvas.clientHeight;
  this.#ctx.clearRect(0, 0, w, h);
  this.#drawPianoRollGrid(w, h);   // leave the grid visible in idle
  this.#targetHz = null;
}
```

---

### `src/ui/reference-tone.ts` (service, factory-closed Web Audio)

**Analog:** `src/audio/release.ts` (exact factory-closed-mutable-state pattern — the only project precedent for a closure that owns mutable cells and exposes a small action surface).

**Header template** (copy from `src/audio/release.ts` lines 1-22):
```typescript
// src/ui/reference-tone.ts — Click-free sine reference tone (VIS-05 / D-09/D-10/D-11).
//
// Creates a FRESH OscillatorNode+GainNode pair per play click (because
// OscillatorNode.start() is one-shot per instance — RESEARCH §Pattern 4 Anti-Pattern),
// connected ONLY to ctx.destination (NEVER to MediaStreamSource/frameQueue —
// RESEARCH §Pitfall 2: feedback-howl prevention). Gain ramps via setTargetAtTime
// for click-free fade in/out (RESEARCH §Pitfall 4).
//
// The factory closes over mutable cells (`osc`, `gain`, `volume`), mirroring the
// createReleaseMic closure-over-`released` pattern in src/audio/release.ts.
```

**Factory-closure-mutable-state pattern** (copy from `src/audio/release.ts` lines 63-93 — the only project precedent for this lifecycle):
```typescript
export function createReleaseMic(actions: ReleaseActions): () => void {     // ← ReferenceToneControl constructor / play / stop mirror
  let released = false;                    // ← the ONE mutable cell the factory owns
                                           //   (release.ts line 66; comment "let (not const)" line 65)
  return function releaseMic(): void {
    if (released) return;                  // ← idempotency guard (ReferenceToneControl: stopInternal no-op guard)
    released = true;                       // ← flip FIRST before any action
    for (const key of ACTION_ORDER) {
      // ... invoke each action in declaration order, wrapped in try/catch
    }
  };
}
```

**The class shape for reference-tone** (note: RESEARCH §Pattern 4 §553 uses a class not a factory — both are valid; the *closure-over-mutable-cells* pattern is what matters and is shared with `release.ts`):
```typescript
export class ReferenceToneControl {                   // ← mirrors the closure pattern from release.ts
  #ctx: AudioContext;                                 //    (release.ts closes over `released`; this closes over `#osc`/`#gain`/`#volume`)
  #osc: OscillatorNode | null = null;                 // ← mutable cell, like `let released`
  #gain: GainNode | null = null;
  #volume = DEFAULT_VOLUME;
  #onTargetChange: (hz: number | null) => void;
  constructor(ctx, onTargetChange) { /* assign readonly-ish fields */ }
  play(noteName): void { /* stopInternal(false) → fresh osc+gain → connect → fade-in */ }
  stop(): void { this.stopInternal(true); }
  reset(): void { this.stopInternal(true); }          // ← universal project reset() convention
  private stopInternal(notify: boolean): void { /* if !#osc return (idempotency guard) */ }
}
```

**Idempotency-guard pattern** (from `release.ts` lines 70-74):
```typescript
return function releaseMic(): void {
  if (released) return;        // ← stopInternal mirrors: `if (!this.#osc || !this.#gain) return;`
  released = true;             // (RESEARCH §Pattern 4 stopInternal code §596-607)
  // ...
};
```

---

### `src/ui/note-selector.ts` (optional — may fold into reference-tone control) (component, event-driven)

**Analogs:** `src/main.ts#wireUi` (lines 342-377 — DOM event-listener wiring style) and `src/ui/status.ts` (Chinese UI string convention).

**DOM wiring style** (copy from `src/main.ts` lines 354-362):
```typescript
els.toggle.addEventListener('click', () => {
  const isCapturing = state.handle !== null;
  if (isCapturing) {
    stopCapture(els, levelBar);
  } else {
    void startCapture(els, levelBar);
  }
});
```

**Chinese UI string convention** (copy from `src/ui/status.ts` lines 14-19 — Chinese constants, English comments):
```typescript
const STATUS_IDLE = '就绪';        // ← reference-tone UI: 播放参考音 / 停止参考音 / 准 / 偏高 / 偏低
const STATUS_CAPTURING = '采集中...';
```

---

### `src/ui/pitch-readout.ts` (MODIFIED — extend to noteName + cents + 准/偏高/偏低) (component, DOM)

**Analog:** itself (in-place extension). New imports from `src/audio/pitch/pitch-utils.ts`.

**Existing class shape to preserve** (`src/ui/pitch-readout.ts` lines 36-62 — keep `readonly #el`, `setPitch`, `reset`, `'—'` placeholder):
```typescript
export class PitchReadout {
  readonly #el: HTMLElement;                  // ← KEEP
  constructor(el: HTMLElement) { this.#el = el; }   // ← KEEP
  setPitch(result: PitchResult | null): void {      // ← EXTEND the body to use frequencyToNoteName + centsOffTarget + label
    if (result === null) {
      this.#el.textContent = PLACEHOLDER;            // ← KEEP (D-04 '—' on null)
      return;
    }
    this.#el.textContent = `${result.pitch.toFixed(1)} Hz`;   // ← EXTEND to `${noteName} · ${hz} Hz · ${label}`
  }
  reset(): void { this.#el.textContent = PLACEHOLDER; }       // ← KEEP
}
```

**New imports to add** (from `pitch-utils.ts`):
```typescript
import { frequencyToNoteName, centsOffTarget } from '../audio/pitch/pitch-utils';
import type { PitchResult } from '../audio/pitch/pitch-engine';
```

**`toFixed(1)` precedent** (already used at line 55 — keep the same decimal-precision style for the Hz portion of the new format).

---

### `src/main.ts` (MODIFIED — wire Phase 3 into startRafLoop / startCapture / release) (controller, streaming)

**Analog:** itself. Three insertion points — all explicitly documented in the file's existing comments.

**Insertion point 1 — `startRafLoop` while-drain body** (`src/main.ts` lines 143-172). The Phase 3 additions go AFTER `engine.push(frame)` (line 163) inside the while-drain, and AFTER the while-drain (between line 168 and `state.rafId = requestAnimationFrame(tick)` line 169):

```typescript
// EXISTING (line 163):
engine.push(frame);
// Phase 3 NEW (inside while-drain, inside onResult which fires synchronously in push):
//   const suppressed = suppressor.process(r);
//   buffer.append(suppressed);
//   if (suppressed !== null) latestResult = suppressed;

// EXISTING (line 166-168):
if (sawFrame) {
  levelBar.setLevel(rmsToLevel(latestRms));
}
// Phase 3 NEW (once-per-tick, AFTER the drain):
//   const nowTime = handle./* ctx */.currentTime;       // ← see Note below on ctx exposure
//   const n = buffer.snapshotInto(snapBuf, nowTime);
//   pitchCurve.redraw(snapBuf.slice(0, n), nowTime);
//   readout.setPitch(latestResult);
```

**Note on `AudioContext.currentTime`:** The Phase 1 `AudioPipelineHandle` (`src/audio/audio-pipeline.ts` lines 39-49) exposes `sampleRate` / `frameQueue` / `stream` but NOT the AudioContext. **Planner decision needed:** either (a) extend `AudioPipelineHandle` to expose `ctx`/`currentTime`, or (b) derive `nowTime` from `performance.now()/1000` (the worklet stamps `time` from its own `currentTime` — see `pitch-engine.ts` line 154 `time: frame.time`). The `PitchResult.time` already comes from the worklet's `AudioContext.currentTime`, so option (a) is the consistent choice. Flag in PLAN.

**Insertion point 2 — `startCapture`** (`src/main.ts` lines 193-257). Construct Phase 3 components AFTER `state.engine = engine` (line 228), BEFORE `state.rafId = startRafLoop(...)` (line 245):
```typescript
// Phase 3 NEW: construct suppressor + buffer + pitchCurve + readout + reference control
//   const suppressor = new OctaveSuppressor();
//   const buffer = new PitchResultBuffer(10, 512);
//   const snapBuf = new Array(512).fill(null);
//   const pitchCurve = new PitchCurve({ canvas: els.pitchCanvas, ... });
//   const referenceTone = new ReferenceToneControl(handle.ctx, (hz) => pitchCurve.setTarget(hz));
//   (modify engine's onResult to call suppressor.process + buffer.append + capture latestResult)
```

**Insertion point 3 — `releaseMicKeepCaptureFlag`** (`src/main.ts` lines 272-286). Add `state.engine?.reset()`'s siblings — call every Phase 3 component's `reset()`:
```typescript
// EXISTING (line 279):
state.engine?.reset();
// Phase 3 NEW (in the same position, before state = createIdleState()):
//   state.suppressor?.reset();
//   state.buffer?.clear();
//   state.pitchCurve?.reset();
//   state.referenceTone?.reset();
//   state.readout?.reset();    // already exists at line 255 in the catch path; mirror in the release path
```

**Reset-ordering convention** (already documented in the file — lines 273-278 explain WHY `state.engine?.reset()` must come BEFORE `state = createIdleState()`; Phase 3 resets follow the SAME rule for the SAME reason).

---

### `index.html` (MODIFIED — add canvas, readout extension, reference controls)

**Analog:** itself — copy the comment style + element-ID convention.

**Existing comment style** (`index.html` lines 40-54) — each element has a multi-line `<!-- ... -->` explaining what drives it and which decision it implements:
```html
<!-- Pitch readout (Phase 2 proof-of-life: minimal Hz text only).
     Driven by PitchDetectorEngine.onResult → PitchReadout.setPitch from
     inside the rAF tick (CF-05). Shows '—' when no voiced pitch is
     detected (D-04 — never holds the last value). Note-name + octave +
     accuracy mark are Phase 3 VIS-02 (deliberately NOT built here). -->
<p class="pitch-readout" role="status" aria-live="polite">
  <span class="pitch-readout__label">音高：</span><span id="pitch-readout">—</span>
</p>
```

**Add (with the same comment style)** — Phase 3 new elements:
```html
<!-- Pitch curve (Phase 3 VIS-01/VIS-03): Canvas 2D scrolling piano-roll grid +
     live pitch curve + target-line overlay. Driven by PitchCurve.redraw from
     inside the rAF tick (CF-06). Range C3..C6 (D-02), 10s window (D-03),
     right→left scroll (D-01), null-gap broken line (D-04). -->
<canvas id="pitch-curve" class="pitch-curve" aria-label="实时音高曲线" width="800" height="320"></canvas>

<!-- Reference tone controls (Phase 3 VIS-05): note-name buttons (C3..C6) +
     play/stop toggle. While playing, the note is the D-05 target line. -->
<div id="reference-tone-controls" class="reference-tone-controls">
  <!-- note buttons injected by src/ui/note-selector.ts or reference-tone.ts -->
  <button id="reference-toggle" type="button" aria-pressed="false">播放参考音</button>
</div>
```

**Chinese-label convention** (copy from existing — `开始`/`停止`/`就绪` at lines 34, 38; reference-tone buttons: `播放参考音` / `停止参考音`).

---

### `tests/octave-suppressor.test.ts` (NEW) (test, unit)

**Analogs:** `tests/pitch-engine.test.ts` (synthetic-frame feeding pattern + inline helpers) + `tests/ring-buffer.test.ts` (clear/fill progression).

**Inline-helper convention** (copy from `tests/pitch-engine.test.ts` lines 24-50 — inline `makeSine`/`makeFrame`, NO shared helpers/):
```typescript
/** Build a PitchResult (the worklet emit shape). */
function makePitchResult(pitch: number, time: number, clarity = 0.95): PitchResult {
  return { pitch, clarity, time };
}
```

**Test-file header** (copy from `tests/pitch-utils.test.ts` lines 1-10 — the file-level comment naming the requirement + the SC/RESEARCH citation):
```typescript
// tests/octave-suppressor.test.ts — VIS-04 / D-08 tests for OctaveSuppressor.
//
// Per RESEARCH §Validation Architecture: the suppressor is a stateful pure-fn
// pipeline. Feed synthetic PitchResult sequences (with injected 2x/0.5x octave
// errors), assert the folded output. NO jsdom, NO OfflineAudioContext needed.
```

**vitest imports** (copy from `tests/pitch-utils.test.ts` line 12):
```typescript
import { describe, it, expect } from 'vitest';
```

---

### `tests/pitch-result-buffer.test.ts` (NEW) (test, unit)

**Analog:** `tests/ring-buffer.test.ts` (exact same describe-block shape — constructor invariant / initial state / fill progression / snapshot ordering / wraparound / clear).

**`describe`-block template** (copy from `tests/ring-buffer.test.ts` lines 29-195):
```typescript
describe('PitchResultBuffer — constructor invariant', () => { /* accepts windowSeconds > 0 */ });
describe('PitchResultBuffer — initial state', () => { /* filled=0, write=0 */ });
describe('PitchResultBuffer — fill progression', () => { /* append voiced/null */ });
describe('PitchResultBuffer — snapshotInto (time-bounded eviction)', () => {
  // mirror ring-buffer.test.ts lines 75-111 "snapshotInto (Pitfall 2: exact-length, chronological)"
  // but assert: entries older than windowSeconds are dropped; nulls WITHIN the window are retained
});
describe('PitchResultBuffer — O(1) wraparound', () => {
  // mirror ring-buffer.test.ts lines 113-145 — oldest overwritten, snapshot still in order
});
describe('PitchResultBuffer — clear()', () => {
  // mirror ring-buffer.test.ts lines 172-195 — filled=0, fresh fill works, no stale data
});
```

**Inline-frame helper** (copy from `tests/ring-buffer.test.ts` lines 22-27 — inline per-file helper, NOT shared):
```typescript
function frame(value: number): Float32Array {         // ← PitchResultBuffer test:
  const f = new Float32Array(128);                     //   function makeResult(pitch, time): PitchResult { ... }
  f.fill(value);                                       //   function makeNull(): null { return null; }
  return f;
}
```

**`// @vitest-environment node` directive** (copy from `tests/ring-buffer.test.ts` line 1 — Phase 3 pure-data-structure tests do not need jsdom).

---

### `tests/piano-roll.test.ts` (NEW) and `tests/feedback-color.test.ts` (NEW) (tests, unit)

**Analog:** `tests/pitch-utils.test.ts` (exact describe/it shape for pure fns).

**Pure-fn test template** (copy from `tests/pitch-utils.test.ts` lines 20-46):
```typescript
describe('freqToY', () => {
  it('returns a value in [0, height] for voiced C4 (~262Hz)', () => {
    const y = freqToY(261.63, { minMidi: 48, maxMidi: 84, height: 320 });
    expect(y).toBeGreaterThanOrEqual(0);
    expect(y).toBeLessThanOrEqual(320);
  });
  it('places C3 at the bottom (largest Y) and C6 at the top (Y≈0)', () => {
    // mirror pitch-utils.test.ts lines 103-118 (frequencyToNoteName octave assertions)
  });
  it('returns NaN for hz <= 0 (documented edge contract)', () => {
    expect(Number.isNaN(freqToY(0, vp))).toBe(true);   // ← mirror lines 42-45
  });
  it('each semitone is an EQUAL vertical step (log2 mapping)', () => {
    // assert (y(midi) - y(midi+1)) is constant across the range
  });
});

describe('centsToColor (D-06 boundary)', () => {
  it('returns COLOR_IN_TUNE for cents at ±10 (boundary inclusive)', () => { /* ... */ });
  it('returns COLOR_SHARP for +11..+50 and beyond', () => { /* ... */ });
  it('returns COLOR_FLAT for -11..-50 and beyond', () => { /* ... */ });
  it('the three colors are pairwise distinct (color-blind-friendly)', () => {
    expect(new Set([COLOR_IN_TUNE, COLOR_SHARP, COLOR_FLAT]).size).toBe(3);
  });
});
```

---

### `tests/reference-tone.test.ts` (NEW) (test, unit with mocked deps)

**Analog:** `tests/release.test.ts` (exact stub-counter / `vi.fn` mock-deps pattern — the only project precedent for testing a factory that closes over Web Audio resources without a real AudioContext).

**Mock-builder pattern** (copy from `tests/release.test.ts` lines 22-30):
```typescript
function makeCounters() {                                  // ← MockAudioContext / mock oscillator+gain builder
  return {
    stop: vi.fn(),
    disconnect: vi.fn(),
    close: vi.fn(),
    cancelRaf: vi.fn(),
    resetBar: vi.fn(),
  };
}
```

**Reference-tone test mock** (mirrors the above):
```typescript
function makeMockAudioContext() {
  const calls: string[] = [];          // record connect() target strings to assert graph isolation (Pitfall 2)
  const osc = { type: '', frequency: { value: 0 }, start: vi.fn(), stop: vi.fn(), connect: vi.fn(), disconnect: vi.fn(), onended: null as null | (() => void) };
  const gain = { gain: { value: 0, setTargetAtTime: vi.fn() }, connect: vi.fn(), disconnect: vi.fn() };
  const ctx = {
    currentTime: 0,
    destination: { _dest: true },
    createOscillator: vi.fn(() => osc),
    createGain: vi.fn(() => gain),
  } as unknown as AudioContext;
  return { ctx, osc, gain, calls };
}

describe('ReferenceToneControl — graph isolation (Pitfall 2 regression)', () => {
  it('connects the oscillator ONLY to ctx.destination, never to a mic-source mock', () => {
    const { ctx, osc } = makeMockAudioContext();
    const onTarget = vi.fn();
    const ctrl = new ReferenceToneControl(ctx, onTarget);
    ctrl.play('A4');
    expect(osc.connect).toHaveBeenCalledTimes(1);
    // The single connect() target must be the gain node (which itself connects to destination).
    // Assert that NO call routes back to anything mic-side (the test scope enforces this by absence).
  });
});

describe('ReferenceToneControl — click-free envelope (Pitfall 4)', () => {
  it('play() schedules gain.setTargetAtTime(volume, now, 0.015) AFTER start', () => {
    // mirror release.test.ts lines 33-42 (assert call counts + order)
  });
  it('stop() schedules gain.setTargetAtTime(0, ...) THEN oscillator.stop(now + 0.05) — never synchronously', () => {
    // mirror release.test.ts lines 44-71 (action-order assertion via an order[] array)
  });
});

describe('ReferenceToneControl — one-shot oscillator lifecycle', () => {
  it('creates a FRESH oscillator on each play() (start() is one-shot per instance)', () => {
    // mirror release.test.ts idempotency block lines 74-109 (call N times, assert underlying call count)
  });
});

describe('noteNameToHz — round-trip with Phase 2 frequencyToNoteName', () => {
  it('noteNameToHz(frequencyToNoteName(hz)) ≈ hz across C3..C6', () => { /* ... */ });
});
```

**`vi` import** (copy from `tests/release.test.ts` line 18):
```typescript
import { describe, it, expect, vi } from 'vitest';
```

---

### `tests/pitch-readout.test.ts` (NEW — extension for VIS-02) (test, unit)

**Analog:** `tests/pitch-utils.test.ts` (pure-fn test shape) — the readout is a thin DOM writer but its formatting logic is pure-fn-testable by spying on `textContent` assignment via a stub HTMLElement.

**Stub element pattern** (a plain object cast to HTMLElement — no jsdom needed for a `textContent` writer):
```typescript
function makeEl(): { textContent: string } & HTMLElement {
  return { textContent: '' } as unknown as HTMLElement;
}

describe('PitchReadout.setPitch — VIS-02 format', () => {
  it('shows noteName + Hz + 准 for an in-tune voiced frame (target set)', () => { /* ... */ });
  it('shows 偏高 / 偏高 label when cents > +10', () => { /* ... */ });
  it('shows the placeholder "—" on null (D-04 — never holds last)', () => {
    // mirror pitch-utils.test.ts lines 128-133 (graceful-edge assertion style)
  });
});
```

---

## Shared Patterns

### Driver-class lifecycle (`readonly #` field + writer + `reset()`)
**Source:** `src/ui/level-bar.ts` lines 13-34, `src/ui/pitch-readout.ts` lines 36-62, `src/audio/pitch/pitch-engine.ts` lines 109-168
**Apply to:** `src/ui/pitch-curve.ts` (Canvas driver), `src/ui/reference-tone.ts` (Web Audio driver), `src/audio/pitch/octave-suppressor.ts` (stateful pipeline).
**Convention:** every stateful Phase 3 class has `readonly #` private fields set in the constructor, a writer method driven from the rAF tick (or a gesture handler), and a `reset()` method called from the release path. Backing arrays/buffers are REUSED on reset (never reallocated).

```typescript
export class XxxDriver {
  readonly #el: SomeApi;            // set once in constructor
  #mutable: number | null = null;   // cleared in reset()
  constructor(el: SomeApi) { this.#el = el; }
  write(value: T): void { /* mutate via #el */ }
  reset(): void { this.#mutable = null; /* restore idle appearance */ }
}
```

### Pure-fn module template (zero imports, JSDoc + bounded-return contracts)
**Source:** `src/audio/pitch/pitch-utils.ts` lines 1-14, `src/audio/rms.ts` lines 1-9
**Apply to:** `src/ui/piano-roll.ts`, `src/ui/feedback-color.ts`, and (modulo one sibling import) `src/audio/pitch/octave-suppressor.ts`.
**Convention:** module starts with a `// src/path/file.ts — one-line purpose` header, then a paragraph citing the RESEARCH section that justifies the design, then a "this module is intentionally dependency-free" sentence. Each export has a JSDoc with `@param` + a `@returns ∈ (lo, hi]` bounded-return contract and an explicit edge-case return (`NaN`, placeholder, no-throw).

### rAF-tick integration (single loop, after-push ordering)
**Source:** `src/main.ts` lines 143-172 (the `tick` closure)
**Apply to:** the Phase 3 additions in `src/main.ts#startRafLoop` (suppressor + buffer + redraw + readout).
**Convention:** ONE rAF loop. Drain the queue first; the engine's `onResult` fires SYNCHRONOUSLY inside `engine.push(frame)`, so any callback registered on the engine executes within the same tick. Phase 3 inserts `suppressor.process(r) → buffer.append(suppressed)` inside that callback, and schedules the once-per-tick redraw AFTER the while-drain (coalescing ~22 Hz emit rate into ~60 Hz render rate — mirrors the existing `computeRMS` coalescing).

```typescript
while (queue.length > 0) {
  const frame = queue.shift();
  if (frame) {
    latestRms = computeRMS(frame.samples);
    engine.push(frame);          // ← onResult fires here → suppressor → buffer
  }
}
// Once-per-tick redraw (CF-06):
if (sawFrame) { levelBar.setLevel(...); }
pitchCurve.redraw(snapBuf, nowTime);
readout.setPitch(latestResult);
state.rafId = requestAnimationFrame(tick);
```

### Reset ordering on the release path
**Source:** `src/main.ts` lines 273-278 (the explanatory comment on WHY `state.engine?.reset()` must precede `state = createIdleState()`)
**Apply to:** every Phase 3 `reset()` call in `releaseMicKeepCaptureFlag`.
**Convention:** reset every stateful component BEFORE reassigning `state = createIdleState()`. The reassignment nulls the `state.*` fields, so a `state.x?.reset()` placed AFTER it would silently no-op via optional-chain short-circuit, leaking stale state into the next capture.

```typescript
function releaseMicKeepCaptureFlag(): void {
  state.engine?.reset();           // EXISTING
  state.suppressor?.reset();       // Phase 3 NEW
  state.buffer?.clear();           // Phase 3 NEW
  state.pitchCurve?.reset();       // Phase 3 NEW
  state.referenceTone?.reset();    // Phase 3 NEW
  state.readout?.reset();          // Phase 3 NEW
  state.pipeline?.releaseMic();
  state = createIdleState();       // ← MUST come after all resets (see main.ts lines 273-278)
}
```

### Chinese UI strings (constants, English comments)
**Source:** `src/ui/status.ts` lines 14-19, `index.html` lines 28, 34, 38
**Apply to:** `src/ui/reference-tone.ts` / `src/ui/note-selector.ts` (button labels), `src/ui/feedback-color.ts#centsToLabel` (准 / 偏高 / 偏低), `index.html` Phase 3 additions.
**Convention:** user-visible text is Chinese (就绪 / 采集中 / 已停止 / 播放参考音 / 停止参考音 / 准 / 偏高 / 偏低). Identifiers and code comments stay English. Note names (C4, F#5) and units (Hz) are language-neutral.

### Test inlining (NO shared helpers/, `vi.fn` for mocked deps)
**Source:** `tests/pitch-engine.test.ts` lines 24-50 (inline `makeSine`/`makeFrame`), `tests/ring-buffer.test.ts` lines 22-27 (inline `frame`), `tests/release.test.ts` lines 22-30 (inline `makeCounters` + `vi.fn`).
**Apply to:** all 5 new Phase 3 test files + the pitch-readout extension.
**Convention:** each test file inlines its own tiny helpers at the top (`makePitchResult`, `makeMockAudioContext`, `makeEl`). Do NOT create `tests/helpers/` unless the planner explicitly decides the mock surface is too large to inline (RESEARCH §Validation §1028 leaves this optional). Pure-fn tests use the default vitest environment; data-structure tests use `// @vitest-environment node` (mirror `tests/ring-buffer.test.ts` line 1); mocked-dep tests use `vi.fn()` (mirror `tests/release.test.ts`).

### Privacy: never log raw audio samples (T-01-08 / T-02-05)
**Source:** `src/audio/pitch/pitch-engine.ts` lines 27-30, `src/ui/pitch-readout.ts` lines 13-16
**Apply to:** `src/ui/reference-tone.ts` (logs only frequencies), `src/main.ts` Phase 3 wiring.
**Convention:** log only derived scalars (Hz, clarity, cents, frequencies, timing deltas). Never log the 2048-sample window, never log `frame.samples`. The reference-tone factory logs note names + frequencies, never user audio.

---

## No Analog Found

| File | Role | Data Flow | Reason |
|------|------|-----------|--------|
| (none) | — | — | Every Phase 3 file has a strong same-role/same-data-flow analog in the codebase. The Canvas driver (`pitch-curve.ts`) is the only DOM→Canvas migration, but the driver-class lifecycle (constructor stores ref, writer, reset) carries over exactly from `level-bar.ts`; the rendering specifics come from RESEARCH §Pattern 1 §296-371 (the worked Canvas example). The reference-tone factory is the only closure-over-Web-Audio-resources pattern, but `release.ts` is the exact closure-over-mutable-state template. |

---

## Metadata

**Analog search scope:**
- `src/audio/**/*.ts` (Phase 1 + 2 audio modules)
- `src/ui/**/*.ts` (Phase 1 + 2 UI drivers)
- `src/main.ts` (integration point)
- `tests/**/*.ts` (Phase 1 + 2 test conventions)
- `index.html` (markup conventions)
- `.planning/phases/03-visualization-feedback/03-CONTEXT.md` (file list implied by D-01..D-12)
- `.planning/phases/03-visualization-feedback/03-RESEARCH.md` §108 Architectural Responsibility Map, §262 Recommended Project Structure, §296-629 Pattern 1-4 + Code Examples (the worked examples are themselves the secondary analog for the Canvas/Web-Audio specifics)

**Files scanned:** 16 source/test/markup files (`pitch-utils.ts`, `ring-buffer.ts`, `pitch-engine.ts`, `rms.ts`, `level-bar.ts`, `pitch-readout.ts`, `release.ts`, `audio-pipeline.ts`, `main.ts`, `status.ts`, `index.html`, `rms.test.ts`, `ring-buffer.test.ts`, `pitch-utils.test.ts`, `release.test.ts`, `pitch-engine.test.ts`).

**Pattern extraction date:** 2026-07-04

**Open planner decision (flagged above):** the Phase 1 `AudioPipelineHandle` does not currently expose the `AudioContext` (only `sampleRate`/`frameQueue`/`stream`). The Phase 3 redraw needs `AudioContext.currentTime` for the time-axis `nowTime` and `ReferenceToneControl` needs the `AudioContext` to host the Oscillator. Two options: (a) extend `AudioPipelineHandle` to expose `ctx`, or (b) derive `nowTime` from `performance.now()/1000` and create a separate gesture-anchored reference-tone AudioContext. This is a planner decision; the analog for option (a) is to extend the existing `AudioPipelineHandle` interface (`src/audio/audio-pipeline.ts` lines 39-49).
