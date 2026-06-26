# Pitfalls Research

**Domain:** Real-time browser audio + pitch-detection web app (vocal training)
**Researched:** 2026-06-26
**Confidence:** HIGH

This document catalogues the failure modes that real-time Web Audio + pitch-detection projects hit repeatedly. Each pitfall is specific to this domain (not generic web advice), includes early warning signs, an actionable prevention strategy, and the roadmap phase that should address it. Sources are primary (MDN, Chrome for Developers, WebKit bugs, WebAudio GitHub issues, the original YIN paper) cross-referenced with practitioner reports (Stack Overflow, Hacker News, DSP SE).

---

## Critical Pitfalls

> "Critical" = mistakes that force a rewrite of the audio pipeline, break the core value proposition (real-time pitch feedback), or silently ship a broken product to a class of users/devices.

### Pitfall 1: Pitch detection runs on the main thread and blocks the UI

**What goes wrong:**
The YIN/autocorrelation computation is run inside `requestAnimationFrame` or an `AnalyserNode` callback on the main thread. For a buffer large enough to track low vocal notes (~1100+ samples for an 80 Hz bass), the per-frame cost is several milliseconds. The UI drops frames, the pitch cursor stutters, and on slower devices the page becomes visibly janky. Worse, if the main thread is busy, the audio render quantum can be missed entirely, producing audible glitches.

**Why it happens:**
The path of least resistance. Tutorials like `cwilso/PitchDetect` (the canonical reference everyone copies) run autocorrelation synchronously on the main thread via `AnalyserNode.getFloatTimeDomainData()`. It works in a demo on a fast laptop, so developers never feel the pain until testing on a mid-range phone.

**How to avoid:**
- Move pitch detection OFF the main thread. Two viable architectures:
  - **AudioWorklet** — the DSP runs in `AudioWorkletProcessor.process()` on the dedicated audio thread. Good fit when detection naturally aligns with the 128-frame render quantum after buffering.
  - **Web Worker fed by AudioWorklet via SharedArrayBuffer + Atomics** — the gold standard for heavier algorithms (YIN, pYIN, WASM DSP). AudioWorklet is a thin "audio sink"; a Worker does the compute; they communicate through a lock-free ring buffer in shared memory. This is the pattern Chrome's own Audio Worklet Design Pattern doc recommends for non-trivial processing.
- Never run the inner autocorrelation/difference-function loop on the main thread. `requestAnimationFrame` is for rendering the curve, not for computing pitch.
- Budget strictly: the audio thread has ~3 ms per render quantum at 44.1 kHz. Anything that can overrun must live in a Worker, not the Worklet.

**Warning signs:**
- Pitch cursor visually stutters while UI animates (scroll, modal open, canvas redraw).
- Chrome DevTools Performance trace shows long "Analyze" tasks on the main thread coinciding with audio glitches.
- "It works on my machine" — smooth on desktop, janky on a $200 Android.
- The word `getFloatTimeDomainData` appears inside a `requestAnimationFrame` or `setInterval` callback.

**Phase to address:**
**Phase 1 (audio pipeline foundation).** The threading architecture is load-bearing — retrofitting main-thread DSP into a Worker later means rewriting the data-flow boundary. Decide the AudioWorklet+Worker architecture before writing the algorithm.

---

### Pitfall 2: AudioContext starts "suspended" and the app is silently dead in production

**What goes wrong:**
The app constructs an `AudioContext` at module load / on mount. In production (and especially on mobile), the context is created in the `"suspended"` state because no user gesture has occurred yet. No audio flows, `AnalyserNode` returns silence, pitch detection reports nothing, and the user sees a blank pitch curve. Locally on `localhost` with a hot dev server it often "just works," masking the bug.

**Why it happens:**
Chrome (66+), Safari, and Firefox enforce an autoplay policy: an `AudioContext` created before a user gesture is suspended and must be `resume()`d from within a gesture handler. Developers who create the context eagerly (e.g., in a React `useEffect` or at module top-level) hit this the moment they deploy.

**How to avoid:**
- Create the `AudioContext` **lazily, inside a user-gesture handler** (the "Start exercise" button tap). Do not instantiate it at module load.
- If you must create it early, always call `audioContext.resume()` from within the click/touch handler and check `audioContext.state === 'suspended'`.
- Treat `resume()` as a user-gesture-bound operation. Calling it outside a handler may reject with `NotAllowedError` or leave the context muted.
- Expose context state in the UI: if `state === 'suspended'`, show a "Tap to begin" affordance rather than a silent blank screen.

**Warning signs:**
- Works perfectly on `localhost`, blank/broken when deployed to staging over HTTPS.
- Console contains: *"The AudioContext was not allowed to start. It must be resumed (or created) after a user gesture on the page."*
- `audioContext.state` reads `'suspended'` at the moment you expect audio to be flowing.
- The `AnalyserNode` time-domain buffer is all zeros even though the mic permission was granted.

**Phase to address:**
**Phase 1 (audio pipeline foundation).** The gesture-bound context lifecycle must be wired into the "Start" button from day one — it is a 5-line fix done right and a silent-production-bug done wrong.

---

### Pitfall 3: AudioWorklet module not loaded before node construction (silent failure)

**What goes wrong:**
`new AudioWorkletNode(ctx, 'my-processor')` is called before `await ctx.audioWorklet.addModule(url)` has resolved, or the module fetch silently failed (CORS, wrong MIME type, 404, syntax error). Symptoms range from a thrown `DOMException: AudioWorklet does not have a valid AudioWorkletGlobalScope` / `"AudioWorkletProcessor is not defined"`, to — worse — the node being constructed but `process()` never being called because the processor class was never registered.

**Why it happens:**
`addModule()` is async and easy to forget to `await`, especially in framework lifecycle code. Additionally, the `AudioWorkletGlobalScope` has **no error reporting** (WebAudio GitHub issue #1767): exceptions in the processor constructor or `process()` "silently fail" with no propagation to the main thread. Developers see "no audio" with no error.

**How to avoid:**
- **Always** `await ctx.audioWorklet.addModule(url)` before constructing the node. Enforce this with a small async init function that cannot be bypassed.
- Ensure the worklet file is served with the correct MIME type (`text/javascript` / `application/javascript`) and proper CORS headers — a frequent silent-cause of `addModule` rejection.
- The processor name string passed to `new AudioWorkletNode(ctx, name)` must **exactly match** the name passed to `registerProcessor(name, ...)` inside the worklet. Mismatch = silent non-operation.
- Implement a **handshake**: after construction, have the processor post a `'ready'` message back to the node over the `MessagePort`, and only then begin streaming/processing. This catches the MessagePort race (next pitfall) and confirms the processor actually instantiated.
- For debugging: wrap the processor constructor and `process()` body in `try/catch` that posts the error string over the port, because the global scope won't surface it.

**Warning signs:**
- `process()` breakpoints never hit, but no error is thrown on the main thread.
- "It works in dev (Vite/webpack dev server) but not in production" — production server serves the worklet file with a different MIME type or missing CORS header.
- Intermittent: works on hard refresh, fails on warm load (module cached in a half-state).
- The `DOMException "The user aborted a request"` during `addModule` — a known Chromium module-loader parsing issue.

**Phase to address:**
**Phase 1 (audio pipeline foundation).** The init/handshake sequence is a one-time architectural decision; get it right when first wiring the worklet.

---

### Pitfall 4: MessagePort race — messages dropped before the processor is ready

**What goes wrong:**
The main thread calls `node.port.postMessage(config)` immediately after `new AudioWorkletNode(...)`. Inside the processor, `this.port.onmessage = ...` is registered partway through the constructor (or worse, after some async setup). Messages sent before the handler is wired are silently dropped — configuration never arrives, the processor runs with defaults, and the bug is invisible because there's no error.

**Why it happens:**
`MessagePort` messaging is asynchronous and fire-and-forget. Developers assume ordering that the spec doesn't guarantee. Combined with the GlobalScope's lack of error reporting, dropped messages are uniquely hard to diagnose.

**How to avoid:**
- Register `this.port.onmessage` as the **very first statement** in the `AudioWorkletProcessor` constructor, before any other setup.
- Use a **ready handshake**: the constructor's last action is `this.port.postMessage({ type: 'ready' })`. The main thread waits for this message before sending any config or starting analysis. This turns a silent race into a deterministic protocol.
- Never assume a posted message was received. For critical config, use request/response over the port and retry on timeout during development (log warnings; in production fall back to safe defaults).

**Warning signs:**
- Processor runs but ignores configuration (sample rate, threshold, buffer size) — uses defaults.
- Adding a `setTimeout(() => postMessage(...), 100)` on the main thread "fixes" it — a sure sign of an init race.
- Works on a fast machine, fails intermittently on slower ones.

**Phase to address:**
**Phase 1 (audio pipeline foundation).** The handshake protocol is part of the worklet contract; bake it in when first writing the processor.

---

### Pitfall 5: Octave errors — pitch reported at 2× or ½× the true frequency

**What goes wrong:**
The user sings A4 (440 Hz). The detector reports A5 (880 Hz) or A3 (220 Hz), jumping octaves mid-note. The pitch curve looks visibly wrong, feedback ("you're sharp!") is misleading, and user trust collapses. This is the single most common pitch-detection complaint (dozens of Stack Overflow / DSP SE threads).

**Why it happens:**
All time-domain autocorrelation-family algorithms (naive ACF, YIN, AMDF) produce correlation peaks at the fundamental period **and at its integer multiples and sub-multiples**. With a harmonic-rich signal like the singing voice, a strong overtone can produce a stronger correlation peak than the true fundamental. The original YIN paper's absolute-thresholding step reduces — but does not eliminate — this. Naive autocorrelation is, per practitioner consensus, "highly prone to octave errors."

**How to avoid:**
- **Start with YIN (not naive autocorrelation)** — its cumulative mean normalized difference function + absolute-thresholding step is specifically designed to suppress octave errors. PROJECT.md already decides this; do not regress to naive ACF.
- **Tune the YIN threshold deliberately.** Default ~0.10–0.15. Too low → octave jumps (the algorithm walks past the true dip to a harmonic). Too high → misses weak/breathy tones. Treat it as a calibration parameter tested against recorded vocal samples across the full singing range.
- **Scan multiple candidate dips and prefer the lowest-frequency candidate** consistent with the recent pitch history. Octave errors are large jumps; a median filter over the last N detections rejects them.
- **Use continuity/smoothing.** pYIN (YIN + HMM over pitch candidates) is the academically robust upgrade; a lighter-weight approach is a median filter + "octave-jump detector" that rejects any detection that is exactly 2× or ½× the previous stable value.
- **Constrain the search range** to the human singing voice (roughly 80 Hz–1100 Hz). Searching outside this range increases the chance of locking onto a harmonic.

**Warning signs:**
- Pitch curve suddenly doubles or halves, then returns.
- Low male voices are reported an octave high (or vice versa for high female voices).
- Detector is accurate on pure test tones (sine waves) but errors on real humming/singing.
- Complaints cluster around specific vowels or loudness levels.

**Phase to address:**
**Phase 2 (pitch-detection algorithm).** Octave-error mitigation is a first-class part of algorithm tuning, not a bug-fix pass. Budget calibration time with recorded vocal samples spanning bass–soprano.

---

### Pitfall 6: Voiced/unvoiced confusion and noisy-environment collapse

**What goes wrong:**
On silent input (user not yet singing, breathing, between phrases), the detector hallucinates spurious pitches from microphone noise — the curve jitters wildly across the screen. Conversely, on quiet or breathy phonation, the detector reports "no pitch" (unvoiced) when the user is clearly singing. Both destroy the feedback loop. In a noisy room (fan, AC, other people), accuracy degrades severely.

**Why it happens:**
Pitch detectors must make a voicing decision (is there a periodic signal at all?). The standard metric, Voicing Decision Error (VDE), captures both voiced→unvoiced and unvoiced→voiced confusions. Naive thresholds misclassify noise as pitch (false voicing) and weak phonation as noise (false silence). YIN's threshold interacts badly with noise: a noisy signal never dips below threshold, so the algorithm either returns garbage or flags unvoiced depending on implementation.

**How to avoid:**
- **Implement an explicit voiced/unvoiced gate** before accepting a pitch: require the YIN minimum difference value to be below threshold AND the signal's RMS/energy to be above a noise floor. Reject low-confidence detections and emit "no pitch" rather than a wild guess.
- **Apply a noise gate** based on measured ambient noise at session start (sample 500 ms of silence, set the floor relative to it).
- **Smooth the voicing decision over time** — require N consecutive frames of "voiced" before showing a pitch, and M consecutive "unvoiced" before clearing it. This eliminates single-frame flicker.
- **Recommend/use a headset or quiet room** in onboarding; document environmental limits honestly. Browser-side noise suppression (via `getUserMedia` constraints or a pre-DSP noise-suppression Worklet) helps but is not a cure.
- Test explicitly with breathy onsets, vocal fry, and quiet singing — these are the failure cases, not sustained loud tones.

**Warning signs:**
- Curve jitters when nobody is singing.
- Quiet singers see no curve at all.
- Accuracy is fine in a silent studio, broken in a typical office/living room.
- Reports of "I'm singing but it says I'm not" or "I stopped and it kept drawing."

**Phase to address:**
**Phase 2 (pitch-detection algorithm)** for the voicing gate, and **Phase 3 (visualization/feedback)** for the smoothing that presents a stable curve to the user.

---

### Pitfall 7: Buffer too small for low notes / wrong window size (latency-accuracy tradeoff mismanaged)

**What goes wrong:**
The detection buffer holds too few samples to contain two full periods of a low vocal note. Result: the algorithm cannot resolve bass pitches (a baritone's low E2 at ~82 Hz needs ≥1100 samples at 44.1 kHz for two periods), reporting garbage or octave errors below some cutoff. Conversely, an oversized buffer inflates latency until the visible curve lags noticeably behind the sung note, breaking the "real-time" promise.

**Why it happens:**
Developers copy a buffer size (e.g., 1024 or 2048) from a tutorial tuned for guitar tuners, without doing the math for the human vocal range. The buffer/window choice is a direct tradeoff: larger → better low-frequency accuracy and fewer harmonic errors, but more latency. There is no free lunch, and the right value depends on the lowest pitch you commit to supporting.

**How to avoid:**
- **Do the math first.** Decide the supported vocal range (e.g., 80 Hz bass to 1100 Hz soprano). Minimum window = `2 × sampleRate / lowestFreq` = `2 × 44100 / 80 ≈ 1103 samples`. Round up to a power-of-two-friendly number with overlap headroom.
- **Overlap successive buffers** (e.g., 50%–75% overlap with a Hann window) so each detection sees continuous data and you get more frequent updates than the buffer size alone would imply. This recovers latency without sacrificing low-end resolution.
- **Decouple detection buffer from UI update rate.** Run detection at whatever cadence the buffer size dictates, then interpolate/subsample for display.
- **Measure end-to-end latency explicitly** during development: sing a note, measure the delay to the cursor moving. Target sub-100 ms for the feedback to feel responsive; the browser's floor is ~50 ms even with optimal architecture.
- Use parabolic interpolation around the autocorrelation peak to get sub-sample pitch precision without enlarging the buffer.

**Warning signs:**
- Low notes (bass/baritone range) produce errors or "no pitch," but mid/high notes track fine.
- Latency is perceptible — user sings, then sees the curve move a beat later.
- The chosen buffer size was copied from a tutorial without reference to the vocal range.
- Aliasing or quantization in the reported frequency (always lands on a discrete grid).

**Phase to address:**
**Phase 2 (pitch-detection algorithm).** Buffer/window sizing is an algorithm-level decision that propagates into the AudioWorklet ring-buffer design, so lock it down during algorithm implementation, not after.

---

### Pitfall 8: Sustained-note pitch loss (detector "drifts off" after a few seconds)

**What goes wrong:**
The user holds a single steady note. The detector finds the right pitch initially, then after 2–5 seconds the reading breaks — jumps to an octave, drops out, or wanders — even though the sung note hasn't changed. This is a well-known specific failure (Stack Overflow #45562689, "Web Audio API - Pitch detection loses pitch on long notes").

**Why it happens:**
Several compounding causes, all buffer-related: (a) processing contiguous non-overlapping buffers creates discontinuities at the window edges that confuse autocorrelation; (b) tiny amplitude/phase drift over a long sustained note accumulates and the ACF peak slips from the fundamental dip to a harmonic dip; (c) without overlap/windowing, each buffer is essentially a fresh problem and the algorithm re-locks to whatever peak happens to be strongest that frame.

**How to avoid:**
- **Use overlapping, windowed buffers** (Hann or Hamming window, 50%+ overlap) so successive detections share correlated data and the algorithm doesn't re-lock from scratch each frame.
- **Exploit temporal continuity**: carry pitch-state across frames. If frame N reported 440 Hz with high confidence, frame N+1 should prefer candidates near 440 Hz over a distant harmonic. (This is what pYIN's HMM formalizes.)
- **Median-filter the output** over a short sliding window (5–11 frames). A single bad frame can't yank the reported pitch; a sustained true change propagates through.
- **Test explicitly with long sustained notes** (hold a note for 10+ seconds at varying loudness) as part of the algorithm acceptance criteria.

**Warning signs:**
- Short notes track fine; sustained notes degrade after a few seconds.
- The detector "works" in a quick demo (staccato notes) but fails for a user actually holding a note to practice intonation — exactly the core use case of a vocal trainer.

**Phase to address:**
**Phase 2 (pitch-detection algorithm).** Continuity and overlap are core algorithm design, not patches.

---

### Pitfall 9: iOS Safari microphone-permission trap (no re-prompt after denial)

**What goes wrong:**
On iOS Safari, if the user dismisses or denies the microphone permission prompt once, **the browser will never re-prompt automatically.** The app calls `getUserMedia` again and silently gets `NotAllowedError` forever. The user, seeing nothing happen, concludes the app is broken and leaves. There is no in-page way to recover; the user must manually navigate to iOS Settings → Safari → Microphone (or Clear History and Website Data) to reset.

**Why it happens:**
iOS Safari's permission model caches the denial decision aggressively. Combined with the fact that the native prompt can only be triggered by a user gesture (not programmatically), and that WKWebView additionally requires a proper HTTPS origin (custom URL schemes like `app://` fail — WebKit bug 208667), iOS is the harshest environment for a mic-based web app. A related quirk (WebKit bug 215884): even after granting, iOS Safari may re-prompt roughly every minute unless blanket permission is given.

**How to avoid:**
- **Prime the user before the native prompt fires** ("permission priming"). Show a custom pre-prompt explaining *why* the mic is needed ("We need to hear your voice to analyze your pitch") with an explicit "Allow microphone" button. Only call `getUserMedia` when the user taps it. This dramatically reduces denials (NN/g, Appcues).
- **Ask at the moment of need**, not in onboarding. Trigger from the "Start exercise" button. Asking at app launch produces high denial rates and ~20% onboarding drop-off (practitioner reports).
- **On `NotAllowedError`**: detect it explicitly and show recovery UI — "It looks like microphone access was blocked. On iPhone/iPad: Settings → Safari → Microphone → Allow. [Reload]." Do NOT just call `getUserMedia` again (it will keep failing).
- **Use the Permissions API** (`navigator.permissions.query({ name: 'microphone' })`) where available to detect a prior denial and show the recovery path proactively. Note: Safari's Permissions API support is limited — feature-detect.
- Always wrap `getUserMedia` in `try/catch` and handle each error type distinctly: `NotAllowedError`, `NotFoundError` (no device), `NotReadableError` (hardware in use), `SecurityError` (non-secure context = not HTTPS).
- Check `navigator.mediaDevices` existence first (older browsers).

**Warning signs:**
- "It works for me but my iPhone friend says nothing happens."
- `getUserMedia` calls return `NotAllowedError` even after the user says they tapped "Allow."
- No recovery UI after a denial — the app just sits there.
- You're serving over HTTP in staging (breaks `getUserMedia` everywhere, but shows up first on mobile).

**Phase to address:**
**Phase 1 (audio pipeline foundation)** for the secure-context/HTTPS + error-handling plumbing, and **the first UI phase** for the permission-priming screen and recovery flow. Do not defer permission UX to "polish" — on iOS it determines whether the app works at all.

---

### Pitfall 10: getUserMedia / AudioWorklet silently unavailable without HTTPS

**What goes wrong:**
The app works perfectly on `localhost` (a secure context) and `file://`, then is deployed over plain HTTP to a staging server or shared preview link. `getUserMedia` is undefined or rejects with `SecurityError`; `AudioWorklet` (also secure-context-only per MDN) is unavailable. Every browser feature the app depends on is silently absent.

**Why it happens:**
Both `getUserMedia` and `AudioWorklet` are **secure-context-only** APIs. `localhost` counts as secure, so local development never reveals the problem. Developers who skip HTTPS in staging, or who share an HTTP preview URL with testers, hit a wall where the app does nothing.

**How to avoid:**
- **HTTPS everywhere from day one**, including staging and preview deploys. Use Vercel/Netlify/GitHub Pages (free TLS) or a self-signed cert for local network testing.
- **Feature-detect at startup and fail with a clear message**, not a blank screen:
  ```js
  const isSecure = window.isSecureContext;
  const hasGUM = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  const hasWorklet = !!window.AudioWorkletNode;
  ```
  If any are missing, show "This app requires HTTPS and a modern browser. Current address: <url>."
- Document the HTTPS requirement for anyone sharing preview links.

**Warning signs:**
- App works on `localhost`, dead on any other host.
- `navigator.mediaDevices` is `undefined`.
- No explicit HTTPS step in the deploy/run documentation.

**Phase to address:**
**Phase 1 (audio pipeline foundation).** HTTPS is infrastructure; the feature-detection guard is a 10-line addition to app bootstrap.

---

## Technical Debt Patterns

| Shortcut | Immediate Benefit | Long-term Cost | When Acceptable |
|----------|-------------------|----------------|-----------------|
| Pitch detection on main thread (copy `cwilso/PitchDetect` verbatim) | Working demo in an afternoon | UI jank, audio glitches on slow devices, eventual rewrite to move DSP off main thread | Never for a product — only for a throwaway proof of concept |
| Naive autocorrelation instead of YIN | ~30 lines, no tuning | Permanent octave errors; erodes user trust; must swap algorithm later | Never — start with YIN, it's not much more code |
| Fixed 1024-sample buffer copied from a tutorial | No math required | Bass notes fail, latency wrong-sized | Never — compute buffer size from the vocal range |
| Skipping the permission-priming screen | Faster onboarding to build | High denial rate on iOS; ~20%+ activation loss | Never — build the priming screen in the first UI phase |
| No voiced/unvoiced gate | Simpler code | Wild jitter on silence; "ghost pitches" | Maybe in the earliest internal demo; remove before any user sees it |
| Skipping the AudioWorklet "ready" handshake | Less code | Silent MessagePort races, impossible to debug | Never — the handshake is a few lines and saves hours of debugging |
| Storing only the latest pitch value (no history) | Less state | Can't smooth, can't detect octave jumps, can't draw a curve | Never — retain a ring buffer of recent detections from day one |
| Testing only with sine-wave test tones | Easy automated tests | Algorithm passes tests but fails on real singing voice | Acceptable as a smoke test, but never as the only acceptance criterion |

## Integration Gotchas

| Integration | Common Mistake | Correct Approach |
|-------------|----------------|------------------|
| `getUserMedia` | Calling it at page load / programmatically (no gesture) | Call inside a user-gesture handler (button tap); handle `NotAllowedError` with recovery UI |
| `getUserMedia` audio constraints | Accepting default device | Use `echoCancellation: false`, `noiseSuppression: false`, `autoGainControl: false` — browser DSP alters the signal and corrupts pitch detection |
| `AudioContext` | Creating eagerly at module load | Create lazily inside the start-button gesture handler; `resume()` if suspended |
| `AudioWorklet.addModule()` | Forgetting to `await` before `new AudioWorkletNode` | `await ctx.audioWorklet.addModule(url)` then construct; implement ready handshake |
| Worklet file serving | Wrong MIME type / missing CORS in production | Serve as `text/javascript` with proper CORS headers; test on the production host, not just dev server |
| `AudioWorkletProcessor` errors | Assuming exceptions bubble to main thread | They don't — GlobalScope has no error reporting. Wrap constructor/`process()` in try/catch and post errors over the MessagePort |
| `MediaStreamAudioSourceNode` | Creating from a stopped/closed stream | Keep the `MediaStream` alive for the session; disconnect cleanly on stop to free the mic indicator |
| `AnalyserNode` (if used) | Reading `getFloatTimeDomainData` on the main thread in rAF | Acceptable only for visualization; never for the pitch computation itself |

> **Critical often-missed gotcha:** the default `getUserMedia` audio constraints (`echoCancellation`, `noiseSuppression`, `autoGainControl`) apply browser-side DSP that modifies the waveform before your algorithm sees it. For pitch detection this can shift amplitudes and introduce artifacts. Disable all three explicitly:
> ```js
> navigator.mediaDevices.getUserMedia({
>   audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
> })
> ```

## Performance Traps

| Trap | Symptoms | Prevention | When It Breaks |
|------|----------|------------|----------------|
| Main-thread DSP | UI jank while pitch cursor moves; audio glitches under load | AudioWorklet + Worker; keep main thread for rendering only | Any device slower than a fast laptop; always on mobile |
| DSP overrunning the render quantum (~3 ms @ 44.1 kHz) | Crackling, pops, dropped frames | Profile `process()`; move heavy compute to a Worker; minimize per-frame allocations (GC pressure causes glitches) | When buffer/algorithm is too heavy for the audio thread budget |
| Allocating in `process()` (arrays, objects) | Intermittent glitches from GC pauses | Pre-allocate all buffers; reuse objects; treat `process()` as a real-time no-alloc zone | Under sustained singing; worse on engines with aggressive GC |
| Drawing the pitch curve on every detection frame | Browser repaint thrash; UI lag | Throttle canvas redraws to ~60 fps (rAF), decoupled from detection rate | High detection rate + complex visualization |
| Too-large detection buffer for "safety" | Perceptible latency (user sings → cursor lags) | Size buffer to the math (2 periods of lowest note), use overlap to recover update rate | Whenever latency exceeds ~100 ms end-to-end |
| Sampling `AnalyserNode` at a fixed `setInterval` | Drift between audio frames and analysis | Drive analysis from the AudioWorklet render quantum or rAF, not setInterval | Always — setInterval-based audio analysis is fundamentally racy |

## Security Mistakes

| Mistake | Risk | Prevention |
|---------|------|------------|
| Serving the app over HTTP in any environment | `getUserMedia` and `AudioWorklet` are disabled; app is dead; or if somehow enabled, mic data over HTTP is a privacy catastrophe | HTTPS everywhere, always; feature-detect `isSecureContext` and refuse to run otherwise |
| Not stopping the MediaStream when the user leaves the page/section | Mic indicator stays on; user suspects spying; browser may keep the audio hardware locked | Call `stream.getTracks().forEach(t => t.stop())` and `ctx.close()` on session end / route change / `visibilitychange` to hidden |
| Recording or transmitting audio without consent | Major privacy/legal risk (wiretap laws, GDPR) | v1 is local-only per PROJECT.md — never send audio to a server. If future versions add upload, require explicit consent UI first |
| Storing audio data in localStorage | Privacy breach if device is shared; scope creep beyond "pitch results only" | Store only derived results (pitch curve summary, scores), never raw audio. PROJECT.md already scopes this correctly — enforce it |
| Ignoring `visibilitychange` / `pagehide` | Mic keeps running in background tabs; user doesn't realize | Pause analysis and release mic when document becomes hidden |

> This app's threat model is mostly local (browser-side audio, no backend in v1), so the domain-specific risks center on (a) always running over HTTPS, (b) cleanly releasing the microphone so the OS indicator turns off, and (c) never accidentally persisting raw audio.

## UX Pitfalls

| Pitfall | User Impact | Better Approach |
|---------|-------------|-----------------|
| Asking for mic permission at app launch | Most users deny on instinct; ~20% drop-off | Prime with a custom screen explaining *why*, then ask from the "Start exercise" button |
| No recovery path after a permission denial | On iOS the app is permanently dead with no explanation | Detect `NotAllowedError`, show device-specific Settings instructions, offer reload |
| Pitch curve jitters on every silent frame | Looks broken; user can't tell when they're actually singing | Apply a voiced/unvoiced gate + smoothing; show "sing now" state clearly |
| Latency noticeable (>150 ms) | User hears themselves, then sees the cursor move — feels broken, impossible to use for intonation feedback | Optimize the pipeline (off-main-thread, sized buffer); accept ~50 ms floor and design UI to mask small lag |
| Octave jumps shown as real feedback | User told "you're sharp" when they're in tune — destroys trust | Octave-error rejection (median filter, continuity, range constraints) before showing feedback |
| Blank screen while AudioContext is suspended | App looks dead on first load | Show "Tap to begin" call-to-action tied to the gesture that resumes the context |
| Treating mobile as an afterthought | Core use case (sing into phone) fails on the platform users hold most | Test on real iOS Safari + Android Chrome from phase 1; these are the harsh environments, desktop is the easy one |
| No visual indication of microphone input level | User doesn't know if the mic is picking them up | Show a live input meter; helps users diagnose "is it me or the app" |

## "Looks Done But Isn't" Checklist

Things that appear complete in a demo but are missing critical pieces:

- [ ] **Pitch detection:** Works on sustained mid-range tones, but have you tested (a) the lowest and highest notes of the supported range, (b) breathy onsets and vocal fry, (c) a noisy room, (d) a 10-second sustained note, (e) rapid melodic leaps? — verify each explicitly with recorded samples.
- [ ] **Audio pipeline:** Works on desktop Chrome, but have you tested on iOS Safari (permission model), Android Chrome, inside the mobile Firefox, and over real HTTPS (not localhost)? — verify on each target browser over HTTPS.
- [ ] **Permission flow:** Prompt fires once, but have you tested the denied-then-retry path on iOS (it cannot re-prompt)? — verify recovery UI shows correct device-specific instructions.
- [ ] **AudioWorklet init:** Works on a hard refresh, but does it survive warm loads, route changes, and HMR in dev? — verify the `addModule`+handshake sequence is idempotent and re-runnable.
- [ ] **Microphone release:** The indicator disappears when you stop, but does it also disappear on tab-hide, route change, browser backgrounding? — verify `visibilitychange` handling.
- [ ] **Latency:** Feels fine to the developer, but have you measured it end-to-end (sing → cursor move) on a mid-range phone? — verify it's under ~100 ms on your minimum-spec device.
- [ ] **Feedback accuracy:** "Sharp/flat" works on the test melody, but does it survive octave errors in the detector (false "sharp" feedback)? — verify the octave-rejection layer sits *before* the feedback computation.
- [ ] **Visualization:** Curve draws during singing, but does it handle the user scrolling/zooming, very long sessions, and rapid passages without the canvas thrashing? — verify redraw throttling.

## Recovery Strategies

When pitfalls occur despite prevention, how to recover:

| Pitfall | Recovery Cost | Recovery Steps |
|---------|---------------|----------------|
| Main-thread DSP baked into architecture | HIGH (pipeline rewrite) | Introduce AudioWorklet boundary; move algorithm into Worklet or Worker; redefine the data-flow contract. Avoid by deciding architecture in phase 1. |
| Wrong algorithm (naive ACF, can't fix octave errors) | MEDIUM (swap algorithm) | Replace ACF core with YIN; algorithm is a module behind an interface (per PROJECT.md's "pluggable" design). Buffer/window math may need revisiting. |
| Buffer size wrong (bass notes fail) | LOW–MEDIUM (re-tune) | Recompute size from vocal range, add overlap, re-test across range. Mostly a parameter change if the architecture is sound. |
| Permission-priming screen missing | LOW (add UI) | Add pre-prompt screen and recovery UI. Mostly additive, but activation loss has already happened for early users. |
| HTTPS not enforced in staging | LOW (infra) | Enable TLS on staging; add feature-detection guard. Cheap once identified. |
| AudioContext created eagerly (silent in prod) | LOW (lifecycle fix) | Move construction into gesture handler; add `resume()`. Small code change, but the bug already damaged first impressions. |
| Octave errors reaching users | MEDIUM (add rejection layer) | Insert median filter + continuity constraints + range clamp before feedback. Algorithm-adjacent; requires re-tuning. |
| Mic not released on session end | LOW (lifecycle fix) | Add cleanup on stop/route-change/visibilitychange. Small, but privacy-relevant — fix immediately when found. |

## Pitfall-to-Phase Mapping

How roadmap phases should address these pitfalls. Phase names are illustrative — the key is the *ordering* and *what each phase must verify*.

| Pitfall | Prevention Phase | Verification |
|---------|------------------|--------------|
| Main-thread DSP blocking UI | Phase 1: Audio pipeline foundation | DevTools Performance trace shows no DSP on main thread during sustained singing on a mid-range phone |
| AudioContext suspended in prod | Phase 1: Audio pipeline foundation | Deployed over HTTPS, context is `'running'` only after the start gesture; no console warning |
| AudioWorklet module/handshake races | Phase 1: Audio pipeline foundation | Init is idempotent across hard refresh, warm load, route change; ready handshake gates all config |
| MessagePort dropped messages | Phase 1: Audio pipeline foundation | Config sent after `ready` arrives; no `setTimeout` hacks needed |
| HTTPS / secure-context requirement | Phase 1: Audio pipeline foundation | App refuses to run with a clear message over HTTP; feature-detect at bootstrap |
| Mic permission UX (priming + recovery) | Phase 1 (plumbing) + first UI phase | iOS-denial recovery flow tested on a real iPhone; priming screen gates the native prompt |
| Microphone release / privacy | Phase 1: Audio pipeline foundation | Mic indicator turns off on stop, tab-hide, and route change |
| Octave errors | Phase 2: Pitch-detection algorithm | Acceptance test: recorded vocal samples across bass–soprano, ≤ X% octave-error frames |
| Voiced/unvoiced confusion & noise | Phase 2 + Phase 3 (viz) | Silent input produces no ghost pitches; breathy phonation tracked; noisy-room test documented |
| Buffer/window sizing for vocal range | Phase 2: Pitch-detection algorithm | Lowest supported note (e.g., E2 ~82 Hz) tracks correctly; latency measured < 100 ms end-to-end |
| Sustained-note drift | Phase 2: Pitch-detection algorithm | 10-second sustained notes at varying loudness track without drops/jumps |
| Latency budget | Phase 1 (architecture) + Phase 2 (tuning) | Measured end-to-end latency on minimum-spec device below agreed threshold |
| Canvas redraw thrash | Phase 3: Visualization | Redraw throttled to rAF; no repaint thrash under rapid passages |

**Phase ordering rationale:**
- **Phase 1 (audio pipeline foundation) is pitfalls-dense** — threading architecture, context lifecycle, worklet init, mic permission plumbing, HTTPS, and privacy are all load-bearing and expensive to retrofit. Get them right before any algorithm or UI work.
- **Phase 2 (pitch-detection algorithm)** owns accuracy pitfalls (octave errors, voicing, buffer sizing, sustained-note drift). These require calibration with real vocal samples and explicit acceptance tests — not just "it works on my voice."
- **Phase 3 (visualization + feedback)** owns the smoothing/UX-layer pitfalls and the feedback-correctness guarantee (octave rejection must sit before feedback).
- **Cross-cutting:** mobile/iOS testing must happen from Phase 1 onward, not be deferred to a "polish" phase — iOS Safari is where desktop-assumed architectures die.

## Sources

Primary / authoritative (HIGH confidence):
- MDN, "AudioWorklet" — https://developer.mozilla.org/en-US/docs/Web/API/AudioWorklet (secure-context requirement, baseline since April 2021)
- MDN, "AudioWorkletProcessor.process()" — https://developer.mozilla.org/en-US/docs/Web/API/AudioWorkletProcessor/process (`return false` semantics)
- MDN, "Background audio processing using AudioWorklet" — https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Using_AudioWorklet (addModule-before-construct, MessagePort lifecycle)
- MDN, "MediaDevices.getUserMedia()" — https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia (HTTPS, error types, permission model)
- MDN, "Web Audio API Best Practices" — https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Best_practices ("create or resume context from inside a user gesture")
- Chrome for Developers, "Audio worklet design pattern" — https://developer.chrome.com/blog/audio-worklet-design-pattern (ring buffer, SAB+Worker+Atomics gold-standard architecture, 128-frame render quantum, ~3ms budget)
- Chrome for Developers, "Autoplay policy in Chrome" — https://developer.chrome.com/blog/autoplay (AudioContext suspended-without-gesture)
- Chrome for Developers, "Audio Worklet is now available by default" — https://developer.chrome.com/blog/audio-worklet (MessagePort, addModule-before-construct, `return false`)
- de Cheveigné & Kawahara, "YIN, a fundamental frequency estimator for speech and music" — http://iro.umontreal.ca/~pift6080/H09/documents/papers/yin_pitch_tracker.pdf (original algorithm; absolute thresholding vs octave errors)
- WebAudio GitHub Issue #1767 — https://github.com/WebAudio/web-audio-api/issues/1767 (AudioWorkletGlobalScope has no error reporting, silent failures)
- WebAudio GitHub Issue #1593 — https://github.com/WebAudio/web-audio-api/issues/1593 (`process()` return value semantics)
- WebAudio GitHub Issue #1802 — https://github.com/WebAudio/web-audio-api/issues/1802 (autoplay policy auto-suspend vs user suspend)
- WebKit Bug 208667 — https://bugs.webkit.org/show_bug.cgi?id=208667 (getUserMedia requires HTTPS even in WKWebView)
- WebKit Bug 215884 — https://bugs.webkit.org/show_bug.cgi?id=215884 (recurring mic permission prompts on iOS; blanket-permission workaround)
- Apple Developer, "Requesting authorization to capture and save media" — https://developer.apple.com/documentation/avfoundation/requesting-authorization-to-capture-and-save-media

Practitioner / community (MEDIUM, cross-verified against primary):
- Stack Overflow, "Web Audio API - Pitch detection loses pitch on long notes" — https://stackoverflow.com/questions/45562689/
- Stack Overflow, "AudioWorklet error: DOMException (aborted request)" — https://stackoverflow.com/questions/49972336/
- Stack Overflow, "Pitch detection via auto correlation fails on higher pitches" — https://stackoverflow.com/questions/22571227/
- Hacker News discussion, "Detecting pitch with the Web Audio API and autocorrelation" — https://news.ycombinator.com/item?id=30748042 ("autocorrelation is highly prone to octave errors")
- DSP Stack Exchange, "Pitch Detection: avoiding frequency doubling / halving" — https://dsp.stackexchange.com/questions/17758/
- DSP Stack Exchange, "Understanding Pitch Detection with Autocorrelation Methods" — https://dsp.stackexchange.com/questions/59889/
- O'Reilly et al., "YIN-Bird: Improved Pitch Tracking" (VDE metric) — https://www.isca-archive.org/interspeech_2016/oreilly16_interspeech.pdf
- Fields Journal, "Minimising latency of pitch detection algorithms for live vocals" — https://www.fieldsjournal.org.uk/article/445/galley/200/download/
- cprimozic.net, "Finding + Fixing an AudioWorkletProcessor Performance Pitfall" — https://cprimozic.net/blog/webaudio-audioworklet-optimization/
- Mozilla Hacks, "High Performance Web Audio with AudioWorklet in Firefox" — https://hacks.mozilla.org/2020/05/high-performance-web-audio-with-audioworklet-in-firefox/
- Jeff Kaufman, "AudioWorklet Latency: Firefox vs Chrome" — https://www.jefftk.com/p/audioworklet-latency-firefox-vs-chrome (~50 ms floor)
- cwilso/PitchDetect — https://github.com/cwilso/PitchDetect (canonical reference implementation; understand its main-thread assumptions before copying)
- Alexander Ellis, "Detecting pitch with the Web Audio API and autocorrelation" — https://alexanderell.is/posts/tuner/
- NN/g, "3 Design Considerations for Effective Mobile-App Permission Requests" — https://www.nngroup.com/articles/permission-requests/
- Appcues, "Asking Nicely: Permission Priming" — https://www.appcues.com/blog/mobile-permission-priming

---
*Pitfalls research for: real-time browser audio + pitch-detection web app (vocal training)*
*Researched: 2026-06-26*
