# Phase 1: Audio Pipeline Foundation - Research

**Researched:** 2026-06-26
**Domain:** Browser audio capture (getUserMedia) + off-main-thread processing (AudioWorklet) + AudioContext lifecycle + secure-context / mic-release UX
**Confidence:** HIGH

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
- **D-01:** Phase 1 visible proof-of-life = status text "采集中" + real-time RMS volume level bar (DOM element, NOT Canvas waveform — Canvas+rAF belongs to Phase 3). No oscilloscope/time-domain waveform drawing.
- **D-02:** **AudioWorklet-only.** All v1 target browsers (Chrome / Edge / Firefox / Safari 14.1+) support AudioWorklet. On feature-detect failure: explicit error telling user to upgrade browser. **NO AnalyserNode main-thread fallback path is maintained.** This explicitly OVERRIDES the AnalyserNode-fallback suggestion in CLAUDE.md research — architectural cleanliness wins (user-locked).
- **D-03:** App checks `isSecureContext` **on load**; if not HTTPS / not localhost → full-screen block page + "跳转 HTTPS" button (rewrites `http://` → `https://`). NOT lazy check at "Start" click.
- **D-04:** `visibilitychange` (tab hidden / backgrounded) → **immediately stop capture and release mic** (`track.stop()`, indicator off, no residual recording state). User must click "Start" again to resume — **no auto-resume**. `pagehide` / `beforeunload` also trigger release.

### Carrying Forward (locked upstream, do not re-derive)
- **CF-01:** AudioWorklet off-main-thread processing (STATE.md load-bearing decision — do NOT take cwilso/PitchDetect main-thread route).
- **CF-02:** AUDIO-03 (pitch detection) is Phase 2. Phase 1 only builds the pipeline skeleton — emits raw frames / detection-ready pipeline.
- **CF-03:** getUserMedia explicitly disables `echoCancellation / autoGainControl / noiseSuppression`; verify with `track.getSettings()`. WebKit bug #179411: Safari may ignore `echoCancellation:false` — runtime-verify, degrade gracefully.
- **CF-04:** **Never hardcode sampleRate** — read `audioContext.sampleRate` (commonly 44100 or 48000) and pass into all frequency/buffer math.
- **CF-05:** Stack = Vite + native TypeScript + native DOM (no React, no meta-framework); render loop uses `requestAnimationFrame` not `setInterval`.
- **CF-06:** Pure-frontend, no backend, no accounts; localStorage only stores final practice results (Phase 5), never enters the audio-frame path.

### Claude's Discretion (researcher/planner to resolve)
- Frame-data contract shape (postMessage raw Float32Array? batched? include RMS?) — must serve Phase 2 MPM consumption. **→ Resolved in this research, see Frame Data Contract.**
- Worklet internal buffering strategy (buffer to 2048 in worklet vs. forward every 128-quantum). **→ Resolved: forward every quantum (Phase 1 = thinnest pipe; MPM buffering is Phase 2's concern).**
- Start/Stop button UI form. **→ Single toggle button recommended.**
- Minimal error-display components. **→ Three: secure-context block, AudioWorklet-unsupported, getUserMedia-failed.**
- Local HTTPS dev environment. **→ mkcert + vite-plugin-mkcert + `vite --host`; Node 24 supports both Vite 7.x and 8.x.**

### Deferred Ideas (OUT OF SCOPE — do NOT implement)
- AnalyserNode main-thread fallback (rejected by D-02).
- Raw waveform oscilloscope / spectrum display (Phase 3 visualization).
- NotAllowedError device-specific recovery UI (Phase 6 / PLAT-02/03; Phase 1 only basic error text).
- iOS Safari deep hardening + production HTTPS deploy config Vercel/Netlify (Phase 6 / PLAT-04; Phase 1 only needs local mkcert HTTPS for phone testing).
- Multi-mic device picker (v1 uses default device).
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| AUDIO-01 | getUserMedia capture with AEC/AGC/NS explicitly disabled | getUserMedia Constraints + Verification section; WebKit bug #179411 graceful-degrade pattern |
| AUDIO-02 | AudioWorklet off-main-thread processing, no UI jank | AudioWorklet Wiring section (module layout, Vite `?url` + addModule, process() signature, port.postMessage); 128-quantum forwarding |
| AUDIO-04 | AudioContext lazily created in user gesture, resume() from suspended | AudioContext Lifecycle section (gesture-anchored create, suspended→resume, sampleRate read timing, close() cleanup) |
| AUDIO-05 | isSecureContext detection, clear error on non-HTTPS/localhost | Secure-Context Guard section (load-time check, http→https redirect button, localhost exemption) |
| AUDIO-06 | Release mic on practice-end / visibilitychange | Mic Release section (track.stop, AudioContext.close, node disconnect, event wiring, indicator state) |
</phase_requirements>

## Summary

Phase 1 builds the **single most load-bearing architectural decision in the entire project**: the audio pipeline that every later phase extends. The scope is intentionally thin — capture → off-main-thread handoff → RMS proof-of-life → lifecycle hygiene — but the *shape* of that handoff (the frame-data contract) is what Phase 2's MPM detector consumes, so it must be designed forward-compatible even though Phase 1 only emits raw frames. The good news: Web Audio AudioWorklet, `getUserMedia`, `MessagePort`, and `AudioContext` lifecycle are all stable W3C Web Audio 1.1 surfaces with broad browser support including iOS Safari 14.1+ and Android Chrome. The hard news: mobile AudioWorklet has documented real-world quirks (WebAudio issue #2632), Safari may silently ignore `echoCancellation:false` (WebKit #179411), and `getUserMedia` requires HTTPS (not just localhost) for real-device verification — so the plan must include a real-device verification checklist, not just desktop smoke.

**One critical correction to CLAUDE.md:** the stack research states "Vite ships first-class support for `?worker`/`?worklet` module imports." This is **half-right and half-wrong**. Vite supports `?worker` and `?sharedworker` query suffixes natively, but there is **no native `?worklet` suffix**. AudioWorklet processors load via `audioWorklet.addModule(url)`, and the Vite-native pattern is to get the URL with the `?url` query suffix (or `new URL('./proc.js', import.meta.url)`) and pass it to `addModule()`. The planner and implementer must follow the `?url + addModule` pattern documented below — not look for a non-existent `?worklet` suffix. This is tagged `[CITED: vite.dev/guide/features]`.

**Primary recommendation:** Scaffold Vite + native TS, wire `getUserMedia → AudioContext (gesture-created) → MediaStreamSource → AudioWorkletNode`, design the worklet to forward each 128-sample quantum to the main thread via `port.postMessage` with a transferable `Float32Array`, compute RMS on the main thread (or in the worklet — both viable, see contract), drive a single DOM level bar via `requestAnimationFrame`, and gate everything behind `isSecureContext` + `visibilitychange`-driven release. Test the AudioWorklet wiring deterministically with `OfflineAudioContext` (no mic needed), then run the real-device checklist on iOS Safari + Android Chrome over mkcert HTTPS.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Mic permission + capture | Browser (getUserMedia) | — | Only the browser can request mic via MediaDevices API; requires HTTPS/localhost secure context |
| Audio graph + processing | Audio render thread (AudioWorkletGlobalScope) | — | AudioWorkletProcessor runs off-main-thread at 128-sample quantum; mandated by D-02/CF-01 (no main-thread AnalyserNode) |
| Frame handoff to UI | AudioWorklet MessagePort | Main thread (port.onmessage) | `port.postMessage` is the only spec-defined bridge between worklet and main thread |
| RMS level meter display | Main thread (DOM) | — | Visible feedback per D-01; DOM element driven by rAF, never per-frame DOM writes |
| AudioContext lifecycle | Main thread (user-gesture handler) | — | AudioContext must be created/resumed inside a user gesture or browsers block it (autoplay policy) |
| Secure-context gate | Main thread (load-time) | — | `isSecureContext` is a main-thread global; must be checked before any mic API is touched |
| Mic release on hide/unload | Main thread (visibilitychange/pagehide) | — | These events fire on main thread; must call track.stop + context.close |

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| **Vite** | 8.1.0 (verified 2026-06-23) — 7.x also fine | Build tool + dev server + HMR + `--host` for LAN | Default for greenfield TS web apps. Native TS, instant HMR, supports `?url`/`?worker` query suffixes and `new Worker(new URL(...))` standards syntax `[CITED: vite.dev/guide/features]`. Node 24.13 (verified on this machine) supports both 7.x and 8.x — pick 8.x. |
| **TypeScript** | 6.0.3 (verified 2026-04-16) | Type safety around DSP buffer math | `Float32Array`, sample indices, and AudioWorklet message contracts benefit massively from types. Pin minor, not `latest`. `[VERIFIED: npm view]` |
| **Web Audio API** | W3C Web Audio 1.1 (browser-native) | AudioContext, MediaStreamSource, AudioWorklet, AudioWorkletNode | The only standards-based path to off-main-thread mic processing. No install. `[CITED: w3.org/TR/webaudio-1.1]` |
| **getUserMedia / MediaDevices** | browser-native | Microphone permission + capture | Mandatory; only way to obtain a mic `MediaStream`. Requires HTTPS or localhost. `[CITED: developer.mozilla.org]` |
| **DOM + requestAnimationFrame** | browser-native | Status text + RMS level bar (D-01) | rAF syncs to compositor; setInterval drifts and is forbidden by CF-05. No Canvas this phase. |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| **vite-plugin-mkcert** | 2.1.0 (verified 2026-06-03) | Local HTTPS cert for `vite --host` mobile testing | **Required day-1.** `getUserMedia` refuses non-localhost non-HTTPS origins — phones on LAN hit the dev server over HTTPS, not localhost. 577k weekly downloads, github.com/liuweiGL/vite-plugin-mkcert. `[VERIFIED: npm view]` |
| **vitest** | 4.1.9 (verified 2026-06-15) | Unit-test pure DSP helpers (RMS, frame-contract codecs) | Vite-native runner. Pure functions are trivially unit-testable. Add it in Wave 0 alongside the algorithm code. `[VERIFIED: npm view]` |
| **mkcert** (binary, not npm) | latest | Generates trusted local CA + cert that `vite-plugin-mkcert` wraps | The plugin calls mkcert under the hood; install mkcert separately (choco/brew/scoop). `[ASSUMED]` |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| AudioWorklet (D-02 locked) | AnalyserNode main-thread polling | **REJECTED by D-02.** Would violate the load-bearing architectural decision and force maintaining two pipelines. |
| `?url` + `addModule` | `vite-plugin-audioworklet` / `vite-plugin-worklet` (community) | Community plugins add bundling of npm deps *into* the worklet. Not needed in Phase 1 (worklet has no npm deps — pure TS). Avoid the dependency; revisit only if Phase 2's pitchy needs to run inside the worklet. `[CITED: github.com/vitejs/vite/discussions/3804]` |
| RMS on main thread | RMS in worklet | See Frame Data Contract — both viable; main-thread is simpler for Phase 1, worklet-side is leaner if message-rate becomes a bottleneck. |

**Installation:**
```bash
npm create vite@latest . -- --template vanilla-ts
npm install -D vite-plugin-mkcert
npm install -D vitest
# mkcert binary separately: choco install mkcert (Windows) / brew install mkcert (mac)
```

**Version verification (run this session, 2026-06-26):**
```
vite              8.1.0   (published 2026-06-23)
typescript        6.0.3   (published 2026-04-16)
vitest            4.1.9   (published 2026-06-15)
vite-plugin-mkcert 2.1.0 (published 2026-06-03)
pitchy (Phase 2)  4.1.0
node (local)      v24.13.0
```

## Package Legitimacy Audit

> Package Legitimacy Gate run via `gsd-tools query package-legitimacy check --ecosystem npm vite typescript vitest vite-plugin-mkcert` (2026-06-26).

| Package | Registry | Age | Downloads | Source Repo | Verdict | Disposition |
|---------|----------|-----|-----------|-------------|---------|-------------|
| vite | npm | days (8.1.0 published 2026-06-23) | ~140M/wk | github.com/vitejs/vite | SUS (too-new) | **False-positive.** Massive downloads + canonical repo. Approved — pin `^8.1.0`. |
| typescript | npm | ~2 mo (6.0.3 published 2026-04-16) | ~217M/wk | github.com/microsoft/TypeScript | OK | Approved |
| vitest | npm | days (4.1.9 published 2026-06-15) | ~70M/wk | github.com/vitest-dev/vitest | SUS (too-new) | **False-positive.** Massive downloads + canonical repo. Approved — pin `^4.1.9`. |
| vite-plugin-mkcert | npm | ~3 wk (2.1.0 published 2026-06-03) | ~577k/wk | github.com/liuweiGL/vite-plugin-mkcert | SUS (too-new) | **False-positive** (too-new flag from recent publish, not from low downloads or missing repo). Established plugin, no postinstall script (verified). Approved — planner may add `checkpoint:human-verify` out of caution but no blocker. |

**postinstall script audit (run this session):** `npm view <pkg> scripts.postinstall` returned empty for all four packages. No network/filesystem-touching install hooks. Clean.

**Packages removed due to SLOP verdict:** none.
**Packages flagged as suspicious [SUS]:** vite, vitest, vite-plugin-mkcert — but all are **false positives from the "too-new" heuristic** (recent publish date). All have canonical source repos and very high download volumes. No `checkpoint:human-verify` strictly required; planner may optionally add one for `vite-plugin-mkcert` since it is the smallest of the three.

*All packages above were verified via `npm view` against the npm registry AND confirmed to have canonical GitHub source repos. No `[ASSUMED]` package-name provenance in the install list.*

## Architecture Patterns

### System Architecture Diagram

Data flow from user gesture to visible feedback (trace the primary use case top-to-bottom):

```
┌────────────────────────────────────────────────────────────────────────┐
│  BROWSER LOAD                                                          │
│  index.html ──> main.ts                                                │
│       │                                                                │
│       ▼                                                                │
│  [isSecureContext?] ──NO──> FULL-SCREEN BLOCK + "→ HTTPS" button       │
│       │ YES                          (D-03, load-time, AUDIO-05)       │
│       ▼                                                                │
│  Render Start/Stop toggle + status text + RMS level bar (idle)         │
└────────────────────────────────────────────────────────────────────────┘
                │
                │ user clicks "Start" (USER GESTURE — required)
                ▼
┌────────────────────────────────────────────────────────────────────────┐
│  START PATH (inside click handler — AUDIO-04 gesture anchoring)        │
│                                                                        │
│  1. getUserMedia({ audio: { echoCancellation:false,                    │
│                              autoGainControl:false,                    │
│                              noiseSuppression:false } })  (AUDIO-01)   │
│         │  verify: track.getSettings() shows all three = false         │
│         │  (WebKit #179411: Safari may ignore echoCancellation:false   │
│         │   → warn but continue; never block startup)                  │
│         ▼                                                              │
│  2. const ctx = new AudioContext()    // LAZY, in gesture (AUDIO-04)   │
│         │  read ctx.sampleRate → store as source of truth (CF-04)      │
│         │  if ctx.state === 'suspended' → ctx.resume()                 │
│         ▼                                                              │
│  3. await ctx.audioWorklet.addModule(workletUrl)   // from ?url import │
│         │                                                              │
│         ▼                                                              │
│  4. source = ctx.createMediaStreamSource(track)                        │
│     node   = new AudioWorkletNode(ctx, 'rms-source-processor')         │
│     source.connect(node)                                               │
│     // node.connect(ctx.destination) — DO NOT (no monitoring, feedback)│
│         │                                                              │
│         ▼                                                              │
│  5. node.port.onmessage = (e) => { frameQueue.push(e.data) }           │
│     status text → "采集中"; indicator ON                                │
│                                                                        │
│  6. requestAnimationFrame(loop): drain frameQueue → compute/update RMS │
│                           bar width (D-01, no Canvas)                  │
└────────────────────────────────────────────────────────────────────────┘
                │
                │ AudioWorklet thread (off-main, AUDIO-02):
                ▼
┌────────────────────────────────────────────────────────────────────────┐
│  AUDIO RENDER THREAD (AudioWorkletGlobalScope, 128-sample quantum)     │
│                                                                        │
│  process(inputs, outputs, parameters) {                                │
│    const input  = inputs[0][0]      // Float32Array(128), mono         │
│    const copy   = new Float32Array(input)  // detach-safe             │
│    port.postMessage({ type:'frame', samples: copy, t: currentTime },   │
│                     [copy.buffer])     // TRANSFER, zero-copy          │
│    return true                                                          │
│  }                                                                     │
│  // Note: outputs[0] left empty — we don't emit audio, only analyze    │
└────────────────────────────────────────────────────────────────────────┘

         ┌── user clicks "Stop" ─────────────────────────────────┐
         │   OR visibilitychange→hidden (D-04, AUDIO-06)          │
         │   OR pagehide / beforeunload (D-04)                    │
         ▼                                                       │
┌────────────────────────────────────────────────────────────────┐
│  RELEASE PATH (must be idempotent — may fire multiple times)    │
│                                                                │
│  track.stop()         // releases mic hardware, indicator OFF   │
│  source.disconnect(); node.disconnect()                        │
│  ctx.close()          // releases AudioContext resources       │
│  cancel rAF loop; frameQueue = []; status text → "已停止"      │
│  // visibilitychange: do NOT auto-resume; user must re-click   │
└────────────────────────────────────────────────────────────────┘
```

A reader can trace the primary use case from `index.html` load → secure-context gate → Start click → getUserMedia → AudioContext (gesture) → addModule → AudioWorkletNode wiring → off-main-thread `process()` → `port.postMessage` frame → rAF drains queue → RMS bar updates. Release path is also fully traced.

### Recommended Project Structure
```
src/
├── main.ts                  # entry: secure-context gate, button wiring, lifecycle
├── audio/
│   ├── audio-pipeline.ts    # orchestrates getUserMedia→ctx→worklet→release
│   ├── worklets/
│   │   └── rms-source-processor.ts   # AudioWorkletProcessor (forwards 128-q frames)
│   ├── frame-types.ts       # Frame message TypeScript types (shared contract)
│   └── rms.ts               # computeRMS(Float32Array) pure fn — unit-testable
├── ui/
│   ├── level-bar.ts         # DOM RMS bar driver (rAF-throttled)
│   └── status.ts            # status text + secure-context block + error displays
└── style.css
vite.config.ts               # registers vite-plugin-mkcert, host: true
tsconfig.json                # strict: true
index.html                   # button + level-bar + status container
tests/
├── rms.test.ts              # pure-fn RMS unit tests
└── worklet-offline.test.ts  # OfflineAudioContext deterministic worklet test
```

### Pattern 1: Vite AudioWorklet module loading (CORRECTED from CLAUDE.md)
**What:** AudioWorklet processors live in their own module/global scope and must be registered via `audioWorklet.addModule(url)`. Vite does **not** have a native `?worklet` suffix.
**When to use:** Always — this is the only spec-compliant way.
**Example:**
```typescript
// Source: [CITED: vite.dev/guide/features] + [CITED: developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Using_AudioWorklet]

// main.ts / audio-pipeline.ts
// Use Vite's ?url query suffix to get the built worklet module URL.
// Vite bundles the .ts → .js and gives you the resolved URL.
import workletUrl from './worklets/rms-source-processor.ts?url';

// Inside the user-gesture handler, after creating AudioContext:
await ctx.audioWorklet.addModule(workletUrl);
const node = new AudioWorkletNode(ctx, 'rms-source-processor');
```
```typescript
// src/audio/worklets/rms-source-processor.ts
// This file runs in AudioWorkletGlobalScope — it is NOT bundled with main.
// Keep it dependency-free (no npm imports) so addModule loads cleanly.
class RmsSourceProcessor extends AudioWorkletProcessor {
  process(inputs: Float32Array[][], outputs: Float32Array[][], _parameters: Record<string, Float32Array>): boolean {
    const input = inputs[0]?.[0];   // mono input channel, Float32Array(128)
    if (input && input.length > 0) {
      // Copy then transfer — the buffer handed to process() is owned by the engine
      // and reused next quantum; posting it directly would corrupt. Transfer = zero-copy.
      const copy = new Float32Array(input);
      this.port.postMessage(
        { type: 'frame', samples: copy, time: currentTime },
        [copy.buffer]
      );
    }
    return true;   // keep the node alive
  }
}
registerProcessor('rms-source-processor', RmsSourceProcessor);
// `AudioWorkletProcessor`, `registerProcessor`, `currentTime`, `sampleRate` are
// globals injected by AudioWorkletGlobalScope — no import needed.
export {};       // keep this file a module for Vite/TS
```

### Pattern 2: AudioContext gesture-anchored lazy creation (AUDIO-04)
**What:** Browsers block AudioContext that wasn't created/resumed inside a user gesture. Create lazily in the click handler, resume if suspended, and never construct one at module load.
```typescript
// Source: [CITED: developer.mozilla.org/en-US/docs/Web/API/AudioContext/resume] + [CITED: developer.mozilla.org/en-US/docs/Web/API/AudioContext]
async function startCapture(): Promise<void> {
  // 1. getUserMedia FIRST (also gesture-gated and the most likely to throw)
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: false,
      autoGainControl: false,
      noiseSuppression: false,
    },
  });
  verifyConstraints(stream);   // log warn if Safari ignored echoCancellation:false

  // 2. Create AudioContext INSIDE the same gesture. Lazy: only on first start.
  const ctx = new AudioContext();
  // CF-04: read sampleRate HERE, after construction, and pass everywhere.
  const sampleRate = ctx.sampleRate;   // never hardcode 44100

  if (ctx.state === 'suspended') {
    await ctx.resume();   // gesture-anchored resume — works on HTTPS too, not just localhost
  }
  // ...addModule, createMediaStreamSource, AudioWorkletNode...
}
```

### Pattern 3: Idempotent release (AUDIO-06, D-04)
**What:** Release may fire from Stop click, visibilitychange, pagehide, or beforeunload — sometimes more than once. Make it safe to call repeatedly.
```typescript
// Source: [CITED: developer.mozilla.org/en-US/docs/Web/API/MediaStreamTrack/stop] + [CITED: developer.mozilla.org/en-US/docs/Web/API/EventTarget/addEventListener] (visibilitychange)
let cleanup: null | (() => void) = null;

function releaseMic(): void {
  if (!cleanup) return;       // idempotent guard
  const fn = cleanup;
  cleanup = null;
  fn();                       // does track.stop, disconnect, ctx.close, cancels rAF
}

// Wire all four triggers to the SAME idempotent release:
stopButton.addEventListener('click', releaseMic);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') releaseMic();   // D-04: NO auto-resume
});
window.addEventListener('pagehide', releaseMic);
window.addEventListener('beforeunload', releaseMic);
```

### Anti-Patterns to Avoid
- **`new AudioContext()` at module load:** Browser will leave it `suspended` and print "AudioContext was not allowed to start." Always lazy-create inside the gesture handler. `[CITED: developer.mozilla.org/en-US/docs/Web/API/AudioContext/resume]`
- **Connecting AudioWorkletNode to `ctx.destination`:** Would create a feedback loop / echo the mic back to the user. Leave the node unconnected to destination — we only analyze.
- **Posting the `inputs[0][0]` Float32Array directly via port.postMessage:** The engine reuses that buffer next quantum; transferring/copying first is mandatory. `[CITED: developer.mozilla.org/en-US/docs/Web/API/AudioWorkletProcessor/process]`
- **Hand-rolling the secure-context check (parsing `location.protocol`):** Use `isSecureContext` — it correctly exempts localhost. `[CITED: developer.mozilla.org]`
- **`setInterval` for the level bar:** Drifts, janks. rAF only (CF-05).
- **Writing to the DOM every port.onmessage frame:** ~344 messages/sec at 44.1kHz/128. Coalesce in a queue, drain once per rAF tick.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Mic permission + capture | XHR/WebSocket to a backend mic service | `navigator.mediaDevices.getUserMedia` | Only the browser can access the mic; no backend in v1 (CF-06) |
| Off-main-thread audio processing | `setInterval` + `AnalyserNode` polling on main thread | `AudioWorklet` + `AudioWorkletNode` | D-02 locked; ScriptProcessorNode is deprecated and main-thread-blocking |
| Worklet ↔ main thread comms | Custom SharedArrayBuffer polling | `AudioWorkletProcessor.port` (MessagePort) | Spec-native, supports transferables, no COOP/COEP headers needed `[CITED: developer.mozilla.org/en-US/docs/Web/API/AudioWorkletProcessor/port]` |
| HTTPS dev cert | Self-signed cert + browser warnings | `mkcert` + `vite-plugin-mkcert` | Trusted CA, zero-warning mobile testing |
| Secure-context detection | `location.protocol === 'https:'` | `isSecureContext` global | Correctly handles localhost exemption |
| Pitch detection (Phase 2 — don't pull now) | FFT peak-picking / raw autocorrelation | `pitchy` (MPM) | FFT-only is octave-error-prone on voice `[CITED: CLAUDE.md]` |

**Key insight:** Every "build it custom" temptation in Phase 1 (frame protocol, threading, cert, secure-context) has a spec-native or one-line-library answer. The only thing genuinely worth designing is the **frame-data contract shape** — because that's the Phase 1→2 handoff.

## Common Pitfalls

### Pitfall 1: Hardcoding sampleRate (CF-04 violation)
**What goes wrong:** Off-by-~8% pitch errors in Phase 2; wrong buffer-time math.
**Why it happens:** Dev's machine is 44100, so they hardcode 44100. iOS Safari is often 48000.
**How to avoid:** Always read `audioContext.sampleRate` after construction; thread it through every calculation.
**Warning signs:** Tests pass on desktop, Phase 2 pitches are sharp/flat by a fixed ratio on iPhone.

### Pitfall 2: Safari ignores `echoCancellation:false` (WebKit #179411)
**What goes wrong:** `track.getSettings().echoCancellation` returns `true` even though constraints asked for `false`. Browser DSP then modulates amplitude after a few seconds, which would corrupt Phase 2 MPM confidence values.
**Why it happens:** WebKit bug, long-standing. `[CITED: bugs.webkit.org/show_bug.cgi?id=179411]`
**How to avoid:** Always call `track.getSettings()` post-capture and compare to requested constraints. On mismatch: log a warning to the user ("your browser is applying echo cancellation; pitch detection accuracy may be affected in Phase 2"), **do not block startup**. Defer deep hardening to Phase 6 (per CONTEXT.md deferred list).
**Warning signs:** Confidence values degrade after ~5 seconds of sustained singing on iOS.

### Pitfall 3: AudioWorklet process() deadline misses on mobile (#2632)
**What goes wrong:** On low-end mobile, the audio render thread can miss the 128-sample quantum deadline, causing glitches or node deactivation. Documented at length in WebAudio issue #2632.
**Why it happens:** Mobile CPUs under thermal pressure; AudioWorklet maturity varies. `[CITED: github.com/WebAudio/web-audio-api/issues/2632]`
**How to avoid:** Keep `process()` minimal in Phase 1 (just copy + postMessage — no heavy math). D-02 explicitly accepts "measure-and-fix on real devices" rather than pre-emptive AnalyserNode fallback. Include a real-device checklist in verification.
**Warning signs:** Audio glitches, `process()` returning `false` (deactivates node), or `onaudioprocesserror` events on iPhone.

### Pitfall 4: Creating AudioContext outside the user gesture
**What goes wrong:** `ctx.state` stays `'suspended'`; `ctx.resume()` silently does nothing or prints "not allowed to start." Capture "works" but no audio flows.
**Why it happens:** Dev creates `AudioContext` eagerly at module load for convenience.
**How to avoid:** Construct inside the click handler. If `state === 'suspended'`, call `resume()` in the same gesture. `[CITED: developer.mozilla.org/en-US/docs/Web/API/AudioContext/resume]`
**Warning signs:** Desktop works (Chrome is lenient), iPhone shows "suspended" forever.

### Pitfall 5: port.postMessage flooding the main thread
**What goes wrong:** At 44.1kHz / 128 samples = ~344 messages/sec. Each `onmessage` triggering a DOM write causes layout thrash and main-thread jank (the very thing AudioWorklet was meant to prevent).
**Why it happens:** Wiring DOM updates directly to `port.onmessage`.
**How to avoid:** Push frames onto a queue in `onmessage`; drain once per `requestAnimationFrame` tick and update the RMS bar then. Decouples message rate from render rate.
**Warning signs:** Dropped frames, janky level bar, high main-thread time in DevTools.

### Pitfall 6: Non-idempotent release (double track.stop throws)
**What goes wrong:** `pagehide` + `visibilitychange` both fire on mobile tab-switch; calling `track.stop()` twice or `ctx.close()` on an already-closed context throws.
**Why it happens:** Multiple lifecycle events wired independently.
**How to avoid:** Single idempotent `releaseMic()` guarded by a null check (Pattern 3).

### Pitfall 7: Forgetting `--host` for mobile testing
**What goes wrong:** Dev tests only on `localhost` over HTTP; everything works; phones on LAN can't reach the server or hit the secure-context gate.
**Why it happens:** Default `vite` doesn't expose LAN.
**How to avoid:** `vite --host` + `vite-plugin-mkcert` from day one. Phone visits `https://<dev-machine-LAN-ip>:<port>/`.

## Code Examples

Verified patterns from authoritative sources.

### Compute RMS (pure function, unit-testable — covers D-01 proof-of-life)
```typescript
// Source: standard DSP definition. [CITED: developer.mozilla.org/en-US/docs/Web/API/AnalyserNode] for float time-domain data shape.
// src/audio/rms.ts
export function computeRMS(samples: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    sum += s * s;
  }
  return Math.sqrt(sum / samples.length);   // 0..1 (linear); convert to dB elsewhere if desired
}

// Map RMS (0..~0.3 for speech) to a 0..1 level for the bar:
export function rmsToLevel(rms: number): number {
  // simple gain + clamp; tune empirically with real mic
  return Math.min(1, rms * 4);
}
```

### Frame Data Contract (Phase 1 → Phase 2 handoff)
```typescript
// src/audio/frame-types.ts
// This is the load-bearing Phase 1→2 interface. Designed so Phase 2 can attach
// an MPM detector with zero changes to the wire format.

export type FrameMessage =
  | { type: 'frame'; samples: Float32Array; time: number; sampleRate: number }
  | { type: 'silence' };   // optional: worklet can emit when input is empty/quiet

// Phase 1 main-thread consumer:
//   on 'frame': push to ring buffer (for Phase 2 to window into 2048-sample blocks)
//   compute RMS for the level bar
//
// Phase 2 consumer (no contract change, just adds an MPM pass over accumulated frames):
//   accumulate 'frame.samples' until >= 2048 samples → run pitchy.findPitch → emit pitch
```

**Why this contract (resolves Claude's Discretion):**
- Forwards **every 128-sample quantum** (no batching inside the worklet). Phase 1 = thinnest possible pipe; Phase 2's MPM needs to window into 2048-sample blocks and that buffering belongs to Phase 2, not the skeleton. `[VERIFIED: reasoning against Web Audio 1.1 spec — process() fires once per quantum]`
- Uses **transferable Float32Array** (`[copy.buffer]` in postMessage) → zero-copy, no GC pressure from copying. `[CITED: developer.mozilla.org/en-US/docs/Web/API/MessagePort/postMessage]`
- Includes **`sampleRate`** in every message so Phase 2 never relies on a stale/closed context's sampleRate.
- Includes **`time`** (`currentTime` from AudioWorkletGlobalScope) so Phase 2 can timestamp pitch frames.

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| ScriptProcessorNode (main-thread `onaudioprocess`) | AudioWorkletProcessor (off-main-thread, 128-quantum) | Web Audio 1.1; deprecated ScriptProcessorNode ~2018 | ScriptProcessorNode is forbidden (D-02, CLAUDE.md What-NOT-to-Use). AudioWorklet is the only path. |
| ` AnalyserNode.getFloatTimeDomainData` polling | `AudioWorkletNode` + `port.postMessage` | — | **REJECTED by D-02** as the primary path (kept only conceptually as the thing we're NOT doing). |
| Self-signed cert for HTTPS dev | mkcert trusted local CA | mature since ~2018 | Zero browser warnings; mobile testing painless. |

**Deprecated/outdated:**
- `ScriptProcessorNode`: deprecated in spec; main-thread-blocking. Forbidden.
- `createScriptProcessor`: same.
- `webkitAudioContext` / `webkitOfflineAudioContext` prefixes: obsolete; modern browsers don't need them.

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | `mkcert` is installed via system package manager (choco/brew/scoop), not npm. | Supporting / Standard Stack | Low — vite-plugin-mkcert docs say it bundles mkcert logic; verify on first run. If missing, `npm i -D mkcert-prebuilt` or install binary. |
| A2 | iOS Safari 14.1+ AudioWorklet support is real-world-usable for a minimal copy+postMessage worklet. | Pitfalls / #2632 | Medium — issue #2632 reports mobile pain; mitigated by keeping `process()` trivial in Phase 1 and measuring on real devices (checklist included). |
| A3 | Transferring a fresh `Float32Array` copy per quantum has acceptable GC cost at ~344 msgs/sec. | Frame Data Contract | Low — standard pattern; if profiling shows GC pressure, switch to a pre-allocated double-buffer. |

**No other `[ASSUMED]` claims.** All other technical claims are `[CITED]` to MDN/W3C/Vite docs or `[VERIFIED]` via npm view this session.

## Open Questions (RESOLVED)

1. **Exact iOS Safari version matrix to target for v1**
   - What we know: AudioWorklet is supported 14.1+. WebKit #179411 affects echoCancellation handling.
   - What's unclear: Whether the project wants to set a floor (e.g., "Safari 16+") or support back to 14.1.
   - Recommendation: Phase 1 targets "latest iOS Safari" for the verification checklist (CONTEXT.md defers deep iOS hardening to Phase 6). Planner should note this in PLAN.md as an assumption.
   - **RESOLVED: Phase 1 targets "latest iOS Safari"; deep iOS hardening deferred to Phase 6 (CONTEXT.md); no version floor set.** Recorded as a frontmatter assumption in 01-01-PLAN.md.

2. **Whether RMS is computed in the worklet or on the main thread**
   - What we know: Both are viable. Worklet-side reduces message payload to a single number; main-thread-side keeps the worklet trivially simple and lets Phase 2 reuse the same frame stream.
   - Recommendation (this research): **Main-thread RMS** for Phase 1 — keeps the worklet forward-compatible with Phase 2 (which needs the raw samples anyway, not just an RMS number). If profiling later shows the 344-msg/sec message rate is the bottleneck, switch RMS into the worklet AND keep forwarding raw frames at a lower rate.
   - **RESOLVED: Main-thread RMS for Phase 1 (adopted by 01-01-PLAN.md Task 2/3).**

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node.js | Vite build/dev | ✓ | v24.13.0 | — |
| npm | Package install | ✓ | 8.19.4 | — |
| git | Version control / commits | ✓ | 2.49.0 | — |
| mkcert (binary) | vite-plugin-mkcert local HTTPS | ⚠ UNVERIFIED | — | Plugin may bundle; else `choco install mkcert` |
| iOS Safari (real device) | Success Criterion 1 verification | NOT IN DEV ENV | — | Manual: required for sign-off (D-04, PLAT deferred) |
| Android Chrome (real device) | Real-device verification | NOT IN DEV ENV | — | Manual: required for sign-off |

**Missing dependencies with no fallback:**
- Real iOS Safari + Android Chrome devices are **required for phase sign-off** (ROADMAP Success Criteria 1-5 explicitly require "real iOS Safari / Android Chrome over HTTPS"). Planner must include a manual real-device verification task; cannot be automated away.

**Missing dependencies with fallback:**
- `mkcert` binary: if absent, `vite-plugin-mkcert` will surface a clear error; install via system package manager. No architectural impact.

## Validation Architecture

> `workflow.nyquist_validation` is enabled in `.planning/config.json`. This section is included.

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest 4.1.9 (Vite-native; pin `^4.1.9`) |
| Config file | `vitest.config.ts` — Wave 0 creates it (extends Vite config) |
| Quick run command | `npx vitest run` |
| Full suite command | `npx vitest run --coverage` (coverage optional in Phase 1) |

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| AUDIO-01 | getUserMedia constraints (AEC/AGC/NS = false) + getSettings verification | unit (constraint-builder + verify fn) + manual (real getUserMedia) | `npx vitest run tests/constraints.test.ts` | ❌ Wave 0 |
| AUDIO-02 | AudioWorklet forwards 128-sample frames via port | unit (OfflineAudioContext deterministic render) | `npx vitest run tests/worklet-offline.test.ts` | ❌ Wave 0 |
| AUDIO-04 | AudioContext created in gesture, resume from suspended | manual (autoplay policy can't be unit-tested) + integration | manual checklist | n/a |
| AUDIO-05 | isSecureContext gate blocks non-HTTPS | unit (mock isSecureContext) | `npx vitest run tests/secure-context.test.ts` | ❌ Wave 0 |
| AUDIO-06 | releaseMic idempotent, stops track, closes ctx | unit (mock track + ctx, assert stop/close called once) | `npx vitest run tests/release.test.ts` | ❌ Wave 0 |
| (D-01) | computeRMS / rmsToLevel correctness | unit (pure fn, fixed inputs) | `npx vitest run tests/rms.test.ts` | ❌ Wave 0 |

### OfflineAudioContext strategy for AUDIO-02 (no mic needed)
`OfflineAudioContext` renders the audio graph offline (not to hardware), deterministically and as fast as possible. AudioWorklet processors run identically inside it. Pattern:
```typescript
// tests/worklet-offline.test.ts — sketch
import workletUrl from '../src/audio/worklets/rms-source-processor.ts?url';

test('worklet forwards 128-sample frames', async () => {
  const oac = new OfflineAudioContext(1, 128 * 4, 44100);   // 4 quantums of mono
  await oac.audioWorklet.addModule(workletUrl);
  const node = new AudioWorkletNode(oac, 'rms-source-processor');
  const frames: Float32Array[] = [];
  node.port.onmessage = (e) => frames.push(e.data.samples);
  // feed a source (e.g., constant-source or oscillator) → node (no destination)
  new ConstantSourceNode(oac, { offset: 0.5 }).connect(node);
  oac.startRendering();
  // assert frames.length === 4, each length === 128
});
```
`[CITED: developer.mozilla.org/en-US/docs/Web/API/OfflineAudioContext]`

### Sampling Rate
- **Per task commit:** `npx vitest run` (fast pure-fn + offline tests, <5s)
- **Per wave merge:** `npx vitest run` + manual desktop smoke (open dev server, click Start, see RMS bar move)
- **Phase gate:** Full suite green + **real-device checklist** (iOS Safari + Android Chrome over mkcert HTTPS) before `/gsd-verify-work`

### Wave 0 Gaps
- [ ] `vitest.config.ts` — Vite-native runner config
- [ ] `tests/rms.test.ts` — covers D-01 / computeRMS pure fn
- [ ] `tests/constraints.test.ts` — covers AUDIO-01 constraint builder + verifier
- [ ] `tests/secure-context.test.ts` — covers AUDIO-05 gate logic
- [ ] `tests/release.test.ts` — covers AUDIO-06 idempotent release
- [ ] `tests/worklet-offline.test.ts` — covers AUDIO-02 worklet forwarding (OfflineAudioContext)
- [ ] Framework install: `npm install -D vitest`

### Real-Device Verification Checklist (manual, required for phase sign-off)
Maps directly to ROADMAP Phase 1 Success Criteria 1-5:

- [ ] **SC1 (capture):** On iOS Safari AND Android Chrome over **HTTPS** (mkcert, not localhost): click Start → mic permission prompt → grant → `track.getSettings()` logs AEC/AGC/NS all `false` (Safari may show `true` for AEC — log warn, do not block).
- [ ] **SC2 (off-main-thread, no jank):** During capture, DevTools Performance timeline shows main-thread free of audio work; RMS bar animates smoothly at 60fps; UI interactions (e.g., scrolling, hovering the Stop button) stay responsive.
- [ ] **SC3 (gesture resume over HTTPS):** Force-stop the context (e.g., background then foreground, or click Stop then Start again) → `ctx.resume()` succeeds inside the gesture; capture resumes. Verify on HTTPS, not just localhost.
- [ ] **SC4 (secure-context gate):** Open the app over `http://<lan-ip>:<port>/` (force HTTP) → full-screen block + "→ HTTPS" button appears; clicking it rewrites to `https://` and loads the app.
- [ ] **SC5 (mic release on hide):** Start capture → switch tabs / background the app → indicator turns off, no mic indicator in OS status bar → return to tab → app shows "stopped", requires explicit Start click (no auto-resume per D-04).

## Security Domain

> `security_enforcement: true` in `.planning/config.json` (ASVS Level 1, block_on: high). This phase touches microphone input — privacy-sensitive — so the security domain is in scope.

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | no | No backend, no accounts (CF-06) |
| V3 Session Management | no | No sessions |
| V4 Access Control | no | No backend resources |
| V5 Input Validation | yes (partial) | Validate getUserMedia constraints post-capture via `track.getSettings()`; validate AudioWorklet message shape on `port.onmessage` (defensive: ignore unknown message types) |
| V6 Cryptography | no | No crypto |
| V7 Error Handling & Logging | yes | Do not log raw audio samples to console in production (privacy); log only RMS level / aggregate stats. Errors surface to user via the three error-display components. |
| V8 Data Protection (privacy) | **yes — load-bearing** | Mic audio never leaves the device (CF-06). Release mic on visibilitychange/pagehide (D-04/AUDIO-06). No audio sent to any server. localStorage forbidden on the audio-frame path (CF-06). |

### Known Threat Patterns for Browser Mic Capture

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Covert mic retention (app keeps recording after user leaves) | Information disclosure | `track.stop()` on visibilitychange/pagehide/beforeunload (D-04); idempotent release; verify OS mic indicator turns off (SC5) |
| Drive-by mic access (no gesture) | Elevation of privilege | AudioContext + getUserMedia only inside user-gesture handler (AUDIO-04); isSecureContext gate (AUDIO-05) |
| Insecure-context capture over HTTP | Information disclosure (network sniffing of mic stream) | `isSecureContext` load-time block + HTTPS redirect (D-03) |
| Console logging raw audio | Information disclosure (DevTools, shared screen) | Production builds never log sample buffers; only aggregate RMS / debug flags |

## Sources

### Primary (HIGH confidence)
- **MDN Web Docs** — AudioWorkletProcessor.process() signature, AudioContext.resume(), MediaStreamTrack.stop(), MessagePort.postMessage (transferables), OfflineAudioContext, isSecureContext, getUserMedia constraints. `[CITED throughout]`
- **W3C Web Audio API 1.1 Specification** — w3.org/TR/webaudio-1.1 — AudioWorklet, render quantum (128 samples), AudioWorkletGlobalScope globals.
- **Vite official docs** — vite.dev/guide/features — Web Worker `?worker`/`?sharedworker` query suffixes; **no native `?worklet` suffix**; use `?url` + `addModule` for AudioWorklet. (Correction to CLAUDE.md.)
- **Chrome Developers Blog** — developer.chrome.com/blog/audio-worklet — canonical AudioWorkletProcessor + registerProcessor example; MessagePort bidirectional comms.

### Secondary (MEDIUM confidence)
- **npm registry** (npm view, this session) — verified versions: vite 8.1.0, typescript 6.0.3, vitest 4.1.9, vite-plugin-mkcert 2.1.0, pitchy 4.1.0; verified no suspicious postinstall scripts.
- **WebKit bug 179411** — bugs.webkit.org/show_bug.cgi?id=179411 — Safari may ignore `echoCancellation:false`.
- **WebAudio issue 2632** — github.com/WebAudio/web-audio-api/issues/2632 — mobile AudioWorklet real-world pain.
- **WebAudio issue 2177** — github.com/WebAudio/web-audio-api/issues/2177 — unconnected inputs arrive as `[]` (empty), not silent channel.
- **WebAudio discussion 784** — github.com/WebAudio/web-audio-api/issues/784 — MessagePort supports transferables.

### Tertiary (LOW confidence)
- `mkcert` binary install assumption (A1) — not verified this session; planner/implementer to confirm on first `vite` run.

## Project Constraints (from CLAUDE.md)

Extracted actionable directives from `.claude/CLAUDE.md` (treated with same authority as locked decisions):

**Required:**
- Stack: Vite (8.x preferred; 7.x acceptable) + TypeScript 6.0.x + native DOM. No React, no meta-frameworks (CF-05).
- AudioWorklet for off-main-thread processing (D-02).
- getUserMedia with `echoCancellation:false`, `autoGainControl:false`, `noiseSuppression:false`, verified via `track.getSettings()` (CF-03).
- Never hardcode sampleRate — read `audioContext.sampleRate` (CF-04).
- `requestAnimationFrame` for the render loop, never `setInterval` (CF-05).
- localStorage stays off the audio-frame path (CF-06).

**Forbidden (CLAUDE.md "What NOT to Use"):**
- ScriptProcessorNode (deprecated, main-thread-blocking).
- FFT-only pitch detection (Phase 2 concern anyway; octave-error-prone).
- `echoCancellation:true` default.
- Tone.js in v1 (synthesis-only; not a detector).
- Meta-frameworks (Next/Nuxt/SvelteKit).
- React in v1 (single-screen MVP; vanilla TS).
- `setInterval` for rendering.

**Correction to CLAUDE.md (noted, planner honors the correction):**
- CLAUDE.md states Vite has "first-class support for `?worker`/`?worklet` module imports." The `?worklet` suffix does **not exist** in Vite. Use `?url` + `audioWorklet.addModule(url)`. Documented above with `[CITED: vite.dev/guide/features]`.

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — all versions verified via `npm view` this session; legitimacy gate run.
- Architecture (AudioWorklet wiring, lifecycle, frame contract): HIGH — verified against W3C Web Audio 1.1, MDN, Chrome blog; OfflineAudioContext gives deterministic test path.
- Pitfalls: HIGH — each pitfall cites an authoritative bug tracker or spec.
- Vite `?worklet` correction: HIGH — verified against official Vite docs; corrects a real error in CLAUDE.md that would have blocked implementation.

**Research date:** 2026-06-26
**Valid until:** 2026-07-26 (30 days — stable spec surfaces; package versions may drift but architecture is durable)
