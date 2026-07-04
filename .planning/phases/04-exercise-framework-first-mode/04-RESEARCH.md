# Phase 4: 练习框架与首个模式（Exercise Framework + First Mode）- Research

**Researched:** 2026-07-04
**Domain:** 练习框架可插拔接口（TargetProvider / ScoringStrategy / ExerciseMode）+ 首个端到端「音高匹配」模式实现
**Confidence:** HIGH

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions（D-01..D-16，锁定不再讨论）

**玩法形态（Exercise Play Form）**
- **D-01:** 单目标持续音模式。系统给一个恒定目标音（默认 A4 = 440Hz），用户持续跟唱固定时长，实时反馈 + 结束得分。`TargetProvider` 形状 = 恒定频率。
- **D-02:** 目标音由系统固定给出（默认 A4）。不随机、不由用户选。
- **D-03:** 静默匹配 —— 练习进行中不播放参考音，仅显示钢琴卷帘目标线。`TargetProvider` 只供视觉目标，**不耦合** `ReferenceToneControl` / OscillatorNode。Phase 3 自由态参考音功能在非练习时保留。
- **D-04:** 目标线视觉复用 Phase 3 —— 单根虚线目标线（`PitchCurve.setTarget`）+ 曲线逐段绿/蓝/橙（`centsToColor`）。零新渲染代码。

**练习生命周期（Practice Lifecycle）**
- **D-05:** 可选叠加层编排。保留 Phase 1/3「开始/停止」mic toggle 不变；新增独立「开始练习」控件，仅 mic 开启后可用（复用 `referenceToggle` 的 disabled/enabled 模式）。
- **D-06:** 固定时长 10 秒。点「开始练习」后计时 10 秒，到时自动结束 + 出分。状态机简单（running → finished）。
- **D-07:** 中断即作废·不评分。任何中断（用户停 mic / 切后台触发 Phase 1 D-04 `visibilitychange` 释放 / 提前结束）都作废本次练习、不出分。
- **D-08:** 出分后回自由态 + 得分临时显示。10 秒到时：练习结束，显示得分，mic 保持开启、曲线继续自由滚动。用户可再点「开始练习」重练。

**评分模型（Scoring）**
- **D-09:** 主公式 = 准确率% + 分级标签。10 秒练习期内 voiced 帧中 `|centsOffTarget(pitch, targetHz)| ≤ 10` 的占比 → 百分比；映射分级（≥90% 优秀 / ≥70% 良好 / <70% 再练，可调）。复用 `feedback-color` ±10 cents 门 + Phase 2 `centsOffTarget`。
- **D-10:** 实时滚动 + 结束定格。练习中得分实时更新（O(1) 增量累计：维护 `inTuneFrames` / `voicedFrames` 计数），到时定格最终值。不每帧重算缓冲。
- **D-11:** null 不计分母·仅统计 voiced。准确率 = inTune voiced / 总 voiced。静音/换气/噪声（clarity < 0.9 → null）不参与。配最小 voiced 样本门槛防「只唱一下碰巧准」→ 不足则提示采样不足、不出分。
- **D-12:** 分级为反馈参照·无强制过关。不引入连胜/徽章游戏化。

**接口抽象形状（Pluggable Interfaces — EXER-01 / SC2）**
- **D-13:** `TargetProvider` = pull。`getTarget(time): Target | null` —— 给定 wall-clock time（`handle.ctx.currentTime`）返回当前应唱目标。单目标实现恒定返回 A4。不引入新定时器/事件调度。
- **D-14:** `ScoringStrategy` = 流式增量。`onResult(r: PitchResult | null, target: Target)` 每帧增量更新 + `getScore(): { accuracy, grade, voicedFrames, inTuneFrames }`。与 `PitchDetectorEngine.onResult` 同构（同一 rAF tick 内调用）。ScoringStrategy 自带状态、在 `mode.start()` 时构造/重置 → 不依赖 buffer 清空，与可视化解耦。
- **D-15:** `ExerciseMode` 持状态机。接口：`start(startTime)` / `tick(time, latestResult)` / `isFinished(time): boolean` / `getResult(): Score`。`main.ts` rAF tick 只调 `mode.tick` / `mode.isFinished` / `mode.getResult` —— 新增模式不改 `main.ts`。
- **D-16:** 最小接口 + 单实现验证（YAGNI）。只抽 `PitchMatchMode` 实际用到的接口，不为未来模式做投机性抽象。SC2 由 `PitchMatchMode` 这一个真实实现验证。

### Carrying Forward（CF-01..CF-08，上游已锁定）
- **CF-01:** Vite + vanilla TypeScript + 原生 DOM/Canvas + `requestAnimationFrame`，不用 React / 元框架 / `setInterval`。
- **CF-02:** `PitchResult { pitch, clarity, time }` 线格式不变。
- **CF-03:** clarity 0.9 门控 + 低于阈值发 `null`（D-11 null 不计分母的来源）。
- **CF-04:** 不硬编码采样率；wall-clock 用 `handle.ctx.currentTime`（与 `PitchResult.time` 同轴）。
- **CF-05:** AudioWorklet-only 采集架构，无 AnalyserNode 回退。Phase 4 不动采集层。
- **CF-06:** 集成点 = `main.ts` `startRafLoop`，同一 rAF tick 内扩展；`ExerciseMode.tick` / `ScoringStrategy.onResult` 在此 tick 内同步调用，**不新增第二 rAF / 定时器**。
- **CF-07:** 八度剔除层（`OctaveSuppressor`）位于反馈之前 —— 评分消费的是 buffer 中**已剔除**的 `PitchResult`（SC3）。Phase 4 不重复做八度抑制。
- **CF-08:** 中文 UI 字符串规则 ——「开始练习」「结束练习」「准确率」「优秀/良好/再练」用中文；音名/数字/Hz 语言中立。

### Claude's Discretion（架构细节，本 researcher 给出推荐）
- `Target` / `Score` 类型的精确字段形状。
- `ExerciseMode.tick` 的精确签名。
- `ScoringStrategy` 的 `reset()` 时机与 D-11 最小样本门槛阈值。
- 分级门槛初值（90% / 70%）与是否暴露为可配置常量。
- 「开始练习」控件的 DOM 形态（单按钮触发 10 秒练习 + 倒计时读数）。
- 得分显示区的 DOM 形态（固定区域 + 实时滚动与定格）。
- 练习进行中禁用 Phase 3 参考音控件（推荐禁用，D-03 静默匹配语义）。
- 练习态与自由态共用同一 `PitchCurve`（推荐共用，D-04 复用）。
- 练习态 Canvas 不叠加倒计时（MVP 用 DOM 文字读数，复用 `PitchReadout` 模式）。
- 练习开始瞬间 `ScoringStrategy` 重置（不碰 buffer；buffer 可不清空，曲线连续滚动）。

### Deferred Ideas（OUT OF SCOPE，完全忽略）
- 音阶练声模式（v1.x EXER-03）
- 可调难度/容差（v1.x EXER-04）
- 听音复唱模式（v2 ADV-01）
- 用户自选目标音练习（未来扩展）
- 目标音序列/关卡玩法（未来模式扩展）
- 一键重练闭环 + localStorage 持久化（Phase 5 LOOP-01 / PERS-01 / PERS-02）
- 练习历史与成绩查看（v1.x HIST-01）
- 参考音在练习中的辅助（预览式 2 秒提示）
- 过关线/轻量游戏化
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| **EXER-01** | 应用提供可插拔的练习框架接口（ExerciseMode / TargetProvider / ScoringStrategy），使新增模式无需改动核心管线 | `## Architecture Patterns` §接口形状给出精确 TS 接口定义；`## Code Examples` §PitchMatchMode 组合实现；`## Common Pitfalls` §Pitfall 1 守护「main.ts 不为新模式改动」（mode 内部 `if (!running) return` no-op 使 main.ts 无条件调用）；SC2 由 `PitchMatchMode` 单实现验证（D-16） |
| **EXER-02** | 用户可进行「音高匹配」练习模式：系统给出目标音 → 用户跟唱 → 实时对比 → 给出准/偏高/偏低反馈 → 给出得分（端到端可玩） | `## Code Examples` §main.ts 集成给出端到端流程（点「开始练习」→ setTarget(A4) → tick 评分 → isFinished → 出分 → 回自由态）；§ScoreDisplay DOM 类承载实时滚动 + 定格；D-04 复用 Phase 3 视觉反馈（零新渲染） |
</phase_requirements>

## Summary

Phase 4 是**纯组合阶段**：在 Phase 1–3 已建好的「采集 → 检测 → 八度剔除 → 可视化/反馈」管线上叠加一层可插拔的练习框架接口，并用一个端到端可玩的「音高匹配」实现验证该接口（SC2）。本阶段**不安装任何新 npm 包**（D-16 YAGNI；`pitchy`/`vitest` 已就位），**不动采集层**（CF-05），**不新增渲染代码**（D-04 复用 `PitchCurve`），**不引入第二 rAF / 定时器**（CF-06）。所有新代码都是 TypeScript 接口 + 三个实现类（`ConstantTargetProvider` / `AccuracyScorer` / `PitchMatchMode`）+ 两个 DOM 驱动类（`ScoreDisplay` / 倒计时读数）+ `main.ts` 与 `index.html` 的接线扩展。

接口设计的核心洞察：`TargetProvider.getTarget(time)` 的 **pull 形状**与现有 `PitchResultBuffer.snapshotInto(out, nowTime)` 同构 [VERIFIED: codebase — pitch-result-buffer.ts:124]，使未来序列模式（v1.x EXER-03）只需新增 `SequenceTargetProvider` 而接口不变。`ScoringStrategy.onResult(r, target)` 的形状与现有 `PitchDetectorEngine.onResult` 回调同构 [VERIFIED: codebase — pitch-engine.ts:90]，可在同一 rAF tick 的同一 onResult 链内同步调用（CF-06）。`ExerciseMode.tick` 内部组合 provider pull + scorer feed —— **main.ts 只知道 `mode.tick`，不知道 scorer**，这是 EXER-01「新增模式无需改核心管线」的结构保证 [CITED: 04-CONTEXT.md D-15]。

评分数学全部是 O(1) 整数计数 + 一次除法 + 一次 `centsOffTarget`（Phase 2 已实现 [VERIFIED: codebase — pitch-utils.ts:65]），可拆出纯函数 `classifyGrade(accuracy, voicedFrames, minVoiced)` / `isInTune(pitch, targetHz)` 单测。SC3（反馈基于八度剔除后的对比）**由现有架构天然满足**：`OctaveSuppressor` 已位于 `buffer.append` 之前的 onResult 链中 [VERIFIED: codebase — main.ts:314-316]，评分消费同一 post-suppression `PitchResult`，无需 Phase 4 重做。

**Primary recommendation:** 按 `## Code Examples` 的接口签名与 main.ts 集成片段照搬。接口三件套各为一个文件（`target-provider.ts` / `scoring-strategy.ts` / `exercise-mode.ts`），实现类与其接口同文件（D-16 最小接口 + 单实现）。`ScoreDisplay` 镜像 `PitchReadout` 结构。`main.ts` 在 onResult 链 `buffer.append` 之后插 `mode.tick`，在 rAF tick while-drain 之后轮询 `mode.isFinished(nowTime)`。

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| 目标音提供（D-13 pull） | 应用逻辑层（ExerciseMode 内） | — | 纯函数 `getTarget(time)`，无 DOM/音频依赖；恒定实现忽略 time。未来序列实现按 time 查表，仍是纯逻辑 [CITED: 04-CONTEXT.md D-13] |
| 增量评分（D-14 流式） | 应用逻辑层（ExerciseMode 内） | — | O(1) 计数器，无 DOM 依赖；消费 post-suppression `PitchResult`（CF-07）。纯计算可单测 [CITED: 04-CONTEXT.md D-14] |
| 练习状态机（D-15 running/finished） | 应用逻辑层 | — | 持 startTime/duration/running；`tick`/`isFinished`/`getResult` 由 main.ts rAF tick 驱动。无自己的定时器（守 CF-06）[CITED: 04-CONTEXT.md D-15] |
| 实时得分显示（D-10 滚动） | 表示层（DOM） | — | `ScoreDisplay` 类镜像 `PitchReadout`：constructor 存元素、writer 方法、reset [VERIFIED: codebase — pitch-readout.ts] |
| 倒计时读数 | 表示层（DOM） | — | 复用 `PitchReadout` 模式；每 rAF tick 由 `ceil(startTime + duration - nowTime)` 更新 |
| 「开始练习」按钮启用/禁用 | 表示层（DOM） | 应用逻辑层（mode.start 触发） | 复用 `referenceToggle` disabled/enabled 模式 [VERIFIED: codebase — main.ts:369, 464-468] |
| 10s 计时时间源 | 音频层（AudioContext） | — | `handle.ctx.currentTime` —— 与 `PitchResult.time` 同轴（CF-04）。**禁止** `Date.now()` / `setInterval` [CITED: 04-CONTEXT.md CF-04] |
| 目标线渲染（D-04） | 表示层（Canvas，已有） | — | 复用 `PitchCurve.setTarget(hz)`，零新渲染 [VERIFIED: codebase — pitch-curve.ts:145] |
| 八度剔除（SC3） | 应用逻辑层（已有） | — | `OctaveSuppressor` 已在 onResult 链 `buffer.append` 之前，评分输入天然已剔除 [VERIFIED: codebase — main.ts:314-316] |

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| TypeScript | ~6.0.3（已装）[VERIFIED: codebase — package.json:15] | 接口类型 + 实现类 | Phase 4 全部新代码都是 TS 接口/类；不升级 |
| vitest | ^4.1.9（已装）[VERIFIED: codebase — package.json:18] | 评分纯函数 + 接口契约单测 | Vite-native runner，`node` env 默认；评分数学无需 DOM [VERIFIED: codebase — vitest.config.ts] |
| Web Audio API（`AudioContext.currentTime`） | 浏览器原生 [VERIFIED: codebase — audio-pipeline.ts:49] | 10s 计时时间源 | 与 `PitchResult.time` 同轴（CF-04）；`handle.ctx` 已由 Phase 3 暴露 |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| （无新依赖） | — | — | D-16 YAGNI：Phase 4 是纯组合，不引入任何新包 |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| 接口三件套分文件 | 单文件 `exercise.ts` 聚合 | 分文件更清晰（每个接口 + 其单实现同文件，镜像 Phase 3 `feedback-color.ts` / `piano-roll.ts` 纯模块模板 [VERIFIED: codebase]）；聚合省 import 但混杂。**推荐分文件**（与现有 `src/audio/pitch/` 目录对称） |
| `ScoreDisplay` 类 | 直接在 main.ts 写 textContent | 类化复用 `PitchReadout` 的 reset 生命周期模式，T-02-07 release 路径更清晰 [VERIFIED: codebase — main.ts:420-442]。**推荐类化** |

**Installation:**
```bash
# 无需安装 —— Phase 4 是纯 TS 组合，复用已装的 typescript/vitest/pitchy
```

**Version verification:** 已通过 [VERIFIED: codebase — package.json] 确认：typescript ~6.0.3、vitest ^4.1.9、vite ^8.1.0、pitchy 4.1.0。本阶段不新增依赖，无需 `npm view`。

## Package Legitimacy Audit

> Phase 4 **不安装任何外部包**（D-16 YAGNI；纯 TS 组合 Phase 1–3 资产）。Package Legitimacy Gate 协议触发条件「installs external packages」不满足，本节标记为 N/A。

| Package | Registry | Age | Downloads | Source Repo | Verdict | Disposition |
|---------|----------|-----|-----------|-------------|---------|-------------|
| （无新包） | — | — | — | — | — | N/A — Phase 4 零新依赖 |

**Packages removed due to [SLOP] verdict:** none
**Packages flagged as suspicious [SUS]:** none

*本阶段全部声明来自 [VERIFIED: codebase]（已读源码）或 [CITED: project planning docs]（CONTEXT.md/CLAUDE.md 锁定决策）。无任何 [ASSUMED] 声明。*

## Architecture Patterns

### System Architecture Diagram

```
                     ┌─────────────────────────────────────────────────────────┐
                     │                  main.ts startRafLoop tick              │
                     │                                                         │
   AudioWorklet ──── │   while (queue.length): frame = queue.shift()           │
   (Phase 1,         │     │                                                   │
    128-sample       │     ▼                                                   │
    frames)          │   engine.push(frame)  ──【Phase 2 PitchDetectorEngine】  │
                     │     │ onResult fires synchronously (inside push)        │
                     │     ▼                                                   │
                     │   suppressor.process(r)  ──【Phase 3 OctaveSuppressor】 │
                     │     │ post-suppression PitchResult | null (CF-07/SC3)   │
                     │     ├──▶ buffer.append(suppressed)  ──【Phase 3 可视化】 │
                     │     │                                                   │
                     │     ├──▶ mode.tick(r.time, suppressed) ◀── 【Phase 4 NEW】
                     │     │     │                                             │
                     │     │     ▼                                             │
                     │     │   【ExerciseMode】 (state machine)                │
                     │     │     │ if (!running) return  (free-mode no-op)     │
                     │     │     │ target = provider.getTarget(time)           │
                     │     │     │   ──【TargetProvider pull, D-13】           │
                     │     │     │ if (target) scorer.onResult(r, target)      │
                     │     │     │   ──【ScoringStrategy O(1) 增量, D-14】      │
                     │     │     │   voicedFrames++ / inTuneFrames++           │
                     │     │     │   (|centsOffTarget(r.pitch,target.hz)|<=10) │
                     │     │                                                     │
                     │     └──▶ readout.setPitch(suppressed)  ──【Phase 3 DOM】│
                     │                                                         │
                     │   // —— while-drain 结束 ——                              │
                     │                                                         │
                     │   nowTime = handle.ctx.currentTime                      │
                     │     │                                                   │
                     │     ├──▶ if practiceActive:                             │
                     │     │      scoreDisplay.setScore(mode.getResult())  ◀── │
                     │     │      scoreDisplay.setCountdown(...)          【Phase 4】
                     │     │                                                   │
                     │     └──▶ if mode.isFinished(nowTime):           ◀── 【Phase 4】
                     │          finalScore = mode.getResult()  (定格)          │
                     │          scoreDisplay.setScore(finalScore)              │
                     │          mode.reset()  (回自由态, D-08)                  │
                     │          pitchCurve.setTarget(null)  (清目标线)          │
                     │          re-enable reference controls                   │
                     │          practiceActive = false                         │
                     │                                                         │
                     │   n = buffer.snapshotInto(snapBuf, nowTime)             │
                     │   pitchCurve.redraw(snapBuf[0..n], nowTime)  ──【Phase 3】│
                     │                                                         │
                     │   requestAnimationFrame(tick)                           │
                     └─────────────────────────────────────────────────────────┘

  用户点「开始练习」(practiceActive=true):
    mode.start(ctx.currentTime)
      └─ scorer.reset()  (D-14 自带状态, 不碰 buffer)
    pitchCurve.setTarget(440)  (D-04 目标线)
    disable referenceToggle + noteSelector  (D-03 静默匹配)
    scoreDisplay.show() + 倒计时

  用户点「停止」/ 切后台 (visibilitychange):
    releaseMicKeepCaptureFlag()
      ├─ referenceTone.reset()   (Phase 3, 已有)
      ├─ pitchCurve.reset()      (Phase 3, 已有)
      ├─ exerciseMode?.reset()   ◀── 【Phase 4 NEW: 中断作废 D-07】
      ├─ scoreDisplay?.reset()   ◀── 【Phase 4 NEW】
      ├─ suppressor/buffer/engine reset  (已有)
      └─ state = createIdleState()
```

读图要点：
- **数据流入口**：AudioWorklet → frameQueue → rAF tick while-drain → engine.push → onResult 链。Phase 4 在链上 `buffer.append` 之后挂 `mode.tick`。
- **决策点**：mode.tick 内部 `if (!running) return` 守护自由态（EXER-01 关键 —— main.ts 无条件调用，mode 自管状态）；rAF tick 后段 `mode.isFinished(nowTime)` 决定是否结束练习。
- **外部依赖边界**：mode/scorer/provider 是纯逻辑（无 DOM/音频）；ScoreDisplay 是 DOM；时间源唯一来自 `handle.ctx.currentTime`。
- **SC3 路径**：评分与可视化**都消费同一个 post-suppression PitchResult**（suppressor → buffer 与 suppressor → mode.tick 同源）。

### Recommended Project Structure
```
src/
├── exercise/                        # 【Phase 4 NEW】练习框架（可插拔接口 + 单实现）
│   ├── target-provider.ts           # TargetProvider 接口 + ConstantTargetProvider(A4)
│   ├── scoring-strategy.ts          # ScoringStrategy 接口 + AccuracyScorer + 纯函数 classifyGrade/isInTune
│   ├── exercise-mode.ts             # ExerciseMode 接口 + PitchMatchMode(10s 状态机)
│   └── types.ts                     # Target / Score / Grade 共享类型（或入各接口文件）
├── ui/
│   ├── score-display.ts             # 【Phase 4 NEW】ScoreDisplay 类（镜像 PitchReadout）
│   └── （现有 pitch-readout/level-bar/pitch-curve/reference-tone 不动）
├── audio/pitch/                     # 现有，Phase 4 只读不改
│   ├── pitch-engine.ts              # PitchDetectorEngine + PitchResult（评分输入源）
│   ├── pitch-utils.ts               # centsOffTarget（D-09 评分核心，复用）
│   └── octave-suppressor.ts         # OctaveSuppressor（CF-07，评分输入已剔除）
├── main.ts                          # 唯一集成点：onResult 链 + rAF tick 扩展 + startCapture 构造 mode
└── index.html                       # 新增 #practice-toggle + #score-display 元素
tests/
├── scoring-strategy.test.ts         # 【Phase 4 NEW】纯函数 + AccuracyScorer 状态
├── exercise-mode.test.ts            # 【Phase 4 NEW】PitchMatchMode 状态机（start/tick/isFinished/reset）
├── target-provider.test.ts          # 【Phase 4 NEW】ConstantTargetProvider 恒定返回
└── score-display.test.ts            # 【Phase 4 NEW】ScoreDisplay DOM 写入（mock 元素）
```

### Pattern 1: 接口三件套（pull provider + 流式 scorer + 状态机 mode）

**What:** 三个最小接口，每个有一个真实实现验证（D-16 / SC2）。接口形状与现有 Phase 2/3 同构，降低认知负担。

**When to use:** 任何新增练习模式（v1.x EXER-03 音阶、v2 ADV-01 听音复唱）实现 `ExerciseMode` + 选/实现 `TargetProvider` + `ScoringStrategy`，`main.ts` 不变。

**Example:**
```typescript
// src/exercise/types.ts
import type { PitchResult } from '../audio/pitch/pitch-engine';

/** D-13: Target = pull 结果。hz 是评分唯一所需；label 仅供 UI 显示。 */
export interface Target {
  /** 目标频率 Hz。centsOffTarget 唯一需要的字段。 */
  readonly hz: number;
  /** 可选显示标签（如 'A4'）。UI 用，评分逻辑不读。 */
  readonly label?: string;
}

/** D-09/D-12: 分级标签。'采样不足' = voiced 帧低于最小门槛（D-11）。 */
export type Grade = '优秀' | '良好' | '再练' | '采样不足';

/** D-14: getScore() 返回。voicedFrames/inTuneFrames 暴露给 D-11 门槛判定。 */
export interface Score {
  /** 准确率 ∈ [0,1] = inTuneFrames / voicedFrames。voicedFrames=0 时为 0。 */
  readonly accuracy: number;
  /** D-09 分级映射：>=0.90 优秀 / >=0.70 良好 / <0.70 再练 / 采样不足。 */
  readonly grade: Grade;
  /** D-11 分母：练习期内 voiced 帧总数。 */
  readonly voicedFrames: number;
  /** D-11 分子：voiced 帧中 |centsOffTarget| <= 10 的数量。 */
  readonly inTuneFrames: number;
}
```

```typescript
// src/exercise/target-provider.ts
import type { Target } from './types';

/** D-13: pull 接口。给定 wall-clock time 返回当前目标，或 null（无目标）。 */
export interface TargetProvider {
  /**
   * time = handle.ctx.currentTime（与 PitchResult.time 同轴 CF-04）。
   * 与 PitchResultBuffer.snapshotInto(out, nowTime) 同构。
   */
  getTarget(time: number): Target | null;
}

/**
 * D-01/D-02: 恒定目标提供器。getTarget 忽略 time，恒定返回固定 Target。
 * 默认 A4 = 440Hz（ISO 16 标准）。
 */
export class ConstantTargetProvider implements TargetProvider {
  readonly #target: Target;
  constructor(hz: number = 440, label: string = 'A4') {
    this.#target = { hz, label };
  }
  getTarget(_time: number): Target {
    return this.#target;
  }
}
```

```typescript
// src/exercise/scoring-strategy.ts
import type { PitchResult } from '../audio/pitch/pitch-engine';
import { centsOffTarget } from '../audio/pitch/pitch-utils';
import type { Score, Grade } from './types';

/** D-14: 流式增量评分接口。与 PitchDetectorEngine.onResult 回调同构。 */
export interface ScoringStrategy {
  /** 每帧增量更新（O(1)：至多两个整数自增）。target 非 null。 */
  onResult(r: PitchResult | null, target: Target): void;
  /** 当前快照（D-10 实时滚动 + 定格）。 */
  getScore(): Score;
  /** 清零计数器（mode.start() 调用，D-14 自带状态）。 */
  reset(): void;
}

/** D-09 反馈门：复用 Phase 3 centsToColor 的 ±10 边界（inclusive）。 */
const IN_TUNE_CENTS = 10;
/** D-09 分级门槛（可调，D-12 Claude discretion 初值）。 */
const GRADE_EXCELLENT = 0.9;
const GRADE_GOOD = 0.7;
/** D-11 最小 voiced 样本门槛。23 Hz emit 率下 ≈ 0.65s 实唱。可调。 */
const MIN_VOICED_FRAMES = 15;

/**
 * D-14: 准确率评分器。O(1) 增量计数 voicedFrames / inTuneFrames。
 * 消费 post-suppression PitchResult（CF-07/SC3）。null 不计分母（D-11）。
 * 与可视化解耦：不读 PitchResultBuffer（D-14）。
 */
export class AccuracyScorer implements ScoringStrategy {
  #voicedFrames = 0;
  #inTuneFrames = 0;
  readonly #minVoiced: number;

  constructor(minVoiced: number = MIN_VOICED_FRAMES) {
    this.#minVoiced = minVoiced;
  }

  onResult(r: PitchResult | null, target: Target): void {
    // D-11: null（clarity < 0.9）不计分母，不惩罚「没在唱的瞬间」。
    if (r === null) return;
    this.#voicedFrames++;
    // D-09: |centsOffTarget| <= 10 → inTune（边界 inclusive，与 centsToColor 一致）。
    if (isInTune(r.pitch, target.hz)) this.#inTuneFrames++;
  }

  getScore(): Score {
    const accuracy = this.#voicedFrames > 0
      ? this.#inTuneFrames / this.#voicedFrames
      : 0;
    return {
      accuracy,
      grade: classifyGrade(accuracy, this.#voicedFrames, this.#minVoiced),
      voicedFrames: this.#voicedFrames,
      inTuneFrames: this.#inTuneFrames,
    };
  }

  reset(): void {
    this.#voicedFrames = 0;
    this.#inTuneFrames = 0;
  }
}

/** 纯函数：|centsOffTarget(pitch, targetHz)| <= 10（D-09 边界 inclusive）。 */
export function isInTune(pitch: number, targetHz: number): boolean {
  return Math.abs(centsOffTarget(pitch, targetHz)) <= IN_TUNE_CENTS;
}

/** 纯函数：D-09/D-11 分级映射。单测边界 0.90 / 0.70 / minVoiced。 */
export function classifyGrade(
  accuracy: number,
  voicedFrames: number,
  minVoiced: number,
): Grade {
  if (voicedFrames < minVoiced) return '采样不足';
  if (accuracy >= GRADE_EXCELLENT) return '优秀';
  if (accuracy >= GRADE_GOOD) return '良好';
  return '再练';
}
```

```typescript
// src/exercise/exercise-mode.ts
import type { PitchResult } from '../audio/pitch/pitch-engine';
import type { TargetProvider } from './target-provider';
import type { ScoringStrategy } from './scoring-strategy';
import type { Score } from './types';

/** D-15: 练习模式状态机接口。main.ts rAF tick 只调这四个方法。 */
export interface ExerciseMode {
  /** 开始一次练习。重置 scorer + 状态机。startTime = ctx.currentTime。 */
  start(startTime: number): void;
  /** 推进一帧。main.ts 在 onResult 链内调用（CF-06 同 tick）。 */
  tick(time: number, latestResult: PitchResult | null): void;
  /** 练习是否结束（D-06 10s 到时）。main.ts 在 rAF tick 后段轮询。 */
  isFinished(time: number): boolean;
  /** 当前/最终得分快照。 */
  getResult(): Score;
  /** 中断作废 + 清状态（D-07，release 路径调用）。 */
  reset(): void;
}

/** D-06: 固定 10 秒练习时长。 */
const DEFAULT_DURATION_SEC = 10;

/**
 * D-15: 音高匹配模式实现。组合 ConstantTargetProvider + AccuracyScorer。
 * SC2 的真实实现验证（D-16）。持 running/startTime 状态。
 */
export class PitchMatchMode implements ExerciseMode {
  readonly #provider: TargetProvider;
  readonly #scorer: ScoringStrategy;
  readonly #durationSec: number;
  #startTime = 0;
  #running = false;

  constructor(
    provider: TargetProvider,
    scorer: ScoringStrategy,
    durationSec: number = DEFAULT_DURATION_SEC,
  ) {
    this.#provider = provider;
    this.#scorer = scorer;
    this.#durationSec = durationSec;
  }

  start(startTime: number): void {
    this.#scorer.reset();        // D-14: scorer 自带状态，从练习首帧开始计
    this.#startTime = startTime;
    this.#running = true;
    // 不调 buffer.clear() —— D-14 与可视化解耦（曲线连续滚动无断点）。
  }

  tick(time: number, latestResult: PitchResult | null): void {
    // EXER-01 关键：自由态 no-op，main.ts 无条件调用无需条件分支。
    if (!this.#running) return;
    const target = this.#provider.getTarget(time);  // D-13 pull
    if (target === null) return;  // 未来序列模式的间隙；Phase 4 恒定不触发
    this.#scorer.onResult(latestResult, target);     // D-14 O(1) 增量
  }

  isFinished(time: number): boolean {
    if (!this.#running) return false;
    // CF-04: time = handle.ctx.currentTime（与 startTime 同轴）。
    return time - this.#startTime >= this.#durationSec;
  }

  getResult(): Score {
    return this.#scorer.getScore();
  }

  reset(): void {
    this.#running = false;
    this.#startTime = 0;
    this.#scorer.reset();  // D-07 中断作废：清计数器
  }
}
```

### Pattern 2: main.ts onResult 链 + rAF tick 集成（CF-06）

**What:** 在现有 onResult 回调链 `suppress → buffer.append → readout` 上挂 `mode.tick`；在 rAF tick while-drain 后段轮询 `mode.isFinished`。单一 rAF 循环，无第二定时器。

**When to use:** Phase 4 唯一集成方式（CF-06）。

**Example:**
```typescript
// src/main.ts —— startCapture 内 onResult 回调扩展（Pitfall 8 顺序）
const onResult = (r: PitchResult | null): void => {
  // ... 现有 latency probe ...
  const suppressed = suppressor.process(r);   // CF-07: 先剔除
  buffer.append(suppressed);                   // 现有：可视化源
  // 【Phase 4 NEW】mode.tick 消费同一 post-suppression 结果（SC3）
  // 位置：buffer.append 之后、readout 之前（评分与显示解耦，均为 suppressed 消费者）
  if (exerciseMode) exerciseMode.tick(suppressed.time, suppressed);
  readout.setPitch(suppressed);                // 现有：DOM 音名读数
};
```

```typescript
// src/main.ts —— startRafLoop tick 后段扩展（isFinished 轮询 + 实时滚动）
const tick = () => {
  // ... 现有 while-drain（含 mode.tick per result）...
  // ... 现有 levelBar.setLevel ...

  const nowTime = handle.ctx.currentTime;

  // 【Phase 4 NEW】练习态：实时滚动得分 + 倒计时（D-10）
  if (practiceActive && exerciseMode && scoreDisplay) {
    scoreDisplay.setScore(exerciseMode.getResult());
    const remaining = Math.max(
      0, Math.ceil(exerciseModeDuration - (nowTime - practiceStartTime)),
    );
    scoreDisplay.setCountdown(remaining);
  }

  // 【Phase 4 NEW】结束判定（D-06 10s 到时）—— 在 snapshot/redraw 之前
  if (practiceActive && exerciseMode && exerciseMode.isFinished(nowTime)) {
    const finalScore = exerciseMode.getResult();  // 先读定格值
    exerciseMode.reset();                          // 再清状态（回自由态, D-08）
    pitchCurve?.setTarget(null);                   // 清目标线（回自由视觉）
    // 重新启用 Phase 3 参考音控件（D-03 练习中已禁用）
    enableReferenceControls(els);
    if (scoreDisplay) scoreDisplay.setFinal(finalScore);  // 定格显示
    practiceActive = false;
  }

  // 现有 Phase 3：snapshot + redraw（CF-06 同 tick）
  const n = buffer.snapshotInto(snapBuf, nowTime);
  pitchCurve.redraw(snapBuf.slice(0, n), nowTime);
  state.rafId = requestAnimationFrame(tick);
};
```

> **注意：** `getResult()` 必须在 `reset()` **之前**调用——reset 会清零 scorer 计数器。这是 main.ts 集成的精确顺序契约 [CITED: 04-CONTEXT.md D-08/D-14]。

### Pattern 3: 「开始练习」控件 + DOM 驱动类（复用 referenceToggle / PitchReadout 模板）

**What:** 新增 `<button id="practice-toggle" disabled>` 镜像 `referenceToggle` 的 disabled/enabled 模式；新增 `ScoreDisplay` 类镜像 `PitchReadout`（constructor 存元素、writer 方法、reset）。

**When to use:** 任何 Phase 4 新 DOM 元素。

**Example:**
```typescript
// src/ui/score-display.ts —— 镜像 PitchReadout 结构
import type { Score } from '../exercise/types';

const PLACEHOLDER = '—';

export class ScoreDisplay {
  readonly #accuracyEl: HTMLElement;
  readonly #gradeEl: HTMLElement;
  readonly #countdownEl: HTMLElement;

  constructor(accuracyEl: HTMLElement, gradeEl: HTMLElement, countdownEl: HTMLElement) {
    this.#accuracyEl = accuracyEl;
    this.#gradeEl = gradeEl;
    this.#countdownEl = countdownEl;
  }

  /** D-10 实时滚动：每 rAF tick 调用。textContent only（T-03-XSS）。 */
  setScore(score: Score): void {
    const pct = (score.accuracy * 100).toFixed(0);
    this.#accuracyEl.textContent = `准确率：${pct}%`;
    this.#gradeEl.textContent = score.grade;
  }

  /** 倒计时读数。秒数 → 文字。 */
  setCountdown(secondsLeft: number): void {
    this.#countdownEl.textContent = secondsLeft > 0 ? `${secondsLeft}` : '—';
  }

  /** 出分定格（D-08）：与 setScore 相同写入，语义标记。 */
  setFinal(score: Score): void {
    this.setScore(score);
    this.#countdownEl.textContent = '完成';
  }

  /** 释放路径 reset（T-02-07，与 PitchReadout.reset 并列）。 */
  reset(): void {
    this.#accuracyEl.textContent = PLACEHOLDER;
    this.#gradeEl.textContent = PLACEHOLDER;
    this.#countdownEl.textContent = PLACEHOLDER;
  }
}
```

```typescript
// src/main.ts —— 「开始练习」按钮接线（镜像 wireReferenceToneControls）
function startPractice(els, mode, scoreDisplay, pitchCurve): void {
  const startTime = state.handle!.ctx.currentTime;  // CF-04 时间源
  mode.start(startTime);
  pitchCurve.setTarget(440);                  // D-04 目标线（A4）
  disableReferenceControls(els);              // D-03 静默匹配：禁用参考音
  els.practiceToggle.disabled = true;          // 防重复开始
  practiceActive = true;
  practiceStartTime = startTime;
  exerciseModeDuration = 10;                   // D-06
}
// startCapture 内：mic 开启后 els.practiceToggle.disabled = false（镜像 referenceToggle:369）
// resetMic 路径：els.practiceToggle.disabled = true + label reset（镜像 resetReferenceToggleToIdle:464）
```

### Anti-Patterns to Avoid

- **Anti-Pattern: scorer 读 `PitchResultBuffer` 快照计算准确率。** 违反 D-14（流式增量 O(1)）。缓冲是可视化的滚动窗口（10s 滚动 + null 留空 + 容量 512 [VERIFIED: codebase — pitch-result-buffer.ts]），不是评分源。正确：scorer 自维护 `voicedFrames` / `inTuneFrames` 计数器，从 `mode.start` 开始累计。
- **Anti-Pattern: 用 `Date.now()` / `setInterval` 计 10s。** 与 `PitchResult.time` 不同轴，会漂移（CF-04）。正确：`handle.ctx.currentTime`（与 `PitchResult.time` 同一 AudioContext 时钟 [VERIFIED: codebase — audio-pipeline.ts:49]）。
- **Anti-Pattern: main.ts 为新 mode 加 `if (modeType === 'pitchMatch')` 分支。** 直接违反 EXER-01。正确：mode 内部 `if (!running) return` 让 main.ts 无条件调用 `mode.tick` / `mode.isFinished`；新 mode 改 mode 自身，不改 main.ts。
- **Anti-Pattern: `getResult()` 在 `reset()` 之后调用。** reset 清零计数器，得分丢失。正确：main.ts 先 `getResult()` 读定格值，再 `reset()` 回自由态。
- **Anti-Pattern: 练习中允许播放参考音。** 破坏 D-03 静默匹配的训练价值（用户凭内心音高感唱，而非边听边跟）。正确：练习开始时 disable `referenceToggle` + `noteSelector` 按钮，结束/中断时 re-enable。
- **Anti-Pattern: 练习态新建第二个 `PitchCurve` 或在 Canvas 上画倒计时。** 违反 D-04（复用 Phase 3 视觉，零新渲染）。正确：共用同一 `PitchCurve`，练习态只是 `setTarget(440)` 持续；倒计时用 DOM 文字读数。
- **Anti-Pattern: `mode.start()` 调 `buffer.clear()`。** D-14 明确 scorer 与可视化解耦。清缓冲会让曲线出现视觉断点。正确：scorer.reset() 只清自己计数器；buffer 继续滚动（曲线连续）。若 planner 希望练习态曲线「从零开始」，可在 `mode.start()` 调 `buffer.clear()`——这是 CONTEXT.md 列出的 Claude discretion，但**推荐不清**（D-04 复用哲学）。
- **Anti-Pattern: 分级标签在练习中「防抖」不实时变。** D-10 明确实时滚动（与 Phase 3 D-07 逐帧实时哲学一致）。正确：每 rAF tick 读 `getResult()` 写 DOM；分级随百分比变化（优秀/良好/再练 之间会跳变，这是预期行为，不是 bug）。

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| cents 偏差计算 | 自写 `1200 * log2(f/target)` | `centsOffTarget(pitch, targetHz)` [VERIFIED: codebase — pitch-utils.ts:65] | Phase 2 已实现 + 单测覆盖；D-09 直接复用 |
| ±10 inTune 判定 | 自写边界比较 | 复用 `feedback-color.ts` 的 ±10 inclusive 语义 [VERIFIED: codebase — feedback-color.ts:64] | D-09 与 VIS-03 同一门槛；保持单一真相源 |
| 目标线渲染 | 新画 dashed line | `PitchCurve.setTarget(hz)` [VERIFIED: codebase — pitch-curve.ts:145] | D-04 零新渲染；Phase 3 已就位 |
| 八度剔除 | 在 scorer 内重做 median-fold | 消费 `OctaveSuppressor` 输出（已在 onResult 链）[VERIFIED: codebase — main.ts:314] | CF-07/SC3 天然满足；Phase 4 不重复 |
| 时间源 | `Date.now()` / `performance.now()` / `setInterval` | `handle.ctx.currentTime` [VERIFIED: codebase — audio-pipeline.ts:49] | CF-04：与 `PitchResult.time` 同轴 |
| A4 频率常量 | 多处硬编码 440 | `reference-tone.ts` 的 `A4_HZ` 或新建 single source of truth [VERIFIED: codebase — reference-tone.ts:30] | D-02 默认 A4；避免常量漂移 |
| DOM 驱动类 reset 生命周期 | 自写清理顺序 | 镜像 `PitchReadout` / `LevelBar`（constructor 存元素 + writer + reset）[VERIFIED: codebase] | T-02-07 release 顺序一致性 |

**Key insight:** Phase 4 的全部「计算」都是 Phase 2/3 已验证的纯函数（`centsOffTarget`、`centsToColor` 边界、`OctaveSuppressor` 输出）。新代码只是**组合 + 计数 + 状态机**——没有新算法、没有新渲染、没有新 DSP。这正是 D-16 YAGNI 与 CLAUDE.md「ship the simplest thing that visibly works」的体现 [CITED: 04-CONTEXT.md D-16; CLAUDE.md]。

## Common Pitfalls

### Pitfall 1: main.ts 为新练习模式加条件分支（违反 EXER-01）
**What goes wrong:** 新增音阶模式（v1.x EXER-03）时，planner 在 main.ts 写 `if (mode instanceof ScaleMode) { ... }` 分支。
**Why it happens:** 看似「顺手」加模式特化逻辑。
**How to avoid:** `ExerciseMode.tick` 内部 `if (!this.#running) return;` 守护让 main.ts 无条件调用。新模式的差异封在 mode 自身（provider/scorer 组合 + 状态机），main.ts 永远只调 `tick` / `isFinished` / `getResult` / `reset`。Code review 检查：`grep -n 'instanceof.*Mode' src/main.ts` 必须无命中。
**Warning signs:** main.ts 出现任何 `ExerciseMode` 子类名引用。

### Pitfall 2: 用 `Date.now()` / `setInterval` 计 10s（CF-04 违反）
**What goes wrong:** 计时与 `PitchResult.time` 不同轴，10s 到时判定与帧时间戳错位；`setInterval` 漂移导致结束时机不准。
**Why it happens:** 直觉用墙钟。
**How to avoid:** 唯一时间源 `handle.ctx.currentTime`。`mode.start(startTime)` 记 `startTime`；`isFinished(time) = (time - startTime) >= 10`。`startTime` 与 `time` 都来自 `handle.ctx.currentTime`。
**Warning signs:** 任何 `new Date()` / `Date.now()` / `setInterval` 在 exercise/ 目录。

### Pitfall 3: scorer 读 buffer 快照算准确率（D-14 违反 + O(N) 退化）
**What goes wrong:** 每帧 `buffer.snapshotInto` 后遍历算 inTune 占比 → O(N) per frame，且 buffer 是滚动窗口（练习首帧的记录会被滚出）→ 后期得分失真。
**Why it happens:** 误以为 buffer 是评分源。
**How to avoid:** scorer 自维护 `voicedFrames` / `inTuneFrames` 计数器（O(1) 增量），从 `mode.start` 开始累计。buffer 只供 `PitchCurve` 可视化。两者**都消费同一 post-suppression PitchResult**但**各自独立累积**（CF-07 / D-14 解耦）。
**Warning signs:** scorer 内出现 `buffer.snapshotInto` 或 `PitchResultBuffer` import。

### Pitfall 4: `getResult()` 在 `reset()` 之后调用（得分丢失）
**What goes wrong:** rAF tick 检测到 `isFinished` 后立即 `mode.reset()`，再读 `getResult()` → 计数器已清零 → 得分 0/采样不足。
**Why it happens:** reset 看似「清理优先」。
**How to avoid:** main.ts 集成严格顺序：`const finalScore = mode.getResult(); mode.reset();`。Code review 检查 `isFinished` 分支内 `getResult` 在 `reset` 之前。
**Warning signs:** `mode.reset()` 出现在 `mode.getResult()` 之前的行。

### Pitfall 5: 练习中参考音可播放（D-03 静默匹配破坏）
**What goes wrong:** 用户练习中点 `referenceToggle`，OscillatorNode 发声，用户改为「边听边跟」——丧失音高匹配训练价值（训练内心音高 + 音准）。
**Why it happens:** 忘记禁用 Phase 3 参考音控件。
**How to avoid:** `startPractice()` 内 `disableReferenceControls(els)`：`referenceToggle.disabled = true` + `noteSelector` 所有按钮 `disabled = true`。练习结束/中断 `enableReferenceControls`。镜像 `resetReferenceToggleToIdle` 模式 [VERIFIED: codebase — main.ts:464-468]。
**Warning signs:** 练习态 `referenceToggle.disabled === false`。

### Pitfall 6: visibilitychange 中断后状态泄漏（D-07）
**What goes wrong:** 用户练习中切后台，`releaseMicKeepCaptureFlag` 触发但未 reset mode/scorer → 下次开 mic 时 mode 仍 `running=true`、scorer 残留旧计数 → 评分污染。
**Why it happens:** 忘记在 release 路径加 mode/scoreDisplay reset。
**How to avoid:** `releaseMicKeepCaptureFlag` 在 `state = createIdleState()` **之前**加 `state.exerciseMode?.reset()` + `state.scoreDisplay?.reset()`（T-02-07 顺序）。同时 `practiceActive = false` + `els.practiceToggle.disabled = true` + label reset。D-07 中断作废：不出分。
**Warning signs:** release 路径无 `exerciseMode` / `scoreDisplay` reset 调用。

### Pitfall 7: 练习结束后目标线残留（D-08 回自由态视觉错乱）
**What goes wrong:** `isFinished` 触发后未 `pitchCurve.setTarget(null)` → 曲线继续按 A4 着色（绿/蓝/橙），但用户已在自由态 → 视觉反馈语义错乱。
**Why it happens:** 忘记清目标线。
**How to avoid:** `isFinished` 分支内 `pitchCurve?.setTarget(null)`（回自由态中性灰曲线）。这与 `referenceTone.reset()` 发布 `onTargetChange(null)` → `pitchCurve.setTarget(null)` 的 Phase 3 模式一致 [VERIFIED: codebase — reference-tone.ts:189-191]。
**Warning signs:** 练习结束后曲线仍呈绿/蓝/橙（非 `COLOR_NEUTRAL` 灰）。

### Pitfall 8: mode.tick 在 suppressor 之前调用（SC3 八度剔除失效）
**What goes wrong:** 评分消费**未剔除**的 raw PitchResult → MPM 偶发的 2×/0.5× 八度误判进入 inTune 判定 → SC3 失败（把正确音误判为错误）。
**Why it happens:** onResult 链顺序错（mode.tick 在 suppressor.process 之前）。
**How to avoid:** onResult 链严格顺序：`suppressor.process(r)` → `buffer.append(suppressed)` → `mode.tick(suppressed.time, suppressed)` → `readout.setPitch(suppressed)`。mode.tick 必须拿 suppressed（post-suppression）结果 [VERIFIED: codebase 现有顺序 main.ts:314-316; Phase 4 在 buffer.append 之后插入]。
**Warning signs:** `mode.tick` 接收 `r`（原始）而非 `suppressed`。

### Pitfall 9: 分级门槛浮点边界（>=0.90 vs >0.90）
**What goes wrong:** `accuracy = 0.8999999` 因浮点被误判为「再练」而非「良好」。
**Why it happens:** 浮点除法精度。
**How to avoid:** `classifyGrade` 用 `>=` 且单测覆盖边界（`accuracy = 0.9` exact / `0.8999` / `0.70001`）。`inTuneFrames / voicedFrames` 在合理帧数下（<1000）浮点误差可忽略，但边界测试锁定语义。D-09 门槛（0.90/0.70）暴露为模块常量，可调。
**Warning signs:** 单测未覆盖 0.90 / 0.70 边界。

### Pitfall 10: 倒计时显示 0 秒时仍可继续（边界 off-by-one）
**What goes wrong:** 倒计时显示「0」但 `isFinished` 尚未触发（`time - startTime` 刚到 10 但 rAF 下一帧才轮询）→ 用户看到「0」持续一帧。
**Why it happens:** 显示与判定在不同语句。
**How to avoid:** 倒计时 `Math.max(0, Math.ceil(duration - (nowTime - startTime)))`；`isFinished` 用 `>=` 。视觉上「0」闪一帧可接受（非 bug）。若要消除，可在倒计时 0 时立即触发结束，但增加复杂度——MVP 不值得。
**Warning signs:** 无（这是预期行为，记录给 planner 知情）。

## Code Examples

### main.ts startCapture: 构造 ExerciseMode + ScoreDisplay

```typescript
// src/main.ts —— startCapture 内（与 Phase 3 组件同生命周期，mic 期内构造）
import { ConstantTargetProvider } from './exercise/target-provider';
import { AccuracyScorer } from './exercise/scoring-strategy';
import { PitchMatchMode } from './exercise/exercise-mode';
import { ScoreDisplay } from './ui/score-display';

// 在 startCapture 内，pitchCurve 构造之后：
const targetProvider = new ConstantTargetProvider(440, 'A4');   // D-01/D-02
const scorer = new AccuracyScorer();                            // D-14 默认 MIN_VOICED_FRAMES=15
const exerciseMode = new PitchMatchMode(targetProvider, scorer, 10);  // D-06 10s
state.exerciseMode = exerciseMode;

const scoreDisplay = new ScoreDisplay(
  els.scoreAccuracy, els.scoreGrade, els.scoreCountdown,
);
state.scoreDisplay = scoreDisplay;

// 启用「开始练习」按钮（镜像 referenceToggle:369）
els.practiceToggle.disabled = false;

// onResult 回调扩展（Pattern 2）：
const onResult = (r: PitchResult | null): void => {
  // ... probe ...
  const suppressed = suppressor.process(r);
  buffer.append(suppressed);
  exerciseMode.tick(suppressed.time, suppressed);  // 【Phase 4 NEW】SC3 post-suppression
  readout.setPitch(suppressed);
};
```

### main.ts releaseMicKeepCaptureFlag: reset 顺序（T-02-07 扩展）

```typescript
// src/main.ts —— 在现有 releaseMicKeepCaptureFlag 内，state = createIdleState() 之前
function releaseMicKeepCaptureFlag(): void {
  state.referenceTone?.reset();    // 现有 Phase 3（先：onTargetChange(null) → pitchCurve.setTarget(null)）
  state.pitchCurve?.reset();       // 现有 Phase 3
  // 【Phase 4 NEW】mode/scoreDisplay reset（与 pitchCurve 同组：UI/状态清理）
  state.exerciseMode?.reset();     // D-07 中断作废：清状态机 + scorer
  state.scoreDisplay?.reset();     // 清得分显示
  state.suppressor?.reset();       // 现有
  state.buffer?.clear();           // 现有
  state.engine?.reset();           // 现有 Phase 2（T-02-07：createIdleState 之前）
  state.pipeline?.releaseMic();
  practiceActive = false;          // 【Phase 4 NEW】本地状态旗
  state = createIdleState();
}
```

### index.html: 新增 DOM 元素

```html
<!-- index.html —— 在 reference-tone-controls 之后、main 内 -->
<div id="practice-controls" class="practice-controls" role="group" aria-label="练习控制">
  <button id="practice-toggle" type="button" aria-pressed="false" disabled>开始练习</button>
  <div id="score-display" class="score-display" role="status" aria-live="polite" hidden>
    <span class="score-display__accuracy">准确率：<span id="score-accuracy">—</span></span>
    <span class="score-display__grade" id="score-grade">—</span>
    <span class="score-display__countdown" id="practice-countdown">—</span>
  </div>
</div>
```

### 纯函数单测面（scoring-strategy.test.ts 模板）

```typescript
// tests/scoring-strategy.test.ts —— 纯函数边界 + AccuracyScorer 状态
import { describe, it, expect } from 'vitest';
import { isInTune, classifyGrade, AccuracyScorer } from '../src/exercise/scoring-strategy';
import type { PitchResult } from '../src/audio/pitch/pitch-engine';

describe('isInTune — D-09 ±10 inclusive 边界', () => {
  const target = { hz: 440, label: 'A4' };
  it('440Hz vs 440Hz → true (cents=0)', () => {
    expect(isInTune(440, target.hz)).toBe(true);
  });
  it('|cents|=10 边界 inclusive → true', () => {
    // 442.6Hz ≈ +10 cents vs 440
    expect(isInTune(442.55, target.hz)).toBe(true);
  });
  it('|cents|>10 → false', () => {
    // 444Hz ≈ +15.5 cents
    expect(isInTune(444, target.hz)).toBe(false);
  });
});

describe('classifyGrade — D-09/D-11 分级 + 采样不足', () => {
  it('accuracy=0.95 → 优秀', () => expect(classifyGrade(0.95, 100, 15)).toBe('优秀'));
  it('accuracy=0.90 边界 → 优秀', () => expect(classifyGrade(0.90, 100, 15)).toBe('优秀'));
  it('accuracy=0.89 → 良好', () => expect(classifyGrade(0.89, 100, 15)).toBe('良好'));
  it('accuracy=0.70 边界 → 良好', () => expect(classifyGrade(0.70, 100, 15)).toBe('良好'));
  it('accuracy=0.69 → 再练', () => expect(classifyGrade(0.69, 100, 15)).toBe('再练'));
  it('voicedFrames<min → 采样不足（D-11）', () => {
    expect(classifyGrade(1.0, 10, 15)).toBe('采样不足');
  });
});

describe('AccuracyScorer — D-14 O(1) 增量 + D-11 null 不计分母', () => {
  it('voiced inTune 帧累加', () => {
    const s = new AccuracyScorer(15);
    const target = { hz: 440, label: 'A4' };
    s.onResult({ pitch: 440, clarity: 0.95, time: 0 }, target);  // inTune
    s.onResult({ pitch: 466, clarity: 0.95, time: 0.05 }, target); // 偏高 (~100 cents)
    const score = s.getScore();
    expect(score.voicedFrames).toBe(2);
    expect(score.inTuneFrames).toBe(1);
    expect(score.accuracy).toBeCloseTo(0.5, 6);
    expect(score.grade).toBe('采样不足');  // voicedFrames < 15
  });
  it('null 不计分母（D-11）', () => {
    const s = new AccuracyScorer(1);
    const target = { hz: 440, label: 'A4' };
    s.onResult(null, target);
    s.onResult({ pitch: 440, clarity: 0.95, time: 0 }, target);
    const score = s.getScore();
    expect(score.voicedFrames).toBe(1);  // null 不计
    expect(score.accuracy).toBe(1);
  });
  it('reset 清零', () => {
    const s = new AccuracyScorer(1);
    const target = { hz: 440, label: 'A4' };
    s.onResult({ pitch: 440, clarity: 0.95, time: 0 }, target);
    s.reset();
    expect(s.getScore().voicedFrames).toBe(0);
  });
});
```

```typescript
// tests/exercise-mode.test.ts —— PitchMatchMode 状态机
import { describe, it, expect } from 'vitest';
import { PitchMatchMode } from '../src/exercise/exercise-mode';
import { ConstantTargetProvider } from '../src/exercise/target-provider';
import { AccuracyScorer } from '../src/exercise/scoring-strategy';
import type { PitchResult } from '../src/audio/pitch/pitch-engine';

describe('PitchMatchMode — D-06/D-07/D-15 状态机', () => {
  it('start 前 tick 是 no-op（EXER-01）', () => {
    const mode = new PitchMatchMode(new ConstantTargetProvider(), new AccuracyScorer());
    mode.tick(0, { pitch: 440, clarity: 0.95, time: 0 });  // 不应累加
    expect(mode.getResult().voicedFrames).toBe(0);
  });
  it('isFinished: 10s 未到 → false', () => {
    const mode = new PitchMatchMode(new ConstantTargetProvider(), new AccuracyScorer());
    mode.start(5);
    expect(mode.isFinished(14)).toBe(false);  // 9s
  });
  it('isFinished: 10s 到 → true（边界 inclusive）', () => {
    const mode = new PitchMatchMode(new ConstantTargetProvider(), new AccuracyScorer());
    mode.start(5);
    expect(mode.isFinished(15)).toBe(true);  // exactly 10s
  });
  it('reset 后 isFinished → false（D-07 中断作废）', () => {
    const mode = new PitchMatchMode(new ConstantTargetProvider(), new AccuracyScorer());
    mode.start(0);
    mode.tick(1, { pitch: 440, clarity: 0.95, time: 1 });
    mode.reset();
    expect(mode.isFinished(100)).toBe(false);  // running=false
    expect(mode.getResult().voicedFrames).toBe(0);  // scorer 已 reset
  });
  it('start 重置 scorer（D-14 不依赖 buffer.clear）', () => {
    const mode = new PitchMatchMode(new ConstantTargetProvider(), new AccuracyScorer(1));
    mode.start(0);
    mode.tick(1, { pitch: 440, clarity: 0.95, time: 1 });
    expect(mode.getResult().voicedFrames).toBe(1);
    mode.start(10);  // 再练一次
    expect(mode.getResult().voicedFrames).toBe(0);  // scorer 已随 start reset
  });
});
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Phase 3: 目标线 = 当前播放的参考音（D-05 VIS-03/VIS-05 耦合）[CITED: 03-CONTEXT.md D-05] | Phase 4: 目标线 = `TargetProvider.getTarget`（解耦）[CITED: 04-CONTEXT.md D-13] | Phase 4 | 目标来源泛化：练习模式用 `ConstantTargetProvider`，未来序列用 `SequenceTargetProvider`；参考音控制仍属 Phase 3 自由态 |
| Phase 3: 参考音决定目标线颜色 | Phase 4 练习态: 目标线由 mode 设置，参考音禁用（D-03 静默） | Phase 4 | 同一 `PitchCurve.setTarget` API，两个调用源（referenceTone.onTargetChange / mode.start）—— API 不变，复用成立 |
| 无练习抽象（Phase 1-3 自由可视化） | ExerciseMode/TargetProvider/ScoringStrategy 三接口（D-13/D-14/D-15） | Phase 4 | 新增模式不改 main.ts（EXER-01）；SC2 由 PitchMatchMode 单实现验证 |

**Deprecated/outdated:**
- 无 Phase 4 特异 deprecated 项。Phase 3 D-05「目标=参考音」在 Phase 4 被**泛化**（非弃用）—— 练习态用 provider，自由态仍用 referenceTone.onTargetChange。

## Assumptions Log

> 本节列出所有 [ASSUMED] 声明。**本 RESEARCH 无任何 [ASSUMED] 声明** —— 全部信息来自已读源码 [VERIFIED: codebase] 或锁定规划文档 [CITED: project planning docs]。

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| — | （无） | — | — |

**本表为空意味着：** 全部声明已通过源码阅读或锁定决策验证，planner 无需用户确认即可据本 RESEARCH 制定计划。

## Open Questions

1. **练习结束后目标线是否清除？**
   - What we know: D-08「出分后回自由态」；自由态 Phase 3 默认无目标线（`setTarget(null)` → 中性灰曲线 [VERIFIED: codebase — pitch-curve.ts:185]）。
   - What's unclear: 是否保留 A4 目标线让用户继续对照？
   - Recommendation: **清除**（`setTarget(null)`）。语义一致：自由态 = 无目标 = 中性灰；练习态 = 有目标 = 绿/蓝/橙。已写入 Pattern 2 代码示例与 Pitfall 7。

2. **练习态曲线是否「从零开始」？**
   - What we know: D-14 明确 scorer 与可视化解耦（不碰 buffer）；CONTEXT.md Claude's Discretion 列出「若希望练习态曲线从零开始，可在 mode.start 调 buffer.clear()」。
   - What's unclear: 用户视觉偏好（连续滚动 vs 练习开始刷新）。
   - Recommendation: **不清**（D-04 复用哲学 + 曲线连续无断点）。planner 可与用户确认后翻转。已在 Anti-Patterns 标注。

3. **MIN_VOICED_FRAMES 门槛初值？**
   - What we know: D-11 要求最小样本门槛；emit 率 ~23 Hz（2048/48000 ≈ 43ms/window [VERIFIED: codebase — pitch-engine.ts:43 DEFAULT_WINDOW_SIZE]）。
   - What's unclear: 「采样不足」的合理实唱时长（0.5s? 1s? 2s?）。
   - Recommendation: **MIN_VOICED_FRAMES = 15**（≈ 0.65s 实唱 @ 23Hz）。暴露为 `AccuracyScorer` 构造参数，planner/用户可调。已在 Code Examples 标注。

4. **倒计时是否在 Canvas 上叠加进度条？**
   - What we know: CONTEXT.md Claude's Discretion「MVP 倾向 DOM 文字读数，Canvas 不改」。
   - What's unclear: 用户是否需要更醒目的视觉进度。
   - Recommendation: **DOM 文字读数**（D-04 零新渲染；复用 PitchReadout 模式）。v1.x 可加 Canvas 进度条。

## Environment Availability

> Phase 4 **无外部依赖**（纯 TS 组合，D-16 YAGNI；不安装新包、不引入新 CLI/服务/运行时）。Step 2.6 触发条件「depends on external tools beyond the project's own code」不满足。

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node.js | vitest / vite build | ✓ [VERIFIED: Phase 1-3 已执行] | — | — |
| vitest | 单测 | ✓ [VERIFIED: codebase — package.json:18] | ^4.1.9 | — |
| 浏览器（Chrome/Edge/Firefox/Safari） | SC1/SC3 真机签收 | ✓ | — | — |

**Missing dependencies with no fallback:** none
**Missing dependencies with fallback:** none

## Validation Architecture

> `workflow.nyquist_validation` 在 config.json 为 `true` [VERIFIED: codebase — .planning/config.json:24]。本节必需，供 plan-phase §5.5 创建 VALIDATION.md。

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest ^4.1.9 [VERIFIED: codebase — package.json:18] |
| Config file | `vitest.config.ts` [VERIFIED: codebase] |
| Quick run command | `npx vitest run tests/scoring-strategy.test.ts tests/exercise-mode.test.ts tests/target-provider.test.ts -x` |
| Full suite command | `npm test`（= `vitest run` [VERIFIED: codebase — package.json:11]） |

### Phase Requirements → Test Map

| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| **EXER-01** | TargetProvider pull 接口契约（getTarget 返回 Target \| null） | unit | `npx vitest run tests/target-provider.test.ts -x` | ❌ Wave 0 |
| EXER-01 | ConstantTargetProvider 恒定返回 A4（忽略 time） | unit | （同上） | ❌ Wave 0 |
| EXER-01 | ScoringStrategy 接口契约（onResult/getScore/reset） | unit | `npx vitest run tests/scoring-strategy.test.ts -x` | ❌ Wave 0 |
| EXER-01 | ExerciseMode 接口契约（start/tick/isFinished/getResult/reset） | unit | `npx vitest run tests/exercise-mode.test.ts -x` | ❌ Wave 0 |
| **EXER-01/SC2** | PitchMatchMode 组合 ConstantTargetProvider+AccuracyScorer 端到端状态机 | unit | （同 exercise-mode.test.ts） | ❌ Wave 0 |
| **EXER-02** | main.ts onResult 链插入 mode.tick（顺序 suppress→buffer→tick） | smoke | `npm run build`（tsc 类型检查 + Vite 打包） | ✅ 现有 build |
| EXER-02 | 「开始练习」按钮 disabled/enabled 模式（mic 开启前 disabled） | manual + smoke | 浏览器手测 + `npm run dev` | ❌ 真机签收 |
| EXER-02 | 10s 计时自动结束 + 出分 + 回自由态 | manual | 浏览器手测（SC1） | ❌ 真机签收 |
| **D-09** | isInTune ±10 边界 inclusive（与 centsToColor 一致） | unit | `npx vitest run tests/scoring-strategy.test.ts -x` | ❌ Wave 0 |
| D-09 | classifyGrade 门槛 0.90/0.70/minVoiced 边界 | unit | （同上） | ❌ Wave 0 |
| **D-11** | null（clarity<0.9）不计分母 | unit | （同上） | ❌ Wave 0 |
| D-11 | voicedFrames < minVoiced → '采样不足' | unit | （同上） | ❌ Wave 0 |
| **D-14** | scorer 自维护计数器，不读 buffer | unit | （同上） | ❌ Wave 0 |
| **D-07** | mode.reset 中断作废（scorer 清零 + running=false） | unit | `npx vitest run tests/exercise-mode.test.ts -x` | ❌ Wave 0 |
| D-07 | releaseMicKeepCaptureFlag 调 mode.reset + scoreDisplay.reset | smoke | `npm run build` + 浏览器手测（切后台作废） | ❌ 真机签收 |
| **SC3** | 评分消费 post-suppression PitchResult（mode.tick 在 suppressor 之后） | unit + manual | tsc 类型 + 浏览器真声（八度误判不进得分） | ❌ 真机签收 |
| **CF-06** | 单 rAF 循环（无第二 rAF / setInterval） | smoke | `grep -n 'setInterval\|requestAnimationFrame' src/exercise/`（应无 setInterval） | ✅ grep 检查 |

### 可单测 vs 需真机签收

**可单测（pure-fn / 状态机，node env，<1s）：**
- `isInTune(pitch, targetHz)` —— ±10 边界 [D-09]
- `classifyGrade(accuracy, voicedFrames, minVoiced)` —— 分级 + 采样不足门槛 [D-09/D-11]
- `AccuracyScorer` 状态：onResult 增量 / null 不计 / getScore / reset [D-14/D-11]
- `ConstantTargetProvider.getTarget` 恒定返回 [D-13]
- `PitchMatchMode` 状态机：start 前tick no-op / isFinished 10s 边界 / reset 中断作废 / start 重置 scorer [D-06/D-07/D-14/D-15]
- 接口契约：三个 interface 的实现类可构造、方法签名匹配 [EXER-01/SC2]

**需真机签收（浏览器 + 真声）：**
- SC1 端到端可玩：开 mic → 开始练习 → 看 A4 目标线 → 唱 → 曲线进绿/蓝/橙 → 10s 到 → 出分 [EXER-02]
- SC3 八度剔除进得分：故意唱八度（如唱 A3 vs A4 目标）验证不误判（依赖 OctaveSuppressor 已就位 + mode.tick 顺序正确）
- D-03 静默匹配：练习中无参考音；参考音控件 disabled
- D-07 切后台作废：练习中切 tab → 回来已停止、无得分
- D-08 回自由态：出分后 mic 仍开、曲线继续滚动、可再练

### Sampling Rate
- **Per task commit:** `npx vitest run tests/scoring-strategy.test.ts tests/exercise-mode.test.ts tests/target-provider.test.ts -x`（<1s）
- **Per wave merge:** `npm test`（全量，含 Phase 1-3 回归）
- **Phase gate:** 全量绿 + SC1/SC3 真机签收（`/gsd-verify-work`）

### Wave 0 Gaps
- [ ] `tests/scoring-strategy.test.ts` —— 覆盖 EXER-01 (ScoringStrategy 契约) / D-09 / D-11 / D-14
- [ ] `tests/exercise-mode.test.ts` —— 覆盖 EXER-01 (ExerciseMode 契约) / SC2 (PitchMatchMode 组合) / D-06 / D-07 / D-15
- [ ] `tests/target-provider.test.ts` —— 覆盖 EXER-01 (TargetProvider 契约) / D-13
- [ ] `tests/score-display.test.ts` —— 覆盖 ScoreDisplay DOM 写入（mock HTMLElement，镜像 pitch-readout.test.ts 模式 [VERIFIED: codebase]）

*(框架已就位：vitest@4.1.9 + vitest.config.ts，无需 Wave 0 安装)*

## Security Domain

> `security_enforcement` 在 config.json 为 `true`（level 1）[VERIFIED: codebase — .planning/config.json:46-47]。本节必需。

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | no | 无账号系统（v1 纯前端 [CITED: REQUIREMENTS.md Out of Scope]） |
| V3 Session Management | no | 无 session |
| V4 Access Control | no | 无授权边界 |
| V5 Input Validation | **yes（弱）** | Phase 4 无用户文本输入；按钮点击是离散事件；所有 DOM 写入用 `textContent`（T-03-XSS 防御纵深，镜像 Phase 3 [VERIFIED: codebase — pitch-readout.ts:69-76]）；得分/分级来自内部常量与 `centsOffTarget`（纯数值），无注入面 |
| V6 Cryptography | no | 无密码学 |
| V7 Errors & Logging | yes | 隐私继承 Phase 1-3：不记录原始音频样本，仅 derived Hz/clarity/time [VERIFIED: codebase — pitch-engine.ts:6-7] |
| V8 Data Protection | yes（弱） | Phase 4 **不写 localStorage**（D-08 出分临时显示，持久化留 Phase 5 PERS-01 [CITED: 04-CONTEXT.md Deferred]）；得分仅在内存 + DOM |

### Known Threat Patterns for 练习框架（vanilla TS + DOM）

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| XSS via score/grade DOM 注入 | Tampering | 所有 `ScoreDisplay` 写入用 `textContent`（非 innerHTML）；得分/分级来自内部 `Grade` 联合类型常量 + 数值，无用户字符串 [VERIFIED: codebase — pitch-readout.ts 模板] |
| 计时器 spoofing（篡改 10s） | Tampering | 时间源 `handle.ctx.currentTime`（AudioContext 内部时钟，非 `Date.now()` 可被系统时钟影响）；CF-04 |
| 练习态参考音 audible 泄漏（D-03 破坏） | Information Disclosure | `startPractice` 内 `disableReferenceControls`；Pitfall 5 守护 |
| 评分污染（自由态帧进入 scorer） | Tampering | `ExerciseMode.tick` 内 `if (!this.#running) return;` 守护；Pitfall 1 |

**Net new attack surface（Phase 4 相对 Phase 3）:** **接近零**。无新用户输入、无新存储、无新网络。仅新增 4 个 DOM 元素（按钮 + 得分区），全部 `textContent` 写入。攻击面等同 Phase 3 参考音控件（已通过 Phase 3 安全审查 [CITED: 03-CONTEXT.md]）。

## Sources

### Primary (HIGH confidence)
- **[VERIFIED: codebase] src/main.ts** —— startRafLoop（rAF tick + onResult 链 + while-drain）、startCapture（组件构造）、releaseMicKeepCaptureFlag（T-02-07 reset 顺序）、wireReferenceToneControls（disabled/enabled 模式 D-05 复用）、resetReferenceToggleToIdle（按钮 reset 模板）
- **[VERIFIED: codebase] src/audio/pitch/pitch-engine.ts** —— PitchDetectorEngine + PitchResult{pitch,clarity,time} + onResult 回调（D-14 ScoringStrategy.onResult 同构模板）、DEFAULT_WINDOW_SIZE=2048、emit 率 ~23 Hz
- **[VERIFIED: codebase] src/audio/pitch/pitch-utils.ts** —— centsOffTarget(pitch,target)（D-09 评分核心，直接复用）、isOctaveError、frequencyToNoteName
- **[VERIFIED: codebase] src/ui/feedback-color.ts** —— centsToColor/centsToLabel ±10 inclusive 门（D-09 评分准线复用）
- **[VERIFIED: codebase] src/ui/pitch-curve.ts** —— PitchCurve.setTarget(hz)（D-04 目标线复用）、reset() 生命周期
- **[VERIFIED: codebase] src/audio/pitch/pitch-result-buffer.ts** —— PitchResultBuffer（10s 窗口、snapshotInto(out,nowTime) 与 getTarget(time) 同构）
- **[VERIFIED: codebase] src/audio/pitch/octave-suppressor.ts** —— OctaveSuppressor（CF-07：onResult 链中位于 buffer.append 之前 → 评分输入天然已剔除，SC3 由架构满足）
- **[VERIFIED: codebase] src/ui/reference-tone.ts** —— ReferenceToneControl（D-03 不耦合；A4_HZ 常量可复用作 single source of truth）、reset() 发布 onTargetChange(null)
- **[VERIFIED: codebase] src/ui/pitch-readout.ts** —— PitchReadout DOM 驱动类模板（constructor 存元素 + writer + reset，ScoreDisplay 镜像）
- **[VERIFIED: codebase] src/ui/level-bar.ts** —— LevelBar DOM 驱动类模板
- **[VERIFIED: codebase] src/ui/status.ts** —— 中文 UI 字符串规则（CF-08）
- **[VERIFIED: codebase] src/audio/audio-pipeline.ts** —— AudioPipelineHandle.ctx（D-13/D-06 时间源 handle.ctx.currentTime，CF-04）
- **[VERIFIED: codebase] index.html** —— 现有 DOM 结构（Phase 4 在 reference-tone-controls 后追加 practice-controls）
- **[VERIFIED: codebase] package.json** —— typescript ~6.0.3 / vitest ^4.1.9 / vite ^8.1.0 / pitchy 4.1.0（无新依赖）
- **[VERIFIED: codebase] vitest.config.ts** —— node env 默认、tests/**/*.test.ts
- **[VERIFIED: codebase] tests/feedback-color.test.ts + pitch-utils.test.ts + reference-tone.test.ts** —— 纯函数单测 + Mock 类单测模板
- **[CITED: project planning docs] .planning/phases/04-exercise-framework-first-mode/04-CONTEXT.md** —— D-01..D-16 锁定决策 + CF-01..CF-08 + Claude's Discretion + canonical_refs + code_context
- **[CITED: project planning docs] .planning/REQUIREMENTS.md** —— EXER-01/EXER-02 定义 + Out of Scope（重度游戏化排除，呼应 D-12）
- **[CITED: project planning docs] .planning/ROADMAP.md §Phase 4** —— 目标 + SC1/SC2/SC3 + 依赖 Phase 3
- **[CITED: project planning docs] .planning/STATE.md** —— Phase 1 D-04 visibilitychange 释放语义（D-07 沿用）
- **[CITED: project planning docs] .claude/CLAUDE.md** —— Stack Patterns by Variant（TargetProvider/Scorer 可插拔策略模块 = D-13/D-14/D-15 架构依据）、What NOT to Use（无 React/元框架/setInterval）、ship the simplest thing that visibly works（D-16 YAGNI）
- **[CITED: project planning docs] .planning/phases/03-visualization-feedback/03-CONTEXT.md** —— Phase 3 D-05（目标=参考音 → Phase 4 泛化为 TargetProvider）、D-06（±10 cents → D-09 复用）、D-07（逐帧实时 → D-10 沿用）、CF-06（单 rAF）

### Secondary (MEDIUM confidence)
- 无（全部信息来自源码 + 锁定规划文档）

### Tertiary (LOW confidence)
- 无

## Metadata

**Confidence breakdown:**
- Standard Stack: **HIGH** —— 全部为已装包，零新依赖（D-16），package.json 已验证
- Architecture: **HIGH** —— 接口形状与 main.ts 集成点全部映射自现有 Phase 1-3 源码（onResult 链、rAF tick、reset 顺序、disabled/enabled 模式、DOM 驱动类模板）
- Pitfalls: **HIGH** —— 10 条 pitfall 全部来自现有源码的具体 API 行为（Pitfall 8 顺序、Pitfall 2 时间源、Pitfall 3 buffer 解耦等）与锁定决策（D-03/D-07/D-14）
- Validation: **HIGH** —— vitest 框架已就位，单测模板（pitch-utils/feedback-color/reference-tone）已验证，可单测/需签收边界清晰

**Research date:** 2026-07-04
**Valid until:** 2026-08-04（30 天；本阶段为纯 TS 组合，无外部 API/包版本漂移风险，有效期保守）

## RESEARCH COMPLETE
