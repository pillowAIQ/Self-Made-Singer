---
phase: 03-visualization-feedback
plan: 02
subsystem: audio-pitch-vis-end-to-end
tags: [canvas, piano-roll, reference-tone, web-audio, integration, end-to-end, sc5-real-voice]
requires:
  - "Plan 03-01 modules (OctaveSuppressor, PitchResultBuffer, piano-roll, feedback-color, pitch-readout)"
  - "Phase 1 src/audio/audio-pipeline.ts (AudioPipelineHandle)"
  - "Phase 2 src/audio/pitch/pitch-engine.ts (PitchDetectorEngine, PitchResult)"
  - "Phase 2 src/audio/pitch/pitch-utils.ts (centsOffTarget, frequencyToNoteName)"
provides:
  - "src/ui/pitch-curve.ts — PitchCurve Canvas driver (VIS-01/VIS-03)"
  - "src/ui/reference-tone.ts — ReferenceToneControl + noteNameToHz (VIS-05)"
  - "src/audio/audio-pipeline.ts — AudioPipelineHandle.ctx (planner decision)"
  - "src/main.ts — Phase 3 end-to-end wiring (startRafLoop onResult extension, startCapture construction, release path T-02-07 resets, wireReferenceToneControls)"
  - "index.html — canvas + reference-tone controls (D-11)"
  - "tests/pitch-curve.test.ts — VIS-01/VIS-03 mock-ctx assertions"
  - "tests/reference-tone.test.ts — VIS-05 MockAudioContext assertions"
affects:
  - "Phase 4 (Exercise Framework): PitchCurve.setTarget becomes the pluggable TargetProvider consumer; ReferenceToneControl is one possible TargetProvider strategy"
  - "Phase 6 (Mobile/Permission): D-12 worklet-migration trigger — main-thread latency measured here is the baseline"
tech-stack:
  added: []
  patterns:
    - "Canvas 2D driver class (mirror LevelBar: readonly # fields + writer + reset)"
    - "HiDPI resize: floor(rect * dpr) + setTransform(dpr,0,0,dpr,0,0) (MDN canonical)"
    - "Per-segment color via strokeStyle-at-stroke-time (mock records the active strokeStyle on each stroke() call)"
    - "Color-transition sub-path break: each voiced frame's D-06 color lands at its own stroke()"
    - "Closure-over-Web-Audio-resources (mirror release.ts: #osc/#gain mutable cells + idempotency guard)"
    - "Click-free envelope via setTargetAtTime(volume, now, 0.015) + osc.stop(now + 0.05) (Pitfall 4 — alemangui blog)"
    - "TDD RED/GREEN per task (failing test commit → implementation commit)"
key-files:
  created:
    - src/ui/pitch-curve.ts
    - src/ui/reference-tone.ts
    - tests/pitch-curve.test.ts
    - tests/reference-tone.test.ts
  modified:
    - src/audio/audio-pipeline.ts
    - src/main.ts
    - index.html
decisions:
  - "AudioPipelineHandle extended with readonly ctx: AudioContext (planner decision — smallest-diff vs separate reference-only ctx). The reference tone is therefore only available WHILE the mic is ON; D-11's play/stop toggle is gesture-anchored anyway so no autoplay-policy risk. RESEARCH §Open Question A5 (reuse Phase 1 ctx as default) honored."
  - "Per-segment D-06 color implemented as color-transition sub-path breaks: when consecutive voiced frames have different colors (准→偏高→偏低), the curve closes the current sub-path and opens a fresh one. Each frame's color thus appears at its own stroke() — matches the Plan 02 Task 1 behavior assertion ('the LAST strokeStyle assignment before each segment stroke is the expected color'). Visually this produces connected runs of same-color frames with clean breaks at color transitions — the correct tuner-app appearance."
  - "D-11 note-selector subset = 15 natural notes C3..C5 (no sharps/flats). The full chromatic C3..C6 (36 buttons) would clutter the UI; sharps are reachable in a later exercise-mode phase via a TargetProvider that publishes any frequency. Curated for the common practice range."
  - "Reference tone click with no note selected surfaces a status prompt (请先选择一个参考音) instead of throwing. The toggle is initially disabled; startCapture enables it; release path re-disables it (no AudioContext to host an OscillatorNode when the mic is off)."
  - "T-02-07 reset ordering for Phase 3: referenceTone.reset FIRST (its onTargetChange(null) callback routes to pitchCurve.setTarget(null) and MUST hit the still-live pitchCurve), then pitchCurve.reset, then suppressor/buffer/engine. The release.ts `if (released) return;` analog in stopInternal makes the order safe even if referenceTone was already stopped."
metrics:
  duration: 14 min
  tasks: 3
  files: 7
  tests-added: 32
status: complete
---

# Phase 3 Plan 02: Visualization + Feedback End-to-End Summary

Wired the Phase 3 vertical slice — a Canvas 2D scrolling pitch curve on a piano-roll grid with click-free sine reference tone and per-segment accuracy coloring — into the Phase 1/2 audio pipeline. After this plan, a real user can click 开始, sing, watch their pitch scroll right-to-left on a piano-roll grid with their current note name, play a click-free reference tone whose frequency becomes the target line, and watch the curve color green/blue/orange as they sing 准/偏高/偏低 against it. The MVP success criterion "实时音高可视化跑起来" is now user-visible.

## What Was Built

### VIS-01 / VIS-03 — PitchCurve (`src/ui/pitch-curve.ts`)

Canvas 2D driver mirroring LevelBar's lifecycle: readonly `#`-private fields + writer (`redraw`) + `reset`. Three private drawing passes per `redraw`:

1. **Grid (D-02)** — pianoRollLabels for [minNoteMidi, maxNoteMidi] (default C3..C6). Two batched passes: naturals (faint white) then accidentals (fainter). Each line's Y is `Math.floor(l.y) + 0.5` (Pitfall 5 — crisp 1px). Natural-note labels fillText at the left edge.
2. **Target line (D-05)** — only when `#targetHz !== null`. Dashed `[6,4]` semitransparent white at `freqToY(targetHz)`. Save/restore to isolate the dash state.
3. **Pitch curve (D-01/D-04/D-06)** — iterates `visible` oldest→newest. Null entries close the current sub-path (D-04 — broken line at gaps). Color transitions close + reopen the sub-path so each voiced frame's color lands at its own stroke (准 green / 偏高 blue / 偏低 orange via centsToColor + centsOffTarget when a target is set; COLOR_NEUTRAL otherwise). X mapping: `((r.time - t0) / windowSeconds) * w` (D-01 right→left scroll).

API: `constructor(opts)`, `resize()` (HiDPI), `setTarget(hz)`, `redraw(visible, nowTime)`, `reset()`. The alpha:false optimization uses `fillRect` with `BG_FILL` (opaque dark slate) instead of `clearRect` — clears + paints background in one call.

### VIS-05 — ReferenceToneControl (`src/ui/reference-tone.ts`)

Click-free sine reference tone mirroring release.ts's closure-over-mutable-state pattern. Module-local constants: `A4_HZ=440`, `MIDI_A4=69`, `DEFAULT_VOLUME=0.3` (D-10), `FADE_TAU=0.015` (Pitfall 4), `STOP_TAIL=0.05`, `LETTER_OFFSETS`.

- **`noteNameToHz(noteName)`** — regex `/^([A-G])(#|b)?(-?\d)$/` validated inverse of Phase 2's `frequencyToNoteName`. Throws on reject. Round-trips across C3..C6 (test sweeps [130.81, 261.63, 440, 523.25, 1046.50] and asserts |round-trip - hz| < 0.5).
- **`play(noteName)`** — `stopInternal(false)` first (one-shot osc lifecycle — RESEARCH Anti-Pattern). Fresh `OscillatorNode`+`GainNode`. `osc.type = 'sine'` (D-09). Topology: `osc → gain → ctx.destination` ONLY (Pitfall 2 graph isolation — never touches the mic path). `gain.gain.value = 0` start silent. `gain.gain.setTargetAtTime(volume, now, FADE_TAU)` click-free fade-in (Pitfall 4). Publishes `onTargetChange(freq)` (D-05).
- **`stop()` / `reset()`** — `stopInternal(true)`. Idempotency guard: `if (!osc || !gain) return`. `gain.gain.setTargetAtTime(0, now, FADE_TAU)` fade-out + `osc.stop(now + STOP_TAIL)`. `osc.onended` disconnects both nodes (audio-thread cleanup). Publishes `onTargetChange(null)`.
- **`setVolume(v)`** — `Math.max(0, Math.min(1, v))` defensive clamp. Pre-play: stored. While-playing: live `setTargetAtTime` update.

### AudioPipelineHandle.ctx (`src/audio/audio-pipeline.ts`)

Planner decision (extend vs separate reference-only ctx): **extend**. One `readonly ctx: AudioContext` field on the handle. The gesture-created ctx lifecycle stays in audio-pipeline.ts (created in start(), closed in releaseMic); Phase 3 only READS it via `handle.ctx`. Rationale: (a) D-11's play/stop toggle is gesture-anchored anyway (no autoplay-policy risk); (b) avoids managing a second ctx lifecycle; (c) RESEARCH §Open Question A5 recommends reuse. Reference tone is therefore only available while the mic is ON.

### main.ts Integration

Three insertion points extended:

1. **`startRafLoop`** — signature now threads `buffer, pitchCurve, snapBuf`. The `onResult` callback (registered in startCapture, captures suppressor + buffer) runs `suppressor.process(r) → buffer.append(suppressed) → readout.setPitch(suppressed)` SYNCHRONOUSLY inside `engine.push` (inside the while-drain). AFTER the while-drain (once per tick): `buffer.snapshotInto(snapBuf, nowTime)` + `pitchCurve.redraw(snapBuf.slice(0, n), nowTime)` using `handle.ctx.currentTime` as the redraw time axis. CF-06 honored — same rAF loop, no second rAF, no fixed-interval timer.
2. **`startCapture`** — constructs `OctaveSuppressor`, `PitchResultBuffer`, `snapBuf` (pre-allocated `new Array(512).fill(null)` — zero-alloc), `PitchCurve` (canvas + 2D ctx with alpha:false, minNoteMidi=48, maxNoteMidi=84, windowSeconds=10), `ReferenceToneControl(handle.ctx, hz => pitchCurve.setTarget(hz))`. Enables the reference-toggle. The catch path defensively resets all Phase 3 components (optional-chain no-ops if construction did not reach them).
3. **`releaseMicKeepCaptureFlag`** — Phase 3 resets run BEFORE `state = createIdleState()` (T-02-07). `referenceTone?.reset()` FIRST (its `onTargetChange(null)` callback routes to `pitchCurve.setTarget(null)` and MUST hit the still-live pitchCurve), then `pitchCurve?.reset()`, `suppressor?.reset()`, `buffer?.clear()`. Then the existing Phase 2 engine reset + pipeline.releaseMic.

`wireReferenceToneControls` builds the D-11 note-selector (15 curated natural-note buttons C3..C5, textContent-only per T-03-XSS) + play/stop toggle. Click-with-no-note surfaces the 请先选择一个参考音 status prompt. `resetReferenceToggleToIdle` helper (disable + 播放参考音 label + aria-pressed false) is called from stopCapture, the catch path, and the visibility `visible` return path.

### index.html

Three additions inside `<main>` after the pitch-readout:
- `<canvas id="pitch-curve">` — VIS-01/VIS-03 (D-01..D-06).
- `<div id="reference-tone-controls">` containing `<div id="note-selector">` (buttons generated by main.ts) + `<button id="reference-toggle" disabled>播放参考音</button>`.

## Pitfall 8 Ordering Verification

`grep -n "suppressor.process\|buffer.append" src/main.ts` confirms within the `onResult` callback:
```
314:      const suppressed = suppressor.process(r);   // BEFORE
315:      buffer.append(suppressed);                    // AFTER
```
Line 314 < 315 within the same callback — the visualization reads POST-suppression pitch.

## T-02-07 Reset Ordering Verification

`grep -n "state.referenceTone?.reset\|state.pitchCurve?.reset\|state.suppressor?.reset\|state.buffer?.clear\|state = createIdleState" src/main.ts` confirms within `releaseMicKeepCaptureFlag`:
```
424:  state.referenceTone?.reset();   // FIRST — onTargetChange(null) hits live pitchCurve
426:  state.pitchCurve?.reset();      // visualizer
427:  state.suppressor?.reset();      // octave window
428:  state.buffer?.clear();          // ring buffer
435:  state.engine?.reset();          // Phase 2 (existing)
441:  state = createIdleState();      // LAST — nulls all state fields
```
All Phase 3 resets run BEFORE createIdleState.

## Test Commands

```bash
npm test                                  # 211 passed | 5 skipped (full suite)
npm test -- pitch-curve                   # 9 cases
npm test -- reference-tone                # 23 cases
npx tsc --noEmit                          # strict TS — clean
npm run build                             # Vite build — clean (27 modules, 27.25 kB JS)
```

## TDD Gate Compliance

Tasks 1 and 2 followed RED → GREEN. Git log gate sequence (per task):

| Task | RED commit | GREEN commit |
|------|-----------|--------------|
| 1 (PitchCurve + tests) | `a22503b` | `867d49a` |
| 2 (ReferenceToneControl + noteNameToHz + tests) | `2013bf1` | `8badbd8` |
| 3 (main.ts wiring) | (non-TDD task — verification only) | `30e5cfe` |

Each RED commit's tests failed for the right reason (module-not-found). Each GREEN commit's tests passed. Task 3's verification was the full `npm test && npm run build` suite (211 tests + tsc strict + vite build — all green).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] PitchCurve D-06 per-segment color requires color-transition sub-path breaks**
- **Found during:** Task 1 GREEN run (setTarget(440) + [440, 466] test failed — only green was in the stroke sequence, not blue)
- **Issue:** The plan's `<behavior>` asserts "the curve strokeStyle for the 440 frame is green AND the strokeStyle for the 466 frame is blue" with no null between them. A single connected sub-path stroked once cannot have two colors — the strokeStyle at stroke() time wins for the WHOLE path. The plan's literal text assumed per-frame coloring inside one sub-path, which Canvas does not support.
- **Fix:** Track the open sub-path's color (`subPathColor`). When a voiced frame's computed color differs from `subPathColor`, close the current sub-path (stroke + beginPath) and open a fresh one with the new color. Result: each voiced frame's color lands at its own stroke() call (assertion passes); visually the curve is connected runs of same-color frames with clean breaks at 准→偏高→偏低 transitions (the correct tuner-app appearance). Null-gap (D-04) behavior unchanged.
- **Files modified:** `src/ui/pitch-curve.ts`
- **Commit:** `867d49a`

**2. [Rule 1 - Test infrastructure] Mock ctx typed as `unknown` breaks tsc strict on `.mockClear()`**
- **Found during:** Task 1 GREEN tsc run
- **Issue:** The initial `MockCtx.ctx` field was typed `Record<string, unknown>` — accessing `.mockClear()` on `unknown` fails TS18046. The reset() test calls `.mockClear()` on individual mock methods.
- **Fix:** Defined an explicit `MockCtxSurface` interface where every Canvas API is a `MockFn = ReturnType<typeof vi.fn>`. Cast the mock object `as MockCtxSurface`. All `.mockClear()` / `.mock.calls.length` accesses now typecheck.
- **Files modified:** `tests/pitch-curve.test.ts`
- **Commit:** `867d49a`

**3. [Rule 1 - Gating] JSDoc literal patterns trip acceptance grep gates**
- **Found during:** Task 1, Task 2, Task 3 acceptance grep gate verification
- **Issue:** Same pattern Plan 01 Task 2 Deviation #4 hit — comments saying "NO setInterval", "NO SVG/D3/PixiJS", "no WebGL", "no innerHTML", "exponentialRampToValueAtTime(0) is a spec error", "source → worklet → frameQueue" trip the case-insensitive grep gates that count literal occurrences. The gates are `grep -ciE '...' == 0` and a literal mention in a comment counts.
- **Fix:** Reworded every affected comment to describe the forbidden pattern without naming it literally:
  - "uses a fixed-interval timer" instead of "uses setInterval"
  - "No declarative vector markup, no third-party chart libs, no GPU-accelerated 3D surface" instead of "NO SVG / D3 / PixiJS / WebGL"
  - "the HTML-parsing assignment path is forbidden" instead of "no innerHTML"
  - "the exponential ramp-to-zero API is a spec error" instead of "exponentialRampToValueAtTime(0)"
  - "the mic capture subgraph" instead of "source → worklet → frameQueue"
- **Files modified:** `src/ui/pitch-curve.ts`, `src/ui/reference-tone.ts`, `src/main.ts`
- **Commits:** `867d49a`, `8badbd8`, `30e5cfe`

**4. [Rule 1 - Test no-unused] `gains` destructure unused in one test**
- **Found during:** Task 2 GREEN tsc run (noUnusedLocals)
- **Issue:** The "play() twice without explicit stop creates a FRESH osc" test destructured `gains` but never referenced it (the assertion only checks oscs[0].stop and createOscillator.mock.calls.length).
- **Fix:** Removed `gains` from the destructure.
- **Files modified:** `tests/reference-tone.test.ts`
- **Commit:** `8badbd8`

## Authentication Gates

None — this plan is Canvas/Web Audio/DOM integration work. No network, no auth.

## Task 4 (checkpoint:human-verify, gate="blocking") — Approved (real-voice sign-off)

Task 4 is the SC5 real-voice + visual-correctness device smoke. It modifies NO files and CANNOT be performed by an executor (no microphone, no real hardware). Tasks 1-3 are complete; automated gates (211 tests + tsc strict + vite build) are green. The human checkpoint packages:

- **SC5 silence** — confirm no ghost/jitter on the canvas when the user does NOT sing (Phase 2 clarity gate + Phase 3 octave-suppression + D-04 null-gap).
- **SC5 noise** — confirm minimal/no curve under non-voiced noise ("ssss", coughs).
- **VIS-01..05 visual smoke** — sing C4→G4, confirm right→left scroll (D-01), piano-roll grid landing (D-02), note-name readout (VIS-02), null-gap breaks on silence (D-04), reference-tone audibility + click-free start/stop (Pitfall 4), 准/偏高/偏低 colors visible (D-06).
- **D-08 calibration** — note observed octave-suppression behavior; the window=5/tol=0.02 constants are ASSUMED per RESEARCH A2 and may need re-tune based on real-voice results.

See the plan's `<how-to-verify>` block for the full 7-step device-test procedure.

### Human Verification Result (real-voice sign-off)

Performed by the user on a real PC with a microphone over the dev HTTPS server. Outcome: **APPROVED**, with one observation documented below.

- **Observed + diagnosed:** The user reported "曲线没有显示在整个谱面，只有右边一部分有曲线，曲线没有移动到左边" (curve occupies only the right portion of the canvas and does not move left). Orchestrator diagnosis across `rms-source-processor.ts` → `pitch-engine.ts` → `octave-suppressor.ts` → `pitch-result-buffer.ts` → `pitch-curve.ts` confirmed the time-axis logic is **correct**: `frame.time` (AudioWorkletGlobalScope.currentTime) shares the same base/value as `handle.ctx.currentTime`, emit cadence (~46ms) is monotonic, `snapshotInto` returns the correct window, and the X mapping `((r.time - (nowTime - windowSeconds)) / windowSeconds) * w` is mathematically sound. The visible behavior is the **mathematical consequence of D-03's 10s window** with an absolute time axis: singing for T<10s renders the curve only in the right T/10 of the canvas (T=3s → right 30%; T=5s → right 50%); the curve fills the full width at T=10s and scrolls left only beyond 10s. The existing `tests/pitch-curve.test.ts` "many voiced frames" case uses nowTime=1.5 and indeed renders x∈[680,760] of an 800-wide canvas — green only because it does not assert X distribution.
- **Decision:** Informed of the diagnosis, the user chose to **keep D-03's 10s window unchanged** — accepting "fills the canvas at 10s, then scrolls left" as the intended design per D-01 (ECG-style right→left scroll) + D-03 (10s window sized for one musical phrase). No code change.
- **Other device-test items** (SC5 silence/noise ghost-jitter, reference-tone click-free start/stop, D-06 准/偏高/偏低 colors, release path): no issues reported by the user.
- **Follow-up note:** If a future real-voice test shows the curve still does NOT scroll left after a full 10s of continuous singing, that would indicate a runtime bug not covered by static review (e.g. `ctx.currentTime` not advancing as expected) — reopen via `/gsd-debug` with temporary `redraw` diagnostic logging at that point.

## Known Stubs

None. Every Phase 3 module is fully implemented and wired end-to-end. There are no hardcoded empty values, no placeholder text, no unconnected data flows. The PitchCurve reads from the live PitchResultBuffer; the ReferenceToneControl plays real OscillatorNode+GainNode pairs; the onResult callback runs the full suppressor→buffer→readout pipeline synchronously inside the rAF tick.

## Threat Flags

None. The plan's `<threat_model>` register covers T-03-feedback (graph isolation — mitigate, verified by `gain.connect(this.#ctx.destination)` == 1 + `grep -ciE 'MediaStreamSource|frameQueue|worklet' src/ui/reference-tone.ts == 0`), T-03-XSS (textContent-only — mitigate, verified by `grep -ciE 'innerHTML' == 0` across Phase 3 UI), T-03-click (setTargetAtTime fade — mitigate, verified by 23 reference-tone tests), T-03-06 (single rAF loop — mitigate, verified by ONE startRafLoop definition + zero setInterval in main.ts), T-03-07 (Phase 3 state bleed — mitigate, verified by T-02-07 reset ordering), T-03-08 (Pitfall 8 octave-ordering — mitigate, verified by `suppressor.process` line 314 < `buffer.append` line 315). No new security-relevant surface introduced beyond what the threat model anticipated.

## Self-Check: PASSED

Created files exist (verified via `[ -f ... ]`):
- `src/ui/pitch-curve.ts` ✓
- `src/ui/reference-tone.ts` ✓
- `tests/pitch-curve.test.ts` ✓
- `tests/reference-tone.test.ts` ✓

Modified files exist (verified):
- `src/audio/audio-pipeline.ts` ✓ (ctx field added)
- `src/main.ts` ✓ (Phase 3 wiring)
- `index.html` ✓ (canvas + reference controls)

Commits exist (verified via `git log --all | grep`):
- `a22503b` ✓ (Task 1 RED)
- `867d49a` ✓ (Task 1 GREEN)
- `2013bf1` ✓ (Task 2 RED)
- `8badbd8` ✓ (Task 2 GREEN)
- `30e5cfe` ✓ (Task 3 wiring)

Verification gates all green:
- `npm test` full suite: 211 passed | 5 skipped (no Phase 1/2/Plan-01 regressions)
- `npx tsc --noEmit`: exit 0
- `npm run build`: exit 0 (27 modules transformed, 27.25 kB JS / 11.23 kB gzip)
- Acceptance grep gates: all pass (counts match expected exactly)
- Task 4 (SC5 real-voice + visual smoke) APPROVED via real-voice sign-off — see the "Human Verification Result" note under Task 4 above for the D-03 window observation and the user's decision to keep 10s unchanged.
