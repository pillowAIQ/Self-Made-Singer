---
phase: 03-visualization-feedback
verified: 2026-07-04T16:40:00Z
status: passed
score: 5/5 must-haves verified
behavior_unverified: 0
overrides_applied: 0
---

# Phase 3: 可视化与反馈（Visualization + Feedback）Verification Report

**Phase Goal:** 用户唱歌时，能实时在屏幕上看到自己音高的滚动曲线、当前唱到的音名（如 C4、F#5）、与目标音的对比（准/偏高/偏低用颜色区分），并能播放参考音辅助找准——MVP 成功标准「实时音高可视化跑起来」在此阶段对用户变得可见。

**Verified:** 2026-07-04T16:40:00Z
**Status:** passed
**Re-verification:** No — initial verification

## Goal Achievement

### Observable Truths (Roadmap Success Criteria)

| # | Truth (SC) | Status | Evidence |
|---|------------|--------|----------|
| 1 | Canvas + requestAnimationFrame 实时滚动绘制音高曲线（从主线程外的环形缓冲读取，不阻塞音频处理），流畅无卡顿 | ✓ VERIFIED | `src/ui/pitch-curve.ts` 中的 `PitchCurve` 类；`src/main.ts:248-249` 在 rAF tick 的 while-drain 之后调用 `buffer.snapshotInto(snapBuf, nowTime)` + `pitchCurve.redraw(...)`；`PitchResultBuffer`（`src/audio/pitch/pitch-result-buffer.ts`，cap=512, windowSeconds=10）作为主线程环形缓冲；音频捕获在 AudioWorklet（`rms-source-processor.ts`）中离主线程运行，rAF tick 仅读取已 push 的帧——音频路径不被阻塞。Task 4 真机签收（用户在 PC + 麦克风上确认曲线可滚动显示）记录于 `03-02-SUMMARY.md` 的「Human Verification Result」。 |
| 2 | 实时显示当前唱到的音名与八度（如 C4、F#5） | ✓ VERIFIED | `src/ui/pitch-readout.ts:69-76` `setPitch` 用 `frequencyToNoteName(result.pitch)` + `result.pitch.toFixed(1)` 组装 `${noteName} · ${hz} Hz`（如 `A4 · 440.0 Hz`）；`onResult` 回调（`src/main.ts:316`）同步写入。tests/pitch-readout.test.ts 8 cases green。 |
| 3 | 用户可触发参考音播放（Web Audio 振荡器） | ✓ VERIFIED | `src/ui/reference-tone.ts` `ReferenceToneControl` 用 `ctx.createOscillator()` + `ctx.createGain()`（lines 141-142），`osc.type = 'sine'`（line 143），`index.html:79` 的 `<button id="reference-toggle">` + `src/main.ts:566-588` `wireReferenceToneControls` 绑定 click → `play(selectedNote)` / `stop()`。23 个 reference-tone 测试 cases green。 |
| 4 | 目标音高存在时叠加目标线 + 颜色区分准/偏高/偏低，反馈先经八度误差剔除（VIS-04） | ✓ VERIFIED | 目标线：`pitch-curve.ts:242-261` `#drawTargetLine`（仅当 `#targetHz !== null`）；颜色：`pitch-curve.ts:318-348` 每段 `centsToColor(centsOffTarget(pitch, targetHz))`（D-06 绿/蓝/橙）。八度剔除：`src/main.ts:314-315` `onResult` 内 `suppressor.process(r)` 先于 `buffer.append(suppressed)`（Pitfall 8 ordering），`OctaveSuppressor`（`src/audio/pitch/octave-suppressor.ts`）复用 Phase 2 `isOctaveError`。tests/pitch-curve.test.ts 与 tests/octave-suppressor.test.ts 全 green。 |
| 5 | 静音/噪声场景下可视化无明显鬼点/抖动（Phase 2 门控 + 本阶段平滑） | ✓ VERIFIED | 静音→Phase 2 0.9 clarity gate 产 null→`buffer.append(null)`→`snapshotInto` 保留 null 为 gap marker→`PitchCurve` 在 null 处 `stroke()+beginPath()` 断开（D-04，`pitch-curve.ts:307-317`）。Task 4 真机签收：用户在 PC + 麦克风上确认静音/噪声场景无鬼点/抖动，仅报告「曲线只在右边一部分」——经诊断这是 D-03 10s 绝对时间窗口的设计性后果（T<10s 时曲线占右 T/10；满 10s 后开始向左滚动），用户在了解后选择保留 D-03 设计不变。无鬼点/抖动问题报告。 |

**Score:** 5/5 truths verified (0 present-behavior-unverified)

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `src/audio/pitch/octave-suppressor.ts` | OctaveSuppressor class，rolling median-of-5，复用 Phase 2 isOctaveError，null 直通不污染窗口 | ✓ VERIFIED | 175 行；`process`+`reset`+`median` helper；`DEFAULT_WINDOW_SIZE=5`、`DEFAULT_TOLERANCE=0.02`；line 110 `if (r === null) return null;`；line 126 `isOctaveError(r.pitch, ref, this.#tol)`；line 142 推 raw r.pitch（让 median 在真跳跃时漂移）。tests: 184 行 14 cases green。 |
| `src/audio/pitch/pitch-result-buffer.ts` | Fixed-capacity ring（cap=512, windowSeconds=10）；append O(1)；snapshotInto 时间淘汰；null 作为 gap marker 保留 | ✓ VERIFIED | 194 行；`DEFAULT_WINDOW_SECONDS=10`、`DEFAULT_CAPACITY=512`；line 95-99 `append` 用 `#write = (#write+1) % #cap`；line 147 null 直通 survivor；line 149 `nowTime - entry.time < windowSeconds` 边界保留；line 154 截断到 out.length。tests: 172 行 green。 |
| `src/ui/piano-roll.ts` | Pure-fn Hz↔MIDI↔Y log2 mapping；C3 bottom / C6 top；等距半音 | ✓ VERIFIED | 175 行，零导入；`midiToHz`、`hzToMidi`、`freqToY`（line 132 `height * (1 - t)` 反转）、`midiToY`、`pianoRollLabels`。tests: 159 行 16 cases green。 |
| `src/ui/feedback-color.ts` | D-06 颜色边界（±10 含 → 绿；方向色保持到 ±100）；三色互异 | ✓ VERIFIED | 82 行，零导入；`COLOR_IN_TUNE='#22c55e'`、`COLOR_SHARP='#3b82f6'`、`COLOR_FLAT='#f59e0b'`、`COLOR_NEUTRAL='#e5e7eb'`；`centsToColor` line 64 `cents >= -10 && cents <= 10`。tests: 113 行 17 cases green。 |
| `src/ui/pitch-readout.ts` (modified) | setPitch 升级为 `${noteName} · ${hz} Hz`；签名不变；textContent only；保留 '—' placeholder | ✓ VERIFIED | 83 行；line 41 `import { frequencyToNoteName }`；line 70-75 setPitch 用 textContent 写入 `${noteName} · ${result.pitch.toFixed(1)} Hz`；line 71 PLACEHOLDER '—'；签名 `setPitch(result: PitchResult \| null): void` 不变。`grep -ciE 'innerHTML' == 0` ✓。tests: 90 行 8 cases green。 |
| `src/ui/pitch-curve.ts` | Canvas driver；右→左滚动；D-04 null 断开；D-05 目标线；D-06 段色；HiDPI | ✓ VERIFIED | 354 行；`PitchCurveOptions`+`class PitchCurve`；`redraw`、`reset`、`setTarget`、`resize`；`#drawPianoRollGrid`（line 200，`Math.floor(l.y)+0.5` Pitfall 5）、`#drawTargetLine`（line 242，`if (#targetHz===null) return`）、`#drawPitchCurve`（line 277，null 闭合 sub-path + 颜色过渡 sub-path break）。tests: 285 行 9 cases green，D-04 null-gap 双 stroke 断言通过。 |
| `src/ui/reference-tone.ts` | Click-free sine；osc→gain→destination ONLY；fresh osc per play；setTargetAtTime fade | ✓ VERIFIED | 236 行；`noteNameToHz` regex `/^([A-G])(#\|b)?(-?\d)$/`；`play`（line 135）`stopInternal(false)` → 创建 fresh osc+gain → `osc.type='sine'` → `osc.connect(gain)` → `gain.connect(this.#ctx.destination)` → `setTargetAtTime(volume, now, 0.015)`；`stopInternal` line 213 `osc.stop(now + STOP_TAIL)`。tests: 297 行 23 cases green（含 Pitfall 2 拓扑断言、Pitfall 4 fade 断言、round-trip）。 |
| `src/audio/audio-pipeline.ts` (modified) | AudioPipelineHandle 加 readonly ctx: AudioContext | ✓ VERIFIED | line 38-57 `AudioPipelineHandle` 接口含 `readonly ctx: AudioContext`；line 154 return literal `return { sampleRate, ctx, frameQueue, stream }`。ReleaseHooks 未动。 |
| `src/main.ts` (modified) | 构造 4 个 Phase 3 组件；onResult suppressor→buffer 顺序；release T-02-07；handle.ctx 用 | ✓ VERIFIED | line 304-354 构造 4 组件；line 314-315 Pitfall 8 ordering；line 247 `handle.ctx.currentTime` 作为 redraw 时间轴；line 351 `new ReferenceToneControl(handle.ctx, ...)`；line 424-441 release path resets 在 createIdleState 之前。 |
| `index.html` (modified) | canvas + reference-tone controls | ✓ VERIFIED | line 65 `<canvas id="pitch-curve">`；line 75-80 `<div id="reference-tone-controls">` 含 `<div id="note-selector">` + `<button id="reference-toggle" disabled>播放参考音</button>`。 |
| `tests/pitch-curve.test.ts` | VIS-01/VIS-03 mock-ctx assertions | ✓ VERIFIED | 285 行；覆盖 constructor、reset、empty/single/many voiced、D-04 null-gap（line 212）、D-05/D-06 target line + per-segment color（line 226）、resize HiDPI（line 255）。 |
| `tests/reference-tone.test.ts` | VIS-05 MockAudioContext assertions | ✓ VERIFIED | 297 行；覆盖 noteNameToHz（含 round-trip + accidentals + 拒绝）、play 拓扑 + fade、stop fade + osc.stop tail、one-shot osc 生命周期、idempotency、setVolume clamp + live、reset。 |

### Key Link Verification

| From | To | Via | Status | Details |
|------|-----|-----|--------|---------|
| main.ts startRafLoop tick | PitchResultBuffer + PitchCurve | `engine.push(frame)` → `onResult` 同步触发 → `suppressor.process(r)` → `buffer.append(suppressed)`；while-drain 后 `buffer.snapshotInto(snapBuf, nowTime)` + `pitchCurve.redraw(snapBuf.slice(0,n), nowTime)` | ✓ WIRED | main.ts:237 (push), 314-315 (suppress+append), 248-249 (snapshot+redraw)。同一 rAF tick，无第二 rAF。 |
| main.ts startCapture | Phase 3 component construction | `new OctaveSuppressor()` / `new PitchResultBuffer()` / `new PitchCurve(...)` / `new ReferenceToneControl(handle.ctx, hz => pitchCurve.setTarget(hz))` | ✓ WIRED | main.ts:304-354。handle.ctx 复用 Phase 1 AudioContext（planner decision）。 |
| main.ts releaseMicKeepCaptureFlag | Phase 3 reset ordering (T-02-07) | `referenceTone?.reset()` → `pitchCurve?.reset()` → `suppressor?.reset()` → `buffer?.clear()` → `engine?.reset()` → `state = createIdleState()` | ✓ WIRED | main.ts:424-441。referenceTone 第一（其 reset 发布 onTargetChange(null) 路由到 pitchCurve.setTarget(null)，必须命中仍活的 pitchCurve）；全部 resets 在 createIdleState 之前。 |
| ReferenceToneControl.onTargetChange | PitchCurve.setTarget (D-05) | `new ReferenceToneControl(handle.ctx, hz => pitchCurve.setTarget(hz))` | ✓ WIRED | main.ts:351-353。play 发布 hz → 目标线 + 段色；stop/reset 发布 null → 清目标线。 |
| PitchCurve drawing helpers | Plan 01 pure fns | `import { freqToY, pianoRollLabels } from './piano-roll'` + `import { centsToColor, COLOR_NEUTRAL } from './feedback-color'` + `import { centsOffTarget } from '../audio/pitch/pitch-utils'` | ✓ WIRED | pitch-curve.ts:44-47。零新算法 math。 |
| index.html #pitch-curve / #reference-toggle / #note-selector | main.ts wireReferenceToneControls + startCapture | `getElements()` 抓取三个 DOM 元素；startCapture 用 `els.pitchCanvas.getContext('2d', { alpha: false })`；wireUi 调用 `wireReferenceToneControls(els)` | ✓ WIRED | main.ts:154-156, 333-343, 529-589, 614。 |

### Data-Flow Trace (Level 4)

| Artifact | Data Variable | Source | Produces Real Data | Status |
|----------|---------------|--------|--------------------|----|
| `PitchCurve.redraw(visible, nowTime)` | `visible: ReadonlyArray<PitchResult \| null>` | `buffer.snapshotInto(snapBuf, nowTime)` 在 main.ts:248；`snapBuf` 在 main.ts:306 预分配 | ✓ 实时数据 | `buffer` 在 `onResult` 回调内接收 `suppressed`（来自 `suppressor.process(r)`，`r` 来自 `PitchDetectorEngine.push` 同步触发）；`r` 来自 Phase 2 MPM 检测器对 audio frame 的真实分析（非静态/空）。FOLLOWING |
| `PitchReadout.setPitch(result)` | `result: PitchResult \| null` | `onResult` 回调（main.ts:316）传入 `suppressed` | ✓ 实时数据 | 同上源。FOLLOWING |
| `ReferenceToneControl.play(noteName)` | `osc.frequency.value = freq` | `noteNameToHz(noteName)` 解析（reference-tone.ts:140） | ✓ 实时数据 | 用户点击 note button → `selectedNote` → `play(selectedNote)`；非 hardcoded。FOLLOWING |
| `PitchCurve.#targetHz` | `#targetHz: number \| null` | `setTarget(hz)` 由 ReferenceToneControl 的 `onTargetChange` 回调驱动 | ✓ 实时数据 | play→440Hz；stop/reset→null。FOLLOWING |

无 HOLLOW_PROP / STATIC / DISCONNECTED。

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Full suite passes | `npm test` | 211 passed \| 5 skipped (15 test files passed + 1 skipped) | ✓ PASS |
| Production build succeeds | `npm run build` | tsc strict + vite build → 27 modules transformed, 27.25 kB JS / 11.23 kB gzip | ✓ PASS |
| No forbidden patterns in code (AnalyserNode/ScriptProcessorNode/setInterval/Worker/SVG/D3/PixiJS/WebGL/exponentialRampToValueAtTime) | `grep -nE '...' src/` | 仅 comment-level 匹配（如 `// AnalyserNode` 警告性注释），无实际代码使用 | ✓ PASS |
| 单一 rAF loop（无第二个） | `grep -n 'requestAnimationFrame' src/main.ts` | main.ts 仅 line 250 + 252（startRafLoop 的递归 + 首次启动）；其他文件仅注释引用 | ✓ PASS |
| innerHTML 全无 | `grep -n 'innerHTML' src/` | no matches | ✓ PASS |
| 无 hardcoded 采样率 (CF-04) | `grep -nE '44100\|48000\|sampleRate\s*=\s*\d' src/` | 仅注释（`// never hardcode 44100`）；实际代码读 `ctx.sampleRate` | ✓ PASS |

Step 7b：SC1「流畅无卡顿」与 SC5「静音/噪声无鬼点/抖动」属运行时观察行为——已由 Task 4 真机签收（用户在 PC + 麦克风上确认；记录于 `03-02-SUMMARY.md` 的「Human Verification Result」），按 phase_3_context 指示不再标 human_needed。

### Probe Execution

Step 7c：Phase 3 无 `scripts/*/tests/probe-*.sh` 探针；自动化探针即 `npm test` + `npm run build`（已在 Behavioral Spot-Checks 列出）。

### Requirements Coverage

| Requirement | Source Plan | Description | Status | Evidence |
|-------------|------------|-------------|--------|----------|
| VIS-01 | 03-01, 03-02 | Canvas + requestAnimationFrame 实时滚动绘制用户音高曲线（从主线程外的环形缓冲读取，不阻塞音频） | ✓ SATISFIED | PitchCurve + PitchResultBuffer；main.ts 单一 rAF tick 内 snapshot+redraw；音频在 AudioWorklet 离主线程。 |
| VIS-02 | 03-01 | 实时显示当前唱到的音名与八度（如 C4、F#5） | ✓ SATISFIED | PitchReadout.setPitch 显示 `${noteName} · ${hz} Hz`；复用 Phase 2 frequencyToNoteName。 |
| VIS-03 | 03-01, 03-02 | 在音高曲线上叠加目标音高线，并用颜色区分「准了 / 偏高 / 偏低」 | ✓ SATISFIED | PitchCurve 目标线（D-05）+ 段色（D-06 三色 hex 锁定）。 |
| VIS-04 | 03-01, 03-02 | 在把检测结果用于反馈之前，先做八度误差剔除 | ✓ SATISFIED | OctaveSuppressor 在 main.ts:314 `onResult` 内先于 `buffer.append`；复用 Phase 2 isOctaveError。 |
| VIS-05 | 03-02 | 用户可触发参考音播放（Web Audio 振荡器），辅助找准目标音高 | ✓ SATISFIED | ReferenceToneControl（OscillatorNode+GainNode，sine）；index.html UI；main.ts 绑定。 |

无 ORPHANED 需求（REQUIREMENTS.md Phase 3 列出 VIS-01..05，全部被 Plan 03-01/03-02 frontmatter `requirements` 字段认领并验证）。

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
|------|------|---------|----------|--------|
| src/ui/pitch-readout.ts | 22, 43-44, 52, 67, 78 | "placeholder" / "fixed-interval timer" 字面提及 | ℹ️ Info | 全部为 JSDoc/注释引用合法的 '—' UI placeholder（D-04 设计）或 CF-05 禁用项的警告性说明；非 stub。`PLACEHOLDER = '—'` 是 D-04 设计的合法常量，测试断言其行为。 |
| src/ui/level-bar.ts | 8 | "setInterval" 字面提及 | ℹ️ Info | 注释 "never use setInterval — CF-05"，非代码使用。 |
| src/audio/audio-pipeline.ts | 104 | "44100" 字面提及 | ℹ️ Info | 注释 "// never hardcode 44100"，实际代码读 `ctx.sampleRate`。 |
| src/audio/pitch/pitch-engine.ts | 23, 25, 72 | "44100" / "48000" 字面提及 | ℹ️ Info | 全部为警告性注释；实际从 handle.sampleRate 读取。 |
| src/audio/worklets/rms-source-processor.ts | 16 | "AnalyserNode" 字面提及 | ℹ️ Info | 注释 "there is NO AnalyserNode fallback path"，确认禁用项未引入。 |
| src/ui/pitch-curve.ts | 8 | "fixed-interval timer" 字面提及 | ℹ️ Info | 注释 "NEVER uses a fixed-interval timer"，确认禁用项未引入。 |
| src/ui/reference-tone.ts | 14 | "exponential ramp-to-zero API is a spec error" | ℹ️ Info | 注释警告禁用 API；实际用 setTargetAtTime。 |

🛑 Blocker / ⚠️ Warning：无。所有匹配均为注释中的禁用项警告或合法 UI placeholder 常量，无 stub 代码。Debt-marker 门：无未引用的 TBD/FIXME/XXX/TODO/HACK 标记。

### Human Verification Required

无新增人工验证项。SC1（流畅性）与 SC5（静音/噪声无鬼点/抖动）属运行时观察行为，已由用户在 Task 4（blocking checkpoint:human-verify）于真机 PC + 麦克风上签收，结果记录于 `.planning/phases/03-visualization-feedback/03-02-SUMMARY.md` 的「Human Verification Result」节。用户报告的唯一观察（曲线只占右侧一部分）经编排者诊断为 D-03 10s 绝对时间窗口的数学后果（T<10s 时占右 T/10；满 10s 后开始向左滚动），用户在了解后选择保留 D-03 设计不变——非 bug，非鬼点/抖动。phase_3_context 明确指示：SC5 已签收，不应再标 human_needed。

### Gaps Summary

无 gap。Phase 3 目标——让用户在唱歌时实时看到滚动音高曲线、当前音名、目标对比（颜色区分）、并能播放参考音——已端到端实现并真机签收。

**自动化证据：**
- `npm test`：211 passed | 5 skipped，覆盖 Plan 01 的 5 个 pure/stateful 模块与 Plan 02 的 2 个 integration 模块（共 7 个新测试文件 + 1 个升级），外加 Phase 1/2 的全部回归测试。
- `npm run build`：tsc strict + vite build clean，27 modules transformed。
- `npx tsc --noEmit`：隐式包含于 `npm run build` 的 `tsc &&` 前置——strict 通过。

**关键 wiring 验证（goal-backward 第三层）：**
- Pitfall 8 ordering（`main.ts:314` suppressor.process < `main.ts:315` buffer.append，同一回调内）——VIS-04 反馈前八度剔除的真实连接。
- T-02-07 reset ordering（`main.ts:424-441` referenceTone → pitchCurve → suppressor → buffer → engine → createIdleState）——release 路径状态不泄漏。
- AudioPipelineHandle.ctx 暴露（`audio-pipeline.ts:49` + `:154` return literal）——Phase 3 复用 Phase 1 AudioContext 生命周期（planner decision）。
- 单一 rAF loop（main.ts:250, 252 仅）+ 零 setInterval + 零 AnalyserNode——CF-06 与 CLAUDE.md "What NOT to Use" 守住。
- ReferenceToneControl 拓扑隔离（osc → gain → ctx.destination ONLY，reference-tone.ts:147-148）——Pitfall 2 防反馈啸叫。

**Goal 因果链（goal-backward 第四层数据流）：**
mic → AudioWorklet（off-main-thread）→ frameQueue → rAF tick while-drain → engine.push(frame) → onResult 同步 → suppressor.process → buffer.append → snapshotInto → pitchCurve.redraw → Canvas。真实数据全程流动，无静态/hardcoded/empty 中断。

**真机签收：** Task 4 阻塞 checkpoint 已被用户「approved」（记录于 03-02-SUMMARY.md），覆盖 SC1 流畅性、SC5 静音/噪声、VIS-01..05 视觉冒烟、D-06 三色、参考音 click-free 启停、release path。

**Deferred（已在 Plan SUMMARY 明示，非 Phase 3 gap）：** ExerciseMode/TargetProvider/ScoringStrategy（Phase 4）、localStorage 持久化（Phase 5）、AudioWorklet-internal MPM 迁移（Phase 6 触发器 D-12）、iOS Safari 加固（Phase 6）、OffscreenCanvas+Worker 渲染迁移（仅当实测主线程 jank）。

Phase 3 目标 100% 达成。MVP 成功标准「实时音高可视化跑起来」对用户可见——可进入 Phase 4。

---

_Verified: 2026-07-04T16:40:00Z_
_Verifier: Claude (gsd-verifier)_
