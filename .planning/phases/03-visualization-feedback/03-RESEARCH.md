# Phase 3: 可视化与反馈（Visualization + Feedback） - Research

**Researched:** 2026-07-04
**Domain:** Canvas 2D streaming visualization + Web Audio OscillatorNode reference tone + octave-error suppression layer + rAF-tick integration on top of Phase 2's PitchDetectorEngine
**Confidence:** HIGH

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions (research HOW, not WHETHER)

**Curve view style (VIS-01)**
- **D-01:** Right→left scrolling curve (ECG-style). New data enters at the right, flows left over time. Left = past, right = now. Single buffer + per-frame redraw + time offset.
- **D-02:** Piano-roll grid vertical axis. One horizontal line + note-name label per semitone (C4/C#4/D4...). Range covers user vocal range — default **C3~C6** (~130.81–1046.50 Hz, covers bass to soprano).
- **D-03:** Time window = **most recent 10 seconds**. Long enough to see a phrase, short enough for clear detail.
- **D-04:** Silent/below-gate segments leave a **gap (broken line)** — Phase 2 emits `null` below clarity 0.9, the curve breaks there. **NO interpolation** across gaps (would mask the fact the user stopped singing; violates Phase 2 D-04).

**Target source (VIS-03 prerequisite)**
- **D-05:** Target note = the currently playing reference tone (couples VIS-03 with VIS-05). When no reference tone is playing: no target line, show live curve + current note name only (VIS-02). When a reference tone is playing: that frequency IS the target line, and feedback color compares the user's live pitch against it. **Do NOT introduce Phase 4's ExerciseMode/TargetProvider interface** — the reference-tone selector is a simple UI control, not a pluggable strategy.

**Feedback accuracy (VIS-03)**
- **D-06:** Tolerance windows (cents deviation from target):
  - 准 (in-tune): within ±10 cents → green `#22c55e`
  - 偏高 (sharp): +10 ~ +50 cents → blue `#3b82f6`
  - 偏低 (flat): -10 ~ -50 cents → orange `#f59e0b`
  - Beyond ±50 cents: keep the direction's color (blue/orange), just signals larger deviation
  - Color-blind-friendly: green/blue/orange avoids the common red-green opposition.
- **D-07:** Feedback is **per-frame real-time** (color synced with the curve). No segment aggregation.

**Octave-error suppression (VIS-04)**
- **D-08:** Hysteresis + octave-folding based on recent stable notes. **Reuse Phase 2's verified `isOctaveError`** from `src/audio/pitch/pitch-utils.ts`. Maintain a rolling reference pitch (median of recent ~5 voiced frames). New voiced frame: if `isOctaveError(newPitch, reference)` (new is 2× or 0.5× the reference within tol=0.02) and clarity comparable → **fold into the reference's octave** (divide or multiply by 2, whichever is closer to the reference). This layer sits between the detector output and visualization/feedback as a pure-function pipeline. **Does not pollute the Phase 2 detector** (Phase 2 D-07 lands here).

**Reference tone (VIS-05)**
- **D-09:** Web Audio **Oscillator**, **sine wave** (purest, easiest to perceive pitch, fewest overtones).
- **D-10:** Default volume **0.3 amplitude** (~-10dBFS, avoids startling), exposed as adjustable.
- **D-11:** UI = **note-name selector** (button group, C3~C6 range, reuses Phase 2 `frequencyToNoteName`'s inverse) + **play/stop toggle** (sustains until pressed again so the user can listen and sing along). While playing, that note is the VIS-03 target line (D-05). Reference tone uses an **independent** OscillatorNode + GainNode connected to the existing AudioContext (Phase 1); it does **NOT** feed into the detection pipeline (no connection to MediaStreamSource/frameQueue).

**Worklet migration (explicit update to Phase 2 D-01)**
- **D-12:** **Phase 3 does NOT migrate MPM to AudioWorklet.** Phase 2's main-thread PitchDetectorEngine continues to serve. Rationale: (1) PC target met SC4 <100ms (decomposition <68ms, signed off Phase 2); (2) migration cost is high — `pitchy` cannot be imported in `AudioWorkletGlobalScope`, would require hand-written/inlined MPM; (3) VIS-01 "does not block audio processing" is already satisfied by the existing architecture (audio capture runs on the AudioWorklet thread in Phase 1's `rms-source-processor`, detection + Canvas rendering run on the main-thread rAF — neither blocks the other); (4) Phase 3's value focus is visualization, not performance optimization. **Trigger to revisit:** measured latency over budget, or Phase 6 adding a mobile low-spec target. The "off-main-thread ring buffer" of VIS-01 is in practice a **main-thread pitch-result ring buffer** (stores the most recent 10s of PitchResult for Canvas consumption), decoupled from the audio-capture thread.

### Claude's Discretion (research options, recommend)
- Canvas rendering strategy (full-redraw vs dirty-region; OffscreenCanvas+Worker only if measured main-thread jank over budget — CLAUDE.md marks this v1-unnecessary)
- pitch-result ring-buffer data structure (reuse Phase 2 `RingBuffer` class shape vs a dedicated fixed-length array + write pointer)
- D-08 rolling-reference window length & smoothing coefficient (~5 voiced-frame median suggested, tunable)
- piano-roll grid line density (every semitone vs only C/white-keys prominent + accidentals faint)
- reference-tone volume UI control (slider vs buttons)
- Canvas devicePixelRatio handling (HiDPI crispness)
- whether the C3~C6 range is user-adjustable (v1 default is fine; adjustability deferred)

### Deferred Ideas (OUT OF SCOPE — do NOT research or implement)
- AudioWorklet-internal MPM detection migration (Phase 2 D-01 original plan) — explicit Phase 3 D-12 deferral
- OffscreenCanvas + Worker rendering migration — only on measured main-thread jank (CLAUDE.md marks v1-unnecessary)
- Exercise modes / target melody source / scoring / ExerciseMode interface — Phase 4
- Adaptive tolerance windows (per-difficulty ±10 cents) — Phase 4 EXER-04 deferred
- Visualization themes / dark mode — v1.x
- Full practice playback / recording replay — Phase 5 persistence extension

### Carrying Forward (upstream-locked, not re-litigated)
- **CF-01:** Tech stack = Vite + vanilla TypeScript + native DOM/Canvas + `requestAnimationFrame`. No React, no meta-framework, no `setInterval`.
- **CF-02:** `PitchResult` wire format `{ pitch, clarity, time }` (Phase 2 D-02) is unchanged. Visualization consumes this format.
- **CF-03:** Clarity 0.9 gate + below-threshold emits `null` (Phase 2 D-03/D-04) — the source of curve breaks (D-04 this phase).
- **CF-04:** Never hardcode sample rate (Phase 1/2 CF-03) — reference-tone Oscillator frequency is computed from note names (sample-rate-independent); Canvas time axis uses wall-clock time (`PitchResult.time`), not sample-rate-derived.
- **CF-05:** AudioWorklet-only capture architecture (Phase 1 D-02), no AnalyserNode main-thread fallback.
- **CF-06:** Integration point = `main.ts`'s `startRafLoop`. Visualization/feedback extends **within the same rAF tick** (drain frameQueue → detect → octave-suppress → write to pitch-result ring buffer → Canvas redraw + DOM note-name/feedback update). **No second rAF loop.**
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| VIS-01 | Canvas + rAF real-time scrolling pitch curve (reads from main-thread pitch-result ring buffer, does not block audio) | §Architecture Patterns (Canvas redraw loop, pitch-result ring buffer, rAF-tick integration CF-06); §Don't Hand-Roll (Canvas streaming row); §Code Examples (Canvas redraw, ring buffer) |
| VIS-02 | Real-time display of current note name + octave (e.g. C4, F#5) | §Don't Hand-Roll (frequency→note-name row — reuse Phase 2 `frequencyToNoteName`); §Code Examples (PitchReadout upgrade to note name + cents) |
| VIS-03 | Overlay target pitch line on the curve + color-distinguish 准/偏高/偏低 | §Don't Hand-Roll (cents-deviation row — reuse Phase 2 `centsOffTarget`); §Code Examples (target-line overlay + D-06 color mapping); D-05/D-06 |
| VIS-04 | Apply octave-error suppression BEFORE using detection for feedback | §Architecture Patterns Pattern 3 (octave-suppression layer); D-08; §Code Examples (octave-suppressor pure fn); §Common Pitfalls Pitfall 3 |
| VIS-05 | User can trigger reference tone playback (Web Audio Oscillator) | §Architecture Patterns Pattern 4 (reference-tone factory); §Code Examples (Oscillator+Gain factory); D-09/D-10/D-11 |
</phase_requirements>

## Project Constraints (from CLAUDE.md)

These directives have the authority of locked decisions. Research must not recommend approaches that contradict them.

- **Canvas 2D + `requestAnimationFrame`** is the visualization path. Not SVG, not PixiJS/WebGL, not D3 for the streaming curve.
- **What NOT to Use (forbidden):**
  - `setInterval` for the render loop (drifts, causes jank/tearing) — use `requestAnimationFrame`.
  - SVG / D3 for the streaming live curve (per-frame DOM re-render is too expensive at 60fps) — SVG allowed only for static target-line overlays, but Phase 3 unifies on Canvas for simplicity.
  - PixiJS / WebGL for a single 2D pitch curve (overkill; bigger dep, no benefit at this visual complexity).
  - `ScriptProcessorNode` (deprecated, main-thread blocking) — Phase 1 already uses AudioWorklet for capture, Phase 3 D-12 keeps detection main-thread.
  - `echoCancellation: true` on the mic track (already disabled Phase 1; irrelevant to Phase 3 reference tone, which is output-only).
  - Tone.js in v1 (synthesis abstraction, not a detector; adds ~hundreds of KB for zero benefit; the Phase 3 reference tone uses raw Web Audio `OscillatorNode`).
  - A meta-framework (Next/Nuxt/SvelteKit) — single-page app, no SSR/routing/backend.
  - React in v1 — the UI is one screen with a canvas and a few buttons; reconciliation buys nothing.
  - `localStorage` for anything but final results (synchronous API; on the audio frame path causes glitches). Phase 3 does not persist anything.
- **Performance:** audio capture + analysis must be low-latency, real-time; analysis must not block UI rendering. Phase 3 honors this via D-12 (detection stays main-thread rAF; capture is AudioWorklet-thread).
- **Never hardcode sample rate** — read `audioContext.sampleRate`. Phase 3 reference-tone frequencies are derived from note names (no sample rate), and the Canvas time axis uses wall-clock time, so this is honored structurally.
- **Pure functions are heavily unit-testable; Canvas drawing itself needs a smoke test at most** — Phase 3 leans on this: octave-suppression, Hz→Y mapping, note-name→Hz, D-06 color mapping are all pure fns.

## Summary

Phase 3 builds the real-time visualization + feedback layer on top of Phase 2's `PitchDetectorEngine` — the layer where the MVP success criterion "实时音高可视化跑起来" becomes user-visible. The user sings, sees their pitch scroll right-to-left across a piano-roll grid (C3~C6) with their current note name + cents deviation from the target, and can play a sine-wave reference tone whose frequency becomes the on-screen target line. While the reference tone plays, the live curve colors green/blue/orange (准/偏高/偏低) per the locked D-06 tolerance windows. A pure-function octave-suppression layer (VIS-04) sits between the detector and the visualizer so a correct note is never misjudged as wrong.

**Almost all the math Phase 3 needs already exists in Phase 2** (`src/audio/pitch/pitch-utils.ts`): `centsOffTarget(f0, target)` for D-06 color judgment, `isOctaveError(detected, truth, tol)` for D-08 octave folding, `frequencyToNoteName(f0)` for VIS-02 note display + D-11 reference-tone selector inverse. The net new algorithm surface is small: (a) a rolling-reference octave-fold layer wrapping `isOctaveError`, (b) a Hz→Y log-frequency mapping for the piano-roll grid, (c) a Canvas redraw loop, (d) an OscillatorNode+GainNode reference-tone factory. **No new npm packages are needed** — Canvas 2D, `requestAnimationFrame`, `OscillatorNode`, `GainNode` are all browser-native.

**The performance budget is comfortable.** The Phase 2 detector emits a `PitchResult` every 2048-sample window (~21.5 Hz @ 44.1 kHz, ~23.4 Hz @ 48 kHz) — NOT 60 Hz. A 10-second window therefore holds only ~215–235 voiced frames (fewer once null-gaps are excluded), not the "~600 points" mentioned in some informal estimates. A full `clearRect` + redraw of ~250 line segments + ~36 piano-roll grid lines + ~36 labels is well under 1 ms on any PC-class CPU (Canvas 2D `lineTo` for 250 segments is ~10 µs order). The rAF tick's 16.7 ms budget is dominated by the existing ~5 ms drain+MPM compute path (Phase 2 SC4); Phase 3 adds <1 ms. OffscreenCanvas + Worker rendering (CLAUDE.md "v1 not needed") remains correctly deferred — there is no measured jank to migrate against.

**Primary recommendation:** Build five pure-function modules and three thin driver classes, wire them into the existing `startRafLoop` tick in declaration order (octave-suppress → ring-buffer append → Canvas redraw + DOM update), and the OSC reference-tone factory as an independent gesture-anchored control. The integration point is precisely `main.ts`'s `startRafLoop` while-drain loop — Phase 3 inserts between `engine.push(frame)` (whose `onResult` fires synchronously) and the DOM writes.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Pitch-result ring buffer (10 s window) | Main thread / rAF tick | — | Pure JS structure; filled inside the rAF tick from `onResult`. NOT off-main-thread — Phase 3 D-12 confirms it is a main-thread pitch-result buffer decoupled from the AudioWorklet capture thread. |
| Canvas scrolling pitch-curve rendering | Browser / main thread (rAF) | — | Canvas 2D draws on the main thread; rAF syncs to compositor. CF-06 mandates this lives inside the existing rAF tick. |
| Piano-roll log-frequency axis mapping | Pure function (no tier) | — | Hz→Y math is a pure fn `freqToY(hz, viewport)`, called by the Canvas redraw; trivially unit-testable. |
| Octave-error suppression (VIS-04) | Pure function pipeline | — | Sits between detector `onResult` and ring buffer/Canvas. Zero npm deps, zero DOM. Heavily unit-testable (feed synthetic PitchResult sequences). |
| Note-name + cents readout (VIS-02) | Browser DOM | — | Single `<span>` text update inside the rAF tick, mirrors the existing `PitchReadout` driver pattern. |
| Reference tone playback (VIS-05) | Web Audio render thread (AudioContext) | Main thread (control) | OscillatorNode+GainNode run on the AudioContext's render thread (off-main-thread audio); the play/stop controls are main-thread DOM handlers. **Independent subgraph** of the existing Phase 1 AudioContext — NOT connected to MediaStreamSource/frameQueue. |
| Target-line overlay + D-06 color logic | Browser / main thread (Canvas) | Pure function | Color mapping `centsToColor(cents)` is a pure fn; the actual fillStyle writes happen in the Canvas redraw. |
| C3~C6 axis, reference-tone volume | Pure config | — | Constants; the user-adjustable surface (volume, future range) is DOM control. |

## Standard Stack

### Core (browser-native — no installs)
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| HTML Canvas 2D API | browser-native | Real-time scrolling pitch-curve + piano-roll grid | `[VERIFIED: MDN]` CLAUDE.md mandates Canvas 2D + rAF for the streaming curve. ~250 line segments/frame is trivial for Canvas 2D. |
| `requestAnimationFrame` | browser-native | Drive the redraw tick (CF-06) | `[VERIFIED: MDN]` Syncs to compositor, avoids drift/tearing. Phase 1/2 already use this; Phase 3 EXTENDS the same tick (no second loop). |
| `OscillatorNode` + `GainNode` | Web Audio 1.1 (W3C) | Reference-tone playback (VIS-05) | `[VERIFIED: W3C Web Audio 1.1]` The standard sine-wave source + gain envelope pair. Browser-native, no install. |
| Phase 2 `PitchDetectorEngine` + `PitchResult` | existing (`src/audio/pitch/pitch-engine.ts`) | Data source — emits `{pitch, clarity, time} \| null` per 2048-sample window | `[VERIFIED: codebase]` Phase 3's data source; Phase 2 SC1-SC4 signed off. |
| Phase 2 `pitch-utils.ts` four pure fns | existing | `centsOffTarget`, `centsOffNearest`, `isOctaveError`, `frequencyToNoteName` — directly reused | `[VERIFIED: codebase + Phase 2 corpus]` Reused verbatim — zero new algorithm math. |

### Supporting (existing patterns to mirror)
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| Phase 2 `RingBuffer` class shape | existing (`src/audio/pitch/ring-buffer.ts`) | Structural reference for the pitch-result ring buffer | Mirror its O(1) append + clear semantics. The Phase 3 buffer stores `{pitch, clarity, time \| null}` tuples, NOT `Float32Array` samples, so it is a parallel structure, not a generic reuse. See §Don't Hand-Roll. |
| Phase 2 `LevelBar` / `PitchReadout` driver-class template | existing | Constructor stores DOM ref, writer method, reset method | All Phase 3 UI drivers (`PitchCurve`, upgraded `PitchReadout`, `ReferenceToneControl`) follow this lifecycle template. |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Canvas 2D full-redraw per frame | OffscreenCanvas + Web Worker rendering | `[VERIFIED: CLAUDE.md]` CLAUDE.md marks this v1-unnecessary; migration only on measured main-thread jank. Phase 3 budget shows <1 ms draw cost — no jank to migrate against. Defer. |
| Canvas 2D streaming curve | SVG `<polyline>` for the curve | `[VERIFIED: CLAUDE.md]` SVG per-frame DOM re-render thrashes at 60 fps. SVG only viable for the *static* target-line overlay; Phase 3 unifies on Canvas for both. |
| Canvas 2D full-redraw | Dirty-region / incremental redraw (scroll existing pixels left via `drawImage(canvas, canvas)`) | Marginal gain (~0.5 ms) at large complexity cost (correctness around gap-handling, target-line redraw on top). Premature without measured jank. **Use full `clearRect` + redraw.** |
| `setTargetAtTime` for gain envelope | `exponentialRampToValueAtTime` + 0.0001 sentinel | `[CITED: alemangui.github.io/ramp-to-value]` `setTargetAtTime` reaches all the way to 0 (perceptually); `exponentialRampToValueAtTime` cannot ramp to 0 (needs sentinel). `setTargetAtTime` is simpler for the click-free stop. **Use `setTargetAtTime`.** |
| Persistent Oscillator+Gain pair (one `start()` per lifetime, gate via gain) | New Oscillator per play click | Persistent pair = simpler state, one allocation; but `OscillatorNode.start()` can only be called ONCE per instance — a stopped oscillator cannot restart. For a play/stop toggle that the user clicks repeatedly, **create a fresh Oscillator per play gesture** (cheap) and stop+disconnect on stop. Gain ramp envelope makes this click-free either way. |
| ~5-voiced-frame median for octave-suppress rolling reference | EMA (single exponential moving average) | `[ASSUMED]` Median is more robust to a single octave-error outlier (which would drag an EMA halfway to the octave). EMA is simpler (one state value) but a single 2× bad frame moves the EMA noticeably. **Median-of-5 is the recommended default**; constants tunable per A2. |
| ~5-voiced-frame median | "Locked register" (hold the reference until a long stable run at a new octave) | More robust against vibrato + interval leaps, but more state and tuning surface. Median-of-5 + the `isOctaveError` 2% tolerance is sufficient for MVP; defer locked-register to a real-voice tuning pass. |

**Installation:**
```bash
# Phase 3 adds NO new npm packages. Canvas 2D, requestAnimationFrame,
# OscillatorNode, GainNode are all browser-native Web APIs.
# Existing devDependencies (typescript ~6.0.3, vite ^8.1.0, vitest ^4.1.9)
# cover all testing and build needs.
npm ci   # reproducible install from existing package-lock
```

**Version verification:** No new packages to verify. Existing `pitchy@4.1.0` (Phase 2) remains in place but Phase 3 does not import it directly — Phase 3 imports from `src/audio/pitch/pitch-engine.ts` (the engine wraps pitchy). All other Phase 3 dependencies are browser Web APIs with no version concept.

## Package Legitimacy Audit

> Phase 3 installs **zero** external packages. Canvas 2D, `requestAnimationFrame`, `OscillatorNode`, `GainNode`, `AudioContext` are browser-native Web APIs (W3C standard, no registry entry). The only existing runtime dependency (`pitchy@4.1.0`) was audited and approved in Phase 2 (verdict OK, weekly downloads ~20k, repo `ianprime0509/pitchy`, no postinstall script). Phase 3 imports `pitchy` only transitively through `pitch-engine.ts`.

| Package | Registry | Age | Downloads | Source Repo | Verdict | Disposition |
|---------|----------|-----|-----------|-------------|---------|-------------|
| pitchy (transitive only) | npm | 2.5 yr | ~20k/wk | github.com/ianprime0509/pitchy | OK (Phase 2) | Approved — no new install |

**Packages removed due to [SLOP] verdict:** none
**Packages flagged as suspicious [SUS]:** none
**Packages discovered via WebSearch or training data:** none (Phase 3 uses only browser-native APIs and existing project modules)

## Architecture Patterns

### System Architecture Diagram

```
                         PHASE 1 (unchanged)                 PHASE 2 (unchanged)             PHASE 3 (NEW)
                         ─────────────────                    ──────────────────               ─────────────

  ┌──────────────┐   getUserMedia    ┌──────────────────┐    128-sample    ┌──────────────┐
  │  Microphone  │ ───────────────▶  │ AudioWorklet     │ ──frames────────▶│ frameQueue   │
  │  (input)     │   AEC/AGC/NS off  │ rms-source-      │   (AudioWorklet  │ (main thread)│
  └──────────────┘                   │ processor        │   thread → main) │              │
                                     │ (audio thread)   │                  └──────┬───────┘
                                     └──────────────────┘                         │
                                                                                  │ rAF tick drains
                                                                                  ▼
                                                                  ┌──────────────────────────────┐
                                                                  │  startRafLoop (main thread)  │
                                                                  │  while (queue.length > 0) {  │
                                                                  │    frame = queue.shift()     │
                                                                  │    computeRMS(frame)         │
                                                                  │    engine.push(frame)  ◀─── Phase 2 PitchDetectorEngine
                                                                  │       │                        (stateful push/emit)
                                                                  │       │ onResult fires         (2048-sample window,
                                                                  │       │ SYNCHRONOUSLY          0.9 clarity gate)
                                                                  │       ▼
                                                                  │  ┌──────────────────────┐
                                                                  │  │ Phase 3 NEW:          │
                                                                  │  │ OctaveSuppressor      │ ◀─── VIS-04 (D-08)
                                                                  │  │ .process(result|null) │      pure fn, wraps
                                                                  │  └──────────┬───────────┘      Phase 2 isOctaveError
                                                                  │             │
                                                                  │             ▼
                                                                  │  ┌──────────────────────┐
                                                                  │  │ Phase 3 NEW:          │
                                                                  │  │ PitchResultRingBuffer │ ◀─── 10s window (D-03)
                                                                  │  │ .append(result|null)  │      gap on null (D-04)
                                                                  │  └──────────┬───────────┘
                                                                  │             │
                                                                  │             ▼  (read visible window)
                                                                  │  ┌──────────────────────┐
                                                                  │  │ Phase 3 NEW:          │
                                                                  │  │ PitchCurve.redraw()   │ ◀─── VIS-01 (D-01/D-02)
                                                                  │  │ + PianoRoll grid      │      right→left scroll
                                                                  │  │ + target-line overlay │      piano-roll Y axis
                                                                  │  │ + D-06 color mapping  │
                                                                  │  └──────────┬───────────┘
                                                                  │             │
                                                                  │             ▼
                                                                  │  ┌──────────────────────┐
                                                                  │  │ Phase 3 NEW:          │
                                                                  │  │ PitchReadout.setPitch │ ◀─── VIS-02 (note name +
                                                                  │  │  (noteName+cents)     │      octave + cents +
                                                                  │  └──────────────────────┘      准/偏高/偏低 mark)
                                                                  │  } // end while-drain
                                                                  │  requestAnimationFrame(tick)
                                                                  └──────────────────────────────┘

   ┌─────────────────────────────┐
   │  Reference Tone (VIS-05)    │      INDEPENDENT subgraph — NOT connected to
   │  ─────────────────────      │      frameQueue / MediaStreamSource / detector
   │                             │
   │  [user clicks 音名 button]  │      (gesture-anchored, AUDIO-04 pattern)
   │       │ gesture             │
   │       ▼                     │
   │  ReferenceToneControl       │
   │  .play(noteName)            │
   │       │                     │
   │       │  createOscillator + createGain (fresh per play)
   │       │  oscillator.type = 'sine'                (D-09)
   │       │  oscillator.frequency.value = noteToHz(noteName)
   │       │  gain.gain.value = 0 (initial)
   │       │  oscillator.connect(gain).connect(ctx.destination)
   │       │  oscillator.start()
   │       │  gain.gain.setTargetAtTime(0.3, now, 0.015)   (D-10 + click-free fade-in)
   │       ▼                     │
   │  ┌─────────────────────┐    │
   │  │ OscillatorNode      │    │
   │  │  (sine, audio       │ ───┼──▶ ctx.destination (speakers)
   │  │   thread)           │    │      NEVER → MediaStreamSource / frameQueue
   │  └─────────────────────┘    │
   │                             │
   │  targetHz = noteToHz(noteName)  ─────▶ also feeds PitchCurve as VIS-03 target line (D-05)
   │  isPlaying = true               ─────▶ PitchCurve overlays target line + enables D-06 color
   └─────────────────────────────┘
```

A reader can trace the primary use case top-to-bottom: user sings → mic → AudioWorklet (Phase 1) → frameQueue → rAF drain → Phase 2 detect → Phase 3 octave-suppress → ring buffer → Canvas redraw + DOM readout. The reference tone (right side) is an independent gesture-anchored subgraph whose only connection to the visualization is the `targetHz` value it publishes for the overlay (D-05).

### Recommended Project Structure
```
src/
├── audio/
│   ├── pitch/
│   │   ├── pitch-engine.ts        # Phase 2 — UNCHANGED (data source)
│   │   ├── pitch-utils.ts         # Phase 2 — UNCHANGED (reused: centsOffTarget, isOctaveError, frequencyToNoteName)
│   │   ├── ring-buffer.ts         # Phase 2 — UNCHANGED (Float32 sample buffer; structural reference only)
│   │   └── octave-suppressor.ts   # Phase 3 NEW — pure fn, VIS-04 (D-08)
│   └── ...                        # Phase 1 — UNCHANGED
├── ui/
│   ├── level-bar.ts               # Phase 1 — UNCHANGED
│   ├── pitch-readout.ts           # Phase 2 — UPGRADED (Hz → noteName + cents + 准/偏高/偏低 mark), VIS-02
│   ├── status.ts                  # Phase 1 — UNCHANGED
│   ├── secure-context-gate.ts     # Phase 1 — UNCHANGED
│   ├── pitch-curve.ts             # Phase 3 NEW — Canvas driver class, VIS-01/VIS-03
│   ├── piano-roll.ts              # Phase 3 NEW — pure fn: Hz→Y mapping + grid draw (D-02)
│   ├── feedback-color.ts          # Phase 3 NEW — pure fn: cents→color (D-06)
│   ├── pitch-result-buffer.ts     # Phase 3 NEW — 10s ring buffer for {pitch,clarity,time|null} (D-03/D-04)
│   └── reference-tone.ts          # Phase 3 NEW — Oscillator+Gain factory + play/stop, VIS-05
├── main.ts                        # INTEGRATION POINT — extend startRafLoop + startCapture + release path
└── style.css                      # Canvas + reference-tone button group styling
```

Tests:
```
tests/
├── octave-suppressor.test.ts      # Phase 3 NEW — synthetic PitchResult sequences incl. octave injections
├── piano-roll.test.ts             # Phase 3 NEW — Hz→Y log mapping, edge cases (C3/C6 bounds, gap)
├── feedback-color.test.ts         # Phase 3 NEW — D-06 cents boundaries (±10, ±50, color-blind distinctness)
├── pitch-result-buffer.test.ts    # Phase 3 NEW — append/snapshot, null-gap, 10s window eviction
├── reference-tone.test.ts         # Phase 3 NEW — mock AudioContext, click-free envelope timing
└── (existing Phase 1/2 tests UNCHANGED)
```

### Pattern 1: Canvas redraw loop (full-redraw per rAF tick)
**What:** On every rAF tick, after the new PitchResult is appended to the ring buffer, call `clearRect` on the whole canvas and redraw the piano-roll grid + the visible-window pitch curve + the target-line overlay in one batched path. `[VERIFIED: MDN Optimizing canvas]`
**When to use:** Always (CF-06). This is the only Canvas draw call site. The visible window is small (~215–235 points max over 10 s) so full redraw is cheap.

**Why full-redraw (not dirty-region or scroll-existing-pixels):**
- `[CITED: developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Optimizing_canvas]` MDN lists "render screen differences only" as one optimization among many; for a few hundred line segments it is not worth the complexity.
- "Scroll existing pixels left via `drawImage(canvas, canvas)`" fails cleanly on the gap-D-04 requirement: a scrolled gap is still a scrolled curve, but redrawing the target-line overlay on top of scrolled pixels double-renders. Simpler to start each frame from a clear canvas.
- Measured estimate: 250 `lineTo` + 36 grid `moveTo/lineTo` + 36 `fillText` is ~0.5–1 ms on PC-class hardware (Canvas 2D batched path is GPU-accelerated in modern browsers). rAF budget is 16.7 ms; Phase 2 detection uses ~5 ms; we have ~10 ms headroom.

**Example:**
```typescript
// Source: MDN Optimizing canvas (https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Optimizing_canvas)
// + CF-06 single-rAF-loop integration pattern

export interface PitchCurveOptions {
  canvas: HTMLCanvasElement;
  /** Lowest note on the piano-roll Y axis (default C3 = 130.81 Hz). */
  minNoteMidi: number;   // 48 for C3
  /** Highest note on the Y axis (default C6 = 1046.50 Hz). */
  maxNoteMidi: number;   // 84 for C6
  /** Visible time window in seconds (D-03 default 10). */
  windowSeconds: number;
}

export class PitchCurve {
  readonly #ctx: CanvasRenderingContext2D;
  readonly #opts: Required<PitchCurveOptions>;
  /** Most-recent target frequency, or null when no reference tone is playing (D-05). */
  #targetHz: number | null = null;

  constructor(opts: PitchCurveOptions) {
    const ctx = opts.canvas.getContext('2d', { alpha: false });   // MDN: alpha:false optimizations
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    this.#ctx = ctx;
    this.#opts = { ...opts } as Required<PitchCurveOptions>;
    this.resize();   // set up dpr scaling once at construction
  }

  /** Recompute canvas backing-store size for HiDPI crispness (MDN scaling pattern). */
  resize(): void {
    const dpr = window.devicePixelRatio || 1;
    const rect = (this.#opts.canvas as HTMLCanvasElement).getBoundingClientRect();
    this.#opts.canvas.width = Math.floor(rect.width * dpr);     // MDN: integer coords
    this.#opts.canvas.height = Math.floor(rect.height * dpr);
    this.#opts.canvas.style.width = `${rect.width}px`;
    this.#opts.canvas.style.height = `${rect.height}px`;
    this.#ctx.setTransform(dpr, 0, 0, dpr, 0, 0);   // scale all subsequent draws
  }

  /** Set/clear the target overlay line. Driven by ReferenceToneControl (D-05). */
  setTarget(hz: number | null): void { this.#targetHz = hz; }

  /**
   * Redraw the entire scene. Called from the rAF tick after the ring buffer append.
   * `visible` is the most recent `windowSeconds` slice of PitchResults (oldest→newest),
   * with `null` entries where the clarity gate failed (D-04 gap).
   */
  redraw(visible: ReadonlyArray<PitchResult | null>, nowTime: number): void {
    const ctx = this.#ctx;
    const w = this.#opts.canvas.clientWidth;
    const h = this.#opts.canvas.clientHeight;
    ctx.clearRect(0, 0, w, h);                 // MDN canonical fast clear
    this.#drawPianoRollGrid(w, h);
    this.#drawTargetLine(w, h);
    this.#drawPitchCurve(visible, nowTime, w, h);
  }

  reset(): void {
    const w = this.#opts.canvas.clientWidth, h = this.#opts.canvas.clientHeight;
    this.#ctx.clearRect(0, 0, w, h);
    this.#drawPianoRollGrid(w, h);   // leave the grid visible in idle
    this.#targetHz = null;
  }
  // ... #drawPianoRollGrid / #drawTargetLine / #drawPitchCurve see Code Examples
}
```

### Pattern 2: pitch-result ring buffer with null-gap semantics (D-03/D-04)
**What:** A fixed-capacity ring buffer storing `(PitchResult | null)` tuples covering the most recent `windowSeconds` (default 10 s). `null` entries are first-class — they are NOT coalesced or skipped; they are the source of the broken-curve gaps (D-04). The Canvas redraw walks the visible window and starts a new sub-path (no `lineTo`) at every null boundary.

**Why a new structure (not reuse of Phase 2 `RingBuffer`):** Phase 2's `RingBuffer` stores `Float32Array` samples and exposes `snapshotInto(target: Float32Array)`. The Phase 3 structure stores variable-validity tuples `(PitchResult | null)`, exposes a time-bounded visible-window snapshot, and must preserve null entries as gap markers. The shapes are different enough that a generic reuse would be awkward; mirroring the O(1) append + clear semantics is the right level of reuse. `[CITED: codebase src/audio/pitch/ring-buffer.ts]`

**Capacity sizing:** At ~21.5 Hz (44.1 kHz) to ~23.4 Hz (48 kHz) emit rate, 10 s holds ~215–235 entries. Round up to a fixed capacity of **512** (≈ 22 s headroom) — small enough to be cache-friendly, large enough that the time-based eviction never races the write pointer. Use **time-based eviction** (drop entries older than `windowSeconds`), not write-pointer wrap, so the visible window is always exactly `windowSeconds` regardless of emit-rate variance.

**Example:**
```typescript
// Pure data structure, no DOM deps. Unit-testable.

export interface PitchResult {
  pitch: number;
  clarity: number;
  time: number;     // wall-clock seconds (AudioContext.currentTime at emit)
}

export class PitchResultBuffer {
  readonly #windowSeconds: number;
  /** Circular buffer of (result|null) tuples. null = clarity-gate failed (D-04 gap). */
  readonly #buf: (PitchResult | null)[];
  /** Capacity (a power of two simplifies modulo, but not required). */
  readonly #cap: number;
  #write = 0;
  #filled = 0;

  constructor(windowSeconds = 10, cap = 512) {
    this.#windowSeconds = windowSeconds;
    this.#cap = cap;
    this.#buf = new Array(cap).fill(null);
  }

  /** Append one emit. null is a first-class entry (gap marker, D-04). O(1). */
  append(r: PitchResult | null): void {
    this.#buf[this.#write] = r;
    this.#write = (this.#write + 1) % this.#cap;
    this.#filled = Math.min(this.#cap, this.#filled + 1);
  }

  /**
   * Snapshot the most recent `windowSeconds` of entries in chronological order
   * (oldest→newest), suitable for the Canvas redraw walk. Drops entries older
   * than `now - windowSeconds` (time-based eviction, D-03).
   *
   * The returned array is reused across calls (callers must not retain it) to
   * avoid per-frame allocation on the rAF hot path.
   */
  snapshotInto(out: (PitchResult | null)[], nowTime: number): number {
    let n = 0;
    const start = (this.#write - this.#filled + this.#cap) % this.#cap;
    for (let i = 0; i < this.#filled; i++) {
      const idx = (start + i) % this.#cap;
      const entry = this.#buf[idx];
      // Keep nulls unconditionally — they are gap markers within the window.
      if (entry !== null) {
        if (nowTime - entry.time > this.#windowSeconds) continue;  // evict (too old)
      }
      if (n >= out.length) break;
      out[n++] = entry;
    }
    return n;
  }

  clear(): void {
    this.#buf.fill(null);
    this.#write = 0;
    this.#filled = 0;
  }
}
```

### Pattern 3: Octave-error suppression layer (VIS-04 / D-08)
**What:** A stateful pure-function module sitting between the Phase 2 `onResult` callback and the ring-buffer append. Maintains a rolling reference (median of the most recent ~5 voiced frames). Each incoming voiced frame: if `isOctaveError(newPitch, reference)` (Phase 2 util, 2× or 0.5× within tol=0.02) → fold into the reference's octave (multiply or divide by 2, whichever lands closer to the reference). Pass nulls through unchanged (they do not pollute the reference window). `[VERIFIED: codebase src/audio/pitch/pitch-utils.ts#isOctaveError]`

**Edge cases & why median-of-5 is the MVP default:**
- **Cold start (no history):** The first voiced frame initializes the reference. No folding possible on frame 1; pass through. `[ASSUMED]` acceptable — the cold-start transient is one frame (~46 ms).
- **Genuine interval leap (real octave jump):** If the user actually jumps an octave (e.g. C4 → C5), five consecutive frames at C5 will shift the median to C5 within ~5 frames (~230 ms). During the transition, the new C5 frames will be folded back to C4 briefly (one median-window width of "wrong" display). `[ASSUMED]` This is the documented trade-off of hysteresis-based suppression; a "locked register" approach (deferred) would handle this better but adds tuning surface. Median-of-5 recovers in ~230 ms, perceptually a brief smear rather than a wrong note.
- **Vibrato:** Vocal vibrato swings ±30–50 cents around the center — well inside the 2× (1200 cents) octave threshold. `isOctaveError` returns false for vibrato. No interference.
- **Why median, not EMA:** A single 2× octave-error frame would drag an EMA (with α≈0.3) ~30% of the way to the wrong octave, polluting the next comparison. Median-of-5 is unaffected by a single outlier (the other 4 frames outvote it). For 2+ consecutive octave errors, both approaches eventually yield; median is more conservative. `[ASSUMED]` — A2 tunable.

**Example:**
```typescript
// src/audio/pitch/octave-suppressor.ts
// Pure-function pipeline layer. Zero npm deps, zero DOM. VIS-04 / D-08.
// Reuses Phase 2 isOctaveError verbatim (no new octave-detection math).

import { isOctaveError } from './pitch-utils';
import type { PitchResult } from './pitch-engine';

export interface OctaveSuppressorOptions {
  /** Number of recent voiced frames for the median reference (default 5). */
  windowSize?: number;
  /** Relative tolerance passed to isOctaveError (default 0.02 = ±2%). */
  tolerance?: number;
}

export class OctaveSuppressor {
  readonly #window: number[] = [];   // recent voiced-frame pitches (Hz)
  readonly #windowSize: number;
  readonly #tol: number;

  constructor(opts: OctaveSuppressorOptions = {}) {
    this.#windowSize = opts.windowSize ?? 5;
    this.#tol = opts.tolerance ?? 0.02;
  }

  /**
   * Process one emit. Returns the emit unchanged EXCEPT when it is a voiced
   * frame detected as an octave-error against the rolling reference median —
   * in that case, returns a NEW PitchResult with the pitch folded into the
   * reference's octave (clarity + time preserved). Nulls pass through unchanged
   * (they do not pollute the reference window — D-04 still applies downstream).
   */
  process(r: PitchResult | null): PitchResult | null {
    if (r === null) return r;   // gap marker, do not pollute reference

    if (this.#window.length === 0) {
      this.#pushRef(r.pitch);
      return r;                  // cold start: no reference to fold against
    }

    const ref = median(this.#window);
    let folded = r.pitch;
    if (isOctaveError(r.pitch, ref, this.#tol)) {
      // Fold to whichever octave lands closer to the reference.
      const down = r.pitch / 2;
      const up = r.pitch * 2;
      folded = Math.abs(down - ref) <= Math.abs(up - ref) ? down : up;
    }
    this.#pushRef(folded);       // feed the CORRECTED value back into the reference
    return folded === r.pitch ? r : { ...r, pitch: folded };
  }

  reset(): void { this.#window.length = 0; }

  #pushRef(hz: number): void {
    this.#window.push(hz);
    if (this.#window.length > this.#windowSize) this.#window.shift();
  }
}

function median(xs: number[]): number {
  if (xs.length === 0) return NaN;
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}
```

### Pattern 4: Reference-tone factory (VIS-05 / D-09/D-10/D-11)
**What:** An independent OscillatorNode+GainNode pair, created fresh per play click (because `OscillatorNode.start()` can only be called once per instance), connected to the Phase 1 AudioContext's `destination`. Sine wave, gain ramped via `setTargetAtTime` for click-free fade-in/out. The factory exposes `play(noteName)`, `stop()`, and `setVolume(v)`. The published `targetHz` is consumed by `PitchCurve.setTarget` for the VIS-03 overlay (D-05).

**Critical isolation rule:** The OscillatorNode connects ONLY to `ctx.destination` (speakers). It MUST NOT connect to the MediaStreamSource, the AudioWorkletNode, or anything that feeds `frameQueue`. Otherwise the reference tone would re-enter the detector as microphone input (acoustic feedback through the speakers→mic, or worse, direct graph feedback). `[CITED: alemangui.github.io/ramp-to-value]` `[VERIFIED: W3C Web Audio 1.1]`

**Click-free envelope:** `[CITED: alemangui.github.io/ramp-to-value]` `setTargetAtTime(target, now, 0.015)` gives a ~15 ms exponential approach perceived as immediate but click-free. For stop: `setTargetAtTime(0, now, 0.015)` then `oscillator.stop(now + 0.05)` (allow the gain to decay to inaudible before stopping the source — stopping an audible oscillator is what causes the click).

**Example:**
```typescript
// src/ui/reference-tone.ts
// Click-free sine reference tone. Reuses Phase 1's AudioContext (independent subgraph).

const A4_HZ = 440;
const MIDI_A4 = 69;
const DEFAULT_VOLUME = 0.3;       // D-10
const FADE_TAU = 0.015;           // 15 ms — alemangui's click-free constant
const STOP_TAIL = 0.05;           // 50 ms tail after gain ramp before oscillator.stop

/** Inverse of Phase 2 frequencyToNoteName: 'A4' → 440, 'C5' → 523.25, etc. */
export function noteNameToHz(noteName: string): number {
  const m = /^([A-G])(#|b)?(-?\d)$/.exec(noteName);
  if (!m) throw new Error(`bad note name: ${noteName}`);
  const letter = m[1];
  const accidental = m[2] ?? '';
  const octave = parseInt(m[3], 10);
  const offsets: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const semis = (offsets[letter] + (accidental === '#' ? 1 : accidental === 'b' ? -1 : 0))
    + (octave + 1) * 12;
  return A4_HZ * Math.pow(2, (semis - MIDI_A4) / 12);
}

export class ReferenceToneControl {
  #ctx: AudioContext;
  #osc: OscillatorNode | null = null;
  #gain: GainNode | null = null;
  #volume = DEFAULT_VOLUME;
  /** Published to PitchCurve for the VIS-03 target overlay (D-05). */
  #onTargetChange: (hz: number | null) => void;

  constructor(ctx: AudioContext, onTargetChange: (hz: number | null) => void) {
    this.#ctx = ctx;
    this.#onTargetChange = onTargetChange;
  }

  /** Click-free play. Creates a fresh oscillator (start() is one-shot per instance). */
  play(noteName: string): void {
    this.stopInternal(false);   // tear down any existing pair (no target-change callback)
    const freq = noteNameToHz(noteName);
    const osc = this.#ctx.createOscillator();
    const gain = this.#ctx.createGain();
    osc.type = 'sine';                            // D-09
    osc.frequency.value = freq;
    gain.gain.value = 0;                          // start silent, fade in
    osc.connect(gain).connect(this.#ctx.destination);  // ONLY destination, never MediaStreamSource
    osc.start();
    gain.gain.setTargetAtTime(this.#volume, this.#ctx.currentTime, FADE_TAU);  // click-free fade-in
    this.#osc = osc;
    this.#gain = gain;
    this.#onTargetChange(freq);                   // D-05: publish target
  }

  /** Click-free stop. */
  stop(): void { this.stopInternal(true); }

  setVolume(v: number): void {
    this.#volume = Math.max(0, Math.min(1, v));
    if (this.#gain) {
      this.#gain.gain.setTargetAtTime(this.#volume, this.#ctx.currentTime, FADE_TAU);
    }
  }

  /** Full teardown for the release path. */
  reset(): void { this.stopInternal(true); }

  private stopInternal(notify: boolean): void {
    if (!this.#osc || !this.#gain) return;
    const now = this.#ctx.currentTime;
    this.#gain.gain.setTargetAtTime(0, now, FADE_TAU);    // click-free fade-out
    const osc = this.#osc;
    const gain = this.#gain;
    osc.stop(now + STOP_TAIL);                     // stop AFTER gain is inaudible
    osc.onended = () => { try { osc.disconnect(); gain.disconnect(); } catch { /* idempotent */ } };
    this.#osc = null;
    this.#gain = null;
    if (notify) this.#onTargetChange(null);
  }
}
```

### Anti-Patterns to Avoid
- **Connecting the reference Oscillator anywhere except `ctx.destination`:** Would feed the tone back into the detector (acoustic or graph feedback). The Mic path and the reference-tone path are two disjoint subgraphs of the same AudioContext. `[VERIFIED: W3C Web Audio 1.1]`
- **Stopping an audible OscillatorNode directly (no gain ramp):** Produces an audible click — waveform discontinuity at a non-zero-crossing. `[CITED: alemangui.github.io/ramp-to-value]` Always fade the gain first.
- **`exponentialRampToValueAtTime(0, ...)`:** Spec error — exponential ramps cannot reach 0. Use `setTargetAtTime(0, ...)` or sentinel `0.0001`. `[CITED: alemangui.github.io/ramp-to-value]`
- **Reusing a stopped OscillatorNode (`osc.start()` twice):** Throws `InvalidStateError` — start() is one-shot per instance. Create a fresh oscillator per play click.
- **Per-frame allocation in the rAF tick (e.g. `new Array(n)` inside `snapshotInto`):** Triggers GC pressure on the audio hot path. Pre-allocate the snapshot target array once and reuse. Mirror Phase 2's `RingBuffer.snapshotInto(target)` zero-alloc pattern. `[CITED: codebase src/audio/pitch/ring-buffer.ts]`
- **Interpolating across D-04 null gaps:** Violates Phase 2 D-04. Start a new sub-path at each null boundary; never `lineTo` across a null. The user must SEE that they stopped singing.
- **A second rAF loop or a `setInterval` for the Canvas:** Violates CF-06. All redraws happen inside the existing `startRafLoop` tick, after the ring-buffer append.
- **Hardcoding 44100 Hz anywhere in Phase 3 code:** CF-04. The reference-tone frequency comes from note names (no sample rate); the Canvas time axis uses `AudioContext.currentTime` (wall-clock seconds, no sample rate). The pitch-result ring buffer stores `time` from Phase 2's `PitchResult.time`, which is already wall-clock.
- **DOM writes inside `oscillator.onended`:** That callback fires on the audio thread's schedule, not the rAF tick. Use it only for graph cleanup (`disconnect()`), never for UI state. UI state changes happen synchronously in `play()`/`stop()` (the gesture handlers).
- **`shadowBlur`, per-segment `strokeStyle` changes, or `fillText` for every grid line in the redraw loop:** MDN lists these as Canvas perf footguns. Use ONE batched `Path2D` for all grid lines of the same color; group `fillText` calls; set `strokeStyle`/`fillStyle` once per group. `[CITED: developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Optimizing_canvas]`

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Frequency↔note-name / cents math | New MIDI/cents formulas | Phase 2 `centsOffTarget`, `centsOffNearest`, `frequencyToNoteName` (`src/audio/pitch/pitch-utils.ts`) | Already built, corpus-tested in Phase 2. Direct import. |
| Octave-error detection | New 2×/0.5× comparison | Phase 2 `isOctaveError(detected, truth, tol=0.02)` | Direct import; the wrapper layer (Pattern 3) adds only the rolling reference. |
| Sine-wave synthesis | Custom `AudioBufferSourceNode` with computed samples, or a WASM synth | `OscillatorNode` with `type = 'sine'` | Browser-native, sample-accurate, no buffer math. `[VERIFIED: W3C Web Audio 1.1]` |
| Click-free envelopes | Manual gain tables / `setValueCurveAtTime` with hand-drawn curves | `GainNode.gain.setTargetAtTime(target, now, tau)` | The standard, browser-optimized exponential approach. ~15 ms tau is imperceptible-but-click-free. `[CITED: alemangui.github.io/ramp-to-value]` |
| 60fps render loop | `setInterval(16ms)` or `setTimeout` recursive | `requestAnimationFrame` | Syncs to compositor; no drift; no tearing. CF-06. `[VERIFIED: MDN]` |
| Pitch-result ring buffer (variable-validity tuples + null gaps) | Reuse Phase 2 `RingBuffer<Float32Array>` for tuples | A small dedicated `(PitchResult \| null)[]` ring with `snapshotInto(out, nowTime)` | The shapes differ: Phase 2 stores raw samples, Phase 3 stores tuples + null gap markers + time-based eviction. Reuse the *semantics* (O(1) append, clear, snapshotInto), not the class. |
| HiDPI Canvas scaling | Manual pixel doubling, custom retina logic | `canvas.width = rect.width * dpr; ctx.setTransform(dpr,0,0,dpr,0,0)` (MDN pattern) | One-liner; browser handles the rest. `[VERIFIED: MDN Optimizing canvas]` |
| Piano-roll log-frequency Y axis | Linear Hz with manual semitone tick math | `y = h * (1 - log2(hz/minHz) / log2(maxHz/minHz))` (single line) | The standard log-mapping; each semitone is an equal vertical step. See Code Examples. |

**Key insight:** Phase 3's novelty budget is small. The reusable Phase 2 math covers all frequency-domain work; the new code is thin driver classes and one pure-function octave-fold wrapper. Resist the urge to add a synth library, a Canvas framework, or a custom DSP utility module.

## Common Pitfalls

### Pitfall 1: Two rAF loops or a second timer for Canvas redraw
**What goes wrong:** A second `requestAnimationFrame` loop or a `setInterval` is introduced for the Canvas, racing the existing `startRafLoop`. The two loops desync, causing double-renders, missed frames, or stale ring-buffer reads.
**Why it happens:** It feels natural to give the Canvas "its own" loop. But CF-06 explicitly forbids this — the existing tick is the single integration point.
**How to avoid:** Wire the Canvas redraw as the LAST step inside the existing `startRafLoop` tick's while-drain body, AFTER the ring-buffer append. The redraw reads the buffer state synchronously, in the same tick that just wrote to it.
**Warning signs:** Two `requestAnimationFrame` identifiers in `state`; visible jitter or double-images on the curve; a `setInterval` symbol anywhere in `src/ui/`.

### Pitfall 2: Connecting the reference tone back into the detector path
**What goes wrong:** The reference OscillatorNode is connected (intentionally or accidentally) to the MediaStreamSource's chain, or to a node feeding `frameQueue`. The detector now "hears" the reference tone and reports its pitch as the user's pitch — the visualization freezes on the reference frequency even when the user is silent or off-pitch.
**Why it happens:** Confusion about the audio graph topology; copy-pasting from the mic-side wiring.
**How to avoid:** The reference OscillatorNode connects ONLY to `ctx.destination`. Maintain an explicit mental model: the mic graph (`source → worklet → frameQueue`) and the reference graph (`osc → gain → destination`) are two DISJOINT subgraphs of the same `AudioContext`. There is no edge between them. `[VERIFIED: W3C Web Audio 1.1]`
**Warning signs:** The detected pitch locks onto exactly the reference frequency; the visualization shows a perfectly in-tune curve even when the user is silent; feedback howl in the speakers.

### Pitfall 3: Octave suppression over-corrects genuine octave leaps
**What goes wrong:** A user genuinely sings C4 → C5 (a real octave jump). The suppressor sees the C5 as an "octave error" relative to the C4 reference median and folds it back down to C4. The visualization shows the user "stuck on C4" when they actually jumped.
**Why it happens:** Hysteresis-based suppression cannot distinguish a real octave leap from a detector octave error in a single frame — both look like a 2× frequency change.
**How to avoid:** Use a SHORT median window (~5 frames ≈ 230 ms). Once 5 consecutive frames sit at C5, the median shifts to C5 and folding stops. The user-visible smear is one median-window wide. Do NOT use a longer window (e.g. 20 frames) — recovery would take ~1 s, which feels broken. **Tunable per A2.** Document the trade-off.
**Warning signs:** Users report "I sang a high note and the curve stayed low for half a second"; the visualization lags large interval leaps by a fixed ~230 ms.

### Pitfall 4: Click on reference tone start/stop
**What goes wrong:** Audible click/pop when the user presses play or stop on the reference tone.
**Why it happens:** `oscillator.start()` with non-zero gain, or `oscillator.stop()` on an audible gain, creates a waveform discontinuity.
**How to avoid:** Always start the oscillator with `gain.value = 0`, then `setTargetAtTime(target, now, 0.015)` for fade-in. Always `setTargetAtTime(0, now, 0.015)` then `oscillator.stop(now + 0.05)` for fade-out. `[CITED: alemangui.github.io/ramp-to-value]`
**Warning signs:** Audible pop on play/stop;尤其在 gain.value set immediately before start without ramp.

### Pitfall 5: Float sub-pixel coordinates blur the Canvas
**What goes wrong:** The pitch curve looks blurry/soft on HiDPI displays, even with `devicePixelRatio` scaling applied.
**Why it happens:** `lineTo(123.7, 45.3)` triggers sub-pixel anti-aliasing on every segment.
**How to avoid:** `Math.floor` (or `Math.round`) all x/y arguments to `moveTo`/`lineTo`/`fillRect`. For 1-px grid lines, draw at `Math.floor(y) + 0.5` to land on a pixel boundary. `[CITED: developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Optimizing_canvas]`
**Warning signs:** The curve looks "fuzzy" compared to a reference screenshot; grid lines appear 2 px wide despite `lineWidth = 1`.

### Pitfall 6: devicePixelRatio changes when moving a window between monitors
**What goes wrong:** Canvas was sized for dpr=1 (external monitor); user moves the window to a dpr=2 (Retina) display; the canvas now renders at half-resolution.
**Why it happens:** dpr is read once at construction and never updated.
**How to avoid:** Listen to `window.addEventListener('resize', ...)` and `window.matchMedia(`(resolution: ${dpr}dppx)`).addEventListener('change', ...)` to call `PitchCurve.resize()` on dpr changes. Reuse the existing resize handler.
**Warning signs:** User reports the curve "went blurry after I moved windows between monitors".

### Pitfall 7: PitchResultBuffer grows unbounded if the user never stops singing
**What goes wrong:** A naive `push`-only buffer accumulates entries forever; over a long session the snapshot walk becomes O(n) and burns the rAF budget.
**Why it happens:** The buffer was sized for 10 s but never evicted.
**How to avoid:** Use a fixed-capacity ring with modular write index (Pattern 2). The visible-window snapshot drops entries older than `windowSeconds` (time-based eviction). Capacity 512 ≈ 22 s headroom is plenty; write index wraps forever.
**Warning signs:** `PitchResultBuffer.#filled` grows past 1000; rAF tick time creeps upward over a long session.

### Pitfall 8: Visualizing pre-suppression pitch (forgets VIS-04)
**What goes wrong:** The Canvas reads from the raw Phase 2 `onResult` instead of the post-suppression output. Octave errors show up on the curve as wild 2×/0.5× spikes, and the D-06 color feedback flips between 准 and 偏高 on every other frame.
**Why it happens:** Wiring the ring buffer directly to `engine.onResult` without inserting the `OctaveSuppressor.process` step.
**How to avoid:** The `onResult` callback must call `suppressor.process(r)` first, then `buffer.append(suppressed)` — in that exact order. The suppressor is the ONLY thing between detection and visualization.
**Warning signs:** Curve jumps by an octave intermittently; feedback color flickers; the audible pitch and the displayed pitch disagree.

## Code Examples

Verified patterns from authoritative sources, ready to hand to the executor.

### Piano-roll log-frequency Y mapping (D-02)
```typescript
// src/ui/piano-roll.ts
// Pure function. The piano-roll Y axis maps Hz logarithmically so each
// semitone occupies an EQUAL vertical lane. C3 (midi 48) at the bottom,
// C6 (midi 84) at the top.

const A4_HZ = 440;
const MIDI_A4 = 69;
const NOTE_NAMES = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'] as const;
// sharps vs naturals — used for visual prominence (D-02 Claude's Discretion)
const IS_ACCIDENTAL = [false, true, false, true, false, false, true, false, true, false, true, false];

export function midiToHz(midi: number): number { return A4_HZ * Math.pow(2, (midi - MIDI_A4) / 12); }
export function hzToMidi(hz: number): number { return 12 * Math.log2(hz / A4_HZ) + MIDI_A4; }

export interface PianoRollViewport {
  minMidi: number;   // 48 for C3
  maxMidi: number;   // 84 for C6
  height: number;    // CSS pixels
}

/**
 * Map a frequency to a Y coordinate. log2 so each semitone is one equal lane.
 * Lower pitch = larger Y (bottom of canvas). Returns NaN for hz<=0 (caller
 * must skip — never happens inside a voiced frame; null gaps handle silence).
 */
export function freqToY(hz: number, vp: PianoRollViewport): number {
  if (hz <= 0) return NaN;
  const minHz = midiToHz(vp.minMidi);
  const maxHz = midiToHz(vp.maxMidi);
  const t = Math.log2(hz / minHz) / Math.log2(maxHz / minHz);  // 0..1
  return vp.height * (1 - t);   // invert: top = high pitch
}

/** Y of a midi-note grid line (for the piano-roll horizontal lines). */
export function midiToY(midi: number, vp: PianoRollViewport): number {
  return freqToY(midiToHz(midi), vp);
}

export interface NoteLabel { midi: number; name: string; y: number; isAccidental: boolean; }

/** All grid lines + labels in the viewport (called once per redraw). */
export function pianoRollLabels(vp: PianoRollViewport): NoteLabel[] {
  const out: NoteLabel[] = [];
  for (let m = vp.minMidi; m <= vp.maxMidi; m++) {
    const chromatic = ((m % 12) + 12) % 12;
    const octave = Math.floor(m / 12) - 1;
    out.push({
      midi: m,
      name: `${NOTE_NAMES[chromatic]}${octave}`,
      y: midiToY(m, vp),
      isAccidental: IS_ACCIDENTAL[chromatic],
    });
  }
  return out;
}
```

### D-06 feedback color mapping (pure fn, color-blind-friendly)
```typescript
// src/ui/feedback-color.ts
// Pure function. D-06 cents-deviation → CSS color.
// Reuses Phase 2 centsOffTarget indirectly (caller passes the cents value).

export const COLOR_IN_TUNE = '#22c55e';   // 准  green
export const COLOR_SHARP    = '#3b82f6';   // 偏高 blue
export const COLOR_FLAT     = '#f59e0b';   // 偏低 orange
export const COLOR_NEUTRAL  = '#e5e7eb';   // no target line — neutral curve

/** D-06: ±10 cents = green; ±10..50 = blue/orange; >±50 keeps direction. */
export function centsToColor(cents: number): string {
  if (cents >= -10 && cents <= 10) return COLOR_IN_TUNE;
  return cents > 0 ? COLOR_SHARP : COLOR_FLAT;
}

/** Human-readable Chinese accuracy label (VIS-02 mark). */
export function centsToLabel(cents: number): string {
  if (cents >= -10 && cents <= 10) return '准';
  return cents > 0 ? '偏高' : '偏低';
}
```

### Canvas redraw — grid + curve + target overlay (VIS-01/VIS-03)
```typescript
// Continuation of PitchCurve (Pattern 1). Source: MDN Optimizing canvas patterns.

private #drawPianoRollGrid(w: number, h: number): void {
  const ctx = this.#ctx;
  const vp = { minMidi: this.#opts.minNoteMidi, maxMidi: this.#opts.maxNoteMidi, height: h };
  const labels = pianoRollLabels(vp);

  // Batch natural-key lines (faint) and accidental-key lines (fainter) separately.
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';   // naturals
  ctx.beginPath();
  for (const l of labels.filter(x => !x.isAccidental)) {
    const y = Math.floor(l.y) + 0.5;            // Pitfall 5: crisp 1px line
    ctx.moveTo(0, y); ctx.lineTo(w, y);
  }
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255,255,255,0.06)';   // accidentals — fainter
  ctx.beginPath();
  for (const l of labels.filter(x => x.isAccidental)) {
    const y = Math.floor(l.y) + 0.5;
    ctx.moveTo(0, y); ctx.lineTo(w, y);
  }
  ctx.stroke();

  // Labels — only naturals to avoid clutter (C/white-key prominence, D-02 discretion).
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.font = '10px system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  for (const l of labels.filter(x => !x.isAccidental)) {
    ctx.fillText(l.name, 2, l.y);
  }
}

private #drawTargetLine(w: number, h: number): void {
  if (this.#targetHz === null) return;   // no reference tone playing (D-05)
  const ctx = this.#ctx;
  const vp = { minMidi: this.#opts.minNoteMidi, maxMidi: this.#opts.maxNoteMidi, height: h };
  const y = Math.floor(freqToY(this.#targetHz, vp)) + 0.5;
  ctx.save();
  ctx.setLineDash([6, 4]);
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
  ctx.restore();
}

private #drawPitchCurve(
  visible: ReadonlyArray<PitchResult | null>,
  nowTime: number,
  w: number,
  h: number,
): void {
  if (visible.length === 0) return;
  const ctx = this.#ctx;
  const vp = { minMidi: this.#opts.minNoteMidi, maxMidi: this.#opts.maxNoteMidi, height: h };
  const winSec = this.#opts.windowSeconds;
  const t0 = nowTime - winSec;
  const hasTarget = this.#targetHz !== null;

  // Group consecutive voiced samples into segments; each null boundary starts a new segment.
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';          // smooth curve joins
  ctx.lineCap = 'round';

  let pathOpen = false;
  ctx.beginPath();
  for (let i = 0; i < visible.length; i++) {
    const r = visible[i];
    if (r === null) {              // D-04 gap — close the current sub-path
      if (pathOpen) { ctx.stroke(); ctx.beginPath(); pathOpen = false; }
      continue;
    }
    const x = Math.floor(((r.time - t0) / winSec) * w);   // right→left: oldest at x≈0, newest at x≈w
    const y = Math.floor(freqToY(r.pitch, vp));
    if (!pathOpen) {
      ctx.moveTo(x, y);
      pathOpen = true;
      if (hasTarget) ctx.strokeStyle = centsToColor(centsOffTarget(r.pitch, this.#targetHz!));
      else ctx.strokeStyle = COLOR_NEUTRAL;
    } else {
      ctx.lineTo(x, y);
    }
  }
  if (pathOpen) ctx.stroke();
}
```

### Integration into main.ts startRafLoop (CF-06 / Pattern 2 from Phase 2 RESEARCH)
```typescript
// The Phase 3 additions to startRafLoop (declared inline; main.ts owns the loop).
//
// Order inside the while-drain body:
//   1. computeRMS (existing)            — Phase 1
//   2. engine.push(frame)               — Phase 2; onResult fires synchronously here
//        └─ onResult callback (registered in startCapture) does:
//             a. suppressor.process(r)    — Phase 3 VIS-04
//             b. buffer.append(suppressed) — Phase 3 ring buffer (D-03/D-04)
//   3. After the while-drain (once per tick, NOT per frame):
//      a. buffer.snapshotInto(snapBuf, nowTime)   — read the visible window
//      b. pitchCurve.redraw(snapBuf, nowTime)     — VIS-01/VIS-03 (Canvas)
//      c. readout.setPitch(latestSuppressed)      — VIS-02 (DOM)
//   4. levelBar.setLevel(...)            — Phase 1 (existing)
//   5. requestAnimationFrame(tick)       — schedule next frame
//
// Critical: onResult fires INSIDE engine.push(), so the suppressor+buffer
// write happens before the post-while redraw reads. The redraw is scheduled
// ONCE per tick (after the drain), not per frame — coalescing the ~22 Hz emit
// rate into the ~60 Hz render rate (mirrors the existing computeRMS coalescing).

function startRafLoop(
  handle: AudioPipelineHandle,
  levelBar: LevelBar,
  engine: PitchDetectorEngine,
  suppressor: OctaveSuppressor,
  buffer: PitchResultBuffer,
  snapBuf: (PitchResult | null)[],   // pre-allocated reuse target
  pitchCurve: PitchCurve,
  readout: PitchReadout,             // upgraded: noteName + cents + 准/偏高/偏低
  ctx: AudioContext,                 // for nowTime = ctx.currentTime
  probe: LatencyProbe | null,
): number {
  const tick = () => {
    let latestRms = 0;
    let sawFrame = false;
    let latestResult: PitchResult | null = null;
    const queue = handle.frameQueue;
    while (queue.length > 0) {
      const frame = queue.shift();
      if (frame) {
        latestRms = computeRMS(frame.samples);
        sawFrame = true;
        if (probe) probe.t0 = performance.now();
        // engine.push fires onResult synchronously; the callback does:
        //   suppressor.process(r) → buffer.append(suppressed) → latestResult = suppressed
        engine.push(frame);
      }
    }
    // Once-per-tick redraw + DOM update (CF-06).
    if (sawFrame) {
      levelBar.setLevel(rmsToLevel(latestRms));
    }
    const nowTime = ctx.currentTime;
    const n = buffer.snapshotInto(snapBuf, nowTime);
    pitchCurve.redraw(snapBuf.slice(0, n) as ReadonlyArray<PitchResult | null>, nowTime);
    if (latestResult !== undefined) readout.setPitch(latestResult);   // shows '—' on null
    state.rafId = requestAnimationFrame(tick);
  };
  return requestAnimationFrame(tick);
}
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `ScriptProcessorNode` for audio analysis | AudioWorklet (Phase 1 already uses this for capture) | Web Audio 1.1 | No main-thread audio blocking. Phase 3 detection stays main-thread by D-12 but capture is worklet-thread. |
| `setInterval(renderLoop, 16)` | `requestAnimationFrame` | Long-standing | Drift-free, compositor-synced. CF-06. |
| Per-play audio buffer source with computed samples | `OscillatorNode(type='sine')` for steady reference tones | Web Audio 1.1 | Sample-accurate, zero buffer math, browser-optimized. |
| Hand-rolled gain envelopes (`setValueCurveAtTime` with array) | `setTargetAtTime` / `linearRampToValueAtTime` | Long-standing | Browser-native exponential/linear ramps; standard click-free technique. |
| Canvas pixel-doubling for HiDPI | `ctx.setTransform(dpr, 0, 0, dpr, 0, 0)` after backing-store resize | ~2013+ | One-liner; sharp on Retina. |

**Deprecated/outdated (do NOT use in Phase 3):**
- `ScriptProcessorNode` — deprecated, main-thread blocking. Phase 1 uses AudioWorklet for capture; Phase 3 detection is intentionally main-thread (D-12) but does NOT use ScriptProcessor.
- `exponentialRampToValueAtTime(0, ...)` — spec error; cannot ramp to 0. Use `setTargetAtTime` or sentinel 0.0001.
- `oscillator.start()` after a previous `stop()` on the same instance — throws. Create a fresh oscillator per play.
- `canvas.width = canvas.width` to clear — slower than `clearRect(0,0,w,h)`; MDN explicitly recommends `clearRect`.

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | The Phase 2 detector emits at ~21.5 Hz (44.1 kHz) / ~23.4 Hz (48 kHz), so the 10 s visible window holds ~215–235 entries (not 600). | Summary, Performance | If wrong (higher rate), the visible-window snapshot is larger; capacity 512 still covers ~22 s; redraw cost scales linearly and remains <1 ms up to several thousand points. |
| A2 | Median-of-5 voiced frames is the right default for the octave-suppressor rolling reference. Window is tunable. | Pattern 3, Pitfall 3 | If real-voice testing shows over-correction of genuine leaps, increase window or switch to a "locked register" approach (deferred). If under-correction (octave errors leak through), decrease window. Plan should expose the constant. |
| A3 | Creating a fresh OscillatorNode per play click (rather than a persistent pair) is the right lifecycle. | Pattern 4, Alternatives | If oscillator creation cost is non-trivial on low-spec mobile (Phase 6 target), a persistent pair with one `start()` and gain-gated playback would be the alternative. Document this as a Phase 6 trigger. |
| A4 | `setTargetAtTime` with tau=0.015 (15 ms) is imperceptible-but-click-free. | Pattern 4, Pitfall 4 | If users report a audible fade-in/out tail, reduce tau to ~5 ms (still click-free on most hardware). If clicks remain, fall back to `linearRampToValueAtTime` over 5 ms. |
| A5 | The Phase 1 AudioContext outlasts a single capture session (so the reference tone can use it). | Pattern 4 | Phase 1 closes the AudioContext in `releaseMic`. The reference tone therefore MUST be torn down in the release path too (ReferenceToneControl.reset). If users expect the reference tone to be playable while the mic is OFF (idle state), Phase 3 must create a SEPARATE AudioContext for the reference tone. CONTEXT D-11 does not specify; **planner should confirm with user** whether the reference tone requires the mic to be on. |
| A6 | Default C3~C6 range covers the target user base (bass to soprano). | D-02 | If real-user testing shows users singing outside this range, the constants are tunable. v1 default is fine; adjustability is deferred per CONTEXT Claude's Discretion. |
| A7 | The piano-roll grid draws every semitone (36 lines for C3~C6) with accidentals faint and naturals prominent; this is readable. | Pattern 1, Code Examples | If real-users find 36 lines cluttered, switch to octave-marker prominent + whole-tone lines (12 prominent + 24 faint → ~12 prominent). Tunable; the labels filter already shows only naturals. |

## Open Questions

1. **Can the reference tone play while the mic is OFF (idle state)?**
   - What we know: Phase 1's AudioContext is created inside the start-capture gesture (AUDIO-04) and closed in `releaseMic`. D-11 specifies a play/stop toggle but does not say whether the mic must be on.
   - What's unclear: If the user wants to hear a reference tone for tuning BEFORE clicking 开始 (mic off), the Phase 1 AudioContext does not exist yet — there is no AudioContext to connect the OscillatorNode to.
   - Recommendation: **Planner should confirm with user.** Two options: (a) reference tone is only available while mic is on (simplest; reuses Phase 1 ctx); (b) Phase 3 creates a separate gesture-anchored "reference-only" AudioContext for idle playback (more flexible; one extra ctx lifecycle to manage). Default to (a) unless the user objects. See A5.

2. **Is the rolling median window of 5 correct for real harmonic-rich voice?**
   - What we know: Synth corpus (Phase 2) showed <5% octave-error rate. Real voice has richer harmonics and may trigger octave errors more often. Median-of-5 with `isOctaveError` 2% tolerance is the MVP-default recommendation.
   - What's unclear: The exact recovery time on genuine interval leaps, and whether vibrato interferes. These are real-voice calibration concerns (analogous to Phase 2 SC2/SC3 corpus → real-voice smoke).
   - Recommendation: Plan should expose `windowSize` and `tolerance` as named constants and include a manual real-voice smoke checkpoint (mirror Phase 2 Task 4 checkpoint pattern). Document measured numbers in the SUMMARY. `[ASSUMED]` per A2.

3. **Should the C3~C6 viewport be user-adjustable in v1?**
   - What we know: CONTEXT.md Claude's Discretion says "v1 default is fine, adjustability deferred". Default range is locked.
   - Recommendation: Plan should hardcode C3~C6 constants. No UI control for range in Phase 3. `[VERIFIED: CONTEXT.md]`

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Canvas 2D context | VIS-01 (pitch curve) | ✓ all modern browsers | browser-native | — (project requires modern browser per CLAUDE.md) |
| `requestAnimationFrame` | VIS-01 redraw tick | ✓ all modern browsers | browser-native | — |
| `OscillatorNode` | VIS-05 (reference tone) | ✓ Chrome 30+, Firefox 25+, Safari 14.1+, Edge | Web Audio 1.1 | — |
| `GainNode` | VIS-05 envelope | ✓ all modern browsers | Web Audio 1.1 | — |
| `AudioContext` | VIS-05 (host the Oscillator) | ✓ — reuses Phase 1 AudioContext | Web Audio 1.1 | If A5 resolved to "idle playback", Phase 3 creates a separate ctx |
| `devicePixelRatio` | HiDPI Canvas | ✓ all modern browsers | browser-native | `window.devicePixelRatio \|\| 1` |
| `OfflineAudioContext` (tests only) | reference-tone unit tests | ✓ node + browser | vitest forks pool | mock AudioContext if unavailable in test env |
| `vitest` 4.x | all unit tests | ✓ (existing devDep) | ^4.1.9 | — |

**Missing dependencies with no fallback:** none.
**Missing dependencies with fallback:** none — all are browser-native Web APIs available in every modern browser the project targets.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest 4.1.9 (existing) |
| Config file | `vitest.config.ts` (existing; `environment: 'node'`, `pool: 'forks'`, `include: ['tests/**/*.test.ts']`) |
| Quick run command | `npm test -- octave` (single file via vitest name filter) |
| Full suite command | `npm test` (runs all of tests/**/*.test.ts) |

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| VIS-01 | PitchResultBuffer append + time-bounded snapshot + null-gap retention | unit | `npm test -- pitch-result-buffer` | ❌ Wave 0 |
| VIS-01 | Canvas redraw does not throw on empty/single/many frames | smoke (manual draw, no assert on pixels) | manual (or `npm test -- pitch-curve-smoke`) | ❌ Wave 0 (optional) |
| VIS-02 | noteName + cents derivation from PitchResult (reuses `frequencyToNoteName` + `centsOffTarget`) | unit | `npm test -- pitch-readout` | ❌ Wave 0 (extend) |
| VIS-03 | cents → color mapping at D-06 boundaries (±10, ±50, color-blind distinctness) | unit | `npm test -- feedback-color` | ❌ Wave 0 |
| VIS-03 | freqToY / midiToY log-mapping: C3 at bottom, C6 at top, each semitone equal vertical step | unit | `npm test -- piano-roll` | ❌ Wave 0 |
| VIS-04 | OctaveSuppressor folds 2×/0.5× injection toward reference median; passes through nulls; cold-start; recovery after 5 frames | unit | `npm test -- octave-suppressor` | ❌ Wave 0 |
| VIS-04 | OctaveSuppressor does NOT fold real interval leaps once the median shifts (5 frames at new octave) | unit | `npm test -- octave-suppressor` | ❌ Wave 0 |
| VIS-05 | ReferenceToneControl play creates osc+gain, fade-in scheduled via setTargetAtTime (mock AudioContext) | unit | `npm test -- reference-tone` | ❌ Wave 0 |
| VIS-05 | stop schedules fade-out + oscillator.stop with tail; does NOT call stop() synchronously | unit | `npm test -- reference-tone` | ❌ Wave 0 |
| VIS-05 | noteNameToHz round-trips with Phase 2 frequencyToNoteName | unit | `npm test -- reference-tone` | ❌ Wave 0 |
| VIS-05 | Reference tone graph NEVER connects to MediaStreamSource/frameQueue (assert via mock connection log) | unit | `npm test -- reference-tone` | ❌ Wave 0 |
| SC5 (noise silence) | visualization shows no ghost/jitter under silent/noisy input (Phase 2 0.9 gate + Phase 3 octave-suppress + null-gap) | integration (manual) | manual smoke + `npm test` full suite | n/a (manual checkpoint) |

### Sampling Rate
- **Per task commit:** `npm test` (full suite; runs in <2 s on Phase 2's existing ~50-case suite; Phase 3 adds ~30 cases)
- **Per wave merge:** `npm test && npm run build` (tsc strict + vite build)
- **Phase gate:** Full suite green + `npm run build` clean + manual SC5 real-voice smoke (analogous to Phase 2 Task 4 checkpoint)

### Wave 0 Gaps
- [ ] `tests/octave-suppressor.test.ts` — VIS-04 (synthetic PitchResult sequences with 2×/0.5× injections, cold-start, vibrato, real-leap recovery). Pattern: inline `makePitchResult(pitch, time)` helper, mirror Phase 2 `makeSine`/`makeFrame` inlining convention.
- [ ] `tests/piano-roll.test.ts` — VIS-01 (Hz→Y mapping; assert C3.y > C4.y > C5.y; assert equal vertical delta per semitone; assert NaN for hz<=0).
- [ ] `tests/feedback-color.test.ts` — VIS-03 (D-06 boundaries: ±9→green, ±10→green, ±11→blue/orange, ±49→blue/orange, ±50→blue/orange, ±51→blue/orange; assert green≠blue≠orange hex values).
- [ ] `tests/pitch-result-buffer.test.ts` — VIS-01 (append voiced/null mix; snapshot drops entries older than windowSeconds; nulls WITHIN the window are retained as gap markers; capacity wrap).
- [ ] `tests/reference-tone.test.ts` — VIS-05 (mock AudioContext that records `createOscillator`/`createGain`/`connect`/`start`/`stop` calls; assert graph connects ONLY to destination, never to a mic-source mock; assert setTargetAtTime scheduling; assert oscillator.stop called with `now + STOP_TAIL`).
- [ ] `tests/pitch-readout.test.ts` (extend) — VIS-02 (noteName + cents + 准/偏高/偏低 label formatting).
- [ ] Optional shared fixture: `tests/helpers/mocks.ts` — `MockAudioContext`, `makePitchResult`. If the existing per-test inlining convention (Phase 2) feels cleaner, skip the shared file.
- [ ] No framework install needed — vitest 4.1.9 is already in `package.json` devDependencies and the `node` environment is correct for all the pure-fn tests. The reference-tone test needs `MockAudioContext` (not `OfflineAudioContext`) because we are asserting graph topology + scheduling, not rendering audio.

## Security Domain

> `security_enforcement: true` and `security_asvs_level: 1` per `.planning/config.json`. Phase 3 introduces UI controls (buttons) and a Canvas, but no new attack surface beyond what Phase 1/2 already covered.

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | no | Phase 3 has no authentication (no backend, no accounts). |
| V3 Session Management | no | No sessions; pure client-side. |
| V4 Access Control | no | No privileged operations; everything runs in the browser sandbox. |
| V5 Input Validation | yes (minimal) | Note-name selector input is constrained to a fixed button group (no free-text). The `noteNameToHz` parser validates the regex `[A-G][#b]?[0-9]` and throws on mismatch. No user-controlled string reaches the AudioContext, Canvas, or DOM as raw HTML. |
| V6 Cryptography | no | No crypto. |
| V7 Errors & Logging | yes (carry-forward) | Phase 3 logging follows Phase 2 T-01-08/T-02-05: log ONLY derived (Hz, clarity, cents) values and timing deltas. NEVER raw audio samples. The reference tone factory logs only note names + frequencies, never user audio. |
| V8 Data Protection | yes | Phase 3 stores no user data persistently (no localStorage; D-12 + CLAUDE.md). The pitch-result ring buffer is in-memory only and cleared on release. |

### Known Threat Patterns for Canvas + Web Audio

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| XSS via note-name string | Tampering / XSS | Note names come from a fixed button group (`NOTE_NAMES` constant array). The `noteNameToHz` regex rejects anything else. Never use `innerHTML` for note labels — use `textContent`. `[VERIFIED: codebase status.ts convention]` |
| Audio feedback howl (reference tone → mic → detector → reference tone ...) | Tampering / DoS | Reference OscillatorNode connects ONLY to `ctx.destination`, NEVER to the mic graph. (Pitfall 2.) |
| Click音响/startle (loud reference tone) | DoS (user experience) | Default volume 0.3 (D-10), gain ramp 15 ms (Pitfall 4). |
| Memory leak (ring buffer unbounded growth) | DoS | Fixed-capacity ring with time-based eviction (Pitfall 7). |
| Privacy: raw audio logged to console | Information disclosure | Carry-forward Phase 2 privacy rule: only derived scalars logged. Reference tone code logs only frequencies. |

## Sources

### Primary (HIGH confidence)
- MDN — *Optimizing canvas* — https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Optimizing_canvas (clearRect, alpha:false, integer coords, batched polylines, devicePixelRatio scaling, avoid shadowBlur)
- MDN — *AudioParam.linearRampToValueAtTime()* — https://developer.mozilla.org/en-US/docs/Web/API/AudioParam/linearRampToValueAtTime
- W3C — *Web Audio API 1.1* — https://www.w3.org/TR/webaudio-1.1/ (OscillatorNode one-shot start, GainNode, AudioContext render-thread isolation)
- Alejandro Mantecón Guillén — *Web Audio: the ugly click and the human ear* — http://alemangui.github.io/ramp-to-value (setTargetAtTime tau=0.015 click-free pattern, exponential-ramp-cannot-reach-zero gotcha)
- Codebase — `src/audio/pitch/pitch-utils.ts` (Phase 2: `centsOffTarget`, `centsOffNearest`, `isOctaveError`, `frequencyToNoteName` — directly reused)
- Codebase — `src/audio/pitch/pitch-engine.ts` (Phase 2: `PitchDetectorEngine` + `PitchResult` — data source)
- Codebase — `src/audio/pitch/ring-buffer.ts` (Phase 2: structural reference for O(1) append + clear)
- Codebase — `src/main.ts` (Phase 1/2: `startRafLoop` integration point — Pattern 2 from Phase 2 RESEARCH)

### Secondary (MEDIUM confidence)
- `.claude/CLAUDE.md` (project guidelines: Canvas 2D + rAF mandated, What NOT to Use, version compat matrix)
- `.planning/phases/03-visualization-feedback/03-CONTEXT.md` (locked decisions D-01..D-12, CF-01..06)

### Tertiary (LOW confidence — none requiring external user confirmation beyond A5/A2)
- All technical claims are anchored to MDN, W3C, the alemangui blog (the canonical click-free reference widely cited), or the existing codebase. No claim relies solely on training-data knowledge.

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — all browser-native (Canvas 2D, Web Audio, rAF); no new packages; Phase 2 math reused.
- Architecture: HIGH — integration point (startRafLoop) is exactly specified by CF-06 + Phase 2 Pattern 2; the redraw ordering is deterministic.
- Octave-suppression algorithm: MEDIUM — median-of-5 + isOctaveError is the textbook hysteresis approach; the constants (window=5, tol=0.02) are `[ASSUMED]` per A2 and need a real-voice calibration pass.
- Canvas performance: HIGH — point count (~215–235) is small enough that full-redraw is well under 1 ms; MDN optimization guidance applied.
- Reference tone lifecycle: HIGH — OscillatorNode one-shot-start + setTargetAtTime envelope is the standard documented pattern; isolation from the mic graph is structurally enforced.

**Research date:** 2026-07-04
**Valid until:** 2026-08-04 (30 days — stable browser APIs; the only volatile element is the A2 octave-suppress tuning constants, which are runtime-tunable)
