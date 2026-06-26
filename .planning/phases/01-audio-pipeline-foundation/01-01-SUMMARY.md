---
phase: 01-audio-pipeline-foundation
plan: 01
subsystem: audio-pipeline
tags: [audio, audioworklet, getUserMedia, rms, vite, walking-skeleton]
requires:
  - "PROJECT.md core value (real-time mic capture proof-of-life)"
  - "STATE.md load-bearing AudioWorklet decision (no main-thread AnalyserNode route)"
provides:
  - "AudioPipeline.start()/stop() lifecycle (reused by Phase 4 exercise state machine)"
  - "FrameMessage contract {type:'frame', samples:Float32Array(128), time, sampleRate} (Phase 2 MPM detector input)"
  - "'rms-source-processor' AudioWorklet registration name"
  - "computeRMS / rmsToLevel pure fns"
  - "buildAudioConstraints / verifyConstraints helpers"
  - "LevelBar DOM driver, setStatus + StatusText + errorToStatusText"
affects:
  - "src/audio/audio-pipeline.ts (01-02 adds ctx.resume() in start(), idempotent releaseMic() in stop(), visibilitychange wiring)"
  - "src/main.ts (01-02 adds isSecureContext load gate D-03 and visibilitychange/pagehide release D-04)"
  - "src/ui/status.ts (01-02 adds secure-context block-page UI)"
tech_stack:
  added:
    - "vite ^8.1.0"
    - "typescript ~6.0.3"
    - "vitest ^4.1.9"
    - "vite-plugin-mkcert ^2.1.0"
  patterns:
    - "Vite ?url import -> ctx.audioWorklet.addModule(url) (RESEARCH Pattern 1; NOT ?worklet suffix)"
    - "AudioWorklet process() -> port.postMessage({...}, [copy.buffer]) transferable Float32Array handoff"
    - "Lazy gesture-anchored AudioContext construction (RESEARCH Pitfall 4)"
    - "rAF drains frame queue -> computeRMS -> level-bar width (no per-message DOM writes; no setInterval)"
    - "getUserMedia AEC/AGC/NS=false + track.getSettings() verification (warn-only on Safari mismatch)"
key_files:
  created:
    - package.json
    - tsconfig.json
    - vite.config.ts
    - vitest.config.ts
    - index.html
    - .gitignore
    - src/main.ts
    - src/style.css
    - src/vite-env.d.ts
    - src/audio/rms.ts
    - src/audio/constraints.ts
    - src/audio/frame-types.ts
    - src/audio/audio-pipeline.ts
    - src/audio/worklets/rms-source-processor.ts
    - src/audio/worklets/audioworklet-globals.d.ts
    - src/ui/level-bar.ts
    - src/ui/status.ts
    - tests/rms.test.ts
    - tests/constraints.test.ts
    - tests/worklet-offline.test.ts
  modified: []
decisions:
  - "D-02 honored: NO AnalyserNode main-thread fallback path anywhere (AudioWorklet-only)"
  - "D-01 honored: RMS bar is a DOM element, not Canvas (Canvas+rAF belongs to Phase 3)"
  - "Frame contract: forward every 128-sample quantum raw (no worklet-side batching) so Phase 2 MPM can window into 2048-sample blocks with zero wire-format change"
  - "Main-thread RMS (not worklet-side) keeps the worklet trivially simple and forward-compatible with Phase 2's raw-frame needs"
metrics:
  duration: "22 min"
  completed: "2026-06-26"
  tasks: 3
  files: 21
  tests_passed: "17 passed, 5 skipped (env gap), 0 failed"
status: complete
---

# Phase 01 Plan 01: Audio Pipeline Walking Skeleton Summary

Built the Phase 1 walking skeleton — a thinnest end-to-end real-audio slice: click 开始 → getUserMedia (AEC/AGC/NS off) → gesture-created AudioContext → AudioWorklet forwarding 128-sample transferable Float32Array quanta → main-thread RMS via requestAnimationFrame → DOM level bar. This establishes the load-bearing AudioWorklet/threading architecture correctly on day one (per STATE.md: NOT the cwilso/PitchDetect main-thread AnalyserNode route) and emits the exact FrameMessage contract Phase 2's MPM detector will consume.

## What Was Built

**Project scaffold** (Task 1, commit `63b6f37`): Vite 8.1.0 + TypeScript 6.0.3 + vitest 4.1.9 + vite-plugin-mkcert 2.1.0 (all pinned to exact majors verified on npm this session). `vite.config.ts` registers mkcert with `server.host:true` for LAN phone testing. `tsconfig.json` is strict, ES2022, DOM+DOM.Iterable+WebWorker libs. `index.html` is the minimal shell with a `#toggle` (开始) button, `#status` container, and `#level-bar` DOM element (no Canvas — D-01). Pure-function modules: `computeRMS` / `rmsToLevel`, `buildAudioConstraints` / `verifyConstraints`, and the `FrameMessage` discriminated-union type with an `isFrameMessage` defensive guard.

**AudioWorklet + pipeline** (Task 2, commit `8fa3728`): `rms-source-processor.ts` is a zero-dependency `AudioWorkletProcessor` that copies each 128-sample quantum into a fresh `Float32Array` and transfers it via `port.postMessage({...}, [copy.buffer])` — detach-safe, zero-copy. `audioworklet-globals.d.ts` provides ambient decls for the scope-injected `AudioWorkletProcessor`/`registerProcessor`/`currentTime`/`sampleRate` (W3C Web Audio 1.1). `audio-pipeline.ts` exposes `AudioPipeline.start()` (getUserMedia → verifyConstraints warn-only → lazy gesture AudioContext → `ctx.sampleRate` read → `audioWorklet.addModule(workletUrl)` via Vite `?url` import → `createMediaStreamSource` → `AudioWorkletNode('rms-source-processor')` → frameQueue) and `stop()` (basic disconnect + track.stop + ctx.close).

**End-to-end wiring** (Task 3, commit `8fb1f73`): `level-bar.ts` (LevelBar.setLevel clamps 0..1, writes `style.width`), `status.ts` (setStatus + Chinese StatusText constants + errorToStatusText), `main.ts` (toggle click handler constructs `AudioPipeline` INSIDE the gesture — AUDIO-04; startRafLoop drains frameQueue once per requestAnimationFrame tick and writes the bar exactly once — RESEARCH Pitfall 5; stopCapture cancels rAF + resets bar). No `setInterval` anywhere, no DOM writes inside `port.onmessage`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] vite-plugin-mkcert auto-downloads the mkcert binary (corrects RESEARCH assumption A1)**
- **Found during:** Task 3 dev-server smoke
- **Issue:** RESEARCH §Standard Stack assumed `mkcert` must be installed separately via choco/brew and that the plugin "shells out to it." In reality the plugin downloads the binary itself into its cache on first run. The plan's frontmatter `user_setup` listed mkcert binary install as a manual prerequisite; that prerequisite is unnecessary.
- **Fix:** No code change. The dev server ran `npm run dev` and the plugin fetched mkcert itself (133s first-run cost on this sandbox's slow network; subsequent runs cache). The plan's `user_setup` note is now informational only.
- **Files modified:** none (behavioral confirmation only)
- **Commit:** n/a (documented here)

**2. [Rule 3 - Blocking] TypeScript needed ambient declarations for AudioWorkletGlobalScope globals**
- **Found during:** Task 2 implementation
- **Issue:** The TS DOM lib only types `AudioWorkletProcessor`/`registerProcessor`/`currentTime`/`sampleRate` inside an `AudioWorkletGlobalScope` context; authoring the processor module needed them as ambient globals so `extends AudioWorkletProcessor` and `currentTime`/`sampleRate` references type-check without imports (the worklet must stay dependency-free).
- **Fix:** Added `src/audio/worklets/audioworklet-globals.d.ts` with ambient decls mirroring the W3C Web Audio 1.1 surface the browser actually injects. No runtime impact (purely a typing shim).
- **Files modified:** src/audio/worklets/audioworklet-globals.d.ts (added)
- **Commit:** 8fa3728

**3. [Rule 1 - Bug] Test type-narrowing for buildAudioConstraints().audio flags**
- **Found during:** Task 1 verification
- **Issue:** `buildAudioConstraints().audio?.echoCancellation` failed TS2339 because `MediaTrackConstraints`'s `audio` is a union (`boolean | MediaTrackConstraints`) and the `false` branch has no flags.
- **Fix:** Cast `audio` to `MediaTrackConstraints` in the constraints test before reading the flags. Pure test-side fix; production code unchanged.
- **Files modified:** tests/constraints.test.ts
- **Commit:** 63b6f37

**4. [Rule 3 - Blocking] CSS side-effect import needed Vite client types**
- **Found during:** Task 1 verification
- **Issue:** `import './style.css'` in main.ts failed TS2882 (no type declaration for side-effect css import).
- **Fix:** Added `src/vite-env.d.ts` with `/// <reference types="vite/client" />` and set `"types": ["vite/client"]` in tsconfig.json.
- **Files modified:** src/vite-env.d.ts (added), tsconfig.json
- **Commit:** 63b6f37

## Known Limitations

**1. worklet-offline.test.ts is skipped on this runtime (Node 24 lacks OfflineAudioContext + AudioWorklet)**

Node 24's Web Audio surface does not expose `OfflineAudioContext` or `AudioWorklet` as globals (they live in `node:web_audio`, which has no AudioWorklet support). The test uses `describe.skipIf(!hasOfflineAudioContext)` to skip cleanly with an explicit comment. This is the documented Wave 0 env gap the plan anticipated ("OfflineAudioContext+AudioWorklet is unavailable in the chosen vitest environment"). Coverage is preserved by:
- The `isFrameMessage` guard test (5th test in the file) runs unconditionally and validates the wire-format contract.
- Task 3's desktop smoke confirmed the dev server starts and `/src/main.ts` transforms with all wiring present (AudioPipeline, requestAnimationFrame, computeRMS, rmsToLevel, setStatus).
- Plan 02 Task 4's real-device checklist (iOS Safari + Android Chrome over mkcert HTTPS) is the authoritative AUDIO-02 sign-off.

To run the worklet-offline test against a real browser engine, use Vitest's browser mode (playwright) in a future wave, or run it manually in a browser console.

**2. Desktop click → speak → bar-moves smoke not observed by the executor**

This requires a real microphone and an interactive click, which is outside an automated executor's capability. What WAS verified: the dev server boots (`VITE v8.1.0 ready`), `https://localhost:5174/` returns HTTP 200 with all three DOM elements (`#toggle`, `#status`, `#level-bar`), and `/src/main.ts` is served transformed (13.5kB) containing all wiring identifiers. The interactive mic smoke is plan 02 Task 4's held-out real-device checklist.

## User Setup

**mkcert binary install (NO LONGER REQUIRED):** The plan's frontmatter `user_setup` listed `choco install mkcert` / `brew install mkcert` as a prerequisite. This is unnecessary — `vite-plugin-mkcert` auto-downloads and caches the binary itself on first `npm run dev`. The user does not need to install mkcert separately. (Recorded as Deviation 1 above.)

## Decisions Made

- **D-02 strictly honored**: there is no `AnalyserNode` symbol anywhere in `src/audio/` production code. The only mentions are in code comments documenting the deliberate omission (the AudioWorklet route is the only path).
- **Frame contract designed forward-compatible**: the worklet forwards every raw 128-sample quantum (no in-worklet RMS computation, no batching). Phase 2's MPM detector will accumulate these into 2048-sample windows with zero wire-format change — this is the entire point of choosing main-thread RMS for Phase 1.
- **Lazy gesture-anchored AudioContext**: `new AudioContext()` lives inside `AudioPipeline.start()`, which is called from inside the toggle click handler. Plan 02 will add `ctx.resume()` from suspended inside this same gesture.
- **`AudioPipeline.stop()` is intentionally non-idempotent in this plan**: it's the basic version (track.stop + disconnect + ctx.close). Plan 02 hardens it into an idempotent `releaseMic()` with a null-guard and wires it to visibilitychange/pagehide (D-04/AUDIO-06).

## Self-Check: PASSED

**Files exist (sampled):**
- FOUND: src/audio/audio-pipeline.ts
- FOUND: src/audio/worklets/rms-source-processor.ts
- FOUND: src/audio/rms.ts
- FOUND: src/audio/constraints.ts
- FOUND: src/audio/frame-types.ts
- FOUND: src/main.ts
- FOUND: src/ui/level-bar.ts
- FOUND: src/ui/status.ts
- FOUND: tests/rms.test.ts
- FOUND: tests/constraints.test.ts
- FOUND: tests/worklet-offline.test.ts
- FOUND: index.html
- FOUND: vite.config.ts
- FOUND: tsconfig.json

**Commits exist:**
- FOUND: 63b6f37 (feat(01-01): scaffold Vite+TS project + Wave 0 rms/constraints tests)
- FOUND: 8fa3728 (feat(01-01): AudioWorklet processor + audio-pipeline orchestration)
- FOUND: 8fb1f73 (feat(01-01): wire main.ts end-to-end walking skeleton)

**Forbidden-pattern scan (manual review of all matches — every match is in a code comment, not executable code):**
- `AnalyserNode`: 1 match in `rms-source-processor.ts` comment ("NO AnalyserNode fallback path")
- `setInterval`: 1 match each in `main.ts` and `level-bar.ts` comments ("NEVER setInterval")
- `?worklet`: 1 match in `audio-pipeline.ts` comment ("NO `?worklet` suffix in Vite")
- `ctx.destination`: 1 match in `rms-source-processor.ts` comment ("do NOT connect this node to ctx.destination")

**Test suite:** 17 passed, 5 skipped (worklet-offline env gap, documented above), 0 failed.

**TypeScript strict build:** clean (`npx tsc --noEmit` exit 0).

**Production build:** clean (`npx vite build` exit 0, 6.91kB JS / 1.12kB CSS gzipped to 3.75kB+0.58kB).

**Dev server:** boots cleanly, prints `https://localhost:5174/` and `https://192.168.10.12:5174/` (LAN), serves index.html and transformed main.ts.
