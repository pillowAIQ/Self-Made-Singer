---
phase: 02-pitch-detection-algorithm
plan: 02
subsystem: dsp
tags: [dsp, pitch-engine, pitchy, mpm, corpus, sc2-octave-error, sc3-steady-tone, sc4-latency, end-to-end]

# Dependency graph
requires:
  - phase: 02-pitch-detection-algorithm
    provides: RingBuffer (engine backing store), isOctaveError/centsOffNearest (SC2 corpus scoring), pitchy@4.1.0 PitchDetector (installed in Plan 01)
  - phase: 01-audio-pipeline-foundation
    provides: frameQueue FrameMessage stream, AudioPipelineHandle.sampleRate, startRafLoop tick, ReleaseHooks release lifecycle
provides:
  - PitchDetectorEngine (stateful push/emit MPM detector, 2048 window, 0.9 clarity gate)
  - PitchResult wire format ({pitch, clarity, time}) — the contract Phase 3 visualizer + feedback layers read
  - PitchReadout minimal Hz DOM driver
  - SC2/SC3 offline validation corpus (the CI-runnable correctness gate)
  - main.ts end-to-end wiring (engine.push in the rAF tick, onResult→readout, reset hook, SC4 latency probe)
affects: [03-visualization, 03-feedback, AudioWorklet-migration]

# Tech tracking
tech-stack:
  added: []  # pitchy@4.1.0 installed in Plan 01; Plan 02 adds no new packages
  patterns:
    - "Stateful push/emit detector (D-02): push(frame) accumulates, onResult fires per full window — mirrors the future AudioWorklet postMessage shape (Phase 3 migration target)"
    - "Zero-alloc hot path: pre-allocated #window Float32Array, RingBuffer.snapshotInto reuses it every tick"
    - "Clarity gate alone (D-07): no smoothing/hysteresis/median-filter in Phase 2 — octave-jump suppression is Phase 3 VIS-04"
    - "CF-05: detector rides the EXISTING startRafLoop tick — no second rAF loop, no setInterval"

key-files:
  created:
    - src/audio/pitch/pitch-engine.ts
    - src/ui/pitch-readout.ts
    - tests/pitch-engine.test.ts
    - tests/pitch-corpus.test.ts
  modified:
    - src/main.ts
    - index.html

key-decisions:
  - "D-03/D-04 gate: onResult fires {pitch,clarity,time} when clarity ≥ 0.9, else fires null — NEVER holds the last value (D-04 regression guard tested)"
  - "CF-03: sampleRate threaded from opts.sampleRate (sourced from handle.sampleRate) into every findPitch call — 44100 never hardcoded (two-sample-rate regression test)"
  - "SC4 probe behind ?latency=1 URL query param (not a flipped constant) — easier to toggle on-device via the URL bar"
  - "Release reset ordering (W2): state.engine?.reset() runs BEFORE state = createIdleState() so the stale-window mitigation is not a silent no-op"
  - "PitchReadout shows bare Hz only (Phase 2 proof-of-life); note-name+octave+checkmark deferred to Phase 3 VIS-02"

patterns-established:
  - "Pattern: push/emit detector engine consuming a frame queue — the Phase 3 AudioWorklet migrates this exact shape"
  - "Pattern: offline synth corpus as the CI-runnable correctness gate (makeSine/makeSweep/detectOffline helpers inlined per test, no shared test infra)"

requirements-completed: [AUDIO-03]

# Coverage metadata (#1602) — per-deliverable traceability for verify-work.
coverage:
  - id: D1
    description: "PitchDetectorEngine emits {pitch, clarity, time} per 2048-sample window from the frame stream; emits null below the 0.9 clarity gate (SC1 / AUDIO-03)"
    requirement: "AUDIO-03"
    verification:
      - kind: unit
        ref: "tests/pitch-engine.test.ts#SC1 per-window emission, D-04 no-hold, CF-03 two-sample-rate, reset clears buffer"
        status: pass
    human_judgment: false
  - id: D2
    description: "SC2 octave-error rate <5% and ≥95% of voiced frames within ±50 cents on the synthesized pure-tone corpus (80/261.63/523.25/1046.50 Hz)"
    requirement: "AUDIO-03"
    verification:
      - kind: unit
        ref: "tests/pitch-corpus.test.ts#SC2 steady-tone corpus + 80→1100 sweep + silence→all-null"
        status: pass
    human_judgment: false
  - id: D3
    description: "SC3: 10s steady 261 Hz tone shows <5% null fraction and no voiced frame >±50 cents (clarity gate alone, no smoothing)"
    requirement: "AUDIO-03"
    verification:
      - kind: unit
        ref: "tests/pitch-corpus.test.ts#SC3 steady-tone no-dropout"
        status: pass
    human_judgment: false
  - id: D4
    description: "main.ts end-to-end wiring: engine.push(frame) in the rAF tick after computeRMS, onResult→PitchReadout, engine.reset() on every release path, SC4 ?latency=1 probe"
    requirement: "AUDIO-03"
    verification:
      - kind: integration
        ref: "npm run build (tsc + vite build) + npm test full suite green; AC grep gates in plan"
        status: pass
    human_judgment: false
  - id: D5
    description: "SC4: end-to-end sing→readout latency <100ms, signed off on the target platform"
    requirement: "AUDIO-03"
    verification:
      - kind: manual_procedural
        ref: "Task 4 checkpoint — ?latency=1 probe + subjective sing→readout feel on PC"
        status: pass
    human_judgment: true
    rationale: "End-to-end latency on real hardware with a real microphone and the subjective instantaneous feel of the sing→readout path cannot be asserted in CI. Requires a human with a microphone."
  - id: D6
    description: "Real-voice smoke (D-05/D-06): Hz readout tracks a human C4→G4 ascending scale, shows '—' on silence (D-04 no ghost), no sustained dropouts"
    requirement: "AUDIO-03"
    verification:
      - kind: manual_procedural
        ref: "Task 4 checkpoint — live real-voice scale smoke"
        status: pass
    human_judgment: true
    rationale: "Harmonic-rich human voice behaves differently from pure sines; real-voice tracking is a qualitative check that cannot be CI-asserted."

# Metrics
duration: 14min
completed: 2026-07-01
status: complete
---

# Phase 02 Plan 02: pitch-detection-algorithm Summary

**Main-thread MPM pitch detector (pitchy 4.1.0) consuming Phase 1's frameQueue, emitting (Hz, clarity, time) per 2048 window behind a 0.9 clarity gate, driving a DOM Hz readout — proven correct by the offline SC2/SC3 corpus and signed off end-to-end (SC4) on PC.**

## Performance

- **Duration:** ~14 min (Tasks 1–3) + checkpoint sign-off
- **Tasks:** 4 (3 automated + 1 blocking human-verify checkpoint, approved)
- **Files modified:** 6 (4 created, 2 modified)

## Accomplishments
- `PitchDetectorEngine` — stateful push/emit MPM detector: accumulates 128-sample FrameMessages into a 2048 RingBuffer, runs `pitchy.findPitch` on each full window, applies the 0.9 clarity gate (D-03), emits `{pitch, clarity, time}` or `null` (D-04, never holds last value), reads sampleRate from opts (CF-03), exposes `reset()` for the release lifecycle.
- SC1 (AUDIO-03) proven by `tests/pitch-engine.test.ts` (10 cases): per-window emission, null-below-gate, D-04 no-hold regression, CF-03 two-sample-rate regression (44100 + 48000 both report ≈261.63 Hz), reset clears buffer.
- SC2/SC3 proven by `tests/pitch-corpus.test.ts` (13 cases): octave-error rate <5% + ≥95% within ±50 cents on 80/261.63/523.25/1046.50 Hz; 80→1100 Hz sweep <10% with no >200ms dropout gap; silence→all null; 10s steady 261 Hz <5% null + no >±50 cents deviation (clarity gate ALONE, D-07 no smoothing).
- main.ts wired end-to-end: `engine.push(frame)` inside the existing `startRafLoop` tick after `computeRMS` (CF-05 — no second loop, no setInterval), engine constructed in `startCapture` with `sampleRate: handle.sampleRate`, `onResult→readout.setPitch`, `engine.reset()` on every release path (BEFORE `createIdleState`), SC4 `?latency=1` probe.
- `PitchReadout` minimal Hz DOM driver (LevelBar shape); `index.html` gained `<p id="pitch-readout">—</p>`.

## Task Commits

Each task was committed atomically (TDD: RED then GREEN):

1. **Task 1 (RED): failing SC1 tests for PitchDetectorEngine** - `819429b` (test)
2. **Task 1 (GREEN): PitchDetectorEngine (MPM, 0.9 clarity gate, D-02/D-03/D-04/CF-03)** - `8048945` (feat)
3. **Task 2: SC2/SC3 offline validation corpus** - `7791a1f` (test)
4. **Task 3: wire engine into main.ts + Hz readout + SC4 probe** - `0bd1dea` (feat)
5. **Task 4 (checkpoint): SC4 + real-voice sign-off** - approved by user (no code; this SUMMARY commit finalizes the plan)

## Files Created/Modified
- `src/audio/pitch/pitch-engine.ts` - `PitchDetectorEngine` + `PitchResult` / `PitchDetectorEngineOptions` interfaces; imports pitchy (`PitchDetector.forFloat32Array`), FrameMessage (type-only), RingBuffer (Plan 01).
- `src/ui/pitch-readout.ts` - `PitchReadout` class: `setPitch(result)` writes `${pitch.toFixed(1)} Hz` or `—`, `reset()` writes `—`.
- `tests/pitch-engine.test.ts` - SC1 behavior (10 cases); inlined `makeSine` + `makeFrame` helpers.
- `tests/pitch-corpus.test.ts` - SC2/SC3 corpus (13 cases); inlined `makeSine`/`makeSweep`/`detectOffline` helpers; named ceiling constants (OCTAVE_ERROR_RATE_CEILING=0.05, WITHIN_50_CENTS_FLOOR=0.95, STEADY_NULL_FRACTION_CEILING=0.05, SWEEP_OCTAVE_ERROR_CEILING=0.10).
- `src/main.ts` - AppState gains `engine`; getElements gains `pitchReadout`; startRafLoop gains `engine.push(frame)` + (readout, engine) params; startCapture constructs engine + readout after `pipeline.start()`; release path calls `state.engine?.reset()` before `createIdleState`; SC4 latency probe behind `?latency=1`.
- `index.html` - new `<p id="pitch-readout">—</p>` element.

## Decisions Made
- **Ceilings passed at INITIAL ASSUMED values (RESEARCH A3).** No ceiling re-tune was needed — the detector passed the synth corpus at the original engineering estimates (octave-error <5%, ≥95% within ±50 cents, steady-null <5%, sweep <10%). Ceilings remain named constants flagged ASSUMED for future D-05/D-06 real-voice calibration.
- **SC4 sign-off scoped to PC (project's actual target).** The plan's "lowest-spec target device" framing assumed a mobile target; the user clarified the app targets desktop browsers. SC4 was signed off on PC. The latency decomposition (46ms buffer-fill + <5ms push→onResult probe + ≤16.7ms rAF ≈ <68ms worst-case) is comfortably under the 100ms budget on PC-class hardware. The mobile low-spec case is noted as a Phase 3 migration trigger (move MPM into the AudioWorklet) should a mobile target ever be added.
- **No new packages.** pitchy@4.1.0 was installed in Plan 01; Plan 02 imports it and adds nothing.

## Deviations from Plan

None that required auto-fixes during Tasks 1–3 — the executor reported all gates (`npm test`, `npx tsc --noEmit`, `npm run build`) green on the first pass for the engine + corpus + wiring. The corpus ceilings held at their initial values (no relaxation needed).

**Scope clarification (not a code deviation):** Task 4's "lowest-spec target device" real-device sign-off was performed on PC per the user's requirement that the app targets desktop browsers. The SC4 latency budget is dominated by the physics-determined 46ms buffer-fill, which is platform-independent; the MPM compute and rAF portions are smaller still on PC. This is recorded here so the Phase 3 baseline reflects the actual target platform.

## Issues Encountered
- The worktree had no `node_modules` (gitignored); the executor ran `npm ci` at the start of Tasks 1–3 so `npm test` / `tsc` / `build` resolved. (The orchestrator separately ran `npm ci` on the main checkout after the Wave 1 merge for the same reason — main had never had node_modules installed.)

## User Setup Required
None — no external service configuration required. For local dev, `npm ci` then `npm run dev`; `getUserMedia` works on `localhost` (secure context) so no extra HTTPS setup is needed for PC testing. `vite-plugin-mkcert` is configured for LAN/mobile testing if ever needed.

## Next Phase Readiness
- **AUDIO-03 + SC1/SC2/SC3/SC4 all closed.** The vertical slice is end-to-end: a user clicks 开始, sings, and sees their pitch in Hz.
- **Phase 3 migration target is in place.** D-02's push/emit shape mirrors the future AudioWorklet postMessage — Phase 3 moves the push/accumulate/detect logic into the worklet, and the consumer adapter swaps "call push()" for "listen to port message" with no consumer-logic change.
- **Octave-jump baseline:** real harmonic-rich voice produces occasional octave jumps (MPM's dominant error mode, RESEARCH Pitfall 3) — expected, suppression is Phase 3 VIS-04 per D-07. The synth-corpus octave-error rate measured here (<5%) is the Phase 3 baseline to beat.
- **Deferred (do NOT expect from Phase 2):** AudioWorklet-internal MPM (Phase 3 D-01), smoothing/hysteresis/median-filter (Phase 3 VIS-04), note-name/octave DOM display (Phase 3 VIS-02), pitchfinder YIN A/B (escape hatch), adaptive clarity gating (D-03 fixed 0.9 this phase).

---
*Phase: 02-pitch-detection-algorithm*
*Completed: 2026-07-01*
