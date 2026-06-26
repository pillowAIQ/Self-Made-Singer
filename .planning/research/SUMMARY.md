# Project Research Summary

**Project:** Self-Made-Singer
**Domain:** Real-time browser-based vocal/singing training web app (microphone capture → pitch detection → visualization → corrective feedback)
**Researched:** 2026-06-26
**Confidence:** HIGH (features, architecture, pitfalls); MEDIUM (stack version pins)

## Executive Summary

Self-Made-Singer is a **pure-frontend, browser-native real-time pitch-training web app**. Experts in this domain build it on exactly one spine: `getUserMedia → AudioContext → pitch detection → Canvas visualization → target comparison → feedback`. Every serious competitor (Vanido, Sing Sharp, Riyaz, Singscope, Vocal Pitch Monitor, Singing Carrots) shares this pipeline; what differs is the target source, the feedback framing, and the curriculum layer on top. The research is unanimous: this pipeline is non-negotiable table stakes, and PROJECT.md has correctly identified it as the core. The recommended approach is a deliberately minimal Vite + TypeScript static SPA, no backend, no accounts, no meta-framework — the product's biggest competitive wedge is **zero-friction, zero-install, privacy-first (audio never leaves the device)**, a position most native-app competitors structurally cannot match.

The recommended engine is **time-domain YIN via the `pitchy` library** (MPM-based, real-time-tuner-focused) running **off the main thread** via `AudioWorklet` (with a Worker offload path if DSP overruns the ~3ms render-quantum budget), visualized on **HTML Canvas 2D redrawn via `requestAnimationFrame`** reading from a pitch ring buffer that lives **outside React/reactive state**. The single hardest technical surface is the threading/lifecycle architecture: pitch detection must never run on the main thread, the `AudioContext` must be created lazily inside a user-gesture handler, the AudioWorklet must complete a `ready` handshake before config is sent, and `getUserMedia` audio constraints must explicitly disable `echoCancellation`/`autoGainControl`/`noiseSuppression` (browser DSP corrupts pitch-detector confidence). These are all Phase-1 architectural commitments — they are cheap to do right and very expensive to retrofit.

The top risks, in priority order: (1) **main-thread DSP baked into the architecture** (the path of least resistance copied from `cwilso/PitchDetect`; forces a pipeline rewrite — avoid by deciding the AudioWorklet+Worker boundary up front); (2) **octave errors** (pitch reported at 2×/½× true frequency — the most common pitch-detection complaint; mitigate with YIN not naive autocorrelation, range-clamping to 80–1100 Hz, threshold tuning, and a median/continuity filter before any feedback is shown); (3) **iOS Safari permission trap** (after one denial, the browser never re-prompts and the app is silently dead; mitigate with a permission-priming screen, ask-at-moment-of-need, and explicit `NotAllowedError` recovery UI — do not defer permission UX to "polish"); (4) **`AudioContext` silently suspended in production** (works on localhost, dead on HTTPS deploys; mitigate with lazy gesture-bound construction + `resume()`); (5) **voiced/unvoiced confusion** (ghost pitches on silence, dropouts on breathy phonation; mitigate with an explicit RMS/energy gate + time-smoothed voicing decision). Mobile/iOS testing must happen from Phase 1 onward — iOS Safari is where desktop-assumed architectures die.

## Key Findings

### Recommended Stack

A deliberately minimal pure-frontend stack. Every component earns its place by serving the low-latency mic→pitch→canvas pipeline; anything that doesn't is explicitly excluded (no backend, no database, no meta-framework, no React-in-v1 if UI stays under ~5 components, no Tone.js, no WASM until profiling demands it). Versions verified June 2026 via npm/official sources; pin a minor, not `latest`. The MVP path is deliberately main-thread `AnalyserNode` polling + `pitchy`, with AudioWorklet as a measured Phase-2 upgrade only if latency > ~50ms or frames drop. See STACK.md for full rationale and the "What NOT to Use" table.

**Core technologies:**

- **Vite 8.x (or 7.x LTS)** — build tool + dev server; first-class Web Worker/`?worklet` module imports, instant HMR. Pick the version your Node supports; the difference is immaterial at this app size.
- **TypeScript 6.0.x (5.9.x acceptable)** — type safety around DSP buffer math (`Float32Array`, sample indices) prevents whole classes of off-by-one bugs. TS 6 is a stable "bridge release"; pin a minor.
- **Web Audio API (W3C 1.1, browser-native)** — the only standards-based path to low-latency mic audio. `AudioContext`, `MediaStreamSource`, `AnalyserNode`, `AudioWorklet`.
- **getUserMedia / MediaDevices (browser-native)** — mandatory mic capture. Requires HTTPS or localhost.
- **HTML Canvas 2D + `requestAnimationFrame` (browser-native)** — 60fps streaming line plot with no DOM reflow cost. SVG would thrash the DOM at this update rate.
- **`mkcert` + `vite-plugin-mkcert`** — local HTTPS so mic API works for mobile-LAN testing from day one.

**Pitch detection:**

- **`pitchy` 4.1.x** — **primary.** McLeod Pitch Method (MPM), purpose-built for real-time tuners in pure TS. Lower octave-error rate than raw autocorrelation for monophonic voice. Pair directly with `AnalyserNode.getFloatTimeDomainData()`.
- **`pitchfinder` 2.3.x** — escape hatch only. Pull in if user testing shows MPM underperforms and YIN A/B is needed. **Do not pull both on day one** — treat the detector as an interface (see ARCHITECTURE.md).

**Supporting (deferred, not MVP):**

- **AudioWorklet + optional Worker** — Phase-2 upgrade path for moving DSP off the main-thread `AnalyserNode` polling loop. Migrate when measured latency > ~50ms or frames drop.
- **OffscreenCanvas + Web Worker** — only when DSP *and* rendering compete on the main thread, with profiling proof. Premature without measurements.
- **vitest 3.x** — unit-test DSP/algorithm helpers (pure functions are trivially testable).
- **Tone.js 15.x** — only if a later phase adds synthesized reference tones / metronomes / backing tracks. **Not for v1.**

**Critical version constraint:** Never hardcode `44100` — read `audioContext.sampleRate` (common source of ~8% pitch errors). `vite@8.x` needs Node 20.19+/22.12+; use Vite 7.x on older Node.

### Expected Features

See FEATURES.md. The feature landscape is built from 8+ competitors and confirms the PROJECT.md pipeline as non-negotiable. The single most important finding: the **pluggable exercise-framework abstraction is P1 and architectural, not just a feature** — design the seam early because every planned mode (scale, sing-along, hear-and-repeat) reduces to a `TargetProvider` + `ScoringStrategy` pair.

**Must have (table stakes):**

- Microphone capture via getUserMedia (with graceful permission-denial UX)
- Real-time monophonic pitch detection (YIN) running per-frame without blocking UI
- Real-time pitch-curve visualization (Canvas, time × pitch) + detected note name + octave
- Reference tone / simple exercise playback (Web Audio)
- Target-pitch overlay + sharp/flat/on-pitch color-coded feedback
- One exercise mode end-to-end (pitch-matching is the simplest)
- "Try again" replay loop + result saved to localStorage
- Plug-in exercise framework interface (architectural — do early)
- Zero-account, zero-install, HTTPS-hosted, mobile + desktop browser support

**Should have (competitive / differentiators):**

- **Zero-friction browser launch (no install, no account)** — the single biggest wedge; the "anti-feature" is the feature (resist adding login/upload/onboarding gates)
- **Sub-100ms perceived latency on pitch feedback** — a real, defensible moat against laggy competitors; engineering-heavy, flag as research phase
- **Hear-and-repeat (call-and-response) mode** — bridges passive ear-training apps and active singing apps; few products do this well; highest-complexity exercise type, sequence last
- **Detailed per-note post-session breakdown** — "flat on the C4→G4 leap by ~30 cents, 3 times"; genuinely useful and rare
- **Privacy-first (audio never leaves device)** — comes free from the v1 architecture; market it
- **Tunable tolerance / difficulty** — beginners want a wider window, advanced users want strict cents-grading; a slider reusing the same comparison logic

**Defer (v1.x):** vocal-range detection + auto-transpose; scale sing-along + hear-and-repeat modes (after framework seam proven); per-note breakdown; custom melody import.

**Defer (v2+, requires explicitly giving up a v1 differentiator):** accounts + cloud sync (gives up "no account"); AI vocal-technique analysis (gives up "honest measurement," dubious accuracy); social/duets (gives up "privacy-first"); licensed karaoke song library (enormous cost/complexity, separate product category).

**Anti-features (commonly requested, will derail v1):** karaoke song library; social/duets; AI technique analysis; accounts + cloud sync; video lessons; gamification-heavy streaks/badges (widely documented to *fail* at behavior change); scoring that pretends to be a vocal coach (credibility risk); breath-support measurement (not a solved problem from a mic signal); polyphonic feedback over backing tracks.

### Architecture Approach

See ARCHITECTURE.md. A pure-frontend SPA decomposed into five layers: UI (main thread) → Core App/State (main thread) → Audio Graph (Web Audio API) → Processing (audio render thread + Worker) → Domain/Algorithm (TargetProvider, ComparisonEngine, ScoringStrategy, Persistence). The dominant architectural concern is **keeping audio analysis off the main (UI) thread** so neither pitch detection nor Canvas rendering causes the other to stutter. Data flows strictly forward along the audio pipeline; control/configuration flows back down from the UI. The load-bearing boundary is **UI ↔ AudioEngine**: React never touches `AudioContext` — the AudioEngine exposes only `start(mode)`, `stop()`, and an `onPitch` event stream. The pluggable seam is **ExerciseSession ↔ TargetProvider/ScoringStrategy**, expressed as the classic Strategy pair.

**Major components:**

1. **MicCapture** — acquire mic stream with constraints OFF (`echoCancellation/autoGainControl/noiseSuppression:false`, `channelCount:1`); expose `MediaStreamAudioSourceNode`.
2. **AudioEngine (facade)** — owns `AudioContext` (created lazily in a user gesture), wires the graph, exposes `onPitch` event stream. The single most important wall in the codebase.
3. **PitchDetector** — pure function `(samples) → {hz, confidence}`; unit-testable with canned buffers; swappable (YIN ↔ `pitchy` ↔ WASM) without touching the graph.
4. **PitchWorklet (+ optional PitchWorker)** — `AudioWorkletProcessor.process()` runs on the audio render thread (~2.9ms/quantum); heavy DSP offloaded to a Worker when it risks overrunning the budget. Transferable buffers only — never copy `Float32Array` across `postMessage`.
5. **ExerciseSession** — holds active config + target sequence; ticks time; the seam where exercise modes plug in.
6. **TargetProvider / ScoringStrategy (pluggable)** — one impl pair per exercise mode; the shared pipeline never changes when adding a mode.
7. **ComparisonEngine** — pure delta computation over `(target[], user[])` on a shared time axis.
8. **Visualizer** — Canvas scrolling curve + target overlay + live cursor at 60fps; reads from a ring buffer on `requestAnimationFrame`, **never** from reactive state.
9. **FeedbackPanel** — sharp/flat/on-pitch; subscribed to delta stream; octave-rejection layer must sit *before* feedback computation.
10. **ResultRecorder / Persistence** — localStorage wrapper; schema forward-compatible for future cloud-sync; stores only derived results, never raw audio.

**Critical patterns:** AudioWorklet for off-main-thread capture/analysis (never `ScriptProcessorNode`); keep heavy DSP out of `process()` via Worker hand-off; pluggable exercise mode = Strategy pair not god-object; high-frequency audio path decoupled from React via a mutable ring buffer (Anti-Pattern 3 — `setPitches([...prev, new])` on every frame wrecks render performance). **Important sequencing rule from ARCHITECTURE.md:** abstract the exercise-mode seam *after exactly one concrete mode exists* — abstracting with zero implementations is the classic over-engineering trap.

### Critical Pitfalls

See PITFALLS.md (HIGH confidence, primary sources). Top pitfalls with prevention strategies:

1. **Main-thread pitch detection blocks the UI** — the path of least resistance (copying `cwilso/PitchDetect`'s `AnalyserNode`+`rAF` pattern). Decide the AudioWorklet (+Worker offload) architecture in Phase 1; never run the autocorrelation/difference-function loop on the main thread. **Phase 1.**
2. **Octave errors (2×/½× the true frequency)** — most common pitch-detection complaint; destroys user trust when shown as feedback. Start with YIN (not naive ACF), tune threshold (~0.10–0.15), clamp to 80–1100 Hz, median-filter the output, exploit temporal continuity. **Phase 2 (algorithm tuning).**
3. **iOS Safari permission trap (no re-prompt after denial)** — the app is silently dead on iPhone with no in-page recovery. Build a permission-priming screen, ask at moment of need from "Start exercise," and show explicit `NotAllowedError` recovery UI with device-specific Settings instructions. **Phase 1 plumbing + first UI phase — do NOT defer to "polish."**
4. **`AudioContext` silently suspended in production** — works on localhost, dead on HTTPS deploy. Create lazily inside a user-gesture handler; `resume()` if suspended; show "Tap to begin" if `state === 'suspended'`. **Phase 1.**
5. **AudioWorklet init races & silent GlobalScope failures** (WebAudio issue #1767 — no error reporting in the worklet scope) — always `await addModule()` before constructing the node; register `port.onmessage` first in the constructor; implement a `ready` handshake; wrap constructor/`process()` in try/catch that posts errors over the port. **Phase 1.**
6. **Voiced/unvoiced confusion & noisy-room collapse** — ghost pitches on silence, dropouts on breathy phonation. Explicit RMS/energy gate + noise floor measured at session start + time-smoothed voicing decision. **Phase 2 (gate) + Phase 3 (smoothing).**
7. **Buffer too small for low notes / latency-accuracy mismanaged** — bass E2 (~82 Hz) needs ≥1100 samples for two periods; do the math first, use 50–75% overlap with a Hann window to recover update rate, decouple detection cadence from UI redraw rate, target <100ms end-to-end. **Phase 2.**
8. **getUserMedia/AudioWorklet unavailable without HTTPS** — both are secure-context-only; localhost masks the bug. HTTPS everywhere from day one (Vercel/Netlify free TLS, or `mkcert` for LAN testing); feature-detect `isSecureContext` at bootstrap and fail with a clear message. **Phase 1.**

## Implications for Roadmap

Based on combined research, suggested phase structure. The ordering is driven by a strict dependency chain (capture → detect → visualize → compare → feedback → modes → persistence → polish) and by the fact that Phase 1 is pitfalls-dense with load-bearing, expensive-to-retrofit architecture.

### Phase 1: Audio Pipeline Foundation (the spine)

**Rationale:** The threading/lifecycle architecture is load-bearing and the single most expensive thing to retrofit. Mic capture, AudioContext gesture-bound lifecycle, AudioWorklet scaffolding, HTTPS/secure-context guards, permission plumbing, and mic-release/`visibilitychange` cleanup must all land here. These are 5-line fixes done right and silent-production-bugs done wrong.
**Delivers:** A pipeline that can hear the mic, capture off the main thread, and stream `(hz, t, confidence)` events out of an AudioEngine facade — verifiable on real iOS Safari + Android Chrome over HTTPS, not just localhost.
**Addresses (features):** Microphone capture; (partial) real-time pitch detection wiring.
**Avoids (pitfalls):** 1 (main-thread DSP), 2 (suspended context), 3 (worklet init), 4 (MessagePort race), 9 (iOS permission trap plumbing), 10 (HTTPS), mic-not-released privacy bug.
**Stack:** Vite, TypeScript, Web Audio API, getUserMedia, AudioWorklet, `mkcert`.

### Phase 2: Pitch-Detection Algorithm (accuracy)

**Rationale:** Owns the accuracy pitfalls (octave errors, voicing, buffer/window sizing, sustained-note drift). These require calibration with real recorded vocal samples across bass–soprano and explicit acceptance tests — not "it works on my voice." Lock down buffer/window sizing here because it propagates into the AudioWorklet ring-buffer design.
**Delivers:** A `PitchDetector` (YIN via `pitchy`, behind an interface) that meets acceptance criteria: lowest supported note tracks correctly, ≤ X% octave-error frames on recorded samples, 10-second sustained notes track without drops, sub-100ms end-to-end latency on a minimum-spec device.
**Addresses (features):** Real-time monophonic pitch detection (YIN) per-frame without blocking UI; the core engine.
**Avoids (pitfalls):** 5 (octave errors), 6 (voiced/unvoiced), 7 (buffer sizing), 8 (sustained-note drift).
**Stack:** `pitchy` 4.1.x primary; `pitchfinder` 2.3.x as documented escape hatch only if needed; vitest for canned-buffer unit tests.

### Phase 3: Visualization + Feedback (the trainer layer)

**Rationale:** Visualization is where the MVP success criterion ("real-time pitch visualization running") becomes visible. Feedback turns the monitor into a trainer. Octave-rejection layer must sit *before* feedback computation so bad detections never reach the user.
**Delivers:** Canvas scrolling pitch curve (rAF, reading from a ring buffer outside React) + detected note name/octave; reference tone playback; target-pitch overlay + sharp/flat/on-pitch color-coded feedback.
**Addresses (features):** Real-time pitch-curve visualization; reference tone playback; target overlay + sharp/flat feedback; note name + octave display.
**Avoids (pitfalls):** canvas redraw thrash (throttle to rAF); octave jumps shown as feedback (rejection layer before feedback); pitched curve jitter on silence (Phase 2 gate + Phase 3 smoothing).
**Stack:** HTML Canvas 2D, `requestAnimationFrame`; Web Audio oscillator for reference tone.

### Phase 4: Exercise Framework + First Mode (validate the seam)

**Rationale:** Build exactly one concrete exercise mode end-to-end (pitch-matching is simplest), then extract the `ExerciseMode` / `TargetProvider` / `ScoringStrategy` interface around the *actual* differences observed. Per ARCHITECTURE.md Anti-Pattern 4, abstracting the seam before a second mode exists is the over-engineering trap; abstracting after several modes means refactoring real features. This phase lands at the Goldilocks moment.
**Delivers:** Pitch-matching exercise mode end-to-end (target → sing → compare → feedback → score); the pluggable interface validated against one real implementation.
**Addresses (features):** Plug-in exercise framework (architectural); one exercise mode end-to-end (pitch-matching).
**Avoids (pitfalls):** god-object exercise mode (Strategy pair, not one class); premature abstraction.

### Phase 5: Practice Loop + Persistence (close the loop)

**Rationale:** "Try again" and saved results are low-complexity (LOW) but first-class — they close the practice loop and are table stakes for a public launch.
**Delivers:** "Try again" replay; result saved to localStorage with a forward-compatible schema (so future cloud-sync can layer on without a rewrite); stores derived results only, never raw audio.
**Addresses (features):** Replay/re-practice same exercise; session result saved locally.
**Avoids (pitfalls):** storing raw audio in localStorage (privacy breach scope creep); synchronous localStorage on the audio frame path.

### Phase 6: Mobile/Permission UX + Polish (the iOS-first hardening)

**Rationale:** Permission UX cannot be deferred to "polish" — on iOS it determines whether the app works at all. But it lands *after* the spine exists so it can be tested against a real working pipeline. Includes latency tuning to the agreed budget on a minimum-spec device.
**Delivers:** Permission-priming screen; `NotAllowedError` recovery UI with device-specific Settings instructions; live input-level meter; "Tap to begin" affordance for suspended context; end-to-end latency verification on mid-range phone.
**Addresses (features):** Mic-permission onboarding + browser support; cross-device consistency (don't break on mobile).
**Avoids (pitfalls):** 9 (iOS permission trap, full UX); high denial rates from asking at launch; latency noticeable (>150ms).
**Stack:** Permissions API (feature-detected); cross-browser verification on iOS Safari / Android Chrome / Firefox.

### Phase 7+ (post-MVP, post-validation): Additional modes + range detection

**Rationale:** Trigger only after the spine is proven with real users. Sequenced by complexity: vocal-range detection + auto-transpose first (enhances the framework without a new mode), then scale sing-along, then hear-and-repeat last (highest complexity — needs a record-window state machine; also the strongest differentiator).
**Delivers:** Vocal-range detection + auto-transpose; scale sing-along mode; hear-and-repeat (call-and-response) mode; per-note post-session breakdown; tunable difficulty slider; (later) custom melody import via the target-source interface.
**Addresses (features):** All P2/P3 differentiators.
**Avoids (pitfalls):** breath-support measurement (anti-feature — show pitch stability instead); polyphonic feedback over backing tracks (anti-feature — use isolated target tones).

### Phase Ordering Rationale

- **Phase 1 first** because the threading/lifecycle architecture is load-bearing and retrofitting main-thread DSP into a Worker later means rewriting the data-flow boundary (HIGH recovery cost per PITFALLS.md). Every subsequent phase extends this spine; none branches away.
- **Phase 2 before Phase 3** because visualization needs pitch events to render, and accuracy pitfalls (octave errors, voicing) must be solved in the algorithm *before* they can be shown as feedback (octave-rejection sits before feedback computation).
- **Phase 4 lands at the Goldilocks moment for abstraction** — after exactly one concrete exercise mode exists (validates the seam) and before a second forces a refactor (per ARCHITECTURE.md Anti-Pattern 4).
- **Phase 5 after the trainer works** because the replay loop + persistence close the practice loop that the trainer opens; low complexity, but no value without a working trainer.
- **Phase 6 (mobile/permission UX) is NOT deferred to a final "polish" bucket** — iOS Safari is where desktop-assumed architectures die. But it lands after the spine so it can be tested against a real working pipeline rather than a stub.
- **This grouping mirrors the architecture's component boundaries** (audio/ → pitch/ → ui/Visualizer → exercise/ → persistence/) so each phase maps cleanly to a directory and is independently verifiable.

### Research Flags

Phases likely needing deeper `/gsd-plan-phase --research-phase <N>` during planning:

- **Phase 1 (Audio Pipeline Foundation):** HIGH research need. AudioWorklet + Worker + SharedArrayBuffer design pattern, MessagePort handshake protocol, secure-context feature detection, mic-release lifecycle. Cross-browser quirks (iOS Safari `echoCancellation:false` ignoring, WebKit bug 208667). This is the most failure-prone phase.
- **Phase 2 (Pitch-Detection Algorithm):** HIGH research need. YIN threshold tuning, overlap/window math, voiced/unvoiced gating, octave-error rejection. Requires calibration methodology with recorded vocal samples across bass–soprano. The `pitchy` vs `pitchfinder` decision may need A/B testing with real singers.
- **Phase 6 (Mobile/Permission UX):** MEDIUM research need. iOS Safari permission model specifics, Permissions API feature-detection matrix, recovery-UI copy patterns (NN/g, Appcues referenced in PITFALLS.md).

Phases with standard, well-documented patterns (skip deep research-phase):

- **Phase 3 (Visualization + Feedback):** Canvas + rAF is canonical; the only research-worthy item is ring-buffer vs reactive-state decoupling (already documented as Anti-Pattern 3).
- **Phase 4 (Exercise Framework):** Classic Strategy pattern; the interface sketch is already in ARCHITECTURE.md.
- **Phase 5 (Persistence):** localStorage wrapper; the only constraint (forward-compatible schema, no raw audio) is already documented.

## Confidence Assessment

| Area | Confidence | Notes |
|------|------------|-------|
| Stack | MEDIUM | Versions verified via npm/official sources June 2026. Library choice (`pitchy` MPM) cross-referenced across MDN, W3C, academic paper, tutorials, GitHub — MEDIUM because algorithm/library rationale relies on practitioner consensus, not benchmarks. The v1 MVP (AnalyserNode polling) vs Phase-2 (AudioWorklet) split is a judgment call contingent on measured latency. |
| Features | HIGH | Cross-verified across 8+ competitor products, multiple review roundups, Reddit teacher discussions, and app store listings. Feature-dependency graph is internally consistent and matches PROJECT.md. |
| Architecture | HIGH (audio pipeline) / MEDIUM (exercise-mode abstraction) | Audio pipeline patterns are documented ecosystem standards (MDN, Chrome for Developers, WebAudio issues). The `ExerciseMode`/`TargetProvider`/`ScoringStrategy` Strategy-pair abstraction is design synthesis from PROJECT.md's stated requirement — not a documented ecosystem standard; seam must be validated against a real second mode before being considered stable. |
| Pitfalls | HIGH | Primary sources (MDN, Chrome for Developers, WebKit bugs, WebAudio GitHub issues, original YIN paper) cross-referenced with practitioner reports (Stack Overflow, HN, DSP SE). Phase-to-pitfall mapping is specific and actionable. |

**Overall confidence:** HIGH. The domain is well-trodden; the risks are known and enumerated; the recommended stack is conservative and purpose-built. The principal residual uncertainty is **algorithm accuracy on real singing voices** (octave errors, breathy phonation, noisy rooms) — this is inherently empirical and requires calibration in Phase 2.

### Gaps to Address

- **Algorithm accuracy on real singers** — `pitchy` MPM vs `pitchfinder` YIN is a "start with MPM, A/B if needed" recommendation. Plan for a calibration spike in Phase 2 with recorded vocal samples spanning bass–soprano, breathy onsets, vocal fry, and noisy-room captures. Validate the `PitchDetector` interface so a swap is localized.
- **Exercise-mode seam stability** — the `TargetProvider`/`ScoringStrategy` interfaces are synthesized, not standardized. Flag Phase 4 as the validation point: after one concrete mode exists, audit the interface against the *actual* differences before locking it.
- **Measured end-to-end latency** — "~50ms floor, target <100ms" is from practitioner reports (Jeff Kaufman), not measured on this app's minimum-spec device. Phase 1 architecture + Phase 2 tuning must include an explicit latency budget and measurement methodology.
- **Hear-and-repeat record-window state machine** — the highest-complexity differentiator (Phase 7+); its state-machine design is not yet detailed. Research it when that phase approaches.
- **iOS Safari `echoCancellation:false` honoring** — WebKit bug #179411 means the constraint may be ignored on Safari; needs runtime verification and a graceful-degradation fallback (warn user, accept higher noise floor) designed in Phase 1.
- **Cloud-sync data-layer forward-compatibility** — schema for localStorage must anticipate v2 cloud-sync without a migration; design the schema in Phase 5 with this in mind, but cloud-sync itself stays out of scope per the anti-feature list.

## Sources

### Primary (HIGH confidence)

- [Web Audio API 1.1 Specification (W3C)](https://www.w3.org/TR/webaudio-1.1/) — AudioWorklet, AnalyserNode official surface
- [MDN — Background audio processing using AudioWorklet](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Using_AudioWorklet) — canonical worklet pattern, addModule-before-construct
- [MDN — AudioWorkletProcessor.process()](https://developer.mozilla.org/en-US/docs/Web/API/AudioWorkletProcessor/process) — `return false` semantics
- [MDN — MediaDevices.getUserMedia()](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia) — HTTPS, error types, permission model
- [MDN — Web Audio API Best Practices](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Best_practices) — gesture-bound context lifecycle
- [Chrome for Developers — Audio worklet design pattern](https://developer.chrome.com/blog/audio-worklet-design-pattern) — ring buffer, SAB+Worker+Atomics gold-standard, 128-frame quantum, ~3ms budget
- [Chrome for Developers — Autoplay policy in Chrome](https://developer.chrome.com/blog/autoplay) — AudioContext suspended-without-gesture
- [de Cheveigné & Kawahara — YIN, a fundamental frequency estimator](http://iro.umontreal.ca/~pift6080/H09/documents/papers/yin_pitch_tracker.pdf) — original algorithm, absolute thresholding vs octave errors
- [WebAudio GitHub Issue #1767](https://github.com/WebAudio/web-audio-api/issues/1767) — AudioWorkletGlobalScope has no error reporting
- [WebKit Bug 208667](https://bugs.webkit.org/show_bug.cgi?id=208667), [WebKit Bug 215884](https://bugs.webkit.org/show_bug.cgi?id=215884), [WebKit Bug 179411](https://bugs.webkit.org/show_bug.cgi?id=179411) — iOS Safari getUserMedia/echoCancellation quirks
- [pitchy on npm](https://www.npmjs.com/package/pitchy) — v4.1.x, MPM, real-time tuner focus
- Competitor feature analysis (Vanido, Sing Sharp, Riyaz, Vocal Pitch Monitor, Singscope, Nail the Pitch, Singing Carrots, PitchReader, Smule) — app store listings and review roundups

### Secondary (MEDIUM confidence)

- [pitchfinder on npm](https://www.npmjs.com/package/pitchfinder) — v2.3.x, multi-algorithm escape hatch
- [Vite releases](https://vite.dev/releases), [TypeScript on npm](https://www.npmjs.com/package/typescript) — version pins (Vite 7/8, TS 6.0.3)
- [Alexander Ellis — Detecting pitch with the Web Audio API and autocorrelation](https://alexanderell.is/posts/tuner/) — reference AnalyserNode→autocorrelation pipeline
- [Fields Journal — Minimising latency of pitch detection for live vocals on the web](https://www.fieldsjournal.org.uk/article/id/445/) — academic, directly on-topic
- [sevagh/pitch-detection (pitchlite)](https://github.com/sevagh/pitch-detection) — WASM YIN+MPM reference
- [Stack Overflow — Pitch detection loses pitch on long notes](https://stackoverflow.com/questions/45562689/), [DSP SE — avoiding frequency doubling/halving](https://dsp.stackexchange.com/questions/17758/) — sustained-note drift, octave errors
- [Hacker News — autocorrelation octave errors](https://news.ycombinator.com/item?id=30748042)
- [Jeff Kaufman — AudioWorklet Latency: Firefox vs Chrome](https://www.jefftk.com/p/audioworklet-latency-firefox-vs-chrome) — ~50ms floor
- [cprimozic.net — AudioWorkletProcessor performance pitfall](https://cprimozic.net/blog/webaudio-audioworklet-optimization/)
- [NN/g — Mobile permission requests](https://www.nngroup.com/articles/permission-requests/), [Appcues — Permission priming](https://www.appcues.com/blog/mobile-permission-priming) — permission UX patterns
- [Best Learn-to-Sing Apps 2026 — Singing Carrots Blog](https://blog.singingcarrots.com/best-learn-to-sing-apps-2026/) — competitive roundup
- [Reddit r/singing — "Are any of the singing apps legit?"](https://www.reddit.com/r/singing/comments/1hgqxnk/are_any_of_the_singing_apps_legit/) — user trust/credibility complaints

### Tertiary (LOW confidence — needs validation during planning)

- [Medium — Streaks: The Gamification Feature Everyone Gets Wrong](https://medium.com/design-bootcamp/streaks-the-gamification-feature-everyone-gets-wrong-6506e46fa9ca) — single source for anti-streaks stance (well-argued, consistent with broader literature)
- [AddPipe — getUserMedia audio constraints](https://blog.addpipe.com/getusermedia-audio-constraints/) — community guide, corroborated by MDN
- [Doist Engineering — Building Ramble](https://www.doist.dev/building-ramble-2-capturing-audio-in-real-time/) — engineering blog, corroborating
- [MDPI — Real-time Visual Feedback in Singing Pedagogy](https://www.mdpi.com/2076-3417/12/21/10781) — academic context

---
*Research completed: 2026-06-26*
*Ready for roadmap: yes*
