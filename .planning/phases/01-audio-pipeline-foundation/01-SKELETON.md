# Walking Skeleton — Self-Made-Singer

**Phase:** 1
**Generated:** 2026-06-26

> Adapted from the GSD skeleton template for a **pure-frontend, no-backend, no-accounts** browser-audio app.
> The template's "routing / database / deploy" rows are N/A here; the analogs (real audio data flow, real UI interaction, local mkcert HTTPS) are documented below.

## Capability Proven End-to-End

A user opens the app over real HTTPS on a phone (iOS Safari or Android Chrome), clicks 开始, grants mic permission, and sees a real-time DOM RMS level bar move in response to their voice — with the mic hardware fully released the instant they switch tabs (no covert retention), and a full-screen block + 跳转 HTTPS button shown if anyone tries to open the app over plain HTTP. This is the thinnest end-to-end proof that the entire load-bearing audio architecture works on a real device.

## Architectural Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Framework / build | Vite 8.1.x + native TypeScript 6.0.x (no React, no meta-framework) | Single-screen interactive app, no SSR/routing/backend. Vanilla TS keeps the rAF loop tight (no reconciliation competing with the render cadence). CF-05 locked. |
| Audio threading | AudioWorklet (off-main-thread, 128-sample quantum) — NO AnalyserNode fallback | D-02 / CF-01: the single most load-bearing decision. The cwilso/PitchDetect main-thread AnalyserNode route is explicitly rejected; architectural cleanliness over a fallback path nobody will maintain. |
| Mic capture | `getUserMedia` with `echoCancellation:false, autoGainControl:false, noiseSuppression:false` + `track.getSettings()` verify | CF-03: browser DSP (AEC/AGC) modulates amplitude and corrupts Phase 2 MPM confidence values. WebKit #179411 means Safari may ignore the AEC flag — runtime-verify and warn, never block. |
| Frame-data contract (Phase 1→2 handoff) | `{ type:'frame'; samples:Float32Array(128); time:number; sampleRate:number }` posted transferable from worklet → main thread | Designed forward-compatible: Phase 2's pitchy MPM detector windows accumulated `samples` into 2048-sample blocks with zero wire-format change. `sampleRate` and `time` ride every message so Phase 2 never relies on a stale/closed context. |
| AudioContext lifecycle | Lazy-created inside the 开始 click gesture; `suspended → ctx.resume()` inside the same gesture; idempotent `releaseMic()` on visibilitychange/pagehide/beforeunload; NO auto-resume | AUDIO-04 / D-04. Autoplay policy blocks ungated AudioContext on iPhone; only a gesture-anchored create+resume works over production HTTPS. NO auto-resume on tab return keeps the state machine simple and the privacy guarantee absolute. |
| Secure-context gate | `isSecureContext` checked at DOMContentLoaded (load-time, NOT lazy); full-screen block + →HTTPS button; localhost exempt | D-03 / AUDIO-05. Without this, `getUserMedia` silently fails on non-HTTPS origins with an opaque error. Use `isSecureContext` (not `location.protocol`) so localhost is correctly exempt. |
| Data layer | NONE. No backend, no DB, no accounts (CF-06) | v1 is pure-frontend. localStorage is reserved for Phase 5 derived practice results only — it NEVER enters the audio-frame path (CF-06: synchronous API would cause audible glitches). |
| Rendering | HTML DOM RMS level bar (width %) driven by `requestAnimationFrame`; NO Canvas this phase | D-01: Canvas + rAF belongs to Phase 3 visualization. Phase 1 uses a DOM bar as the cheapest trustworthy proof-of-life that doesn't get rewritten by Phase 3. |
| Local dev HTTPS | `mkcert` (system binary) + `vite-plugin-mkcert` + `vite --host` | `getUserMedia` refuses non-localhost non-HTTPS origins — phones on LAN hit the dev server over HTTPS, not localhost. Required day 1. |
| Directory layout | `src/audio/` (pipeline, worklets, frame-types, rms, secure-context, release), `src/ui/` (level-bar, status, secure-context-gate), `tests/` | Audio logic separated from UI; worklets isolated in their own subfolder (they run in AudioWorkletGlobalScope, no npm imports allowed). |

## Stack Touched in Phase 1

- [x] Project scaffold — Vite + native TS + tsconfig strict + vitest + vite-plugin-mkcert
- [x] ~~Routing~~ — N/A (single-screen app, no router)
- [x] ~~Database~~ — N/A (no backend, no DB; localStorage deferred to Phase 5 and kept off the audio path per CF-06)
- [x] **Real audio data flow** — click 开始 → `getUserMedia` (AEC/AGC/NS off) → gesture-created `AudioContext` → `ctx.audioWorklet.addModule(workletUrl)` (Vite `?url`, NOT `?worklet`) → `MediaStreamSource` → `AudioWorkletNode('rms-source-processor')` → worklet `process()` forwards each 128-sample `Float32Array` quantum via `port.postMessage(..., [copy.buffer])` (transferable, zero-copy) → main-thread rAF loop drains the frame queue → `computeRMS` → DOM level bar width
- [x] **One real UI interaction** — the 开始/停止 toggle drives the full capture lifecycle: Start triggers getUserMedia + AudioContext + worklet wiring; Stop (and visibilitychange/pagehide/beforeunload) routes to the single idempotent `releaseMic()` which stops the track, disconnects nodes, closes the context, cancels rAF, resets the bar. The level bar visibly responds to real mic input within one rAF tick.
- [x] **Dev deployment** — `npm run dev` serves mkcert-HTTPS on `https://localhost:<port>/` AND on `https://<dev-machine-LAN-ip>:<port>/` for real-device testing. Verified on iOS Safari + Android Chrome (Phase 1 SC1–SC5 sign-off).

## The Thinnest End-to-End Verifiable Slice

Plan 01 (`01-01-PLAN.md`) delivers the slice. Plan 02 (`01-02-PLAN.md`) hardens its lifecycle. Together they produce:

```
BROWSER LOAD
  index.html → main.ts
  main.ts at DOMContentLoaded:
    installSecureContextGate()   ← D-03 / AUDIO-05 (plan 02)
    wire #toggle click handler   ← plan 01

USER CLICKS 开始  (USER GESTURE — required)
  AudioPipeline.start():
    getUserMedia({audio:{AEC:false, AGC:false, NS:false}})   ← AUDIO-01
    verifyConstraints(stream): track.getSettings() → warn if mismatch (WebKit #179411)
    const ctx = new AudioContext()                           ← lazy, in gesture (AUDIO-04)
    read ctx.sampleRate → carry everywhere (CF-04)
    if ctx.state === 'suspended': await ctx.resume()         ← plan 02 (AUDIO-04)
    await ctx.audioWorklet.addModule(workletUrl)             ← Vite ?url (NOT ?worklet)
    source = ctx.createMediaStreamSource(stream)
    node   = new AudioWorkletNode(ctx, 'rms-source-processor')
    source.connect(node);  node NOT connected to ctx.destination (feedback avoidance)
    node.port.onmessage → frameQueue.push(e.data)            ← no DOM writes here (Pitfall 5)
    requestAnimationFrame loop: drain frameQueue → computeRMS → levelBar.setLevel()  ← CF-05

AUDIO RENDER THREAD (128-sample quantum)
  RmsSourceProcessor.process(inputs):
    const input = inputs[0]?.[0]   // Float32Array(128), mono
    const copy = new Float32Array(input)
    port.postMessage({type:'frame', samples:copy, time:currentTime, sampleRate}, [copy.buffer])
    return true

RELEASE (Stop click OR visibilitychange→hidden OR pagehide OR beforeunload)
  pipeline.releaseMic()  ← idempotent (plan 02): runs exactly once even if all 4 fire
    tracks.forEach(t => t.stop())      → OS mic indicator OFF
    source.disconnect(); node.disconnect()
    ctx.close()
    cancelAnimationFrame(rAfHandle)
    levelBar.reset()
    setStatus('已停止')                  ← NO auto-resume on tab return (D-04)
```

## Exact Commands to Run It

```bash
# One-time setup (do this on the dev machine)
# 1. Install mkcert system binary (NOT npm):
#    Windows:  choco install mkcert
#    macOS:    brew install mkcert
#    Linux:    see mkcert GitHub README
mkcert -install   # installs the trusted local CA

# 2. Install project deps (plan 01 Task 1 pins these versions)
npm install

# 3. Run the dev server over mkcert HTTPS, exposed to the LAN
npm run dev
# Prints something like:
#   Local:    https://localhost:5173/
#   Network:  https://192.168.x.x:5173/

# 4. Run the Wave 0 test suite (plan 01 + plan 02 = 5 test files)
npx vitest run

# 5. Type-check + build
npm run build
```

## How to Verify on a Real Device

Put a phone (iPhone or Android) on the same WiFi as the dev machine. Open the **Network** URL (`https://192.168.x.x:5173/`) in iOS Safari or Android Chrome. Then walk ROADMAP Phase 1 Success Criteria 1–5 (the full manual checklist lives in `01-02-PLAN.md` Task 4 and `01-RESEARCH.md` §Real-Device Verification Checklist):

1. **SC1 capture** — tap 开始 → grant mic → status 采集中 → DevTools console shows AEC/AGC/NS all `false` (Safari AEC may show `true` → warning only, not blocked).
2. **SC2 off-main-thread** — sing/hum → RMS bar moves; Performance timeline shows main thread free of audio work.
3. **SC3 gesture resume** — tap 停止 then 开始 → capture resumes; no "AudioContext not allowed to start" warning (proves resume works over HTTPS, not just localhost).
4. **SC4 secure-context gate** — open `http://<lan-ip>:<port>/` (force HTTP) → full-screen block + 跳转 HTTPS button → tap → URL rewrites to `https://`, app loads.
5. **SC5 mic release** — tap 开始 → background the app → OS mic indicator (orange dot / status bar icon) turns OFF within ~1s → return to tab → status 已停止, button 开始, NO auto-capture.

All five must pass on BOTH iOS Safari AND Android Chrome for Phase 1 sign-off.

## Out of Scope (Deferred to Later Slices)

This skeleton intentionally does NOT include — and later phases must not assume it does:

- **Pitch detection** (AUDIO-03) — Phase 2 adds pitchy MPM. The frame contract (`{type:'frame', samples, time, sampleRate}`) is the seam; Phase 2 windows `samples` into 2048-sample blocks with no wire-format change.
- **Canvas pitch-curve visualization, note names, target-note overlay, feedback colors** (VIS-01..05) — Phase 3. The Phase 1 DOM RMS bar is deliberately NOT a Canvas so Phase 3 doesn't rewrite it.
- **Exercise framework / first mode** (EXER-01/02) — Phase 4 reuses `AudioPipeline.start()/stop()`/`releaseMic` as its practice state machine's lifecycle primitives.
- **Practice loop + localStorage persistence** (LOOP-01, PERS-01/02) — Phase 5. localStorage NEVER enters the audio-frame path (CF-06); Phase 5 adds a `flushLocalStorage` action to the existing `createReleaseMic` action list so a single release entrypoint covers both.
- **Permission-recovery UI, iOS Safari deep hardening, production HTTPS deploy (Vercel/Netlify), cross-browser consistency** (PLAT-01..04) — Phase 6. Phase 1 only needs local mkcert HTTPS for phone testing; the `installSecureContextGate()` pure helpers (`shouldBlock`, `toHttpsUrl`) are the stable seam Phase 6 extends with production-deploy detection.
- **AnalyserNode main-thread fallback** — explicitly REJECTED by D-02. Never coming back. If a browser doesn't support AudioWorklet, the app shows an upgrade-browser error, not a fallback pipeline.
- **Multi-mic device picker, raw waveform oscilloscope, AI vocal timbre analysis, social/sharing, native mobile app** — see REQUIREMENTS.md §Out of Scope.

## Subsequent Slice Plan

Each later phase adds one vertical slice on top of this skeleton without altering its architectural decisions:

- **Phase 2 (Pitch-Detection Algorithm):** Add a `pitchy` MPM detector that consumes the `FrameMessage` stream — windowing accumulated `samples` into 2048-sample blocks, emitting `(Hz, confidence, timestamp)`. No change to the audio pipeline, worklet, or frame contract.
- **Phase 3 (Visualization + Feedback):** Add Canvas + rAF scrolling pitch curve, note-name display, target-note overlay, feedback colors, reference-tone oscillator (Web Audio `OscillatorNode`). The Phase 1 DOM RMS bar is retired or kept as a secondary meter.
- **Phase 4 (Exercise Framework + First Mode):** Add pluggable `ExerciseMode` / `TargetProvider` / `ScoringStrategy` interfaces and a playable "pitch-match" mode. Reuses `AudioPipeline` + `releaseMic` lifecycle verbatim.
- **Phase 5 (Practice Loop + Persistence):** Add one-tap 重练 + localStorage persistence of derived results. Adds a `flushLocalStorage` action to `createReleaseMic`.
- **Phase 6 (Mobile/Permission UX + Polish):** Permission引导 page, `NotAllowedError` device-specific recovery, iOS Safari hardening, production HTTPS deploy (Vercel/Netlify) — extends `installSecureContextGate()` and the permission-error UI surfaces.
