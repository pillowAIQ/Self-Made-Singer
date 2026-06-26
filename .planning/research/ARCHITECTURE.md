# Architecture Research

**Domain:** Real-time vocal/audio-analysis web app (browser pitch training)
**Researched:** 2026-06-26
**Confidence:** HIGH for the audio pipeline (capture → worklet → pitch → visualize); MEDIUM for the pluggable exercise-mode abstraction (synthesized design, not a documented ecosystem standard)

## Standard Architecture

### System Overview

The application is a **pure-frontend, single-page web app**. There is no backend in v1. Everything — capture, analysis, visualization, scoring, persistence — happens in the browser. The dominant architectural concern is **keeping audio analysis off the main (UI) thread** so that neither pitch detection nor Canvas rendering causes the other to stutter.

The system decomposes into five layers. Data flows strictly left-to-right along the audio pipeline; control/configuration flows back down from the UI:

```
┌──────────────────────────────────────────────────────────────────────────┐
│                        UI Layer (main thread)                            │
│   ┌────────────┐  ┌──────────────┐  ┌────────────┐  ┌────────────────┐  │
│   │ Exercise   │  │ Visualizer   │  │ Feedback   │  │ Results /      │  │
│   │ Controller │  │ (Canvas)     │  │ Panel      │  │ History Store  │  │
│   └─────┬──────┘  └──────▲───────┘  └─────▲──────┘  └────────────────┘  │
│         │ config/target   │ pitch@t        │ score,off-target           │
│         ▼                 │                │                            │
├─────────┴─────────────────┴────────────────┴────────────────────────────┤
│                  Core App / State Layer (main thread)                    │
│   ┌──────────────────────────────────────────────────────────────────┐   │
│   │  AudioEngine facade  •  ExerciseSession  •  ResultRecorder       │   │
│   └───────┬──────────────────────────▲───────────────────────────────┘   │
│           │ start/stop, frames in     │ pitch events out                  │
├───────────┴───────────────────────────┴───────────────────────────────────┤
│                       Audio Graph (Web Audio API)                        │
│   getUserMedia → MediaStreamAudioSourceNode → AudioWorkletNode ────────── │
│                                          │                                │
│                                   (AnalyserNode — optional, for waveform)│
├───────────────────────────────────────────┴───────────────────────────────┤
│            Processing Layer (audio render thread + worker)               │
│   ┌─────────────────────┐        ┌──────────────────────────────────┐    │
│   │ PitchWorklet        │ port▶ │ PitchWorker (optional heavy YIN,  │    │
│   │ (process() frames,  │ ────▶ │  WASM) — runs DSP off audio thread│    │
│   │  forwards buffers)  │ ◀port│  so process() never blocks         │    │
│   └─────────────────────┘        └──────────────────────────────────┘    │
├──────────────────────────────────────────────────────────────────────────┤
│                      Domain / Algorithm Layer                            │
│   ┌────────────┐  ┌─────────────────┐  ┌────────────┐  ┌────────────┐   │
│   │ Target     │  │ Comparison /    │  │ Scoring    │  │ Persistence│   │
│   │ Providers  │  │ Delta Engine    │  │ Strategies │  │ (localStorage)│
│   └────────────┘  └─────────────────┘  └────────────┘  └────────────┘   │
└──────────────────────────────────────────────────────────────────────────┘
```

### Component Responsibilities

| Component | Responsibility | Typical Implementation |
|-----------|----------------|------------------------|
| **MicCapture** | Acquire mic stream with correct constraints; expose a `MediaStreamAudioSourceNode` to the audio graph | `getUserMedia({ audio: { echoCancellation:false, autoGainControl:false, noiseSuppression:false }})` + `AudioContext` |
| **PitchWorklet** | Receive 128-frame audio quantum inside `process()`; either compute pitch there or forward buffered samples off-thread | `AudioWorkletProcessor` registered via `audioWorklet.addModule()`. Communicates via `MessagePort` (transferable `Float32Array`) |
| **PitchDetector** | Convert a window of time-domain samples to a fundamental frequency (Hz) + confidence | Time-domain **YIN** algorithm (JS) or WASM port; libraries `pitchy` / `pitchfinder` |
| **AudioEngine (facade)** | Owns the `AudioContext`, wires nodes, starts/stops the pipeline, exposes a single `onPitch` event stream | Plain TS class / service on the main thread |
| **ExerciseSession** | Holds the active exercise config + target sequence; ticks time; asks Target/Comparison for the current target | Stateful controller; the seam where the pluggable "exercise mode" plugs in |
| **TargetProvider** (pluggable) | Produce the target pitch curve for the current exercise | One impl per exercise mode (scale, sing-along, pitch-match) |
| **ComparisonEngine** | Align user pitch with target on a shared time axis; emit deltas (cents off, in-tune band, missed/extra) | Pure functions over `(target[], user[])` |
| **ScoringStrategy** (pluggable) | Turn a session of deltas into a score / verdict | One impl per exercise mode (pass/fail, percentage, stars) |
| **Visualizer** | Render scrolling pitch curve + target overlay + live cursor at 60fps | HTML5 Canvas + `requestAnimationFrame`; reads from a ring buffer of recent pitches |
| **FeedbackPanel** | Surface immediate, qualitative feedback (sharp/flat/correct) | React component subscribed to delta stream |
| **ResultRecorder / Persistence** | Persist session results locally | `localStorage` with a small schema + cap |
| **UI / App shell** | Settings, exercise picker, lifecycle (permission prompts) | React (recommended) |

## Recommended Project Structure

```
src/
├── audio/                       # The audio pipeline — no UI, no domain logic
│   ├── MicCapture.ts            # getUserMedia + constraints + permission handling
│   ├── AudioEngine.ts           # facade: owns AudioContext, wires the graph
│   ├── worklets/
│   │   └── pitch-processor.worklet.ts   # AudioWorkletProcessor (registered separately)
│   └── workers/
│       └── pitch.worker.ts      # optional: heavy YIN/WASM off the audio thread
├── pitch/                       # Pitch detection algorithm
│   ├── PitchDetector.ts         # interface
│   ├── yin.ts                   # YIN implementation
│   └── pitchyAdapter.ts         # or wrap the `pitchy` library
├── exercise/                    # The pluggable exercise-mode abstraction
│   ├── ExerciseMode.ts          # interface (TargetProvider + ScoringStrategy)
│   ├── session/
│   │   └── ExerciseSession.ts   # orchestrates one run; ticks time
│   ├── target/
│   │   ├── TargetProvider.ts    # interface
│   │   ├── ScaleTarget.ts       # scale/vocalise mode
│   │   ├── SingAlongTarget.ts   # sing-along mode (from a MIDI/audio ref)
│   │   └── PitchMatchTarget.ts  # pitch-match (call-and-response)
│   ├── compare/
│   │   └── ComparisonEngine.ts  # pure delta computation
│   └── scoring/
│       ├── ScoringStrategy.ts   # interface
│       ├── PassFailScoring.ts
│       └── PercentageScoring.ts
├── ui/                          # React components
│   ├── Visualizer/              # Canvas pitch-curve renderer
│   ├── FeedbackPanel/
│   ├── ExercisePicker/
│   └── Settings/
├── persistence/
│   └── ResultStore.ts           # localStorage wrapper
├── state/                       # app-level state (Zustand/store of choice)
└── App.tsx
```

### Structure Rationale

- **`audio/`:** Everything Web-Audio-specific lives here and exposes a clean event-based API (`onPitch`). UI never touches `AudioContext`. This isolates the single hardest technical surface.
- **`pitch/`:** The detector is a pure function over samples. Keeping it out of `audio/` means you can unit-test it with canned buffers and swap algorithms (YIN ↔ `pitchy` ↔ WASM) without touching the graph.
- **`exercise/`:** This folder *is* the pluggable architecture. Adding a new exercise mode = adding a `TargetProvider` + `ScoringStrategy` pair. The shared `ExerciseSession` + `ComparisonEngine` never changes. This is the single most important boundary in the codebase and matches the project's explicit requirement that all three exercise modes share one core pipeline.
- **`ui/`, `state/`, `persistence/`:** Conventional separation; nothing audio-specific leaks in.

## Architectural Patterns

### Pattern 1: AudioWorklet for off-main-thread capture/analysis

**What:** Register an `AudioWorkletProcessor` whose `process(inputs)` receives the mic signal in 128-sample quantums on a dedicated audio render thread. The worklet either computes pitch locally or forwards buffered samples to the main thread / a Web Worker via `MessagePort`.

**When to use:** Always, for any real-time audio app. The legacy `ScriptProcessorNode` is deprecated and runs on the main thread — it will cause both UI jank and audio glitches under load.

**Trade-offs:**
- *Pro:* Audio never blocks UI; UI never blocks audio. This is the entire reason AudioWorklet exists.
- *Con:* The `AudioWorkletGlobalScope` is restricted — no DOM, no `fetch`, no `Atomics.wait`, no `localStorage`. You cannot reach into the page from inside `process()`.
- *Con:* Worklet code loads from a **separate file/URL** via `audioWorklet.addModule(url)`. Build tooling must emit the worklet as its own bundle (Vite/Webpack worker-plugin patterns).

**Example:**
```typescript
// audio/worklets/pitch-processor.worklet.ts
class PitchProcessor extends AudioWorkletProcessor {
  // `process` runs on the audio render thread, ~every 2.9ms at 44.1kHz
  process(inputs: Float32Array[][]): boolean {
    const input = inputs[0]?.[0];          // mono input channel
    if (input && input.length) {
      // Transfer the buffer zero-copy to avoid GC pressure
      this.port.postMessage(input.slice(), [input.slice().buffer]);
    }
    return true;                           // keep processor alive
  }
}
registerProcessor("pitch-processor", PitchProcessor);
```

### Pattern 2: Keep heavy DSP out of `process()` — hand off to a Worker

**What:** Inside `process()` you have ~2.9ms per quantum. YIN on a 1024–2048 sample window is fast, but if you ever move to WASM/pYIN or need per-frame work, do **not** run it inside `process()` — instead forward buffers to a `Worker`, which posts pitch results back. The audio thread stays responsive.

**When to use:** Whenever per-frame analysis risks exceeding the audio-thread budget. For an MVP running plain-JS YIN at ~60Hz, `process()` can usually handle it directly; move to a Worker when you add WASM, pYIN, or per-frame feature extraction.

**Trade-offs:**
- *Pro:* Decouples audio deadline from analysis cost.
- *Con:* Adds a hop (worklet → worker → main). For SharedArrayBuffer-based sharing you need cross-origin-isolation headers (`COOP`/`COEP`), which complicates hosting.

### Pattern 3: Pluggable exercise mode = Strategy pair, not a god-object

**What:** Every exercise mode is defined by exactly two pluggable strategies plus (optionally) a different target source. The pipeline (capture → detect → visualize → feedback) is shared and mode-agnostic.

**When to use:** This is *the* architecture for the three planned modes (scale/vocalise, sing-along, pitch-match). Their differences map cleanly onto three pluggable points and nothing else.

**Trade-offs:**
- *Pro:* Adding a 4th mode is additive only — no edits to the shared pipeline.
- *Pro:* Each mode is independently testable with canned target/pitch data.
- *Con:* Slightly more upfront interface design; over-abstracting too early hurts. Keep the interface minimal (see below) until a 2nd mode proves the seam.

**Example:**
```typescript
// exercise/ExerciseMode.ts — the pluggable contract
export interface TargetProvider {
  // target pitch (Hz) at session-time t (ms), or null = "unvoiced/no target"
  targetAt(tMs: number): number | null;
  // metadata for the visualizer: full target curve to pre-render
  targetCurve(): Array<{ t: number; hz: number | null }>;
}

export interface ScoringStrategy {
  // consume the recorded deltas at end-of-session → score
  score(deltas: SessionDelta[]): Score;
}

export interface ExerciseMode {
  id: string;
  target: TargetProvider;
  scoring: ScoringStrategy;
  // UI hints, duration, etc.
  config: ExerciseConfig;
}
```

```typescript
// Three modes share everything except the two strategies:
const scaleMode:    ExerciseMode = { target: new ScaleTarget(scaleDef),    scoring: new PassFailScoring(thresholdCents), ... };
const singAlong:    ExerciseMode = { target: new SingAlongTarget(midiRef), scoring: new PercentageScoring(),              ... };
const pitchMatch:   ExerciseMode = { target: new PitchMatchTarget(seq),    scoring: new PassFailScoring(thresholdCents), ... };
```

## Data Flow

### Real-time audio → feedback (the hot path)

This is the latency-critical loop. The user hears themselves sing and must see feedback with minimal perceptible delay.

```
[User sings into mic]
        │
[getUserMedia]  (raw stream, AGC/AEC/NS OFF)
        │
[MediaStreamAudioSourceNode]
        │
[AudioWorkletNode.process()]  ──audio render thread──
        │ port.postMessage(samples, [transfer])  (zero-copy)
        ▼
[PitchDetector (YIN)] ── main thread OR worker ──
        │ { hz, t, confidence }  event
        ▼
[ExerciseSession]  ── main thread ──
        │  1. look up targetAt(t)
        │  2. ComparisonEngine.delta(userHz, targetHz)
        │  3. push into pitch ring buffer + delta stream
        ▼
   ┌────────┴─────────┐
   ▼                  ▼
[Visualizer]     [FeedbackPanel]
 rAF @ 60fps      sharp/flat/ok
 reads ring buf   reads delta stream
        │                  │
        ▼                  ▼
   [Canvas]            [React]
```

### Key data flows

1. **Audio samples** flow strictly forward and **down-thread**: main → audio render thread (via node graph) → back to main/worker (via `MessagePort`, zero-copy transferable). Never `postMessage` the same `ArrayBuffer` twice without transferring — copying per-frame will trigger GC and cause audio dropouts.
2. **Pitch events** (`{hz, t, confidence}`) are the boundary object between the audio world and the domain world. Everything downstream of the pitch event is pure, testable, and thread-agnostic.
3. **Target curve** is a configuration artifact — it flows *into* the session at start time (from a `TargetProvider`) and does not change during the run. The visualizer can pre-render the entire target once.
4. **Deltas + score** flow out at end-of-session to the `ResultRecorder` and into `localStorage`. This path is never latency-sensitive.

### State Management

```
[ExerciseSession state]  (single source of truth for a run)
        │ subscribe
[Visualizer] [FeedbackPanel] [ResultsView]
        ▲
        │ actions (start/stop/restart, switch mode)
[UI controls]
```

Keep session state in one store (Zustand/Redux/signal). The audio pipeline should be **event-driven** (it pushes `onPitch`), not polled. Do not put raw audio buffers into reactive state — they are high-frequency and will wreck render performance; route them through the ring buffer / event bus instead.

## Component Boundaries (who talks to whom)

| Boundary | Communication | Rules |
|----------|---------------|-------|
| UI ↔ AudioEngine | Method calls + `onPitch` event subscription | UI calls `engine.start(mode)` / `stop()`. UI never touches `AudioContext` or nodes directly. |
| AudioEngine ↔ PitchWorklet | `AudioWorkletNode.port` (MessagePort) | Transferable buffers only; messages must be tiny and never block. |
| PitchWorklet ↔ PitchWorker (optional) | `MessagePort` over `MessageChannel` | Only used when DSP is offloaded from the audio thread. |
| ExerciseSession ↔ TargetProvider | Direct method call (`targetAt(t)`) | Provider is pure; same input → same output; trivially testable. |
| ExerciseSession ↔ ComparisonEngine | Pure function call | No side effects, no state. |
| ExerciseSession ↔ ScoringStrategy | Pure function call at session end | Strategy never mutates session state. |
| Visualizer ↔ state | Subscribes to pitch ring buffer | Reads only; renders on `requestAnimationFrame`, never on every pitch event. |

## Build Order (dependencies between components)

The components have a strict dependency chain that should drive phase ordering:

```
1. MicCapture + AudioContext bootstrap
        │  (proves: "we can hear the mic in the browser")
        ▼
2. AudioWorklet scaffolding (process() forwards samples to main)
        │  (proves: "audio flows off the main thread")
        ▼
3. PitchDetector (YIN) on canned + live buffers
        │  (proves: "we can extract Hz from voice")
        ▼
4. Visualizer (Canvas, scrolling pitch curve, live cursor)
        │  (proves the MVP success criterion: real-time pitch viz)
        ▼
5. ExerciseSession + ComparisonEngine + FeedbackPanel
        │  (proves: "we can compare to a fixed target and show sharp/flat")
        ▼
6. ExerciseMode abstraction + first TargetProvider (scale/vocalise)
        │  (proves the pluggable seam with one real mode)
        ▼
7. Additional modes (sing-along, pitch-match) + Scoring strategies
        │
        ▼
8. ResultRecorder + localStorage persistence
        │
        ▼
9. Polish: permission UX, mobile Safari quirks, latency tuning
```

**Why this order:** Each step's correctness is verifiable in isolation and is a prerequisite for the next. Steps 1–4 deliver the project's stated MVP success criterion ("real-time pitch visualization runs"). Step 6 is the earliest point at which the pluggable abstraction earns its keep — building it before step 5 is premature, building it after step 7 means refactoring real features. Note that **the exercise-mode abstraction (step 6) should land after exactly one concrete mode exists to validate the seam** — abstracting with zero implementations is the classic over-engineering trap.

## Scaling Considerations

This is a single-user, browser-only app — "scaling" here means **frame-rate and latency budgeting**, not servers.

| Concern | Idle | Active session | Worst case (slow device) |
|--------|------|----------------|--------------------------|
| Audio thread budget | n/a | ~2.9ms/quantum, YIN fits easily | Move DSP to Worker (Pattern 2) |
| Main thread | <1ms | rAF render + React updates | Throttle pitch→state writes; keep raw audio out of React state |
| Memory | baseline | pitch ring buffer (bounded, e.g. last N seconds) | Cap ring buffer; drop old samples |
| Latency (mouth → screen) | — | target <100ms perceptible | Disable browser AGC/AEC (Pattern: constraints), use transferable buffers |

### Scaling Priorities

1. **First bottleneck:** main-thread contention from putting pitch events into reactive state on every frame. **Fix:** decouple the high-frequency audio path from React; render the canvas from a ring buffer on `requestAnimationFrame`, not from a state subscription.
2. **Second bottleneck:** audio glitches if `process()` does too much. **Fix:** offload DSP to a Worker.
3. **Third bottleneck:** Safari/iOS quirks (AudioContext requires user gesture; `echoCancellation:false` historically ignored). **Fix:** always resume `AudioContext` inside a user-gesture handler; verify constraints actually applied.

## Anti-Patterns

### Anti-Pattern 1: Doing audio analysis on the main thread (ScriptProcessorNode or AnalyserNode polling)

**What people do:** Use the deprecated `ScriptProcessorNode`, or poll `AnalyserNode.getFloatTimeDomainData` on a `setInterval` and run YIN on the main thread.
**Why it's wrong:** Main-thread audio processing competes with React/Canvas for frame time. Under load you get both audio dropouts (glitchy pitch) and UI jank (stuttering curve). `ScriptProcessorNode` is deprecated for exactly this reason.
**Do this instead:** `AudioWorkletNode` for capture; off-thread DSP via Worker if needed.

### Anti-Pattern 2: Leaving browser default audio constraints on for a singing app

**What people do:** Call `getUserMedia({ audio: true })` and accept the defaults.
**Why it's wrong:** `echoCancellation`, `autoGainControl`, and `noiseSuppression` default to `true`. AGC warps the amplitude envelope, AEC/NS can suppress or even mute a singing voice near zero gain. For a music/pitch app this corrupts the signal you are trying to analyze.
**Do this instead:** Explicitly disable all three: `{ echoCancellation:false, autoGainControl:false, noiseSuppression:false, channelCount:1 }`.

### Anti-Pattern 3: Putting raw audio buffers or per-frame pitch into React state

**What people do:** `setPitches(prev => [...prev, newPitch])` on every frame.
**Why it's wrong:** Pitch events arrive far faster than the screen refreshes (60Hz). Stuffing them through React's reconciler triggers a cascade of re-renders and GC, which then steals time from the audio thread.
**Do this instead:** Maintain a mutable ring buffer outside React; the Visualizer reads it on `requestAnimationFrame`; React state holds only session-level facts (running/stopped, current mode, final score).

### Anti-Pattern 4: Abstracting the exercise-mode seam before you have a second mode

**What people do:** Design an elaborate `ExerciseMode` interface with five strategies up front.
**Why it's wrong:** You'll guess wrong about which variation points matter; the abstraction will fight the second mode instead of serving it.
**Do this instead:** Build one concrete mode end-to-end (scale/vocalise is the simplest), then extract the interface around the *actual* differences you observe — which, per the project brief, are precisely `TargetProvider` + `ScoringStrategy`.

### Anti-Pattern 5: Copying audio buffers across `postMessage`

**What people do:** `port.postMessage(samples)` without a transfer list.
**Why it's wrong:** Per-frame structured cloning of `Float32Array` allocates and copies; the GC churn causes audio dropouts.
**Do this instead:** Always use the transfer list: `postMessage(buf, [buf.buffer])`, or use `SharedArrayBuffer` (requires `COOP`/`COEP`) for bidirectional sharing.

## Integration Points

### External Services

| Service | Integration Pattern | Notes |
|---------|---------------------|-------|
| `getUserMedia` (browser API) | Direct; wrapped in `MicCapture` | Requires HTTPS or localhost. Requires a user-gesture to start `AudioContext` on most browsers. |
| localStorage | `ResultStore` wrapper | v1 only. Cap entries (limited ~5MB quota). Schema must be forward-compatible for future cloud-sync. |

### Internal Boundaries (the load-bearing ones)

| Boundary | Why it matters |
|----------|----------------|
| **UI ↔ AudioEngine** | The single most important wall. If React touches `AudioContext` directly, the app becomes untestable and the audio path becomes fragile. The AudioEngine exposes only `start(mode)`, `stop()`, and an `onPitch` stream. |
| **PitchDetector ↔ everything** | Pitch detection is a pure function `(samples) → {hz, confidence}`. Keeping it pure means you can unit-test it against recorded clips and swap algorithms without touching the graph or the UI. |
| **ExerciseSession ↔ TargetProvider/ScoringStrategy** | This is the pluggable seam. Everything above it (UI, audio) is mode-agnostic; everything below it (per-mode logic) is independently testable. The whole "multiple exercise modes" requirement lives or dies on this boundary staying clean. |

## Sources

- [Background audio processing using AudioWorklet — MDN](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Using_AudioWorklet) (MEDIUM, official docs)
- [Audio Worklet is now available by default — Chrome Developers](https://developer.chrome.com/blog/audio-worklet/) (MEDIUM, official browser-vendor blog)
- [AudioWorklet, SharedArrayBuffer, and Worker — Google Chrome Labs samples](https://googlechromelabs.github.io/web-audio-samples/audio-worklet/design-pattern/shared-buffer/) (MEDIUM, reference design pattern)
- [MessagePort.postMessage — MDN](https://developer.mozilla.org/en-US/docs/Web/API/MessagePort/postMessage) (MEDIUM, official docs)
- [Why AudioWorklet disables Atomics.wait — WebAudio issue #1848](https://github.com/WebAudio/web-audio-api/issues/1848) (MEDIUM, spec discussion)
- [Detecting pitch with the Web Audio API and autocorrelation — Alexander Ellis](https://alexanderell.is/posts/tuner/) (MEDIUM, hands-on reference)
- [sevagh/pitch-detection (YIN/MPM reference impl)](https://github.com/sevagh/pitch-detection) (MEDIUM, widely-ported reference)
- [pitchy (npm)](https://www.npmjs.com/package/pitchy) / [pitchfinder (npm)](https://www.jsdelivr.com/package/npm/pitchfinder) (MEDIUM, library docs)
- [getUserMedia audio constraints — AddPipe](https://blog.addpipe.com/getusermedia-audio-constraints/) (LOW, community guide; corroborated by MDN)
- [MediaTrackSettings: echoCancellation — MDN](https://developer.mozilla.org/en-US/docs/Web/API/MediaTrackSettings/echoCancellation) (MEDIUM, official docs)
- [WebKit bug 179411 — echoCancellation:false ignored on Safari](https://bugs.webkit.org/show_bug.cgi?id=179411) (MEDIUM, vendor bug tracker)
- [Building Ramble #2/#3 — Doist Engineering](https://www.doist.dev/building-ramble-2-capturing-audio-in-real-time/) (LOW, engineering blog; corroborating)
- [Real-time Visual Feedback in Singing Pedagogy — MDPI Applied Sciences](https://www.mdpi.com/2076-3417/12/21/10781) (LOW, academic context)

> The exercise-mode pluggable architecture (Pattern 3, the `ExerciseMode`/`TargetProvider`/`ScoringStrategy` interfaces) is **design synthesis from the project's stated requirement** that three modes share one pipeline, expressed via the classic Strategy pattern. It is not a documented ecosystem standard; confidence is MEDIUM and the seam should be validated against a real second mode before being considered stable.

---
*Architecture research for: real-time vocal/audio-analysis web app*
*Researched: 2026-06-26*
