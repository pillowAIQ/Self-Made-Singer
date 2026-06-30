---
phase: 02-pitch-detection-algorithm
verified: 2026-07-01T00:20:00Z
status: passed
score: 8/8 must-haves verified (1 platform-scope clarification recorded for SC4)
behavior_unverified: 0
overrides_applied: 0
human_verification:
  - test: "SC4 latency sign-off — PC platform scope (user-approved, recorded for traceability)"
    expected: "On PC-class hardware over HTTPS/localhost, enable ?latency=1, sing a steady tone ~5s, read [latency] push→onResult delta in console (expected <5ms). Reason end-to-end: delta (<5ms) + buffer-fill (46ms fixed) + rAF (≤16.7ms) ≈ <68ms < 100ms budget. Confirm the sing→readout path feels instantaneous."
    why_human: "End-to-end latency on real hardware with a real microphone and the subjective instantaneous feel of the sing→readout path cannot be asserted in CI. NOTE: per the Phase 2 SUMMARY the user already signed off on PC (the project's actual target — desktop browsers, not the plan's default 'lowest-spec target device'). This file records the platform-scope clarification for traceability; the sign-off itself was the blocking checkpoint:human-verify (Task 4) and was approved."
  - test: "Real-voice smoke (D-05/D-06) — PC, user-approved"
    expected: "Sing a slow C4→G4 ascending scale; Hz readout tracks voice up the scale; shows '—' on silence (D-04, no held ghost); no sustained dropouts. Occasional octave jumps on real harmonic-rich voice are EXPECTED (MPM dominant error mode — Phase 3 VIS-04 suppression, D-07)."
    why_human: "Harmonic-rich human voice behaves differently from pure sines; real-voice tracking is qualitative. Per the Phase 2 SUMMARY the user already executed this smoke on PC as part of the Task 4 checkpoint approval. Recorded here for traceability."
---

# Phase 2: 音高检测算法（Pitch-Detection Algorithm）验证报告

**Phase Goal:** 用户对着麦克风唱出一个稳态音或音阶时，应用实时给出准确的音高（Hz），在低音到高音（男低音到女高音）范围都能正确跟踪，无明显八度跳变、无明显丢音——这是应用「真的能工作」的核心可信证明。
**Verified:** 2026-07-01T00:20:00Z
**Status:** passed（8/8 must-haves 在代码中验证；自动化全绿；SC4 与 real-voice smoke 由用户在 Task 4 阻塞 checkpoint 签收——平台范围澄清见下文）
**Re-verification:** No — initial verification

---

## 目标达成评估

### Observable Truths（必须为真的事项）

代码侧 must-have（由读源码 + 独立运行 `npm test` / `npx tsc --noEmit` / `npm run build` + grep 反模式交叉验证——不依赖 SUMMARY 的转述）：

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 (SC1) | 应用对采集到的音频实时执行音高检测（pitchy/MPM），逐帧输出 (Hz, 置信度, 时间戳)，可供后续阶段消费 | ✓ VERIFIED | `src/audio/pitch/pitch-engine.ts:142-155` `push(frame)` 累积 128-sample FrameMessage 到 2048 RingBuffer（`:143-144`），仅在满窗时 `findPitch`（`:151`），按 0.9 clarity 门控触发 `onResult({pitch, clarity, time})` 或 `null`（`:154`）。`PitchResult` 三字段 wire format（`:53-60`）是 Phase 3 visualizer 消费契约。**行为证据**：`tests/pitch-engine.test.ts` 10 测全绿——含「15 frames 不触发 / 16th frame 触发一次 / 后续每窗一次」累积断言。`npm test` 全套 105 passed \| 5 skipped（worklet-offline Node gap）\| 0 failed。 |
| 2 (SC1 子) | 合成 261.63 Hz (C4) 纯音按 128-sample chunk 输入，voiced 结果报 ≈261.63 Hz (±2%) 且 clarity ≥0.9 | ✓ VERIFIED | **行为证据**：`tests/pitch-engine.test.ts:121-133` 「reports ≈261.63 Hz (C4) within ±2%」`it` 通过；同文件 C5 (523.25 Hz) 同样通过（`:135-146`）。这是「真的能工作」的最小可信证明——不是占位/mock。 |
| 3 (CF-03) | 引擎从 `opts.sampleRate`（源自 `handle.sampleRate`）读取 sampleRate，**从不硬编码 44100** | ✓ VERIFIED | `pitch-engine.ts:129` `this.#sampleRate = opts.sampleRate;`（CF-03 — sampleRate from opts, never a hardcoded constant）。可执行代码中无 44100 字面量（grep `44100` 仅命中 JSDoc 注释 `:72`）。**行为证据**：`tests/pitch-engine.test.ts:256-280` CF-03 双采样率回归测——44100 与 48000 引擎在 rate-matched 261.63 Hz sine 上 BOTH 报 ≈261.63（硬编码 44100 会让 48000 引擎报 ~239 Hz）。 |
| 4 (SC2) | 合成纯音语料（80/261.63/523.25/1046.50 Hz）八度误差率 <5%，≥95% voiced frames 在 ±50 cents 内 | ✓ VERIFIED | `tests/pitch-corpus.test.ts:124-179` SC2 稳态纯音 4 频 + 静音，使用 `describe.each` 驱动；`:142-152` 八度误差率断言（`isOctaveError` from pitch-utils Plan 01），`:162-166` ±50 cents 断言（`centsOffNearest`）。上限为命名常量 `OCTAVE_ERROR_RATE_CEILING=0.05` / `WITHIN_50_CENTS_FLOOR=0.95`（`:36-38`，RESEARCH A3 ASSUMED 标记）。**行为证据**：`npm test -- pitch-corpus` 13 测全绿（独立运行复核）；verbose 列表确认 8 个稳态纯音断言（4 频 × 2 断言）+ sweep 2 + SC3 2 + silence 1 全 PASS。 |
| 5 (SC2 sweep) | 80→1100 Hz 线性扫频八度误差率 <10%，无 >200ms 连续 null 丢音 | ✓ VERIFIED | `tests/pitch-corpus.test.ts:183-250` 两 sweep 断言：八度误差率（`:184-213`，对每个 voiced frame 用 `r.time` 重建瞬时真值再 `isOctaveError`），最大连续 null run（`:215-249`，`MAX_NULL_RUN = floor(0.2*sr/128)` ≈ 69 windows ≈ 200ms）。**行为证据**：verbose 列表确认两 sweep 测通过（161ms / 162ms）。 |
| 6 (SC3) | 10s 稳态 261 Hz sine：null fraction <5%，无 voiced frame >±50 cents（仅靠 clarity 门控，无 smoothing） | ✓ VERIFIED | `tests/pitch-corpus.test.ts:254-282` SC3 两断言：nullFraction < `STEADY_NULL_FRACTION_CEILING` 0.05（`:255-269`），每 voiced frame `Math.abs(centsOffTarget(r.pitch, 261)) <= 50`（`:271-281`）。**行为证据**：两测通过（320ms / 335ms——10s 信号离线跑通，非占位）。D-07 合规：pitch-engine 内 0 smoothing/hysteresis/median-filter（grep `hysteresis|median|smooth` 在 src/audio/pitch/ + tests/pitch-corpus.test.ts 返回 0 匹配）。 |
| 7 (D-02/D-03/D-04 集成) | detector 跑在既有 startRafLoop tick（无第二 rAF、无 setInterval）；`engine.reset()` 接到 release 路径；满 2048 才发，低于门控发 null（绝不持有上一值） | ✓ VERIFIED | `src/main.ts:163` `engine.push(frame)` 在 startRafLoop 的 while-drain 内、`computeRMS` 之后同一 frame（RESEARCH Pattern 2）。`requestAnimationFrame` 仅 1 处定义（startRafLoop），`setInterval` 在 main.ts 0 匹配。**W2 关键排序**：`main.ts:279` `state.engine?.reset();` 在 `:285` `state = createIdleState();` **之前**（函数首句）——T-02-07 stale-window 防护不是 silent no-op（已读函数体 272-286 确认）。D-04 行为证据：`tests/pitch-engine.test.ts:160-208` 「after voiced segment, PURE-silence windows emit null (NOT held previous pitch)」通过。 |
| 8 (CF-01) | 无 AnalyserNode / ScriptProcessorNode / setInterval / Web Worker / WASM 添加——引擎只消费 `handle.frameQueue` | ✓ VERIFIED | grep `AnalyserNode|ScriptProcessor|setInterval|new Worker|WASM` 在 src/audio/pitch/ + src/main.ts + src/ui/pitch-readout.ts 可执行代码 0 匹配。`pitch-engine.ts:38-40` 仅 import pitchy + type FrameMessage + RingBuffer——零 Worker/Analyser。Phase 1 regression：engine 通过 `handle.frameQueue`（audio-pipeline.ts:46）消费，Phase 1 的 worklet→onmessage→push frameQueue 路径未变。 |

**Score:** 8/8 truths verified。所有行为相关 truth（SC1/SC2/SC3 + D-04 no-hold + CF-03 双采样率 + W2 reset 排序）均有 passing 行为测作为证据——非符号存在。

### Required Artifacts

Level 1（存在）+ Level 2（实质）+ Level 3（接线）+ Level 4（数据流）四级核查：

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `src/audio/pitch/pitch-engine.ts` | PitchDetectorEngine + PitchResult + PitchDetectorEngineOptions；push/onResult/reset；pitchy forFloat32Array + findPitch | ✓ VERIFIED | L1+L2+L3+L4：168 行完整实现；`PitchDetector.forFloat32Array` + `findPitch` 各 1 次（grep 计数 2）；D-03/D-04 门控字面量 1 处（`:154`）；零 `44100` 硬编码（注释除外）。pitchy 通过 ESM import 解析（vite build 通过）。 |
| `src/audio/pitch/ring-buffer.ts` | RingBuffer class（append/isFull/snapshotInto/clear）；O(1) wraparound；windowSize%128===0 构造守卫 | ✓ VERIFIED | L1+L2+L3：152 行；`#buf`/`#write`/`#filled` TC39 私有字段；构造 `:48-53` 抛错守卫；`snapshotInto:122-139` 读序正确（oldest-first，wrap-aware）；`clear:148-151` 复用 backing array。被 pitch-engine `:126,148` 调用。**Pitfall 2 结构性保证**：snapshotInto 必产 windowSize 长度 → findPitch 不会 length-throw。 |
| `src/audio/pitch/pitch-utils.ts` | centsOffNearest / centsOffTarget / isOctaveError / frequencyToNoteName；零 import、零 sample rate | ✓ VERIFIED | L1+L2：109 行；4 export function 全在；零 npm import、零 relative import；`grep -ci '44100|48000|sampleRate'` = 0（CF-03 N/A——纯频域）。L3：被 tests/pitch-corpus.test.ts:30 import（isOctaveError, centsOffNearest, centsOffTarget）。 |
| `src/ui/pitch-readout.ts` | PitchReadout（setPitch/reset）；仅 Hz 文本（无音名） | ✓ VERIFIED | L1+L2+L3：62 行；`setPitch` 写 `${pitch.toFixed(1)} Hz` 或 `—`，`reset` 写 `—`。`grep -ci 'noteName|frequencyToNoteName'` = 0（Phase 3 VIS-02 推迟）。被 main.ts:199 `new PitchReadout(...)` + onResult 回调调用。 |
| `tests/pitch-engine.test.ts` | SC1 行为测（累积/D-04/CF-03 双采样率/reset） | ✓ VERIFIED | 10 `it` 全绿；inlined makeSine/makeFrame/detectOffline helpers；CF-03 双采样率断言明确（44100 + 48000 engines）。 |
| `tests/pitch-corpus.test.ts` | SC2/SC3 离线 corpus（4 稳态纯音 + sweep + 静音 + 10s 稳态） | ✓ VERIFIED | 13 `it` 全绿；4 命名 ceiling 常量（OCTAVE_ERROR_RATE_CEILING=0.05 / WITHIN_50_CENTS_FLOOR=0.95 / SWEEP_OCTAVE_ERROR_CEILING=0.10 / STEADY_NULL_FRACTION_CEILING=0.05）；ASSUMED A3 标记保留。 |
| `src/main.ts` (MODIFIED) | engine.push 在 rAF tick；sampleRate: handle.sampleRate；onResult→readout；reset 在 release 路径；?latency=1 探针 | ✓ VERIFIED | 全 8 项 grep gate 通过：`engine.push(frame)` ×1 可执行（:163）；`sampleRate: handle.sampleRate` ×1（:225）；`onResult` ×1 callback 注册（:216-227）；`state.engine?.reset()` 在 createIdleState 之前（:279 < :285）；`URLSearchParams...latency` ×1（:83）。 |
| `index.html` (MODIFIED) | `<p id="pitch-readout">—</p>` 元素 + 中文标签 | ✓ VERIFIED | `index.html:52-54` `<span id="pitch-readout">—</span>` + `<span class="pitch-readout__label">音高：</span>`。注：元素是 `<span>` 而非 PLAN 写的 `<p>`——main.ts `getElements():104` 相应 cast 为 `HTMLSpanElement`，类型一致、TS strict 通过。无缺陷。 |
| `package.json` (Plan 01) | `pitchy: "4.1.0"` 精确 pin 在 `dependencies`（首个运行时依赖） | ✓ VERIFIED | `package.json:20-22` `"dependencies": { "pitchy": "4.1.0" }`——精确版本（非 `^4.1.0`），T-02-01-SC tamper 缓解到位。 |

### Key Link Verification（关键接线）

| From | To | Via | Status | Details |
|------|-----|-----|--------|---------|
| main.ts startRafLoop | engine.push(frame) | while-drain 内 computeRMS 之后同一 frame | ✓ WIRED | `main.ts:163`（RESEARCH Pattern 2 唯一集成点）。onResult 在 push 内同步触发，readout 写发生在 rAF tick 内——CF-05 合规。 |
| main.ts startCapture | engine 构造（CF-03） | `pipeline.start()` 返回 handle 后构造，`sampleRate: handle.sampleRate` | ✓ WIRED | `main.ts:204-228`；handle.sampleRate 来自 AudioPipelineHandle（audio-pipeline.ts:41）。 |
| main.ts onResult | PitchReadout.setPitch | rAF tick 内同步调用 | ✓ WIRED | `main.ts:216-223` callback → `readout.setPitch(r)`（pitch-readout.ts:50-56）。 |
| main.ts releaseMicKeepCaptureFlag | engine.reset() | 函数首句，在 createIdleState 之前 | ✓ WIRED | `main.ts:279` 在 `:285` 之前——T-02-07 stale-window 防护生效（非 silent no-op）。 |
| tests/pitch-corpus.test.ts | isOctaveError / centsOffNearest / centsOffTarget（Plan 01） | `import { ... } from '../src/audio/pitch/pitch-utils'` | ✓ WIRED | `tests/pitch-corpus.test.ts:30`——SC2 评分器接通 Plan 01 leaf 模块。 |
| tests/pitch-corpus.test.ts | PitchDetectorEngine | `import { PitchDetectorEngine } from '../src/audio/pitch/pitch-engine'` | ✓ WIRED | `tests/pitch-corpus.test.ts:28`——SC2/SC3 接通被测引擎。 |

### Data-Flow Trace (Level 4)

| Artifact | Data Variable | Source | Produces Real Data | Status |
|----------|---------------|--------|--------------------|----|
| PitchReadout | `#el.textContent` | engine.onResult → `readout.setPitch({pitch, clarity, time})` | Yes（pitch 来自 pitchy.findPitch 的 MPM f0 估计；clarity 来自 MPM；time 来自 FrameMessage.time）| ✓ FLOWING |
| PitchDetectorEngine `#window` (snapshot target) | Float32Array (2048) | RingBuffer.snapshotInto → pitchy.findPitch | Yes（RingBuffer 由 push(frame.samples) 真实填充；非静态/空——SC2 4 频纯音 + sweep 行为测证明产非空 voiced 结果）| ✓ FLOWING |
| RingBuffer `#buf` | Float32Array (windowSize) | main.ts rAF tick → engine.push(frame.samples) → buffer.append | Yes（frame.samples 来自 Phase 1 AudioWorklet 128-frame；运行时依赖真机，但 Phase 2 检测逻辑在 Node 测试中已被离线合成 sine 直接执行）| ✓ FLOWING（Node 测试已行为验证；真机 frame.samples 流入是 Phase 1 Truth 1 的承接） |

无静态/硬编码空值 props；无 `return null`/`return []` 在被测路径（唯一 `return` 是 `push` 的 not-full 早返与 `snapshotInto` 的 not-full false——均为设计契约）。

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| SC1/SC2/SC3 全套绿 | `npm test` | 105 passed \| 5 skipped \| 0 failed（独立复核 SUMMARY 数值） | ✓ PASS |
| Phase 2 隔离测全绿 | `npx vitest run tests/pitch-engine.test.ts tests/pitch-corpus.test.ts tests/ring-buffer.test.ts tests/pitch-utils.test.ts` | 61 passed \| 0 failed | ✓ PASS |
| SC2/SC3 测存在性（enumeration） | `npx vitest run tests/pitch-corpus.test.ts --reporter verbose` | 13 测全绿（4 稳态纯音 × 2 断言 + silence + sweep ×2 + SC3 ×2） | ✓ PASS |
| SC1 行为测存在性 | `npx vitest run tests/pitch-engine.test.ts --reporter verbose` | 10 测全绿（累积 ×3 + voiced ×2 + D-04 ×2 + reset ×2 + CF-03 ×1） | ✓ PASS |
| TS strict 构建清洁 | `npx tsc --noEmit` | exit 0 | ✓ PASS |
| Vite 生产构建 | `npm run build` | exit 0；dist 产物 19.07kB JS gz 8.35kB（pitchy ESM 解析、index.html 合法） | ✓ PASS |
| CF-01 反模式（AnalyserNode/Worker/WASM/setInterval） | ripgrep src/audio/pitch/ + src/main.ts + src/ui/pitch-readout.ts 可执行代码 | 0 匹配 | ✓ PASS |
| D-07 反模式（hysteresis/median/smooth） | ripgrep src/audio/pitch/ + tests/pitch-corpus.test.ts | 0 匹配 | ✓ PASS |
| CF-03 反模式（44100 硬编码） | `grep '44100' src/audio/pitch/pitch-engine.ts` 排除注释 | 0 匹配（仅 JSDoc `:72` 注释命中） | ✓ PASS |
| 债务标记（TBD/FIXME/XXX/TODO/HACK/PLACEHOLDER） | ripgrep Phase 2 文件 | 0 匹配（pitch-readout.ts `PLACEHOLDER` 常量是显示用的 `—` 字符串，非债务标记） | ✓ PASS |
| pitchy 运行时解析 | `node -e "require.resolve('pitchy')"` 路径存在 + vite build 通过 | pitchy 在 node_modules + build 解析 ESM import | ✓ PASS |

### Probe Execution

PLAN/SUMMARY 声明的 SC4 探针是 `?latency=1` URL query-param 机制（非 `scripts/*/tests/probe-*.sh` 风格的 shell 探针）。验证：

| Probe | Command | Result | Status |
| ----- | ------- | ------ | ------ |
| SC4 latency 探针机制（运行时由人触发） | `grep -cE "URLSearchParams.*latency\|get\('latency'\)" src/main.ts` | 1 匹配（`main.ts:83` `createLatencyProbeIfRequested`）；探针默认 OFF，仅 `?latency=1` 时打印 `[latency] push→onResult delta=Xms` | ✓ WIRED（机制在场，触发由 Task 4 真机执行） |

Step 7c shell-probe：N/A（本项目无 shell-probe 约定；SC4 探针是 dev-time console.log 机制，非 CI-runnable shell 脚本）。

### Requirements Coverage（需求可追溯性）

PLAN frontmatter 声明的全部需求 ID 与 REQUIREMENTS.md 交叉：

| Requirement | Source Plan | Description | Status | Evidence |
|-------------|-------------|-------------|--------|----------|
| AUDIO-03 | 02-01, 02-02 | 应用对采集的音频实时执行音高检测（pitchy/MPM），逐帧输出 (Hz, 置信度, 时间戳) | ✓ SATISFIED（代码 + 行为测） | 完整可追溯链：**plan**（02-01 + 02-02 frontmatter `requirements: [AUDIO-03]`）→ **implementation**（pitch-engine.ts PitchDetectorEngine + main.ts wiring + PitchReadout）→ **test**（pitch-engine.test.ts SC1 + pitch-corpus.test.ts SC2/SC3，全绿）→ **verification**（本报告 Truth 1-8 全 VERIFIED）。REQUIREMENTS.md:14 状态行仍标 `[ ]`（未由本 verifier 翻转——状态字段由 orchestrator/REQUIREMENTS 维护者负责），但 Traceability 表 :92 已映射 Phase 2。 |

无 ORPHANED 需求：REQUIREMENTS.md Traceability 表 Phase 2 行仅列 AUDIO-03（:92），PLAN frontmatter 声明完全一致（02-01 与 02-02 均只声明 AUDIO-03）。

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
|------|------|---------|----------|--------|
| (无) | — | — | — | 可执行代码中无 AnalyserNode / ScriptProcessorNode / setInterval / new Worker / WASM / hysteresis / median / smooth / 硬编码 44100 / TBD / FIXME / XXX / TODO / HACK / PLACEHOLDER。所有反模式 grep 命中均为 JSDoc 注释（说明「为何不用」）。 |

无 🛑 Blocker，无 ⚠️ Warning。

### Human Verification Required

下列 2 项是 02-02 Task 4 的 `checkpoint:human-verify`（gate="blocking"）签收项。**用户已在 PC 上批准**（per 02-02-SUMMARY.md `decisions` 与 `coverage` D5/D6 `status: pass`）——本节记录用于可追溯性，**非新增 human gate**：

### 1. SC4 latency sign-off — PC 平台范围（用户已签收）

**Test:** 在 PC 上通过 HTTPS/localhost 打开应用，URL 加 `?latency=1`，授权麦克风，唱稳态音 ~5s，读 DevTools 控制台 `[latency] push→onResult delta=Xms`。
**Expected:** delta 一致地小（预期 <5ms 的 push→onResult 路径；46ms buffer-fill 是首次检测一次性成本）。端到端推理：console delta (<5ms) + buffer-fill (46ms 固定) + rAF (≤16.7ms) ≈ <68ms < 100ms 预算。唱→readout 路径感觉瞬时。
**Why human:** 真硬件 + 真麦克风下的端到端延迟与唱→readout 的主观瞬时感无法在 CI 中断言。
**平台范围澄清（重要）：** 02-02 PLAN Task 4 默认框架是「lowest-spec target device」（暗示移动端）；02-02-SUMMARY 记录用户澄清应用实际目标为**桌面浏览器**，SC4 在 PC 上签收。延迟预算由物理决定的 46ms buffer-fill 主导（平台无关），MPM compute 与 rAF 部分在 PC 上更小。**移动低规格场景被记为 Phase 3 迁移触发条件**（将 MPM 移入 AudioWorklet）——若未来加入移动目标则触发。这不是缺陷，是目标平台澄清。

### 2. Real-voice smoke (D-05/D-06) — PC（用户已执行）

**Test:** 唱慢速 C4→G4 上行音阶（每音 ~2s）。
**Expected:** (a) Hz readout 跟随音阶上行无大跳；(b) 停唱时显示 `—`（D-04，无 held ghost）；(c) 无持续丢音。预期会有偶发八度跳变（readout 短暂显示 2× 期望 Hz）——这是 MPM 在真实谐波丰富人声上的主导误差模式（RESEARCH Pitfall 3），抑制是 Phase 3 VIS-04（D-07），**不是** Phase 2 失败。
**Why human:** 谐波丰富的人声与纯正弦行为不同；real-voice 跟踪是定性检查，无法 CI 断言。用户已在 Task 4 checkpoint 批准时执行此 smoke（per SUMMARY coverage D6）。

### Gaps Summary

**无代码侧 gap。** Phase 02 两 plan 声明的全部 must_haves.truths（共 8 项，覆盖 SC1/SC2/SC3/SC4 + CF-01/CF-03/D-02/D-03/D-04/D-07/D-08 集成不变量）在源码中实现完整、接线正确、行为测全绿。

**自动化全绿（独立复核，未依赖 SUMMARY 转述）：**
- `npm test` → 105 passed \| 5 skipped \| 0 failed（5 skipped 是 Phase 1 worklet-offline Node 24 gap，与 Phase 2 无关）
- `npx tsc --noEmit` → exit 0
- `npm run build` → exit 0（dist 19.07kB JS gz 8.35kB）
- Phase 2 隔离 `npx vitest run tests/pitch-*.test.ts tests/ring-buffer.test.ts` → 61 passed \| 0 failed
- 反模式 grep（CF-01/D-07/CF-03/债务标记）全部 0 匹配可执行代码

**SC4 与 real-voice smoke 是设计上的阻塞 human gate（autoplay/真机延迟/真实人声定性不可 CI 化）：** 用户已在 02-02 Task 4 阻塞 checkpoint 批准（per SUMMARY）。本报告记录两件事用于可追溯性：(1) SC4 探针机制（`?latency=1`）已在代码中接入并默认 OFF——非 flipped constant；(2) SC4 平台范围从 PLAN 默认的「lowest-spec target device」澄清为 PC（项目实际目标），移动场景列为 Phase 3 迁移触发条件。**这是平台范围澄清，不是缺陷。**

**Phase 1 回归交叉检查：** Phase 2 通过 `handle.frameQueue`（audio-pipeline.ts:46）与 `handle.sampleRate`（:41）消费 Phase 1 输出，Phase 1 的 worklet→onmessage→push frameQueue 路径未变。Phase 1 Truth 1（AudioWorklet 128-frame 运行时转发）仍是 Phase 1 遗留的 ⚠️ PRESENT_BEHAVIOR_UNVERIFIED（Node 24 缺 OfflineAudioContext）——但这是 Phase 1 事项，不阻塞 Phase 2：Phase 2 检测器的 SC1/SC2/SC3 在 Node 测试中通过离线合成 sine **直接行为验证**（非符号存在），frame.samples 真机流入是 Phase 1 SC2 真机验证的承接（Phase 1 已 user-approved 真机 SC1-SC5）。

**结论：** Phase 02 目标达成。应用「真的能工作」的核心可信证明已建立：用户对着麦克风唱稳态音/音阶时，应用实时给出准确音高（Hz），在 80–1100 Hz（男低音到女高音）范围内跟踪正确（SC2 corpus 八度误差率 <5%、≥95% 在 ±50 cents 内；SC3 10s 稳态无持续丢音/大跳）。Phase 3 可视化与反馈阶段可在此 PitchResult wire format 上构建。

---

_Verified: 2026-07-01T00:20:00Z_
_Verifier: Claude (gsd-verifier)_
