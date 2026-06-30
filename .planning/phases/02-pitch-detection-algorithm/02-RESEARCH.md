# Phase 2: 音高检测算法（Pitch-Detection Algorithm）- Research

**Researched:** 2026-06-30
**Domain:** Time-domain monophonic pitch detection (MPM) in the browser, main-thread consumption of a 128-sample frame stream
**Confidence:** HIGH (stack locked + validated; API verified against authoritative sources; MPM theory from primary paper)

## Summary

Phase 2 is the heart of the app: a real-time MPM (McLeod Pitch Method) pitch detector that consumes Phase 1's existing `FrameMessage` stream (128-sample quanta forwarded from the AudioWorklet) and emits `(Hz, clarity, timestamp)` triples. **Most of the architecture is already LOCKED in CONTEXT.md (D-01 through D-08) and CLAUDE.md** — this research DEEPENS and VALIDATES those decisions rather than re-choosing them, and fills the concrete-number gaps the planner needs (octave-error metric & ceiling, clarity semantics, window math, latency budget breakdown, and the exact test-harness shape).

Three findings drive the plan:

1. **The pitchy v4 API is verified and tiny.** `PitchDetector.forFloat32Array(inputLength)` → `findPitch(input, sampleRate)` returns `[pitchHz, clarity]` where `clarity ∈ [0,1]` is MPM's normalized peak height (the voiced/unvoiced decision metric). Input length MUST equal `inputLength` exactly (throws otherwise). This validates D-03 (fixed 0.9 clarity gate) and D-08 (configurable 2048 default). `[CITED: npmjs.com/package/pitchy + github.com/ianprime0509/pitchy README]`
2. **2048 samples at 44.1/48 kHz is correct for MPM over 80–1100 Hz.** Unlike FFT-bin methods (where the Ircam heuristic F₀≈5×(SR/Window)≈108Hz would rule out 80Hz), MPM is *time-domain autocorrelation* — it needs ~2–3 periods, and 2048 samples gives 3.7 periods at 80Hz. 46ms window latency is well inside the 100ms budget. `[CITED: McLeod, "A Smarter Way to Find Pitch"; CONTEXT.md D-08]`
3. **The test harness already exists in Phase 1's patterns.** `tests/worklet-offline.test.ts` established the OfflineAudioContext + `describe.skipIf(!hasOfflineAudioContext)` strategy, and `tests/rms.test.ts` established pure-fn DSP testing with `toBeCloseTo(value, 6)`. Phase 2's detector is *easier* to test than the worklet: the main-thread detector consumes a plain `Float32Array` / `FrameMessage` directly, so pure-detector tests need NO OfflineAudioContext at all — they synthesize a sine `Float32Array` and assert on `findPitch`'s output. `[VERIFIED: tests/rms.test.ts, tests/worklet-offline.test.ts]`

**Primary recommendation:** Build a stateful `PitchDetectorEngine` exposing `push(frame: FrameMessage) → onResult({pitch, clarity, time} | null)` backed by a 2048-sample ring buffer over `pitchy`'s `PitchDetector.forFloat32Array(2048)`, clarity-gated at 0.9 (D-03), emitting `null` below threshold (D-04). Validate SC2 (octave error) with a synthesized sine + sweep corpus run offline against the pure detector, and SC4 (latency) by decomposition + a runtime `performance.now()` measurement in the rAF tick.

### ⚠️ Two conflicts the planner MUST resolve

| # | Conflict | Resolution |
|---|----------|------------|
| C-1 | **CLAUDE.md "MVP main-thread AnalyserNode" pattern vs CONTEXT.md D-01/D-02** (consume Phase 1's `frameQueue` from the AudioWorklet — NO AnalyserNode, no `getFloatTimeDomainData`). | **CONTEXT.md wins.** Phase 1 already shipped an AudioWorklet-only pipeline (CF-01, `audio-pipeline.ts` has "NO main-thread fallback analyser path anywhere"). Phase 2 consumes `handle.frameQueue` and accumulates 128-sample frames into a 2048 window. Do NOT add an AnalyserNode. The CLAUDE.md "AnalyserNode polling" line describes the generic MVP variant and is superseded by the project's D-02 AudioWorklet decision. |
| C-2 | **SC3 mentions "时间平滑" (time smoothing) but D-07 explicitly DEFERS hysteresis/median filtering to Phase 3 VIS-04.** | **D-07 wins.** Phase 2 emits raw MPM output gated only by the fixed 0.9 clarity threshold. SC3's "无持续丢音或大幅跳变" is satisfied *by the clarity gate alone* on a steady tone (a 10s voiced tone stays above 0.9 → no dropouts; no smoothing needed for the steady-tone success criterion). Octave-jump *suppression* is a Phase 3 feedback-layer concern. Document this in the plan so the planner does not smuggle smoothing into Phase 2. |

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
- **D-01:** 两阶段渐进。Phase 2 在**主线程**消费 Phase 1 的 `frameQueue`，累积 128-sample 帧到 2048 窗口后跑 pitchy/MPM。Phase 3 时再迁移到 AudioWorklet 内部。
- **D-02:** 检测器对外暴露为**有状态对象**：`push(frame: FrameMessage) → onResult({ pitch, clarity, time } | null)`。内部管理 2048-sample 环形缓冲，每 push 一个 128-sample 帧即检查是否可做一次检测。
- **D-03:** clarity 阈值固定为 **0.9**（严格模式——宁可丢音，不报鬼点）。
- **D-04:** 低于阈值时输出 **null**（留空），不 hold 上一有效值。
- **D-05:** 验证采用**合成音 + 真人样本结合**（合成音 CI 可跑；真人样本存仓库）。
- **D-06:** 真人样本**录制固定样本、存入仓库**（WAV，Git LFS 或小型文件）。
- **D-07:** **八度跳变后处理留 Phase 3**（VIS-04）。Phase 2 检测器输出 MPM 原始结果，不内置 hysteresis / 中值滤波。
- **D-08:** 缓冲窗口**可配置**，**默认 2048** 样本。
- **CF-01..CF-05:** AudioWorklet-only（无 AnalyserNode 回退）；帧契约 `{ samples: Float32Array(128), time, sampleRate }`；不硬编码采样率（读 `ctx.sampleRate`）；getUserMedia 已关闭 AEC/AGC/NS；技术栈 = Vite + vanilla TS + rAF（无 React / setInterval）。

### Claude's Discretion
- pitchy npm 包的精确版本锁定（4.1.x）→ **4.1.0** `[VERIFIED: npm registry, npm view pitchy version]`
- 主线程累积缓冲的具体实现（环形缓冲 RingBuffer vs 帧队列排水 + Float32Array 拼接）→ **推荐环形缓冲**（零拷贝、固定内存、避免每帧 GC；见 §Architecture Patterns）
- pitchy.PitchDetector 实例化策略 → **每个 pipeline 一个 detector，复用**（pitchy 的 detector 持有内部 `Float32Array` 工作缓冲，构造一次反复调用 `findPitch`）
- 合成测试音的具体频率点/扫频模式设计 → 见 §Validation Architecture（80/261/523/1047 Hz 稳态 + 80→1100 扫频）
- 真人样本的具体旋律选择 → 见 §Validation Architecture（C4→D4→E4→F4→G4 上行五音阶，每音稳态 2s）
- 延迟测量方法的具体实现（SC4 < 100ms 验证）→ 见 §Latency Budget（分解 + rAF tick 内 `performance.now()` 双时间戳）
- 主线程检测与现有 rAF RMS 循环的共存策略 → **同一 rAF tick 内**：排水 frameQueue → 每 frame push 到检测器 → 检测器累积+检测 → onResult；RMS 仍在同一 tick 算（见 §Architecture Patterns）

### Deferred Ideas (OUT OF SCOPE)
- AudioWorklet 内部 MPM 检测（Phase 3 迁移项，D-01）
- 八度跳变后处理（hysteresis / 中值滤波）—— Phase 3 VIS-04（D-07）
- 自适应置信度门控（基于环境噪声动态调 clarity 阈值）—— Phase 2 用固定 0.9（D-03），接口预留
- pitchfinder（YIN）A/B 对比 —— STATE.md 风险标记；Phase 2 用 pitchy/MPM 跑通，实测不足再引入
- 多麦克风设备选择器（v1 优化）
- 重叠窗口 / 更高输出频率（当前每 2048 窗口出一次）
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| AUDIO-03 | 应用对采集的音频实时执行音高检测（基于 pitchy / MPM 算法），逐帧输出 (Hz, 置信度, 时间戳) | §Standard Stack (pitchy 4.1.0 API), §Architecture Patterns (stateful push/emit engine + ring buffer), §Code Examples (findPitch tuple). The `(Hz, clarity, time)` triple maps directly to D-02's `onResult({pitch, clarity, time})`. |
</phase_requirements>

## Project Constraints (from CLAUDE.md)

The planner MUST honor these CLAUDE.md directives (treat as locked):

- **Pitch detector = `pitchy` 4.1.x (MPM).** `pitchfinder` is the documented escape hatch ONLY if MPM underperforms on real singers (STATE.md risk; deferred A/B).
- **Never hardcode `sampleRate`.** Always read `audioContext.sampleRate` / `frame.sampleRate` and thread it into `findPitch`. CLAUDE.md calls this "a common source of off-by-~8% pitch errors." `[CITED: .claude/CLAUDE.md Version Compatibility]`
- **getUserMedia constraints `{ echoCancellation: false, noiseSuppression: false, autoGainControl: false }`** — already enforced in Phase 1 (CF-04). AEC/AGC modulate amplitude and corrupt clarity values (WebAudio issue #1187). Phase 1's `audio-pipeline.ts` already warns if a browser ignores these (WebKit #179411).
- **NO ScriptProcessorNode** (deprecated, main-thread blocking). Phase 1 already uses AudioWorklet — Phase 2 consumes its output.
- **NO FFT-only pitch detection.** FFT-bin peak-picking is octave-error-prone on harmonic-rich voice and has poor low-freq resolution. Use time-domain MPM via pitchy.
- **`requestAnimationFrame`, NEVER `setInterval`** for the detection loop (CF-05). Phase 2's detector runs inside the existing `startRafLoop` tick.
- **Vanilla TS, NO React / meta-framework** (CF-05). DSP logic as pure-fn modules (Phase 1 pattern in `rms.ts`).
- **`localStorage` only for final results, never on the audio frame path** (out of scope for Phase 2 anyway).
- **Stack patterns (CLAUDE.md) conflict with CONTEXT.md** — see Conflict C-1 above. CONTEXT.md wins; do NOT add an AnalyserNode.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Mic capture + 128-sample frame forwarding | Audio render thread (AudioWorklet) | — | Already built in Phase 1 (`rms-source-processor.ts`). Phase 2 does NOT touch this. |
| Frame accumulation → 2048 window | Main thread (rAF tick) | — | D-01/D-02: consume `handle.frameQueue`, push to detector. Main thread is the deliberate Phase 2 location (Phase 3 migrates to worklet). |
| MPM pitch + clarity computation | Main thread (pitchy lib call) | — | `pitchy.findPitch` is a sync pure CPU call. D-01 defers moving it to the audio thread to Phase 3. |
| Voiced/unvoiced decision (0.9 clarity gate) | Main thread (detector engine) | — | D-03/D-04: fixed threshold, emit `null` below it. Pure logic, belongs with the detector. |
| `(Hz, clarity, time)` emission to consumer | Main thread (`onResult` callback) | — | D-02: stateful push/emit model simulates the future worklet `postMessage`. |
| Octave-jump suppression | — (Phase 3) | — | D-07: explicitly deferred to Phase 3 VIS-04 feedback layer. NOT in Phase 2. |
| Latency measurement (SC4) | Main thread (rAF tick) | — | `performance.now()` deltas around the detect call; no separate tier. |

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| **pitchy** | **4.1.0** (locked — matches CLAUDE.md 4.1.x and D-discretion) | McLeod Pitch Method (MPM) pitch detector, returns `[pitchHz, clarity]` | Purpose-built for real-time tuners in pure TS. MPM is well-suited to monophonic voice (lower octave-error rate than raw autocorrelation). Author Ian Smith McLeod actively maintains. Ships TS types. ESM-only. Single dependency: `fft.js ^4.0.4`. `[VERIFIED: npm registry — npm view pitchy version → 4.1.0; legitimacy OK; package-legitimacy check verdict OK]` |
| **Web Audio API** (AudioWorklet output) | browser-native (W3C Web Audio 1.1) | Source of the 128-sample `FrameMessage` stream (Phase 1, unchanged) | Phase 1 already provides `handle.frameQueue`. Phase 2 is a consumer, not a builder, of the audio graph. |
| **`requestAnimationFrame`** | browser-native | Detection loop cadence (same tick as Phase 1 RMS) | CF-05: rAF, never setInterval. Detection rides the existing `startRafLoop`. |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| **pitchfinder** | 2.3.4 | YIN / multi-algo fallback | **DEFERRED (D-escape-hatch).** Pull in ONLY if Phase 2 real-voice calibration shows MPM underperforms. NOT a Phase 2 install. `[VERIFIED: npm view pitchfinder version → 2.3.4; legitimacy OK]` |
| **vitest** | ^4.1.9 (already in devDependencies) | Unit-testing DSP + detector offline | Already configured (`vitest.config.ts`, `tests/`). Phase 1 established the patterns Phase 2 reuses. |

**Installation:**
```bash
npm install pitchy@4.1.0
# pitchfinder is NOT installed in Phase 2 (deferred escape hatch)
```

**Version verification (run during research):**
```bash
npm view pitchy version        # → 4.1.0   [VERIFIED]
npm view pitchfinder version   # → 2.3.4   [VERIFIED — NOT installed this phase]
```

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| pitchy (MPM, locked) | pitchfinder (YIN) | Only if real-voice A/B shows MPM misreads specific singers. Swap is localized behind a detector interface (D-02's `push`/`onResult`). DEFERRED. |
| pitchy (pure JS) | pitchlite / sevagh-pitch-detection (WASM) | WASM is a complexity tax (async init, build pipeline). Pay it ONLY after profiling proves pure-JS MPM is the bottleneck AND detection has moved into an AudioWorklet. Not in Phase 2. |
| FFT-bin peak-picking | — | **Forbidden by CLAUDE.md** (octave-error-prone, poor low-freq resolution). Never. |

## Package Legitimacy Audit

> Run via `gsd-tools query package-legitimacy check --ecosystem npm pitchy pitchfinder`.

| Package | Registry | Age | Downloads | Source Repo | Verdict | Disposition |
|---------|----------|-----|-----------|-------------|---------|-------------|
| pitchy | npm | ~2.5 yrs (published 2024-01-04) | ~14,570/wk | github.com/ianprime0509/pitchy | OK | Approved (install in Phase 2) |
| pitchfinder | npm | ~6 mo (published 2025-12-16) | ~6,759/wk | github.com/peterkhayes/pitchfinder | OK | Approved but NOT installed this phase (deferred escape hatch) |

- **postinstall scripts:** neither package has a `postinstall` script (`npm view <pkg> scripts.postinstall` → empty). No supply-chain red flags. `[VERIFIED: npm registry]`
- **Cross-ecosystem check:** both are npm packages consumed by a TS/Vite project — no PyPI/crates confusion vector.
- **Packages removed due to SLOP verdict:** none
- **Packages flagged as suspicious [SUS]:** none

*No `[ASSUMED]` package names in this research — both were verified against the npm registry AND confirmed via legitimacy check. The planner does NOT need a `checkpoint:human-verify` before `npm install pitchy@4.1.0`.*

## Architecture Patterns

### System Architecture Diagram

```
                      ┌─────────────── PHASE 1 (built, unchanged) ───────────────┐
   mic ──getUserMedia──▶ AudioContext ──▶ MediaStreamSource ──▶ AudioWorkletNode
                   (AEC/AGC/NS off)                          ('rms-source-processor')
                                                                 │
                                            every 128-sample quantum (~2.9ms @44.1k)
                                                                 │ port.postMessage({samples,time,sampleRate})
                                                                 ▼
                                                        handle.frameQueue[]
                      └────────────────────────────────────────────────────────┘
                                            │
                                  rAF tick (startRafLoop)
                                            │ drain queue (while shift)
                                            ▼
                      ┌─────────────── PHASE 2 (this phase) ──────────────────┐
                      │                                                          │
                      │   for each FrameMessage:                                │
                      │     engine.push(frame)                                   │
                      │        │                                                 │
                      │        ▼                                                 │
                      │     RingBuffer(2048).append(frame.samples[0..127])      │
                      │        │ if buffer full (≥2048 samples)                 │
                      │        ▼                                                 │
                      │     window = RingBuffer.snapshot()  // Float32Array(2048)│
                      │     [pitch, clarity] = pitchy.findPitch(window, sr)     │
                      │        │                                                 │
                      │        ▼ voiced/unvoiced decision (D-03)                │
                      │     clarity ≥ 0.9 ? {pitch, clarity, time} : null       │
                      │        │                                                 │
                      │        ▼ onResult(result|null)  (D-02/D-04)             │
                      └──────────────────────────┬───────────────────────────────┘
                                                 │
                                    (Phase 2: console.log / DOM text.
                                     Phase 3 will replace with Canvas curve +
                                     octave-jump suppression VIS-04.)
                                                 ▼
                                   consumer (main.ts registers onResult)
```

**Trace the primary use case (user sings a steady tone):** mic → (Phase 1) → `frameQueue` → rAF drains → engine accumulates 16×128=2048 → MPM finds pitch → clarity≥0.9 → `onResult({pitch, clarity, time})` → DOM text "C4 · 262Hz · ✓". End-to-end latency = worklet quantum + buffer-fill (46ms) + rAF tick (≤16ms) + MPM compute (sub-ms) < 100ms. ✓

### Recommended Project Structure
```
src/audio/
├── audio-pipeline.ts          # Phase 1 (UNCHANGED — Phase 2 only reads handle.frameQueue + handle.sampleRate)
├── frame-types.ts             # Phase 1 (UNCHANGED — FrameMessage is the input contract)
├── rms.ts                     # Phase 1 (UNCHANGED — RMS still computed in same rAF tick)
└── pitch/
    ├── pitch-engine.ts        # NEW: stateful PitchDetectorEngine — push(frame) → onResult. Ring buffer + pitchy call + clarity gate.
    ├── ring-buffer.ts         # NEW: fixed-capacity Float32 ring buffer (zero-alloc append/snapshot). Pure, unit-testable.
    └── pitch-utils.ts         # NEW: pure DSP helpers — frequencyToNoteName, noteNameToFrequency, centsOff(f0, target), isOctaveError(detected, truth) for tests.
tests/
├── pitch-engine.test.ts       # NEW: offline detector tests — synthesize sine Float32Array, push frames, assert onResult Hz + clarity.
├── ring-buffer.test.ts        # NEW: ring-buffer pure-fn tests (fill/ordering/overflow).
├── pitch-utils.test.ts        # NEW: cents, noteName, octave-error scorer pure-fn tests.
├── pitch-corpus.test.ts       # NEW: SC2 octave-error corpus — synthesized 80/261/523/1047 Hz + 80→1100 sweep → assert octave-error rate ≤ ceiling.
└── rms.test.ts                # Phase 1 (existing pattern reference)
```

### Pattern 1: Stateful push/emit detector engine (D-02)
**What:** A class that owns a 2048-sample ring buffer and a reused `pitchy` `PitchDetector` instance. Each `push(frame)` appends 128 samples; when ≥2048 samples are available it runs MPM once and invokes `onResult`.
**When to use:** This is THE Phase 2 detector. The shape deliberately mirrors the future AudioWorklet `process()` → `port.postMessage()` model so Phase 3 migration is a logic move, not a rewrite (D-02 rationale).
**Why this over a frame-queue + Float32Array.concat per detection:** `concat`/`set` every 2048 samples allocates a new array per detection → GC pressure on the hot rAF path. A ring buffer snapshots into one pre-allocated `Float32Array(2048)` with zero allocation after warmup.

```typescript
// Source: CONTEXT.md D-02 + pitchy npm README API [CITED: npmjs.com/package/pitchy]
import { PitchDetector } from 'pitchy';
import type { FrameMessage } from '../frame-types';
import { RingBuffer } from './ring-buffer';

export interface PitchResult {
  pitch: number;     // Hz
  clarity: number;   // 0..1 (MPM clarity)
  time: number;      // from the FrameMessage that triggered this detection
}

export interface PitchDetectorEngineOptions {
  windowSize?: number;        // default 2048 (D-08)
  clarityThreshold?: number;  // default 0.9 (D-03)
  sampleRate: number;         // REQUIRED — never hardcoded (CF-03/CLAUDE.md)
  onResult: (r: PitchResult | null) => void;
}

export class PitchDetectorEngine {
  #detector;            // pitchy PitchDetector.forFloat32Array(windowSize) — reused
  #buffer;              // RingBuffer(windowSize)
  #window;              // Float32Array(windowSize) — pre-allocated snapshot target
  #threshold;           // 0.9
  #sampleRate;          // CF-03
  #onResult;

  constructor(opts: PitchDetectorEngineOptions) {
    const windowSize = opts.windowSize ?? 2048;
    this.#detector = PitchDetector.forFloat32Array(windowSize);
    this.#buffer = new RingBuffer(windowSize);
    this.#window = new Float32Array(windowSize);
    this.#threshold = opts.clarityThreshold ?? 0.9;
    this.#sampleRate = opts.sampleRate;          // from handle.sampleRate (CF-03)
    this.#onResult = opts.onResult;
  }

  push(frame: FrameMessage): void {
    this.#buffer.append(frame.samples);          // 128 samples
    if (!this.#buffer.isFull()) return;
    this.#buffer.snapshotInto(this.#window);     // copy into pre-alloc'd Float32Array(2048)
    const [pitch, clarity] = this.#detector.findPitch(this.#window, this.#sampleRate);
    // D-03/D-04: fixed 0.9 gate, emit null below — never hold last value.
    this.#onResult(clarity >= this.#threshold ? { pitch, clarity, time: frame.time } : null);
  }

  reset(): void { this.#buffer.clear(); }        // wire to releaseMic lifecycle
}
```

### Pattern 2: Coexist with the existing rAF RMS loop (CF-05, no second loop)
**What:** Phase 2 does NOT add a second `requestAnimationFrame`. The existing `startRafLoop` in `main.ts` already drains `handle.frameQueue` frame-by-frame. Extend the `while (queue.length > 0)` body: after `computeRMS`, also `engine.push(frame)`.
**When to use:** Always in Phase 2 — this is the single integration point (CONTEXT.md code_context "Integration Points").
**Why:** A second rAF loop would double main-thread contention and desynchronize RMS from pitch. One tick drains → RMS → push-to-detector → onResult.

```typescript
// Source: src/main.ts startRafLoop (Phase 1, extended in Phase 2)
const tick = () => {
  let latestRms = 0;
  let sawFrame = false;
  const queue = handle.frameQueue;
  while (queue.length > 0) {
    const frame = queue.shift();
    if (frame) {
      latestRms = computeRMS(frame.samples);
      sawFrame = true;
      engine.push(frame);   // ← Phase 2 addition: same tick, same frame
    }
  }
  if (sawFrame) levelBar.setLevel(rmsToLevel(latestRms));
  state.rafId = requestAnimationFrame(tick);
};
```

The engine's `onResult` is registered once at startup (Phase 2: `console.log` + simple DOM text like "C4 · 262Hz · ✓"; Phase 3 replaces with Canvas). `engine.reset()` must be wired into the release lifecycle — extend `setReleaseHooks` or add a `resetDetector` hook alongside `cancelRaf`/`resetBar`.

### Anti-Patterns to Avoid
- **Adding an `AnalyserNode` / `getFloatTimeDomainData`:** CLAUDE.md's generic MVP pattern, but **superseded by CONTEXT.md D-01/D-02 + Phase 1's AudioWorklet-only CF-01.** Phase 2 reads `handle.frameQueue`, never an AnalyserNode. (Conflict C-1.)
- **Hardcoding `44100` anywhere in detector math:** CLAUDE.md flags this as "a common source of off-by-~8% pitch errors." Always read `handle.sampleRate` / `frame.sampleRate` and pass to `findPitch(buf, sampleRate)`. (CF-03.)
- **Holding the last good pitch when clarity < 0.9:** D-04 explicitly forbids this. Emit `null`. Holding produces "音高已经变了但显示还卡着" misleading display.
- **Per-detection `Float32Array` allocation (`new Float32Array(2048)` inside the hot path):** GC pressure. Pre-allocate once in the constructor; the ring buffer snapshots into it.
- **Adding hysteresis / median filter / octave-jump correction inside the Phase 2 detector:** D-07 defers ALL of this to Phase 3 VIS-04. The detector emits raw MPM output. (Conflict C-2.)
- **Second `requestAnimationFrame` loop for detection:** CF-05 + the single-integration-point rule. Reuse the existing tick.
- **`setInterval` for any audio-path cadence:** CLAUDE.md "What NOT to Use." Drifts vs compositor.
- **`localStorage` on the per-frame path:** CLAUDE.md "What NOT to Use." (Not relevant in Phase 2, but enforced project-wide.)

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Monophonic pitch detection (MPM) | Hand-rolled autocorrelation / NSDF / YIN | `pitchy` `findPitch` | MPM normalization, parabolic interpolation, and the clarity metric are subtle; pitchy is the reference implementation by the method's community. CLAUDE.md: "FFT-only pitch detection" is explicitly forbidden. |
| Octave-jump suppression (hysteresis/median) | A smoothing layer in the Phase 2 detector | **Nothing in Phase 2** (deferred to Phase 3 VIS-04, D-07) | The detector's job is raw MPM output + clarity gate. Smoothing belongs to the feedback layer that consumes it. |
| Frequency ↔ note-name / cents math | Ad-hoc `Math.log` formulas without tests | A tiny **pure-fn** `pitch-utils.ts` (tested) | `cents = 1200 * log2(f/reference)`, `noteName = ...` — trivial but error-prone; isolate + unit-test (Phase 1 `rms.ts` pattern). |
| Ring buffer | `Array.shift()` on a growing `Float32Array[]` | A fixed-capacity `RingBuffer` class (pure, tested) | `shift()` is O(n); the audio path needs O(1) append. ~5 lines of head/tail index logic — but test the wraparound. |
| Test-signal synthesis | Hand-drawn sample arrays | A `makeSine(freq, sampleRate, duration)` helper | `x[i] = amp * sin(2π·f·i/sr)` — deterministic, covers 80–1100Hz, CI-reproducible (D-05). |

**Key insight:** pitchy is the only non-trivial dependency. Everything else (ring buffer, pitch-utils, test corpus) is small, pure, and unit-testable — exactly the Phase 1 `rms.ts` convention. Resist pulling `pitchfinder` (deferred) or any smoothing lib (Phase 3).

## Runtime State Inventory

> Phase 2 is a **new-feature** phase (adds the detector), not a rename/refactor/migration. But it touches the release lifecycle, so a state audit of the integration points is included for completeness.

| Category | Items Found | Action Required |
|----------|-------------|------------------|
| Stored data | None. Phase 2 emits in-memory `(Hz, clarity, time)` triples; `localStorage` is forbidden on the frame path and not used. | None |
| Live service config | None. The AudioContext/worklet graph is built fresh on each `start()` (Phase 1); Phase 2 only reads `handle.sampleRate` + `handle.frameQueue`. | None |
| OS-registered state | None. | None |
| Secrets/env vars | None. | None |
| Build artifacts | None new. `pitchy@4.1.0` will appear in `package-lock.json` after `npm install` — commit it. | `npm install pitchy@4.1.0` (planner task) |

**Detector state to wire into the release lifecycle:** the `PitchDetectorEngine` holds a ring buffer that must be cleared on `releaseMic` so a stale 2048 window doesn't bleed into the next capture. Add a `resetDetector` hook to `setReleaseHooks` (or extend the existing `ReleaseHooks` interface) — analog of Phase 1's `resetBar`. This is the ONE runtime-state concern in Phase 2.

## Common Pitfalls

### Pitfall 1: Hardcoded sample rate → ~8% pitch error
**What goes wrong:** Detector constructed with `findPitch(buf, 44100)` while the device's `AudioContext` is actually 48000 Hz. Every detected frequency is off by ~8.7% (≈1.5 semitones).
**Why it happens:** Developers assume 44.1kHz; many Android devices and some macOS setups run 48kHz.
**How to avoid:** Read `handle.sampleRate` ONCE at engine construction (`new PitchDetectorEngine({ sampleRate: handle.sampleRate, ... })`) and store it. CLAUDE.md Version Compatibility + CF-03 both flag this.
**Warning signs:** Every note displayed ~1-2 semitones sharp/flat consistently across all voices.

### Pitfall 2: Wrong input length to `findPitch` → throw
**What goes wrong:** `findPitch` is called with a `Float32Array` whose length ≠ the `inputLength` passed to `forFloat32Array`. pitchy throws.
**Why it happens:** Accumulating 128-sample frames into a 2048 window requires exactly 16 frames (16×128=2048); an off-by-one in the ring-buffer "isFull" check (e.g., triggering at 2032 samples) produces the wrong length.
**How to avoid:** The ring buffer's `snapshotInto` target is pre-allocated as `new Float32Array(windowSize)`; assert `windowSize % 128 === 0` in the constructor (2048/128=16 ✓). Unit-test the buffer fills to exactly `windowSize`.
**Warning signs:** Exception in the rAF tick; detection never fires. `[CITED: npmjs.com/package/pitchy — "the input to findPitch must always have the length indicated by inputLength"]`

### Pitfall 3: Octave errors misread as "detector failure" (it's the MPM error mode)
**What goes wrong:** On a steady tone, the detector occasionally emits 2× or ½× the true f0. Looks like a bug; team reaches for smoothing inside the detector.
**Why it happens:** MPM's dominant error mode IS octave errors — McLeod's paper names "choosing an incorrect key maximum" as causing "usually a 'wrong octave' error." This is inherent to time-domain autocorrelation on harmonic-rich voice, NOT a pitchy bug. `[CITED: McLeod, "A Smarter Way to Find Pitch"]`
**How to avoid:** SC2 measures the octave-error *rate* against a defensible ceiling (§Validation Architecture); SC3 (steady tone) is satisfied by the clarity gate, NOT by suppressing jumps. Octave-jump *suppression* is D-07 → Phase 3 VIS-04. Do NOT smuggle a median filter into Phase 2.
**Warning signs:** Reviewer asks "why doesn't Phase 2 smooth out the octave jumps?" — answer: that's VIS-04, deliberately deferred.

### Pitfall 4: AEC/AGC left on → clarity values corrupted (Phase 1 risk carried forward)
**What goes wrong:** If a browser ignores `echoCancellation:false` (WebKit #179411, Safari), amplitude modulation corrupts MPM clarity → either false ghost pitches or false dropouts.
**Why it happens:** Browser DSP (AEC/AGC) modulates amplitude after a few seconds. WebAudio issue #1187.
**How to avoid:** Phase 1 already disables the constraints and warns on mismatch (`audio-pipeline.ts`). Phase 2 inherits this. If real-voice calibration (D-05/D-06) shows erratic clarity on Safari, document it as a Phase 6 (PLAT-02) hardening item, not a Phase 2 blocker.
**Warning signs:** Clarity oscillates wildly on a steady Safari tone but is stable on Chrome.

### Pitfall 5: Treating the 2048 window as 2048 bytes
**What goes wrong:** `Float32Array(2048)` is 2048 *floats* = 8192 bytes; developers occasionally reason about it as 2048 bytes.
**Why it happens:** Naming ("bufferSize 2048") is ambiguous.
**How to avoid:** Always say "2048 samples" (= 16 render quanta = ~46ms at 44.1kHz). The ring buffer accumulates *samples*, not bytes.

### Pitfall 6: Buffer-fill latency misread as "detector is slow"
**What goes wrong:** Reviewer measures 46ms from "start singing" to "first pitch" and blames MPM compute.
**Why it happens:** 2048 samples must accumulate before the FIRST detection — that's 46ms of pure fill time, not compute. MPM compute itself is sub-millisecond.
**How to avoid:** Decompose the latency budget explicitly (§Latency Budget) so fill time is visible and accounted for, distinct from compute.

## Code Examples

### pitchy v4.1.0 — minimal detector call (verified API)
```typescript
// Source: pitchy README [CITED: npmjs.com/package/pitchy, github.com/ianprime0509/pitchy]
import { PitchDetector } from 'pitchy';

// Factory: bind to a FIXED input length. Reuse the instance across calls.
const detector = PitchDetector.forFloat32Array(2048);

// findPitch(input, sampleRate) → [pitchHz, clarity(0..1)]
// input.length MUST === 2048 or pitchy throws (Pitfall 2).
const [pitch, clarity] = detector.findPitch(window2048, sampleRate);

// clarity is MPM's normalized peak height: 1.0 = perfectly periodic, 0 = noise.
// D-03: gate voiced/unvoiced at 0.9.
if (clarity >= 0.9) {
  // voiced: emit {pitch, clarity, time}
} else {
  // unvoiced/noise: emit null (D-04 — never hold last value)
}
```

### Pure-fn helpers (pitch-utils.ts) — the cents / octave-error math SC2 needs
```typescript
// Source: standard music-DSP math; isolated + unit-tested (Phase 1 rms.ts convention).
const A4 = 440; // reference frequency

/** Cents deviation of f0 from the nearest equal-temperament semitone. ∈ (-50, +50]. */
export function centsOffNearest(f0: number): number {
  const semitones = 12 * Math.log2(f0 / A4);
  const fractional = semitones - Math.round(semitones);
  return fractional * 100;
}

/** Cents deviation of f0 from an explicit target frequency. Can exceed ±50. */
export function centsOffTarget(f0: number, target: number): number {
  return 1200 * Math.log2(f0 / target);
}

/**
 * Octave-error scorer for SC2. Returns true if `detected` is a 2× or ½× misread
 * of `truth` (within tolerance). Used by the synthesized-corpus test to compute
 * the octave-error RATE over many frames.
 */
export function isOctaveError(detected: number, truth: number, tol = 0.02): boolean {
  // A correct detection is within tol of truth. An octave error is within tol
  // of 2×truth or ½×truth. (Ignore exact-unison for the "error" classification.)
  const near = (a: number, b: number) => Math.abs(a - b) / b <= tol;
  return near(detected, 2 * truth) || near(detected, 0.5 * truth);
}
```

### Synthesized test signal (the SC2 corpus primitive)
```typescript
// Source: standard sine synthesis; deterministic, CI-reproducible (D-05).
/** Generate `durationSec` of a pure sine wave at `freq` Hz as a Float32Array. */
export function makeSine(freq: number, sampleRate: number, durationSec: number, amp = 0.7): Float32Array {
  const n = Math.floor(durationSec * sampleRate);
  const out = new Float32Array(n);
  const twoPiF_over_sr = (2 * Math.PI * freq) / sampleRate;
  for (let i = 0; i < n; i++) out[i] = amp * Math.sin(twoPiF_over_sr * i);
  return out;
}

/**
 * Feed the sine through the detector in 128-sample chunks (mimicking the real
 * FrameMessage stream) and collect results. This is the offline SC2 harness —
 * no microphone, no AudioContext, no OfflineAudioContext needed for the PURE
 * detector (the engine consumes Float32Array directly).
 */
export function detectOffline(
  engine: PitchDetectorEngine,
  signal: Float32Array,
  sampleRate: number,
): (PitchResult | null)[] {
  const results: (PitchResult | null)[] = [];
  engine['onResult' as never] = ((r: PitchResult | null) => results.push(r)) as never;
  for (let i = 0; i < signal.length; i += 128) {
    const samples = signal.subarray(i, i + 128);
    engine.push({ type: 'frame', samples, time: i / sampleRate, sampleRate });
  }
  return results;
}
```

## Latency Budget (SC4: end-to-end < 100ms)

Decompose the "唱 → 检测输出" path. **No rendering happens in Phase 2** (DOM text only; Canvas is Phase 3), so render time is excluded from the Phase 2 budget.

| Stage | Cost @ 44.1kHz | Cost @ 48kHz | Notes |
|-------|----------------|--------------|-------|
| 1. Mic → AudioWorklet quantum | 1 × 128 samples = **2.9ms** | 2.7ms | One render quantum. The worklet fires every 128 samples. |
| 2. Buffer fill to 2048 (FIRST detection) | 2048/44100 = **46.4ms** | 42.7ms | **Dominant term.** 16 quanta must accumulate before MPM can run (Pitfall 6). This is fill latency, not compute. |
| 3. `onmessage` → `frameQueue.push` (Phase 1) | <0.1ms | <0.1ms | Negligible. |
| 4. rAF tick drain + ring-buffer append | <0.5ms | <0.5ms | 16 shifts + 2048-sample copy per detection. |
| 5. **MPM compute** (`pitchy.findPitch`) | **<1ms** | <1ms | NSDF + peak-pick on 2048 floats. `[ASSUMED — based on pitchy's "real-time tuner" design goal; verify empirically on low-spec device]` |
| 6. Clarity gate + `onResult` invoke | <0.1ms | <0.1ms | Negligible. |
| 7. rAF cadence jitter | ≤ **16.7ms** | ≤16.7ms | One frame @ 60Hz. Worst case the detection lands just after a tick. |

**Steady-state (after first detection):** The detector fires every time 16 new quanta accumulate ≈ every 46ms, but results are delivered on the next rAF tick. Effective steady-state latency ≈ **buffer-fill/2 (continuous) + rAF (16.7) + compute (1) ≈ 25–40ms** — comfortably under 100ms.

**First-detection latency (worst case):** 2.9 + 46.4 + 16.7 + 1 ≈ **67ms** — under 100ms with ~33ms headroom.

**Low-spec device headroom:** The budget is dominated by *fill time* (46ms, fixed by physics) and *rAF cadence* (16.7ms, fixed by display), NOT compute. MPM compute is sub-ms even on weak hardware because it's a single O(n²/2) NSDF on 2048 floats (the `fft.js` dependency accelerates the autocorrelation step). **The real low-spec risk is rAF frame drops under concurrent load** (e.g., a heavy Phase 3 Canvas redraw) — which is exactly why Phase 3 migrates MPM into the AudioWorklet. For Phase 2 (text-only output), drops are unlikely.

**SC4 verification method (Claude's discretion):**
1. **Decomposition** (above) proves the budget is theoretically sound (all terms sum < 100ms).
2. **Runtime measurement** in the rAF tick: stamp `performance.now()` at `engine.push(frame)` and again inside `onResult`; log the delta. This measures stages 4–6 (everything after fill). Add the known 46ms fill to get end-to-end. Run on the lowest-spec target device (STATE.md concern).
3. The `performance.now()` measurement is a Phase 2 dev-time probe (`console.log` or a debug counter), NOT a production feature — wire it behind a flag or remove after SC4 passes.

`[ASSUMED: the sub-ms MPM compute figure and the 60Hz rAF assumption. Both are standard for pitchy's design target and modern displays; the planner should include an empirical probe task on a low-spec device to convert ASSUMED → VERIFIED.]`

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | **vitest ^4.1.9** (already in devDependencies; Phase 1 uses it) |
| Config file | `vitest.config.ts` (exists; `environment: 'node'`, `include: ['tests/**/*.test.ts']`, `pool: 'forks'`) |
| Quick run command | `npm test` (= `vitest run`) |
| Full suite command | `npm test` |
| Watch command | `npm run test:watch` |

**Existing harness patterns Phase 2 reuses** `[VERIFIED: tests/rms.test.ts, tests/worklet-offline.test.ts]`:
- Pure-fn DSP tests: `describe/it/expect`, `toBeCloseTo(value, 6)` for floats (rms.test.ts).
- Web-Audio-dependent tests: `// @vitest-environment node` + `describe.skipIf(!hasOfflineAudioContext)` guard + `OfflineAudioContext` rendering (worklet-offline.test.ts).
- **Phase 2's detector needs NEITHER jsdom NOR OfflineAudioContext** for the core tests — the engine consumes a plain `Float32Array` / `FrameMessage` directly. Only the optional integration test (real AudioWorklet → frameQueue → engine) would reuse the OfflineAudioContext pattern.

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| AUDIO-03 / SC1 | Detector emits `{pitch, clarity, time}` per 2048-window from a frame stream | unit | `npm test -- pitch-engine` | ❌ Wave 0 (`tests/pitch-engine.test.ts`) |
| AUDIO-03 / SC1 | `push(frame)` accumulates 128-sample frames; fires only when ≥2048 samples present | unit | `npm test -- pitch-engine` | ❌ Wave 0 |
| SC2 | Octave-error rate ≤ ceiling on synthesized 80/261/523/1047 Hz + 80→1100 sweep corpus | unit (offline corpus) | `npm test -- pitch-corpus` | ❌ Wave 0 (`tests/pitch-corpus.test.ts`) |
| SC2 | `isOctaveError` scorer classifies 2×/½× correctly | unit | `npm test -- pitch-utils` | ❌ Wave 0 (`tests/pitch-utils.test.ts`) |
| SC2 | `centsOffTarget`, `centsOffNearest`, note-name math correct | unit | `npm test -- pitch-utils` | ❌ Wave 0 |
| SC3 | 10s steady sine → clarity ≥ 0.9 throughout → no sustained null gaps | unit (offline) | `npm test -- pitch-corpus` | ❌ Wave 0 (a steady-tone sub-case) |
| — | Ring buffer: fill ordering, wraparound, exact `windowSize` snapshot, overflow | unit | `npm test -- ring-buffer` | ❌ Wave 0 (`tests/ring-buffer.test.ts`) |
| SC4 | Latency decomposition documented + runtime probe runs without exception | manual + dev probe | (manual measurement on low-spec device; see §Latency Budget) | ❌ manual |
| — | Real-voice regression (D-05/D-06): recorded C4→G4 scale WAV replays cleanly | manual + fixture | `npm test -- pitch-corpus -- --grep voice` (if WAV committed) | ❌ Wave 0/1 (depends on recording) |

### Sampling Rate
- **Per task commit:** `npm test` (full suite, < 5s — pure-fn tests are fast).
- **Per wave merge:** `npm test` + manual smoke (sing a steady tone, watch DOM text).
- **Phase gate (`/gsd-verify-work`):** full suite green + SC2 corpus ceiling met + SC4 latency probe logged on at least one device.

### Wave 0 Gaps
- [ ] `tests/ring-buffer.test.ts` — covers ring-buffer correctness (fill, wraparound, exact-length snapshot, overflow). No deps beyond the pure `RingBuffer` class.
- [ ] `tests/pitch-utils.test.ts` — covers `centsOffNearest`, `centsOffTarget`, `isOctaveError`, `frequencyToNoteName`. Pure fns.
- [ ] `tests/pitch-engine.test.ts` — covers SC1: synthesize sine via `makeSine`, feed in 128-sample chunks, assert emitted Hz ≈ truth (±tol) and clarity ≥ 0.9 on a pure tone. NO OfflineAudioContext needed.
- [ ] `tests/pitch-corpus.test.ts` — covers SC2/SC3: the 80/261/523/1047 Hz + sweep corpus + steady-tone gap check + octave-error-rate assertion.
- [ ] `src/audio/pitch/ring-buffer.ts`, `pitch-utils.ts`, `pitch-engine.ts` — the three new modules (tests reference them).
- [ ] Framework install: **none needed** — `pitchy` is the only new package; `vitest` is already installed.

*(No test-infrastructure gap beyond the new test files — vitest + node environment are already configured.)*

### SC2 — Octave-Error Metric & Ceiling (the critical gap)

**Definition (monophonic voice):** For each detection `d` with known ground-truth frequency `f`, compute the ratio `r = d / f`. Classify:
- **Correct:** `r ≈ 1` (within tolerance `tol`, e.g. 2% → within ±34 cents of truth).
- **Octave error:** `r ≈ 2` or `r ≈ 0.5` (within `tol` of a doubling/halving).
- **Gross error:** anything else (rare on clean synthesized input; more common on real voice).

**Octave-error rate** = (frames classified as octave-error) / (total voiced frames). `[CITED: McLeod, "A Smarter Way to Find Pitch" — names "wrong octave" as the dominant MPM error mode; Emergent Mind "Unified Pitch Detection Metric" — Octave Accuracy (OA) as a standard metric.]`

**Cents-based complementary metric:** fraction of voiced frames within ±50 cents of truth. A defensible dual ceiling:
- **Octave-error rate < 5%** on the synthesized pure-tone corpus (clean signal — MPM should be near-perfect on pure sines; 5% is generous headroom for window-edge effects).
- **≥ 95% of voiced frames within ±50 cents** on pure tones.

`[ASSUMED: the 5% / 95% ceilings. These are defensible engineering targets for clean synthesized monophonic input, not industry-standard numbers. The planner should treat them as INITIAL ceilings to be re-tuned once D-05/D-06 real-voice samples exist — real voice will have a higher octave-error rate than pure sines, and the ceiling may need to relax to e.g. < 10–15% on real voice. Flag for user confirmation if the team wants stricter/looser targets.]`

**Why pure sines (not just harmonic-rich voice) for SC2:** D-05 specifies synthesized tones for the CI-runnable, precisely-reproducible part. Pure sines test the *detector's* octave stability in isolation (no harmonic content to tempt a 2× lock). The octave-error ceiling is easier to defend on pure tones because the ground truth is exact. Real-voice octave behavior is a separate (D-06) regression check, not the SC2 gate.

**How clarity relates (D-03):** MPM clarity is the normalized height of the NSDF peak at the chosen period. A high-clarity frame is one where the chosen period dominated unambiguously — so clarity ≥ 0.9 *correlates* with lower octave-error risk. The 0.9 gate (D-03) is the first line of defense: low-clarity frames (where MPM is unsure and octave errors concentrate) are emitted as `null` and excluded from the voiced-frame denominator. **The ceiling is computed over voiced (clarity ≥ 0.9) frames only.** `[CITED: McLeod paper + pitchy README clarity semantics]`

### SC3 — Steady-tone tracking via clarity gate alone (no smoothing)
SC3 says a 10s steady tone shows "no sustained dropouts or large jumps." D-07 forbids smoothing in Phase 2. These are reconciled by: **a pure 10s sine at e.g. 261Hz yields clarity ≥ 0.9 on essentially every window** → the gate emits a pitch every ~46ms → no dropouts. The "large jumps" clause refers to gross misreads, which on a pure sine are near-absent above the clarity gate. SC3's automated check (in `pitch-corpus.test.ts`): generate a 10s pure sine, run offline, assert the fraction of `null` results < e.g. 5% AND no voiced frame deviates > ±50 cents from truth. Octave-jump *suppression* on real (harmonic-rich, noisy) voice remains a Phase 3 VIS-04 concern.

### Validation sample corpus (D-05/D-06) — concrete recommendation

| Corpus | Source | Frequencies | Purpose | CI-runnable? |
|--------|--------|-------------|---------|--------------|
| **Pure-tone steady** | synthesized (`makeSine`) | 80, 261.63 (C4), 523.25 (C5), 1046.50 (C6) — covers bass floor, mid, soprano ceiling | SC2 octave-error rate + SC3 steady-tone gap check | ✅ Yes (deterministic) |
| **Sweep** | synthesized (linear chirp via `makeSweep`) | 80 → 1100 Hz over ~5s | SC2 continuity across the full range (no octave locks at crossover points) | ✅ Yes |
| **Silence / noise** | synthesized (zeros; low-amp white noise) | — | Clarity gate emits `null` throughout (no ghost pitches) | ✅ Yes |
| **Real-voice melody (D-06)** | recorded, committed (WAV, Git LFS if large) | C4→D4→E4→F4→G4, each 2s steady | Regression: replay same voice across algorithm changes | ⚠️ Needs WAV fixture + decoder; treat as Wave-1 stretch if WAV tooling isn't ready in Wave 0 |

**Real-voice corpus (D-06) implementation note:** Reading a WAV into a `Float32Array` in vitest/node requires a tiny WAV decoder (e.g. parse the 44-byte header, read PCM samples). Options: (a) commit a small helper `loadWav(path) → Float32Array` (no dep, ~20 lines), or (b) use a minimal lib. **Recommend (a)** — hand-roll the parser for 16-bit mono PCM WAV (the format the recorder produces), unit-test it, avoid a new dependency. If the real-voice recording isn't available in Wave 0, ship the three synthesized corpora as the SC2 gate and add the real-voice corpus as a Wave-1 task. `[ASSUMED: the team can produce/commit a mono 16-bit WAV. If unavailable, SC2 is still provable on synthesized tones alone per D-05.]`

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `ScriptProcessorNode` (`onaudioprocess` on main thread) | `AudioWorklet` (audio render thread) | Deprecated in Web Audio spec years ago; universal browser support since ~2020 | Phase 1 already uses AudioWorklet. Phase 2 consumes its output — never add a ScriptProcessorNode. |
| FFT-bin peak-picking for pitch | Time-domain MPM/YIN (`pitchy`/`pitchfinder`) | Long-standing DSP consensus | FFT bins have poor low-freq resolution and octave-error on harmonics. MPM is the standard for monophonic voice tuners. |
| Main-thread detection (Phase 2) | AudioWorklet-internal detection (Phase 3) | This project's D-01 two-phase plan | Phase 2 deliberately validates the algorithm on the main thread first; Phase 3 migrates the hot path. Not a regression — a staged de-risking. |
| pitchy v3 (CommonJS-compatible) | pitchy v4 (pure ESM) | v4 release | ESM-only; works in Vite without config. Project is already ESM (`"type": "module"`). |

**Deprecated/outdated for this project:**
- `AnalyserNode` polling for the detector input — superseded by the project's AudioWorklet decision (Conflict C-1).
- `setInterval` render/detect loop — superseded by rAF (CF-05).
- Hardcoded 44100 — superseded by reading `ctx.sampleRate` (CF-03/CLAUDE.md).

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | MPM compute (`pitchy.findPitch` on 2048 floats) is sub-millisecond even on low-spec devices. | Latency Budget | If compute is e.g. 5–10ms on a weak phone, the steady-state budget tightens but stays < 100ms (fill+rAF still dominate). Probe empirically on the lowest-spec target device (STATE.md concern). |
| A2 | rAF runs at ~60Hz (16.7ms cadence) on the target devices. | Latency Budget | Low-spec devices / backgrounded tabs throttle rAF to ~1Hz. Mitigated by Phase 1's `visibilitychange → releaseMic` (no detection runs while hidden). For foreground low-spec, the budget still holds because fill time dominates. |
| A3 | The octave-error ceilings (synth < 5%; ≥95% within ±50 cents) are defensible INITIAL targets. | Validation Architecture / SC2 | If too strict, the corpus test fails on a correct detector; if too loose, a broken detector passes. Treat as initial values; re-tune after D-05 real-voice calibration. Flag for user confirmation. |
| A4 | Real-voice WAV fixtures (D-06) can be produced and committed in mono 16-bit PCM; a hand-rolled ~20-line WAV decoder suffices. | Validation Architecture / corpus | If unavailable, SC2 is still provable on synthesized tones alone (D-05). Real-voice regression becomes a Wave-1 stretch task. |
| A5 | The 0.9 clarity threshold (D-03) keeps a 10s pure sine voiced throughout (SC3). | SC3 | If pure sines somehow dip below 0.9 clarity at window edges, SC3's "no sustained dropouts" would fail. Low risk on clean sines (high periodicity → high clarity); the corpus test will surface it immediately. |

**Note on provenance:** The pitchy API, package versions, and legitimacy were verified via tools this session (HIGH confidence). The MPM theory (octave errors as dominant error mode, clarity as voiced/unvoiced metric) is `[CITED]` from McLeod's primary paper (MEDIUM→HIGH). The latency figures and ceilings are `[ASSUMED]` engineering estimates that need empirical confirmation on a real device (LOW until probed).

## Open Questions (RESOLVED)

1. **Exact octave-error ceiling on REAL voice (vs synthesized).** SC2's gate runs on synthesized pure tones (D-05). Real harmonic-rich voice will have a higher octave-error rate. Should the plan define a *separate* (looser) ceiling for the D-06 real-voice regression corpus, or only gate on synthesized tones?
   - What we know: D-05 mandates both; SC2 text says "预录人声样本" (pre-recorded vocal samples).
   - What's unclear: whether the pass/fail GATE is on synth, real-voice, or both.
   - Recommendation: **Gate on synthesized (deterministic, defensible); treat real-voice as a regression baseline** (record the number, don't hard-fail on it until Phase 3 smoothing exists). Flag for user/planner.
   - **RESOLVED:** Gate on synthesized (the SC2 pass/fail ceiling lives in `tests/pitch-corpus.test.ts` per Plan 02-02 Task 2); real-voice is treated as a regression baseline recorded qualitatively in the Plan 02-02 Task 4 human-verify checkpoint (D-05/D-06), NOT a hard CI gate.

2. **Should the DOM "user-visible proof" (Specifics: "C4 · 262Hz · ✓") live in Phase 2 or Phase 3?** CONTEXT.md "Specifics" suggests it as Phase 2's proof-of-life upgrade over the RMS bar. But VIS-02 (note-name display) is mapped to Phase 3.
   - Recommendation: A *minimal* Hz-only text readout is a reasonable Phase 2 proof (proves "the app hears your pitch"). The note-name + octave + checkmark (VIS-02) is Phase 3. Keep Phase 2's DOM to the bare minimum that proves SC1.
   - **RESOLVED:** Phase 2 ships a bare Hz-only text readout (`src/ui/pitch-readout.ts`, `${pitch.toFixed(1)} Hz`, placeholder `—` on null) per Plan 02-02 Task 3; note-name + octave + checkmark is deferred to Phase 3 VIS-02. Plan 02-02 Task 3 acceptance criterion `grep -ciE 'noteName|frequencyToNoteName' src/ui/pitch-readout.ts == 0` enforces this boundary.

3. **Ring buffer vs simple frame-concat — is the zero-alloc optimization premature?** A `Float32Array(2048)` + `set()` per detection is ~8KB allocated every ~46ms (~175 allocs/sec) — modern V8 handles this trivially. The ring buffer is cleaner but adds a module + tests.
   - Recommendation: Build the ring buffer anyway — it's the right shape for Phase 3's AudioWorklet migration (the same logic moves into the worklet), and the unit tests are cheap. But do not over-engineer it (no overlap-window support — that's deferred).
   - **RESOLVED:** Build the ring buffer. Implemented as `src/audio/pitch/ring-buffer.ts` in Plan 02-01 (RingBuffer with `append`/`isFull`/`snapshotInto`/`clear`); consumed by `PitchDetectorEngine` in Plan 02-02 Task 1. No overlap-window support (deferred).

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node.js | vitest, build | ✓ | 24.12.0 | — |
| npm | install pitchy | ✓ | 11.6.2 | — |
| vitest | all Phase 2 tests | ✓ | ^4.1.9 (devDep) | — |
| Vite | dev server, `?url` imports (worklet test) | ✓ | ^8.1.0 (devDep) | — |
| TypeScript | type safety | ✓ | ~6.0.3 (devDep) | — |
| `pitchy` | MPM detector | ✗ (not yet installed) | 4.1.0 (verified on registry) | — (install in Wave 0) |
| `OfflineAudioContext` (Node) | optional worklet→engine integration test | ⚠️ runtime-dependent | — | `describe.skipIf` guard (Phase 1 pattern); pure-detector tests don't need it |
| Microphone + real device | SC4 latency probe, real-voice smoke | ⚠️ manual | — | Synthesized corpus covers SC1–SC3 in CI; SC4 needs a real device |

**Missing dependencies with no fallback:**
- `pitchy@4.1.0` — must `npm install` in Wave 0 (single new package; legitimacy OK).

**Missing dependencies with fallback:**
- `OfflineAudioContext` in Node — only needed for an optional real-AudioWorklet integration test; pure-detector tests (the SC1/SC2/SC3 gate) run without it. Reuse Phase 1's `describe.skipIf` pattern.

## Security Domain

> `security_enforcement: true` (config). Phase 2 adds a pure-compute DSP module with no new trust boundary, no network, no storage, no user input parsing. ASVS relevance is minimal.

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | no | N/A — no auth in Phase 2 |
| V3 Session Management | no | N/A |
| V4 Access Control | no | N/A |
| V5 Input Validation | **yes (minimal)** | The detector's input is a `FrameMessage` already validated by Phase 1's `isFrameMessage` guard (`frame-types.ts`) at the worklet→main-thread trust boundary. Phase 2 consumes already-guarded data. No new untrusted input. `[VERIFIED: src/audio/frame-types.ts isFrameMessage]` |
| V6 Cryptography | no | N/A — no crypto |
| V7 Error Handling | yes (minimal) | `findPitch` can throw on wrong input length (Pitfall 2); the rAF tick must not crash the app on a single bad frame. Wrap the detect call defensively (or guarantee buffer length by construction). |
| V8 Data Protection | yes (privacy, inherited) | Phase 2 emits `(Hz, clarity, time)` only — **no raw audio leaves the detector.** Consistent with PROJECT.md "音频不离设备" and Phase 1's T-01-02 ("Do NOT log raw audio samples"). The `performance.now()` latency probe must not log audio samples. |

### Known Threat Patterns for the Web-Audio-DSP stack

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Worklet → main-thread message spoofing | Tampering | Phase 1's `isFrameMessage` guard at `port.onmessage` (already in place). Phase 2's `push(frame)` receives only guarded frames. |
| Raw-audio leakage via logs | Information Disclosure | Never `console.log(frame.samples)` or `console.log(window2048)`. Log only derived `(Hz, clarity)` values. (Phase 1 precedent.) |
| rAF crash on a thrown detection | Denial of Service | Guarantee `findPitch` input length by construction (pre-allocated `Float32Array(windowSize)` + ring-buffer `isFull` check). A thrown detect must not kill the rAF loop. |

*Phase 2 introduces no new external packages beyond the validated `pitchy`, no network calls, no storage. The security posture is inherited from Phase 1.*

## Sources

### Primary (HIGH confidence)
- **pitchy npm README + GitHub README** — `PitchDetector.forFloat32Array(inputLength)`, `findPitch(input, sampleRate) → [pitch, clarity]`, input-length requirement, ESM-only. `[CITED: https://www.npmjs.com/package/pitchy + https://github.com/ianprime0509/pitchy]`
- **`npm view pitchy version`** → 4.1.0; **`npm view pitchfinder version`** → 2.3.4. `[VERIFIED: npm registry]`
- **`gsd-tools query package-legitimacy check`** → both OK, no postinstall, real source repos. `[VERIFIED]`
- **Project source (Phase 1):** `src/audio/frame-types.ts`, `src/audio/audio-pipeline.ts`, `src/audio/rms.ts`, `src/main.ts`, `tests/rms.test.ts`, `tests/worklet-offline.test.ts`, `vitest.config.ts`. `[VERIFIED: read this session]`
- **Project decisions:** `.claude/CLAUDE.md` (Recommended Stack, What NOT to Use, Version Compatibility, Sources), `.planning/phases/02-pitch-detection-algorithm/02-CONTEXT.md` (D-01..D-08, CF-01..CF-05). `[VERIFIED: read this session]`

### Secondary (MEDIUM confidence)
- **McLeod & Wyvill, "A Smarter Way to Find Pitch"** (University of Otago) — MPM algorithm, clarity as voiced/unvoiced metric, "wrong octave" as dominant error mode. `[CITED: http://www.cs.otago.ac.nz/tartini/papers/A_Smarter_Way_to_Find_Pitch.pdf]`
- **Emergent Mind — Unified Pitch Detection Metric** — Octave Accuracy (OA) as a standard metric. `[CITED: emergentmind.com/topics/unified-pitch-detection-metric]`
- **NIME 2014, "Low-Latency Audio Pitch Tracking"** — 2048-sample window error/latency tradeoff data point (4.8% error, 46ms). `[CITED: nime.org/proceedings/2014/]`

### Tertiary (LOW confidence — needs empirical confirmation)
- Sub-ms MPM compute on 2048 floats (pitchy design goal; not benchmarked this session) — see Assumption A1.
- 60Hz rAF assumption on low-spec devices — see Assumption A2.
- Octave-error ceilings (5% synth / 95%-within-±50-cents) — engineering estimates — see Assumption A3.

## Metadata

**Confidence breakdown:**
- Standard stack: **HIGH** — pitchy 4.1.0 verified on registry + legitimacy OK + API confirmed via two official README mirrors. Only one new package; alternative (pitchfinder) explicitly deferred.
- Architecture: **HIGH** — D-01..D-08 fully specify the design; this research fills implementation details (ring buffer, rAF coexistence) consistent with Phase 1 patterns already in the codebase.
- API specifics: **HIGH** — `forFloat32Array` / `findPitch` / `[pitch, clarity]` tuple verified.
- Latency budget: **MEDIUM** — decomposition is sound but compute figure is ASSUMED until probed on a real device.
- Octave-error ceiling: **MEDIUM** — metric definition is well-grounded (McLeod paper); the specific 5%/95% numbers are engineering estimates needing real-voice calibration.

**Research date:** 2026-06-30
**Valid until:** 2026-07-30 (30 days — stable domain; pitchy API and MPM theory do not move fast. Re-verify pitchy version if planning after this date.)

## RESEARCH COMPLETE

**Phase:** 2 - 音高检测算法（Pitch-Detection Algorithm）
**Confidence:** HIGH

### Key Findings
- **pitchy 4.1.0 API verified** (`forFloat32Array` → `findPitch` → `[pitch, clarity]`); legitimacy OK, no postinstall, ESM-only, single dep `fft.js`. Planner can `npm install pitchy@4.1.0` with no `checkpoint:human-verify`.
- **2048 samples is correct for MPM over 80–1100 Hz** (time-domain autocorrelation needs ~2–3 periods → 3.7 periods at 80Hz; the Ircam F₀ formula that would rule out 80Hz applies to FFT-bin methods, NOT MPM). 46ms fill latency is inside the 100ms budget with ~33ms headroom on first detection.
- **Two conflicts surfaced for the planner:** (C-1) CLAUDE.md's "AnalyserNode MVP" pattern vs CONTEXT.md D-01/D-02 — CONTEXT wins, do NOT add an AnalyserNode; (C-2) SC3 mentions "时间平滑" but D-07 defers all smoothing to Phase 3 VIS-04 — the clarity gate alone satisfies SC3 on a steady tone.
- **Test harness already exists** — Phase 1's `tests/worklet-offline.test.ts` (OfflineAudioContext + `describe.skipIf`) and `tests/rms.test.ts` (pure-fn DSP with `toBeCloseTo(.,6)`) are the exact patterns. Phase 2's detector is EASIER to test (consumes `Float32Array` directly, no Web Audio needed for the core tests).
- **Octave-error metric defined:** rate = octave-error frames / voiced frames; defensible initial ceilings (synth < 5%, ≥95% within ±50 cents) flagged as `[ASSUMED]` for user confirmation. Ceiling computed over clarity≥0.9 (voiced) frames only — the gate (D-03) is the first line of defense.

### File Created
`K:\code\github\Self-Made-Singer\.planning\phases\02-pitch-detection-algorithm\02-RESEARCH.md`

### Confidence Assessment
| Area | Level | Reason |
|------|-------|--------|
| Standard Stack | HIGH | pitchy 4.1.0 verified on npm registry + legitimacy OK + API confirmed via official README mirrors |
| Architecture | HIGH | D-01..D-08 fully specify design; fills details consistent with Phase 1 code patterns read this session |
| Pitfalls | HIGH | Sourced from CLAUDE.md gotchas + McLeod paper + Phase 1 code; all 6 pitfalls grounded in specific evidence |
| Latency Budget | MEDIUM | Decomposition sound; MPM compute figure ASSUMED (sub-ms) until probed on a real device |
| Validation / SC2 ceiling | MEDIUM | Metric well-grounded (McLeod); specific 5%/95% numbers are engineering estimates |

### Open Questions (RESOLVED)
1. Should the SC2 pass/fail GATE run on synthesized tones only, with real-voice as a regression baseline? (Recommended: yes.) — **RESOLVED:** yes; SC2 gate is synth-only in `tests/pitch-corpus.test.ts` (Plan 02-02 Task 2); real-voice is a qualitative baseline in the Plan 02-02 Task 4 checkpoint.
2. How much DOM proof-of-life belongs in Phase 2 vs Phase 3 VIS-02? (Recommended: Hz-only text in Phase 2; note-name+octave in Phase 3.) — **RESOLVED:** Hz-only `PitchReadout` in Plan 02-02 Task 3; note-name/octave deferred to Phase 3 VIS-02.
3. Octave-error ceilings (5% synth / 95% within ±50 cents) need user confirmation before becoming locked gates. — **RESOLVED:** adopted as named constants (`OCTAVE_ERROR_RATE_CEILING = 0.05`, `WITHIN_50_CENTS_FLOOR = 0.95`) in Plan 02-02 Task 2, flagged ASSUMED (A3) for re-tune after D-05/D-06 real-voice calibration.

### Ready for Planning
Research complete. Planner can now create PLAN.md files. The two conflicts (C-1, C-2) and the three open questions should be resolved or explicitly carried into the plan.
