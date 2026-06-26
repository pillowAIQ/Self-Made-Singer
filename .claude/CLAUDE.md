<!-- GSD:project-start source:PROJECT.md -->

## Project

**Self-Made-Singer**

Self-Made-Singer 是一个**实时声乐训练 Web 应用**。用户打开网页，对着麦克风跟着练习内容唱歌，应用实时分析用户的音高与音准，与目标对比后给出具体反馈（偏高/偏低/正确），帮助用户反复练习、纠正问题，直到达到目标或自我满意。

面向想要自主练习、提升唱歌水平的个人用户，纯浏览器运行，开箱即用。

**Core Value:** **让用户对着麦克风唱歌时，能实时看到自己的音高、知道哪里不准、并立即得到纠正反馈。**

如果应用只能做好一件事，必须是这件事：实时音高检测 + 可视化 + 即时反馈。其它一切（多种练习模式、账号、历史记录）都可以后置。

### Constraints

- **Tech stack**: 纯前端 Web 应用，浏览器原生 API（Web Audio API、getUserMedia）—— 无需后端即可完成核心功能，部署简单
- **Compatibility**: 需支持现代桌面与移动浏览器，且需 HTTPS 或 localhost（getUserMedia 的安全约束）
- **Performance**: 音频采集与音高检测必须低延迟、实时；分析计算不能阻塞 UI 渲染（需关注主线程性能，必要时用 Web Worker / AudioWorklet）
- **Browser storage**: v1 练习结果仅存 localStorage —— 单设备、有限容量，不支持跨设备

<!-- GSD:project-end -->

<!-- GSD:stack-start source:research/STACK.md -->

## Technology Stack

## Recommended Stack

### Core Technologies

| Technology | Version | Purpose | Why Recommended |
|------------|---------|---------|-----------------|
| **Vite** | 8.x (stable Mar 2026; 7.x LTS line also fine) | Build tool + dev server | Default for greenfield TS web apps. Zero-config TS, instant HMR, first-class support for Web Workers and `?worker`/`?worklet` module imports (critical — AudioWorklet processors live in their own module/global scope). Vite 8 ships Rolldown-integrated build (large perf gains) but for this app size the choice between 7.x and 8.x is immaterial — pick whichever your team's Node version supports; both are production-ready. |
| **TypeScript** | 6.0.x (latest stable 6.0.3, Apr 2026) — 5.9.x also acceptable | Language | Type safety around DSP buffer math (`Float32Array`, sample indices, frequency bins) prevents whole classes of off-by-one bugs in algorithm code. TS 6 is a "bridge release" before the 7.0 architecture rewrite — stable, no breaking churn expected mid-milestone. Pin a minor, not `latest`. |
| **Web Audio API** | W3C Web Audio 1.1 (browser-native) | Mic capture, audio graph, sample access | The ONLY standards-based path to low-latency microphone audio in the browser. Provides `AudioContext`, `MediaStreamSource`, `AnalyserNode`, `AudioWorklet`. No install. Cross-browser (Chrome/Edge/Firefox/Safari with caveats). |
| **getUserMedia / MediaDevices** | browser-native | Microphone permission + capture | Mandatory: it's the only way to obtain a `MediaStream` from the mic. Requires HTTPS or localhost. See *What NOT to Use* for the iOS constraints gotcha. |
| **HTML Canvas 2D + `requestAnimationFrame`** | browser-native | Real-time pitch-curve rendering | Streaming line plot at 60fps with hundreds-thousands of points — Canvas 2D handles this trivially, no DOM reflow cost per frame. SVG would thrash the DOM at this update rate. |

### Pitch Detection (the heart of the app)

| Library | Version | Purpose | Why Recommended |
|---------|---------|---------|-----------------|
| **pitchy** | **4.1.x** (npm `pitchy`) | McLeod Pitch Method (MPM) detector, real-time | **Primary recommendation.** Purpose-built for real-time tuners in pure JS/TS, the simplest correct surface area. MPM is well-suited to monophonic voice (lower octave-error rate than raw autocorrelation). Author Ian Smith McLeod actively maintains it. Ships as TS with types. The `PitchDetector` + `PitchDetector.forFloat32Array(bufferSize)` API is exactly what an `AnalyserNode.getFloatTimeDomainData()` loop produces. |
| **pitchfinder** | **2.3.x** (npm `pitchfinder`) | Multi-algorithm fallback (YIN, MPM, autocorrelation, dynamic wavelet) | **Escape hatch.** Pull this in only if MPM underperforms on real singers and you need to A/B against YIN specifically, or if you want one library with all algorithms. Browser + Node compatible. Larger surface area, more decisions to make. |

### Supporting Libraries

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| **OffscreenCanvas + Web Worker** | browser-native | Move Canvas rendering off the main thread | Use when (a) you migrate DSP into an AudioWorklet AND (b) profiling shows main-thread jank. Not needed for MVP — premature without measurements. |
| **AudioWorklet API** | browser-native | Run pitch detection on the audio thread at 128-sample quantum (~2.9ms @44.1kHz) | **Phase 2 upgrade**, not MVP. Migrate the hot path off main-thread `AnalyserNode` polling when measured end-to-end latency > ~50ms or frames drop under load. |
| **vitest** | 3.x | Unit-testing DSP and algorithm helpers | Pure functions (`differenceFunction`, `cmnd`, `noteToFrequency`) are trivially unit-testable; vitest is the Vite-native runner. Add when you have algorithm code to lock down. |
| **Tone.js** | 15.x | Web Audio abstraction (instruments, transport, scheduling) | **Only if** a later phase adds synthesized reference tones, metronomes, or backing tracks. NOT a pitch detector. Pulling it for v1 MVP adds complexity for zero benefit — see *What NOT to Use*. |

### Development Tools

| Tool | Purpose | Notes |
|------|---------|-------|
| **Vite dev server** | HMR, TLS on localhost | `vite --host` for mobile-device testing on LAN; serve over HTTPS (use `mkcert` + `vite-plugin-mkcert`) because `getUserMedia` requires a secure context even on your phone. |
| **Chrome DevTools → Web Audio panel** | Inspect AudioContext graph, worklets, sample rate | Under Rendering tab you can throttle CPU to mimic mobile; mandatory for real-time perf budgeting. |
| **`mkcert` + `vite-plugin-mkcert`** | Local HTTPS cert | Mic API refuses non-localhost non-HTTPS origins in production-shaped testing. Set this up on day one so mobile testing works. |
| **Edge / Chrome / Firefox / Safari** | Cross-browser verification | Safari has the most Web Audio quirks (echoCancellation bug #179411, AudioWorklet maturity); test there early, not late. |

## Installation

# Scaffold

# Core pitch detection

# Dev tooling

# ONLY if/when you need them (not v1 MVP):

# npm install pitchfinder           # multi-algo fallback

# npm install tone                  # only if adding synthesis/playback later

## Alternatives Considered

| Recommended | Alternative | When to Use Alternative |
|-------------|-------------|-------------------------|
| **pitchy (MPM)** | **pitchfinder (YIN)** | If user testing shows MPM misreads specific singers' voices and YIN benchmarks better. Swap is localized behind a `PitchDetector` interface. |
| **pitchy (pure JS)** | **pitchlite / sevagh-pitch-detection (WASM YIN+MPM)** | If profiling proves pure-JS MPM is the bottleneck AND you've already moved off `AnalyserNode` polling into an AudioWorklet. WASM is a complexity tax (build pipeline, async init) — pay it only with data. |
| **Canvas 2D** | **OffscreenCanvas + Worker** | When DSP and rendering compete for main-thread time and rAF frames drop. Requires measuring first. |
| **Canvas 2D** | **PixiJS / WebGL** | Never, for a single 2D pitch curve. Overkill: a bigger dependency, more API to learn, no benefit at this visual complexity. |
| **Canvas 2D** | **SVG / D3** | Only for *static* target-note overlays (the reference line for a scale exercise). For the *streaming live curve*, SVG re-renders are too expensive. |
| **Vite** | **Next.js / Astro / SvelteKit** | Never for v1. This is a single-page interactive app with no SSR, no routing, no backend. A meta-framework adds bundle size and constraints for nothing. |
| **Web Audio (AnalyserNode → pitchy)** | **WASM-port of CREPE/spice ML model** | v2+ only (PROJECT.md explicitly defers AI vocal analysis). Real-time neural pitch tracking is heavier and not needed for the f0 vs target problem. |
| **getUserMedia → AudioContext** | **WebRTC `RTCRtpReceiver` audio** | Never. WebRTC's value is peer-to-peer streaming; for local analysis it's strictly more complex. |

## What NOT to Use

| Avoid | Why | Use Instead |
|-------|-----|-------------|
| **ScriptProcessorNode** | Deprecated in the spec. Runs its `onaudioprocess` handler on the **main thread**, blocking UI and inducing audio glitches under load. | `AnalyserNode` polling for MVP; `AudioWorklet` for the latency-critical migration. |
| **FFT-only pitch detection** | FFT-bin peak-picking has poor frequency resolution at low vocal frequencies (~80–300Hz) unless you use enormous buffers (high latency), and is octave-error-prone on the harmonic-rich voice signal. | Time-domain YIN / MPM via `pitchy` or `pitchfinder`. |
| **`echoCancellation: true` (default) on the mic track when feeding an AudioContext for analysis** | Browser DSP (AEC/AGC) modulates the amplitude after a few seconds, which corrupts pitch-detector confidence values. Tracked in WebAudio issue #1187. | Set the getUserMedia audio constraints explicitly to `{ echoCancellation: false, noiseSuppression: false, autoGainControl: false }`, then verify with `track.getSettings()`. |
| **Tone.js in v1** | It's an *abstraction over synthesis*, not a detector. Adds ~hundreds of KB and a mental model you don't need for analysis-only. | Raw Web Audio API. Add Tone.js later only if a phase needs synthesis/transport. |
| **A meta-framework (Next/Nuxt/SvelteKit)** | No SSR need, no routing need, no backend need. Adds build complexity, hydration overhead, and framework opinions that fight a custom real-time pipeline. | Vite + vanilla TS (or Vite + a tiny view layer like Preact if/when UI grows). |
| **React in v1** (unpopular but principled) | The MVP UI is one screen with a canvas and a few buttons. React's reconciliation buys you nothing over direct DOM here, and its render cadence can interfere with a tight rAF loop if you wire state wrong. | Vanilla TS DOM manipulation. Revisit if UI complexity grows past ~5 interactive components. |
| **`setInterval` for the render loop** | Drifts relative to the display refresh; causes jank and tearing. | `requestAnimationFrame` — syncs to the browser compositor. |
| **localStorage for anything but final results** | Synchronous API; on the audio frame path it will cause audible glitches. Project spec already restricts it to persisted practice results. | Keep all per-frame state in memory; flush to `localStorage` only on exercise completion. |

## Stack Patterns by Variant

- `getUserMedia` → `AudioContext` → `MediaStreamSource` → `AnalyserNode` (fftSize ~2048)
- Main-thread `requestAnimationFrame` loop: `analyser.getFloatTimeDomainData(buf)` → `pitchy.PitchDetector.forFloat32Array(2048).findPitch(buf)` → `clarity` gate → push to ring buffer → redraw Canvas
- No Web Workers, no AudioWorklet, no WASM. Ship the simplest thing that visibly works.
- Move the pitch-detection call into an `AudioWorkletProcessor`. The `process(inputs)` callback fires every 128-sample quantum (~2.9ms). Buffer internally to 2048 samples, run MPM inside the worklet, `postMessage` the `(pitch, clarity)` pair to the main thread.
- Main thread only redraws Canvas on the latest result via rAF. DSP cost no longer competes with rendering.
- This is the textbook migration path and the API surface is stable in Web Audio 1.1.
- The `getUserMedia → detect → visualize → feedback` pipeline stays identical; only the *target source* and *scoring logic* change. Keep those as pluggable strategy modules behind a `TargetProvider` / `Scorer` interface — this is an architecture concern, not a stack concern. See ARCHITECTURE.md.
- Test `echoCancellation: false` honoring — WebKit bug #179411. Fall back gracefully (warn user, accept higher noise floor).
- AudioWorklet support exists but is buggier than desktop Chrome. Keep the `AnalyserNode` polling path as a runtime fallback behind a feature detection.
- The 128-sample quantum issue (#2632) manifests most on mobile — another reason MVP starts main-thread and migrates deliberately.

## Version Compatibility

| Package A | Compatible With | Notes |
|-----------|-----------------|-------|
| `pitchy@4.x` | Modern browsers (ES2020+), Node 18+ | Pure TS, no native deps. ESM. Works in Vite without config. |
| `pitchy@4.x` | `AnalyserNode.getFloatTimeData` | Buffer size 1024–4096 typical; 2048 is the sweet spot for 80–1100Hz vocal range at 44.1/48kHz. |
| `vite@8.x` | Node 20.19+ (or 22.12+) | Verify your Node version before pinning; if you're on older Node, use Vite 7.x. |
| `AudioWorklet` | Chrome 66+, Firefox 76+, Safari 14.1+ | Universal on modern browsers but Safari has quirks; keep main-thread fallback. |
| `AudioContext` sample rate | Device-dependent (often 44.1k or 48k) | **Never hardcode 44100.** Read `audioContext.sampleRate` and pass it to your pitch detector's frequency math. Common source of off-by-~8% pitch errors. |
| `OffscreenCanvas` | Chrome/Edge/Firefox; Safari 16.4+ | Feature-detect before relying on Worker-render path. |

## Sources

- [Vite releases](https://vite.dev/releases) — verified Vite 7 (Jun 2025), Vite 8 stable (Mar 2026), Vite 8.1.x current
- [TypeScript on npm](https://www.npmjs.com/package/typescript) — verified 6.0.3 latest (Apr 2026)
- [TypeScript 6.0 RC announcement](https://devblogs.microsoft.com/typescript/announcing-typescript-6-0-rc/) — confirms 6.0 is a bridge release before 7.0
- [pitchy on npm](https://www.npmjs.com/package/pitchy) — v4.1.x, Ian Smith McLeod, MPM, real-time tuner focus
- [pitchfinder on npm](https://www.npmjs.com/package/pitchfinder) — v2.3.x, multi-algorithm
- [Web Audio API 1.1 Specification (W3C)](https://www.w3.org/TR/webaudio-1.1/) — AudioWorklet, AnalyserNode official surface
- [Background audio processing using AudioWorklet (MDN)](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Using_AudioWorklet) — canonical worklet pattern
- [AnalyserNode (MDN)](https://developer.mozilla.org/en-US/docs/Web/API/AnalyserNode) — main-thread polling reference
- [Web Audio API performance notes — Paul Adenot (Mozilla)](https://padenot.github.io/web-audio-perf/) — AnalyserNode vs ScriptProcessorNode vs AudioWorklet tradeoffs
- [MediaTrackSettings: echoCancellation (MDN)](https://developer.mozilla.org/en-US/docs/Web/API/MediaTrackSettings/echoCancellation) — getUserMedia constraints
- [Detecting pitch with the Web Audio API and autocorrelation — Alexander Ellis](https://alexanderell.is/posts/tuner/) — reference AnalyserNode → autocorrelation pipeline
- [Minimising latency of pitch detection algorithms for live vocals on the web — Fields Journal](https://www.fieldsjournal.org.uk/article/id/445/) — academic, directly on-topic
- [sevagh/pitch-detection (pitchlite)](https://github.com/sevagh/pitch-detection) — WASM YIN+MPM real-time reference
- [YIN, a fundamental frequency estimator for speech and music — de Cheveigné & Kawahara](https://docs.rs/pitch-detection/latest/pitch_detection/detector/yin/index.html) (Rust docs citing original paper) — algorithm provenance
- [How Real-Time Pitch Detection Works in Your Browser](https://pitchdetector.com/real-time-browser-pitch-detection-explained/) — conceptual overview
- [AudioWorklet is a real world disaster (WebAudio issue #2632)](https://github.com/WebAudio/web-audio-api/issues/2632) — real-world mobile pain
- [echoCancellation + AudioContext amplitude modulation (WebAudio issue #1187)](https://github.com/WebAudio/web-audio-api/issues/1187) — why to disable AEC for analysis
- [WebKit bug #179411 — echoCancellation:false ignored](https://bugs.webkit.org/show_bug.cgi?id=179411) — Safari caveat
- [Basic animations - Canvas API (MDN)](https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Basic_animations) — requestAnimationFrame canonical
- [Consider Animating Your Canvas in a Web Worker (macarthur.me)](https://macarthur.me/posts/animate-canvas-in-a-worker) — OffscreenCanvas upgrade path

<!-- GSD:stack-end -->

<!-- GSD:conventions-start source:CONVENTIONS.md -->

## Conventions

Conventions not yet established. Will populate as patterns emerge during development.
<!-- GSD:conventions-end -->

<!-- GSD:architecture-start source:ARCHITECTURE.md -->

## Architecture

Architecture not yet mapped. Follow existing patterns found in the codebase.
<!-- GSD:architecture-end -->

<!-- GSD:skills-start source:skills/ -->

## Project Skills

No project skills found. Add skills to any of: `.claude/skills/`, `.agents/skills/`, `.cursor/skills/`, `.github/skills/`, or `.codex/skills/` with a `SKILL.md` index file.
<!-- GSD:skills-end -->

<!-- GSD:workflow-start source:GSD defaults -->

## GSD Workflow Enforcement

Before using Edit, Write, or other file-changing tools, start work through a GSD command so planning artifacts and execution context stay in sync.

Use these entry points:

- `/gsd-quick` for small fixes, doc updates, and ad-hoc tasks
- `/gsd-debug` for investigation and bug fixing
- `/gsd-execute-phase` for planned phase work

Do not make direct repo edits outside a GSD workflow unless the user explicitly asks to bypass it.
<!-- GSD:workflow-end -->

<!-- GSD:profile-start -->

## Developer Profile

> Profile not yet configured. Run `/gsd-profile-user` to generate your developer profile.
> This section is managed by `generate-claude-profile` -- do not edit manually.
<!-- GSD:profile-end -->
