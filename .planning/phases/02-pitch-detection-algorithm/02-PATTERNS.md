# Phase 2: 音高检测算法（Pitch-Detection Algorithm）- Pattern Map

**Mapped:** 2026-06-30
**Files analyzed:** 9 new + 1 modified
**Analogs found:** 9 / 9 (every new file has at least a structural precedent in Phase 1)

Phase 2 is "greenfield-ish": all new files live in the empty `src/audio/pitch/` directory, but every one has a close structural analog in the Phase 1 codebase. The Phase 1 conventions to carry forward (verified this session in `package.json`, `tsconfig.json`, `vitest.config.ts`, `.claude/CLAUDE.md`, and the source files):

- **ESM-only.** `package.json` has `"type": "module"`. All imports use the `import ... from '...'` form (named exports, no `require`). pitchy v4 is ESM-only and "Works in Vite without config" — no special Vite config needed.
- **TS strict.** `tsconfig.json`: `strict`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`, `noUncheckedSideEffectImports`, `exactOptionalPropertyTypes: false`, `moduleResolution: "bundler"`, `allowImportingTsExtensions: true`, `isolatedModules: true`. New files MUST use explicit types, must not leave unused params (prefix with `_` if intentionally unused — see `_outputs`/`_parameters` in `rms-source-processor.ts`, `_levelBar` in `main.ts`).
- **Private class fields.** `AudioPipeline` and `LevelBar` both use TC39 `#field` private state (not `_field` or TS `private`). `PitchDetectorEngine` should follow `#detector`, `#buffer`, etc. (this matches RESEARCH.md Pattern 1 verbatim).
- **Pure-fn DSP convention.** Phase 1 isolates every stateless DSP helper as a top-level exported function in its own zero-dependency module (`rms.ts`). `pitch-utils.ts` and `ring-buffer.ts` follow this exactly.
- **Comments are English; user-facing UI strings are Chinese.** `status.ts` enforces this. The Phase 2 DOM readout, if any, must use Chinese status text (or note names which are language-neutral).
- **`requestAnimationFrame`, never `setInterval`** (CF-05). The detector rides the existing `startRafLoop` tick — no second rAF loop.
- **Never hardcode sample rate** (CF-03 / CLAUDE.md "Version Compatibility"). Read `handle.sampleRate` once at engine construction and store it on the engine.
- **Tests run in the `node` environment by default** (`vitest.config.ts` `environment: 'node'`); Web-Audio-dependent tests pin `// @vitest-environment node` + `describe.skipIf(!hasOfflineAudioContext)`. Phase 2's pure-detector tests need NEITHER jsdom NOR OfflineAudioContext.

---

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|-------------------|------|-----------|----------------|---------------|
| `src/audio/pitch/ring-buffer.ts` | utility (data structure) | streaming (append) / transform (snapshot) | `src/audio/rms.ts` (pure-fn DSP module) + `src/audio/release.ts` (stateful pure factory) | exact-pattern (pure, zero-dep, unit-testable) |
| `src/audio/pitch/pitch-utils.ts` | utility (pure fns) | transform | `src/audio/rms.ts` | exact (pure-fn DSP module) |
| `src/audio/pitch/pitch-engine.ts` | service / engine (stateful) | event-driven (push → onResult) + streaming (ring buffer) | `src/audio/audio-pipeline.ts` (stateful class, `#` fields, `setReleaseHooks`/reset hook) | role-match (stateful engine with release lifecycle) |
| `src/main.ts` (MODIFIED) | controller / wiring | request-response (rAF tick) | itself (`startRafLoop`) + `level-bar.ts` wiring | exact (the single integration point) |
| `tests/ring-buffer.test.ts` | test | unit (pure fn) | `tests/rms.test.ts` + `tests/release.test.ts` (stub/counter style for state) | exact |
| `tests/pitch-utils.test.ts` | test | unit (pure fn) | `tests/rms.test.ts` | exact (pure-fn DSP test) |
| `tests/pitch-engine.test.ts` | test | unit (offline, pure) | `tests/rms.test.ts` (assert shape) + `tests/worklet-offline.test.ts` (drive input → collect output) | role-match |
| `tests/pitch-corpus.test.ts` | test | batch (corpus) + transform (score) | `tests/rms.test.ts` (`toBeCloseTo(.,6)`) + `tests/release.test.ts` (aggregate counters) | role-match |
| `tests/load-wav.ts` (helper, optional) + `tests/wav.test.ts` | utility + test | file-I/O (WAV parse) → transform | `tests/worklet-offline.test.ts` (binary-ish data handling) | partial (no exact WAV precedent; closest is the offline-render data-collection shape) |
| DOM proof-of-life readout (in `main.ts` or a new `src/ui/pitch-readout.ts`) | component (DOM driver) | request-response (rAF tick) | `src/ui/level-bar.ts` (DOM driver class) | exact |

**Note on `pitch-engine.ts` "data flow":** RESEARCH.md D-02 deliberately models the engine as `push(frame) → onResult(...)` to mirror the future AudioWorklet `process() → port.postMessage()` shape. The dominant flow is **event-driven** (callback emission), backed by a **streaming** ring buffer. There is no exact Phase 1 precedent for a push/emit class, but `AudioPipeline`'s stateful-engine-with-release-hook shape is the closest structural match.

---

## Pattern Assignments

### `src/audio/pitch/ring-buffer.ts` (utility — data structure, streaming/transform)

**Analog:** `src/audio/rms.ts` (module shape / pure-fn convention) and `src/audio/release.ts` (a module that owns mutable state behind a clean public surface, factory-closed).

**Why:** RESEARCH.md "Don't Hand-Roll" specifies a "fixed-capacity `RingBuffer` class (pure, tested)" — the only existing module that pairs *small* + *pure-ish (factory-closed mutable state)* + *zero npm deps* + *trivially unit-testable with stub counters* is `release.ts`. The module-level JSDoc + "design note" header convention comes from `rms.ts`.

**Module header convention to copy** (`src/audio/rms.ts` lines 1-9):
```typescript
// src/audio/rms.ts
// Pure RMS helpers for the Phase 1 level-meter proof-of-life (D-01).
// These are intentionally dependency-free and trivially unit-testable.
//
// Design note: RMS is computed on the MAIN thread in Phase 1, not inside the
// AudioWorklet. This keeps the worklet trivially simple (copy + postMessage)
// and lets Phase 2 reuse the same raw-frame stream for MPM detection without
// changing the wire format. See RESEARCH §Frame Data Contract.
```
→ `ring-buffer.ts` should open with the same style: a one-line purpose, a "dependency-free and unit-testable" note, and a design-note paragraph citing RESEARCH §Don't Hand-Roll ("`shift()` is O(n); the audio path needs O(1) append").

**Factory-closed mutable-state pattern** (`src/audio/release.ts` lines 63-94) — the precedent for owning a mutable cell behind a clean public surface:
```typescript
export function createReleaseMic(actions: ReleaseActions): () => void {
  // The single idempotency guard. Closed over by the returned closure.
  // `let` (not const) — this is the one mutable cell the factory owns.
  let released = false;

  return function releaseMic(): void {
    if (released) return;
    released = true;
    // ... fixed-order action invocation ...
  };
}
```
→ `RingBuffer` may be either a class (matching `LevelBar` / `AudioPipeline` `#field` style) or a factory returning `{ append, isFull, snapshotInto, clear }`. RESEARCH.md Pattern 1 writes `new RingBuffer(windowSize)`, so prefer a **class** with `#` private fields (head/tail indices, the backing `Float32Array`). The mutable indices are the analog of `release.ts`'s `let released`.

**Pure-FN Math signature convention** (`src/audio/rms.ts` lines 16-26) — the style for every public method (explicit param types, JSDoc, bounded-return contract):
```typescript
/**
 * Compute the root-mean-square of a block of mono PCM samples.
 *
 * @param samples mono Float32Array, values nominally in [-1, 1]
 * @returns RMS amplitude in [0, 1] for bounded input; 0 for an empty buffer
 */
export function computeRMS(samples: Float32Array): number {
  const n = samples.length;
  if (n === 0) return 0;
  // ... loop ...
}
```
→ Each `RingBuffer` method (`append`, `isFull`, `snapshotInto`, `clear`) gets a JSDoc with `@param`/`@returns` and an explicit empty/edge-case return. The `if (n === 0) return 0` guard pattern is the precedent for `append` on an empty `Float32Array` (no-op, not a throw).

**Critical correctness rule (RESEARCH.md Pitfall 2):** `snapshotInto` MUST produce a `Float32Array` of EXACTLY `windowSize` length — pitchy's `findPitch` throws otherwise. Assert `windowSize % 128 === 0` in the constructor (2048/128 = 16). This is the analog of `release.ts`'s `ACTION_ORDER` invariant: a fixed, documented invariant enforced by construction and covered by a unit test.

---

### `src/audio/pitch/pitch-utils.ts` (utility — pure fns, transform)

**Analog:** `src/audio/rms.ts` (EXACT match: a pure-fn DSP helper module).

**Why:** RESEARCH.md "Don't Hand-Roll" explicitly says "A tiny pure-fn `pitch-utils.ts` (tested)" modeled on the Phase 1 `rms.ts` convention. The functions (`centsOffNearest`, `centsOffTarget`, `isOctaveError`, `frequencyToNoteName`) are stateless numeric transforms — identical in spirit to `computeRMS` / `rmsToLevel`.

**Module template to copy verbatim in shape** (`src/audio/rms.ts` full file, 40 lines):
```typescript
// src/audio/rms.ts
// Pure RMS helpers ... dependency-free and trivially unit-testable.
// [design note paragraph]

/** constant or exported fn with JSDoc */
export function computeRMS(samples: Float32Array): number { /* ... */ }

/**
 * Map an RMS amplitude ... to a 0..1 level ...
 * NOTE: callers guarantee rms >= 0 ...
 */
export function rmsToLevel(rms: number): number {
  return Math.min(1, rms * 4);
}
```
→ `pitch-utils.ts` should: open with the same header (purpose line + "dependency-free and unit-testable" + design note citing RESEARCH §Don't Hand-Roll), declare the `A4 = 440` reference as a module-local `const` (like `rms.ts` would for tunable constants), export each helper with JSDoc stating the return contract (e.g. "∈ (-50, +50]").

**Note-name convention to follow:** RESEARCH.md gives the exact function bodies:
```typescript
const A4 = 440;
export function centsOffNearest(f0: number): number {
  const semitones = 12 * Math.log2(f0 / A4);
  const fractional = semitones - Math.round(semitones);
  return fractional * 100;
}
export function centsOffTarget(f0: number, target: number): number {
  return 1200 * Math.log2(f0 / target);
}
export function isOctaveError(detected: number, truth: number, tol = 0.02): boolean {
  const near = (a: number, b: number) => Math.abs(a - b) / b <= tol;
  return near(detected, 2 * truth) || near(detected, 0.5 * truth);
}
```
`frequencyToNoteName` has NO Phase 1 analog — derive from the same `12 * Math.log2(f/A4)` math and isolate it here. The default-arg style (`tol = 0.02`) is a TS-idiom that Phase 1 hasn't needed yet but is fine under `strict`.

**No analog for** the `isOctaveError` scorer itself, but the *shape* (a boolean-returning classifier over numbers) follows the same "pure fn, JSDoc'd return contract" rule.

---

### `src/audio/pitch/pitch-engine.ts` (service / engine — stateful, event-driven)

**Analog:** `src/audio/audio-pipeline.ts` (stateful engine class with `#` private fields, a clean handle/options interface, and an explicit reset/release hook).

**Why:** This is THE Phase 2 detector (RESEARCH.md Pattern 1). It is a stateful class that (a) owns mutable resources (a ring buffer + a reused pitchy detector), (b) exposes a small typed surface, and (c) needs its state cleared on release. `AudioPipeline` is the only Phase 1 class with all three properties. There is no exact push/emit precedent, but the structural skeleton — interface → class with `#` fields → constructor wiring → release hook — maps 1:1.

**Interface + options-object pattern** (`src/audio/audio-pipeline.ts` lines 38-61):
```typescript
/** Handle returned by AudioPipeline.start(); consumed by the UI wiring. */
export interface AudioPipelineHandle {
  readonly sampleRate: number;
  readonly frameQueue: FrameMessage[];
  readonly stream: MediaStream;
}

export interface ReleaseHooks {
  cancelRaf: () => void;
  resetBar: () => void;
}
```
→ Define `PitchResult` and `PitchDetectorEngineOptions` as exported `interface`s at the top of `pitch-engine.ts`, mirroring this shape. `PitchResult` is the Phase-2 analog of `FrameMessage` (a small typed contract carrying `number` fields + a JSDoc per field — see `frame-types.ts` lines 12-20).

**Contract-definition convention** (`src/audio/frame-types.ts` lines 12-20) — copy this JSDoc-per-field style for `PitchResult`:
```typescript
export interface FrameMessage {
  type: 'frame';
  /** mono PCM samples for one render quantum (128 at 44.1/48kHz) */
  samples: Float32Array;
  /** AudioWorkletGlobalScope.currentTime at the quantum this frame came from */
  time: number;
  /** ctx.sampleRate read at AudioContext construction (never hardcoded — CF-04) */
  sampleRate: number;
}
```
→ `PitchResult { pitch: number; clarity: number; time: number }` with a one-line `/** ... */` per field (RESEARCH.md Pattern 1 already drafts these).

**Stateful class with `#` private fields** (`src/audio/audio-pipeline.ts` lines 173-186):
```typescript
// ---- Private state ---------------------------------------------------------
// Audio-side refs (set on start, nulled on release).
#ctx: AudioContext | null = null;
#source: MediaStreamAudioSourceNode | null = null;
#node: AudioWorkletNode | null = null;
#stream: MediaStream | null = null;
// UI-side hooks (set via setReleaseHooks after a successful start).
#releaseHooks: ReleaseHooks | null = null;
```
→ `PitchDetectorEngine` uses `#detector`, `#buffer`, `#window`, `#threshold`, `#sampleRate`, `#onResult` (RESEARCH.md Pattern 1 lines 230-235). Note `AudioPipeline` nulls refs on release; the engine's `reset()` analog is `this.#buffer.clear()` — keep it that simple (the pitchy detector and the `Float32Array(2048)` snapshot target are reusable, no need to null them).

**Constructor + sample-rate-from-handle pattern** (`src/audio/audio-pipeline.ts` lines 93-96):
```typescript
// CF-04: read ctx.sampleRate HERE and carry it in every frame message.
const ctx = new AudioContext();
const sampleRate = ctx.sampleRate; // never hardcode 44100
```
→ The engine MUST receive `sampleRate` via `PitchDetectorEngineOptions.sampleRate` (REQUIRED, not optional — RESEARCH.md Pattern 1 line 226) sourced from `handle.sampleRate`. This is the CF-03 invariant carried into the detector. Add the same `// never hardcode 44100` comment.

**Release/reset hook pattern** (`src/audio/audio-pipeline.ts` lines 169-171):
```typescript
setReleaseHooks(hooks: ReleaseHooks): void {
  this.#releaseHooks = hooks;
}
```
→ The engine exposes `reset(): void` (RESEARCH.md Pattern 1 line 256). `main.ts` calls `engine.reset()` from inside the existing release path. The cleanest integration (see the `src/main.ts` assignment below) is to add a `resetDetector` callback into the existing `ReleaseHooks`-style wiring — do NOT invent a second lifecycle system.

**pitchy instantiation (no Phase 1 analog — first npm import in DSP path)** — RESEARCH.md Pattern 1 lines 237-257 is the copy-ready body:
```typescript
constructor(opts: PitchDetectorEngineOptions) {
  const windowSize = opts.windowSize ?? 2048;
  this.#detector = PitchDetector.forFloat32Array(windowSize);
  this.#buffer = new RingBuffer(windowSize);
  this.#window = new Float32Array(windowSize);
  this.#threshold = opts.clarityThreshold ?? 0.9;
  this.#sampleRate = opts.sampleRate;
  this.#onResult = opts.onResult;
}

push(frame: FrameMessage): void {
  this.#buffer.append(frame.samples);
  if (!this.#buffer.isFull()) return;
  this.#buffer.snapshotInto(this.#window);
  const [pitch, clarity] = this.#detector.findPitch(this.#window, this.#sampleRate);
  this.#onResult(clarity >= this.#threshold ? { pitch, clarity, time: frame.time } : null);
}

reset(): void { this.#buffer.clear(); }
```
**Imports** (the only new external import in Phase 2; pitchy is ESM-only and needs no Vite config):
```typescript
import { PitchDetector } from 'pitchy';
import type { FrameMessage } from '../frame-types';
import { RingBuffer } from './ring-buffer';
```
Note: `import type { FrameMessage }` uses the `import type` form (consistent with `audio-pipeline.ts` line 32). The relative path `../frame-types` resolves because `pitch/` sits one level under `audio/`.

**Error/defensive pattern to copy** (`src/audio/release.ts` lines 79-91 — per-action try/catch so one throw doesn't skip the rest):
```typescript
for (const key of ACTION_ORDER) {
  const action = actions[key];
  if (typeof action !== 'function') continue;
  try {
    void action();
  } catch (err) {
    console.warn(`[release] cleanup action "${key}" threw ...`, err);
  }
}
```
→ RESEARCH.md Pitfall 2 / Security §V7: `findPitch` can throw on wrong input length. The rAF tick must not crash on a single bad frame. EITHER guarantee length by construction (preferred — pre-allocated `Float32Array(windowSize)` + `isFull()` check) OR wrap the `findPitch` call in try/catch using this same `console.warn` pattern. Prefer guarantee-by-construction (the ring-buffer `windowSize % 128 === 0` assertion makes a throw impossible).

---

### `src/main.ts` (MODIFIED — controller / wiring, request-response)

**Analog:** itself — specifically the `startRafLoop` tick (lines 78-98) and the `startCapture` release-hook registration (lines 133-136).

**Why:** RESEARCH.md Pattern 2 + CONTEXT.md "Integration Points": the rAF tick is the SINGLE integration point. Phase 2 extends the `while (queue.length > 0)` body and registers one more release hook. No new loop, no new lifecycle system.

**The exact code to extend** (`src/main.ts` lines 78-98):
```typescript
function startRafLoop(handle: AudioPipelineHandle, levelBar: LevelBar): number {
  const tick = () => {
    let latestRms = 0;
    let sawFrame = false;
    const queue = handle.frameQueue;
    while (queue.length > 0) {
      const frame = queue.shift();
      if (frame) {
        latestRms = computeRMS(frame.samples);
        sawFrame = true;
      }
    }
    if (sawFrame) {
      levelBar.setLevel(rmsToLevel(latestRms));
    }
    state.rafId = requestAnimationFrame(tick);
  };
  return requestAnimationFrame(tick);
}
```
→ RESEARCH.md Pattern 2 (lines 266-282) shows the precise extension: add `engine.push(frame);` inside the `if (frame)` block, after `computeRMS`. The engine's `onResult` is registered once at construction (Phase 2: `console.log` + a DOM text update). The shape of the tick is otherwise unchanged.

**Release-hook registration pattern to extend** (`src/main.ts` lines 133-136):
```typescript
pipeline.setReleaseHooks({
  cancelRaf: cancelRafLoop,
  resetBar: () => levelBar.reset(),
});
```
→ Two integration options for `engine.reset()`:
1. **Preferred (smallest diff):** call `engine.reset()` directly inside `cancelRafLoop` (defined at `main.ts` lines 100-105) or alongside it — both fire on every release. Keeps the existing `ReleaseHooks` interface unchanged.
2. **Alternative (matches the `setReleaseHooks` pattern):** extend `ReleaseHooks` in `audio-pipeline.ts` with an optional `resetDetector?: () => void` field and add a `resetDetector` action to `release.ts`'s `ReleaseActions` + `ACTION_ORDER` (between `cancelRaf` and `resetBar`). This is more invasive (touches three Phase 1 files) — only do this if the planner wants the release ordering explicitly documented.

Recommendation: **Option 1.** It keeps Phase 1 files unchanged and matches how `cancelRafLoop`/`levelBar.reset()` already wrap state resets. The `ReleaseHooks` interface can stay as-is.

**State-object pattern** (`src/main.ts` lines 34-44) — if the engine needs to persist across ticks:
```typescript
interface AppState {
  pipeline: AudioPipeline | null;
  handle: AudioPipelineHandle | null;
  rafId: number | null;
}
function createIdleState(): AppState {
  return { pipeline: null, handle: null, rafId: null };
}
let state: AppState = createIdleState();
```
→ Add `engine: PitchDetectorEngine | null` to `AppState` and null it in `createIdleState()` / `fullReset()`. The engine is constructed inside `startCapture` (after `pipeline.start()` returns the handle, so `handle.sampleRate` is available) — the same place `LevelBar` is wired.

---

### DOM proof-of-life readout — `src/ui/pitch-readout.ts` (component / DOM driver, request-response)

**Analog:** `src/ui/level-bar.ts` (EXACT match: a DOM driver class with a `#fill` private field, a `setLevel(level)` writer, and a `reset()` method; driven from the rAF tick, never from `onmessage`).

**Why:** CONTEXT.md "Specifics" asks for a minimal real-time pitch text display ("C4 · 262Hz · ✓") as the Phase 2 proof-of-life upgrade over the RMS bar. `LevelBar` is the precise structural analog: a tiny class wrapping one DOM element, with one writer method called from the rAF tick and a `reset()` called on release. (Per RESEARCH.md Open Question 2, keep Phase 2 to a bare Hz text; the note-name + octave + checkmark is Phase 3 VIS-02 — so the simplest Phase 2 version is a Hz-only readout.)

**Copy the whole class shape** (`src/ui/level-bar.ts` lines 10-34):
```typescript
const MAX_PERCENT = 100;
const MIN_PERCENT = 0;

export class LevelBar {
  readonly #fill: HTMLElement;

  constructor(fill: HTMLElement) {
    this.#fill = fill;
  }

  /**
   * Set the bar fill level.
   * @param level RMS amplitude mapped to 0..1 (see rmsToLevel)
   */
  setLevel(level: number): void {
    const clamped = Math.max(0, Math.min(1, level));
    const percent = clamped * MAX_PERCENT;
    this.#fill.style.width = `${percent.toFixed(1)}%`;
  }

  /** Reset the bar to empty (used on stop). */
  reset(): void {
    this.#fill.style.width = `${MIN_PERCENT}%`;
  }
}
```
→ `PitchReadout` mirrors this: `readonly #el: HTMLElement`, constructor takes the element, a writer (e.g. `setPitch(result: PitchResult | null)` that writes `this.#el.textContent = ...` or a placeholder when `null` — D-04), and a `reset()` that clears to a placeholder. The clamping/`toFixed` formatting in `setLevel` is the precedent for formatting the Hz value in the readout.

**Header-comment convention to copy** (`src/ui/level-bar.ts` lines 1-8):
```typescript
// src/ui/level-bar.ts — DOM RMS level bar driver (D-01).
//
// Per D-01 the Phase 1 proof-of-life bar is a plain DOM element — no 2D
// drawing surface is used this phase (that belongs to Phase 3 visualization).
// ...
// Callers MUST drive this from a requestAnimationFrame tick that drains the
// pipeline frameQueue (RESEARCH §Pitfall 5 — never write to the DOM inside
// port.onmessage; never use setInterval — CF-05).
```
→ `pitch-readout.ts` opens with the same shape: cite D-02/D-04 (clarity gate, emit null), and repeat the "MUST drive from rAF tick, never from `onResult` synchronously inside `onmessage`" warning — actually the engine's `onResult` IS called from the rAF tick (inside `push`, inside the `while` drain), so a direct `setPitch` call from `onResult` is safe. Still, document the rAF-tick-only rule for consistency.

**Status-text language convention** (`src/ui/status.ts` lines 14-32) — if the readout shows any non-numeric status (e.g. "—" for unvoiced, or a Chinese label), use Chinese strings per the project rule ("user-facing UI stays in Chinese"). Note names (C4, D4) and Hz are language-neutral and fine as-is.

**Alternatively** (even smaller diff): skip the new file and write the readout inline in `main.ts` via a captured `HTMLElement` ref + `setStatus`-style setter (reusing `src/ui/status.ts`'s `setStatus(element, text)` directly). This is the minimal-footprint option if the planner wants zero new UI files in Phase 2.

---

### `tests/ring-buffer.test.ts` (test — unit, pure)

**Analog:** `tests/rms.test.ts` (pure-fn assertions) + `tests/release.test.ts` (stateful object tested with stub counters / ordered-event capture).

**Why:** The ring buffer has both pure outputs (length, `isFull`) and mutable-state behavior (fill ordering, wraparound). `rms.test.ts` is the pure-assertion template; `release.test.ts` shows how Phase 1 tests a stateful object by driving a sequence and asserting on collected output / counters.

**Test-file header convention** (`tests/rms.test.ts` lines 1-2 + `tests/release.test.ts` lines 1-17):
```typescript
import { describe, it, expect } from 'vitest';
import { computeRMS, rmsToLevel } from '../src/audio/rms';
```
and
```typescript
// @vitest-environment node
//
// tests/release.test.ts — Wave 0 unit tests for the idempotent releaseMic factory.
//
// Per VALIDATION.md §Wave 0 Requirements ... covers AUDIO-06 / D-04 ...
// [load-bearing pitfall citation]
```
→ `ring-buffer.test.ts` opens with a `// @vitest-environment node` line (matches the project default but is explicit in every Phase 1 test that touches real `Float32Array`), a purpose paragraph citing RESEARCH Pitfall 2 (exact-`windowSize` snapshot) + "Don't Hand-Roll" (`shift()` is O(n)), then `import { describe, it, expect } from 'vitest'` + the relative import `../src/audio/pitch/ring-buffer`.

**Float assertion convention** (`tests/rms.test.ts` lines 13-15, 42-44):
```typescript
it('returns 0.5 for a DC signal of 0.5', () => {
  expect(computeRMS(new Float32Array([0.5, 0.5, 0.5, 0.5]))).toBeCloseTo(0.5, 6);
});
```
→ For snapshot float comparisons use `toBeCloseTo(value, 6)` (6 decimal places — Phase 1's DSP float standard). For exact-length / boolean checks use `toBe(n)` / `toBe(true)`.

**Stateful-object test pattern** (`tests/release.test.ts` lines 44-71 — drive a sequence, assert on collected order):
```typescript
it('invokes actions in declaration order: stop -> disconnect -> close -> cancelRaf -> resetBar', () => {
  const order: string[] = [];
  const releaseMic = createReleaseMic({
    stop: () => { order.push('stop'); },
    // ...
  });
  releaseMic();
  expect(order).toEqual(['stop', 'disconnect', 'close', 'cancelRaf', 'resetBar']);
});
```
→ Use the same "drive N appends, then collect the snapshot into an array, then `expect(snapshot).toEqual([...])`" shape to verify ring-buffer fill ordering and wraparound (e.g. append 16×128 = 2048, assert the snapshot equals the input order; append a 17th frame, assert the oldest frame wrapped out).

**Edge-case coverage convention** (`tests/rms.test.ts` lines 17-19 — empty input):
```typescript
it('returns 0 for an empty Float32Array', () => {
  expect(computeRMS(new Float32Array(0))).toBe(0);
});
```
→ Cover: empty append (no-op), partial fill (`isFull()` false), exact-fill boundary (the 16th 128-frame → `isFull()` flips true), overflow (17th frame wraps), and `snapshotInto` always producing exactly `windowSize` length.

---

### `tests/pitch-utils.test.ts` (test — unit, pure)

**Analog:** `tests/rms.test.ts` (EXACT match: pure-fn DSP assertions with `toBeCloseTo(.,6)`).

**Why:** Every `pitch-utils.ts` function is a stateless numeric transform — the same test shape as `rms.test.ts`'s `computeRMS` / `rmsToLevel` cases.

**Copy the structure** (`tests/rms.test.ts` lines 1-49): one `describe` block per exported function, `it` cases for typical value + edge cases + bounded-range invariant. Examples to mirror:
```typescript
describe('centsOffNearest', () => {
  it('returns ~0 for A4=440Hz (exactly on a semitone)', () => {
    expect(centsOffNearest(440)).toBeCloseTo(0, 6);
  });
  it('returns a value in (-50, +50]', () => { /* bounded-range check like rms.test.ts lines 21-27 */ });
});
describe('isOctaveError', () => {
  it('classifies a 2x misread as an octave error', () => {
    expect(isOctaveError(522, 261)).toBe(true);
  });
  it('classifies an on-pitch detection as NOT an octave error', () => {
    expect(isOctaveError(262, 261)).toBe(false);
  });
});
```
Use `toBeCloseTo(., 6)` for cents (floats), `toBe(true/false)` for the `isOctaveError` classifier (boolean).

**No `// @vitest-environment node` strictness required** — `rms.test.ts` does NOT have the directive (it relies on the `vitest.config.ts` default `environment: 'node'`). Match that: omit the directive for pure-fn tests, add it only for tests touching Web Audio (see `pitch-engine.test.ts` below if OfflineAudioContext is used — though RESEARCH.md says the pure-detector tests need NEITHER).

---

### `tests/pitch-engine.test.ts` (test — unit, offline, pure)

**Analog:** `tests/rms.test.ts` (assert on output shape/values) + `tests/worklet-offline.test.ts` (drive an input stream → collect emitted outputs into an array).

**Why:** The engine consumes a plain `FrameMessage`/`Float32Array` directly — no AudioContext needed for the core tests (RESEARCH.md §Validation Architecture). The test synthesizes a sine, feeds it in 128-sample chunks, and asserts on the collected `onResult` emissions. The "drive input → collect output" shape comes from `worklet-offline.test.ts`'s `render()` helper; the float assertions come from `rms.test.ts`.

**Drive-and-collect pattern** (`tests/worklet-offline.test.ts` lines 30-75):
```typescript
type CollectedFrame = { samples: Float32Array; time: number; sampleRate: number; };

async function render(channelCount, quanta, sampleRate, offset): Promise<{ frames: CollectedFrame[]; ctxSampleRate: number }> {
  // ... build graph, collect into `frames` via onmessage ...
  return { frames, ctxSampleRate: sampleRate };
}
```
→ The Phase 2 analog is `detectOffline(engine, signal, sampleRate)` (RESEARCH.md "Code Examples" lines 429-441) — a synchronous helper that pushes 128-sample subarrays and collects `onResult` emissions into an array. Reuse the `CollectedFrame`-style local type: `type Collected = (PitchResult | null)[]`.

**`describe.skipIf` guard convention** — ONLY if the test uses OfflineAudioContext (`tests/worklet-offline.test.ts` lines 23-29):
```typescript
const hasOfflineAudioContext: boolean =
  typeof (globalThis as unknown as { OfflineAudioContext?: unknown }).OfflineAudioContext !== 'undefined';

describe.skipIf(!hasOfflineAudioContext)('...', () => { ... });
```
→ RESEARCH.md is explicit: the pure-detector tests need NONE of this. Only an optional real-AudioWorklet→engine integration test would reuse it. **Default: omit the guard for `pitch-engine.test.ts`.** The synthesized-sine path is pure TS.

**Synthesize-sine input** (RESEARCH.md "Code Examples" lines 415-421) — `makeSine(freq, sampleRate, durationSec, amp)` produces the `Float32Array` input; chunk it into 128-sample `FrameMessage`s. Assert `results.filter(r => r).every(r => Math.abs(r.pitch - freq) <= tol)` and `results.filter(r => r).every(r => r.clarity >= 0.9)`.

**No-OfflineAudioContext-needed note to put in the file header** — cite RESEARCH.md §Validation Architecture ("Phase 2's detector needs NEITHER jsdom NOR OfflineAudioContext for the core tests — the engine consumes a plain `Float32Array` / `FrameMessage` directly").

---

### `tests/pitch-corpus.test.ts` (test — batch corpus + scoring)

**Analog:** `tests/rms.test.ts` (`toBeCloseTo(.,6)` for per-frame pitch) + `tests/release.test.ts` (aggregate counters — the octave-error RATE is a count/total fraction, exactly the "count invocations, assert on the ratio" shape).

**Why:** SC2 (RESEARCH.md §Validation Architecture) computes `octave-error rate = octave-error frames / voiced frames` over a corpus of synthesized sines + a sweep. That's an aggregate-fraction assertion — `release.test.ts`'s `expect(counters.stop).toHaveBeenCalledTimes(N)` is the precedent for "count events, assert on the count"; the rate is just `count / total`.

**Aggregate-count pattern** (`tests/release.test.ts` lines 33-42):
```typescript
it('invokes every provided action exactly once on the first call', () => {
  const counters = makeCounters();
  const releaseMic = createReleaseMic(counters);
  releaseMic();
  expect(counters.stop).toHaveBeenCalledTimes(1);
  // ...
});
```
→ The corpus test computes `const octaveErrors = results.filter(r => r && isOctaveError(r.pitch, truth)).length; const voiced = results.filter(r => r).length; expect(octaveErrors / voiced).toBeLessThan(0.05);` — the SC2 ceiling (RESEARCH.md A3: synth < 5%, ≥95% within ±50 cents, flagged ASSUMED for user confirmation).

**Per-frame float assertion** (`tests/rms.test.ts` line 14): `toBeCloseTo(., 6)` for the voiced-frame-within-±50-cents sub-check.

**Corpus data-table shape** (RESEARCH.md §Validation sample corpus lines 540-546) — encode the four frequencies (80, 261.63, 523.25, 1046.50) + sweep + silence as a `describe.each` or an array of `{ freq, label }` cases. vitest's `it.each` / `describe.each` is the idiomatic corpus driver (Phase 1 hasn't needed it, but it's standard vitest and fine under the existing config).

**SC3 sub-case** (RESEARCH.md §SC3): a 10s steady 261Hz sine → assert fraction of `null` results < 5% AND no voiced frame deviates > ±50 cents. Same drive-and-collect helper as `pitch-engine.test.ts` — extract `detectOffline` into a shared `tests/helpers.ts` OR duplicate (Phase 1 has no `tests/helpers.ts` precedent; duplicating the ~10-line helper is acceptable and matches Phase 1's "no premature shared test infra" stance).

---

### `tests/load-wav.ts` + `tests/wav.test.ts` (utility + test — file-I/O/transform, OPTIONAL Wave-1)

**Analog:** `tests/worklet-offline.test.ts` (the only Phase 1 test that handles binary-ish structured data — `Float32Array` from a rendered buffer) — PARTIAL match; there is NO exact WAV-parsing precedent.

**Why:** RESEARCH.md §Validation Architecture (real-voice corpus, D-06) + A4 recommend a hand-rolled ~20-line mono-16-bit-PCM WAV decoder. Phase 1 has no file-reading or byte-header-parsing code. The closest structural precedent is `worklet-offline.test.ts`'s careful handling of a `Float32Array` data buffer with a documented sample-rate contract.

**Data-buffer handling convention** (`tests/worklet-offline.test.ts` lines 82-94 — assert shape + sample-rate contract):
```typescript
it('each emitted frame has shape {type:"frame", samples:Float32Array(128), time:number, sampleRate:number}', async () => {
  const { frames, ctxSampleRate } = await render(1, 2, 44100, 0.5);
  for (const f of frames) {
    expect(f.samples).toBeInstanceOf(Float32Array);
    expect(f.samples.length).toBe(128);
    expect(typeof f.time).toBe('number');
    expect(f.sampleRate).toBe(ctxSampleRate);
  }
});
```
→ `wav.test.ts` asserts the decoder's output contract the same way: `expect(out).toBeInstanceOf(Float32Array)`, `expect(out.length).toBe(expectedSampleCount)`, and `expect(out[0]).toBeCloseTo(expectedFirstSample, 6)` against a known fixture.

**Defensive/`instanceof` guard convention** (`src/audio/frame-types.ts` lines 28-37 — `isFrameMessage`):
```typescript
export function isFrameMessage(data: unknown): data is FrameMessage {
  if (typeof data !== 'object' || data === null) return false;
  const d = data as Record<string, unknown>;
  return (d.type === 'frame' && d.samples instanceof Float32Array && ...);
}
```
→ If `loadWav` validates its input (e.g. checks the WAV "RIFF"/"fmt " chunk tags), follow this `unknown` → narrowed-type-guard style rather than throwing blindly.

**No analog for** reading bytes from disk in vitest/node — Node's `fs.readFileSync` / `new Uint8Array(Buffer)` is standard but new to this project. Keep `load-wav.ts` in `tests/` (not `src/`) since it's test-only tooling, matching RESEARCH.md's framing of it as a corpus-test helper. This file is OPTIONAL (Wave-1 stretch per RESEARCH A4 — if the real-voice WAV isn't recorded in Wave 0, defer it).

---

## Shared Patterns

### Sample-rate threading (CF-03 / CLAUDE.md)
**Source:** `src/audio/audio-pipeline.ts` lines 93-96 (`const sampleRate = ctx.sampleRate; // never hardcode 44100`) carried into every `FrameMessage` (frame-types.ts line 18).
**Apply to:** `pitch-engine.ts` (read `opts.sampleRate` from `handle.sampleRate`, store on the engine, pass to every `findPitch` call), `pitch-corpus.test.ts` (synthesize sines at the SAME sample rate passed to the engine — never assume 44100), `pitch-engine.test.ts` (pass a known `sampleRate` to both `makeSine` and the engine, assert pitch independent of the chosen rate).
```typescript
// audio-pipeline.ts — the canonical "never hardcode" comment to repeat in pitch-engine.ts
const ctx = new AudioContext();
const sampleRate = ctx.sampleRate; // never hardcode 44100
```

### rAF-tick-only DOM writes (CF-05 / RESEARCH §Pitfall 5)
**Source:** `src/ui/level-bar.ts` lines 1-8 (header warning) + `src/main.ts` `startRafLoop` (the ONLY place DOM writes happen).
**Apply to:** the DOM pitch readout (whether `src/ui/pitch-readout.ts` or inline in `main.ts`) — write from inside the rAF tick / `onResult` (which itself fires from inside the rAF drain loop), NEVER from a `setInterval`, NEVER from a second rAF loop.
```typescript
// level-bar.ts header (repeat in pitch-readout.ts):
// Callers MUST drive this from a requestAnimationFrame tick that drains the
// pipeline frameQueue (RESEARCH §Pitfall 5 — never write to the DOM inside
// port.onmessage; never use setInterval — CF-05).
```

### ESM + TS strict + `#` private fields
**Source:** `package.json` (`"type": "module"`), `tsconfig.json` (`strict`, `noUnusedLocals`, `noUnusedParameters`, `isolatedModules`), `src/audio/audio-pipeline.ts` + `src/ui/level-bar.ts` (TC39 `#field` private state).
**Apply to:** ALL new files. Use `import`/`export` (no `require`), explicit types on every param/return, prefix unused params with `_`, use `#` for class-private state (not `_` or `private`). pitchy v4 is ESM-only and works in Vite with no config change.

### Pure-fn DSP module convention
**Source:** `src/audio/rms.ts` (full file — header + JSDoc'd exports + bounded-return contracts + zero deps).
**Apply to:** `pitch-utils.ts` (exact), `ring-buffer.ts` (exact for the pure methods; the class fields are the `release.ts`-style mutable-state analog), `load-wav.ts` (transform fn).
```typescript
// rms.ts — the template every pure-fn DSP file copies:
// 1. Header: purpose + "dependency-free and unit-testable" + design note.
// 2. Each export has JSDoc with @param/@returns + an explicit edge-case return.
```

### Release/reset lifecycle hook
**Source:** `src/audio/audio-pipeline.ts` `setReleaseHooks` (lines 169-171) + `src/audio/release.ts` `createReleaseMic` (idempotent, fixed-order, per-action try/catch).
**Apply to:** `pitch-engine.ts` `reset()` (clear the ring buffer on release so a stale 2048 window doesn't bleed into the next capture — RESEARCH.md §Runtime State Inventory) + `main.ts` wiring (call `engine.reset()` from the existing release path, prefer extending `cancelRafLoop` rather than the `ReleaseHooks` interface).
```typescript
// audio-pipeline.ts — the reset-hook registration pattern:
setReleaseHooks(hooks: ReleaseHooks): void {
  this.#releaseHooks = hooks;
}
// release.ts — the per-action try/catch so one throw doesn't kill the loop:
try { void action(); } catch (err) { console.warn(`[release] ... threw ...`, err); }
```

### Float assertion standard
**Source:** `tests/rms.test.ts` line 14 (`toBeCloseTo(0.5, 6)`) + `tests/worklet-offline.test.ts` line 100 (`toBeCloseTo(0.5, 6)`).
**Apply to:** every DSP-float assertion in `pitch-utils.test.ts`, `pitch-engine.test.ts`, `pitch-corpus.test.ts` — use `toBeCloseTo(value, 6)` (6 decimal places). Use `toBe(n)` only for exact integers/booleans (lengths, counts, `isFull()`).
```typescript
expect(computeRMS(new Float32Array([0.5, 0.5, 0.5, 0.5]))).toBeCloseTo(0.5, 6);
```

### Privacy: never log raw audio
**Source:** `src/audio/audio-pipeline.ts` lines 79, 87-88 ("Do NOT log raw audio samples (T-01-02 — privacy)") + `src/audio/release.ts` lines 85-86 ("only string error messages, never sample buffers").
**Apply to:** `pitch-engine.ts` `onResult` / any `console.log` proof-of-life, and the SC4 `performance.now()` latency probe — log ONLY derived `(Hz, clarity)` values and timing deltas, NEVER `frame.samples` or the 2048-sample `window`.
```typescript
// release.ts lines 85-86 — the rule to repeat in pitch-engine.ts:
// Do NOT log raw audio samples (T-01-08 — privacy: only string error messages,
// never sample buffers).
```

---

## No Analog Found

| File | Role | Data Flow | Reason | Fallback |
|------|------|-----------|--------|----------|
| `src/audio/pitch/pitch-engine.ts` push/emit shape | service | event-driven | No Phase 1 class uses a push→callback-emit model (Phase 1 is pull-based: rAF drains a queue). | RESEARCH.md Pattern 1 (lines 229-257) is the copy-ready body; the *structural skeleton* (interface → `#`-field class → release hook) comes from `AudioPipeline`. |
| `pitchy` npm import | external dependency | n/a | First non-dev npm import in `src/`. Phase 1's `src/audio/` has zero npm imports (the worklet is deliberately dep-free). | RESEARCH.md §Standard Stack + Code Examples — `import { PitchDetector } from 'pitchy'` then `PitchDetector.forFloat32Array(2048).findPitch(window, sampleRate)`. ESM-only, no Vite config needed. |
| `tests/load-wav.ts` WAV byte parsing | utility | file-I/O → transform | No Phase 1 code reads files or parses byte headers. | `worklet-offline.test.ts`'s structured-`Float32Array`-handling + `frame-types.ts`'s `unknown`→narrowed guard are the closest structural precedents. OPTIONAL/Wave-1 (defer if no real-voice WAV recorded). |
| `tests/helpers.ts` shared `detectOffline`/`makeSine` | test utility | transform | Phase 1 has no `tests/helpers.ts` — each test file is self-contained. | Either duplicate the ~10-line helpers in each corpus/engine test (matches Phase 1's "no premature shared test infra") or create the first `tests/helpers.ts`. Recommendation: duplicate. |

Every new file has at least a structural precedent; nothing is truly unprecedented.

---

## Metadata

**Analog search scope:**
- `src/audio/*.ts` (frame-types, audio-pipeline, rms, release, constraints, secure-context)
- `src/audio/worklets/*.ts` (rms-source-processor)
- `src/ui/*.ts` (level-bar, status, secure-context-gate)
- `src/main.ts`
- `tests/*.ts` (rms, release, worklet-offline, constraints, secure-context)
- Config: `package.json`, `tsconfig.json`, `vitest.config.ts`
- `.claude/CLAUDE.md` (stack + "What NOT to Use" + "Version Compatibility")
- `.planning/phases/02-pitch-detection-algorithm/02-CONTEXT.md` + `02-RESEARCH.md`

**Files scanned:** 16 source/test/config files + 2 planning docs.

**Pattern extraction date:** 2026-06-30

**Conventions verified this session** (load-bearing for the planner):
- `package.json`: `"type": "module"` (ESM); no existing runtime deps — `pitchy@4.1.0` will be the FIRST runtime dependency (all current deps are devDependencies).
- `tsconfig.json`: `strict` + `noUnusedParameters` (prefix unused with `_`) + `isolatedModules` (use `import type` for type-only imports, e.g. `FrameMessage`) + `allowImportingTsExtensions` (Phase 1 imports use `.ts?url` / no extension in regular imports — match per-file).
- `vitest.config.ts`: `environment: 'node'`, `include: ['tests/**/*.test.ts']`, `pool: 'forks'`. New test files land in `tests/` and are auto-discovered; no config change needed.
- `npm test` = `vitest run` (CI gate); `npm run test:watch` for dev.
