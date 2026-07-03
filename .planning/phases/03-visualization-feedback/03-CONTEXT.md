# Phase 3: 可视化与反馈（Visualization + Feedback）- Context

**Gathered:** 2026-07-04
**Status:** Ready for planning

<domain>
## Phase Boundary

Phase 3 在 Phase 2 的 MPM 检测引擎之上构建**实时可视化与反馈层**：用户唱歌时，屏幕上实时滚动绘制音高曲线（Canvas + requestAnimationFrame），显示当前唱到的音名/八度，可播放参考音辅助找准，并在播放参考音时用颜色反馈「准/偏高/偏低」。反馈管线内置八度误差剔除层（VIS-04），避免把正确的音误判为错误。

这是 MVP 成功标准「实时音高可视化跑起来」对用户变得可见的阶段。

**本阶段明确不做（属于后续阶段）：**
- ❌ 练习模式、评分、目标旋律来源、跟唱/听音复唱玩法（→ Phase 4 练习框架）
- ❌ AudioWorklet 内部 MPM 检测迁移（→ 显式推迟，见 D-09；Phase 2 主线程实现继续服务）
- ❌ 一键重练、localStorage 持久化、练习历史（→ Phase 5）
- ❌ 移动端低规格延迟优化、iOS Safari 特别适配（→ Phase 6）

**验收要点（来自 ROADMAP Success Criteria）：**
1. VIS-01：Canvas + rAF 实时滚动绘制音高曲线，曲线流畅无卡顿，不阻塞音频处理
2. VIS-02：实时显示当前唱到的音名与八度（如 C4、F#5）
3. VIS-03：曲线上叠加目标音高线，颜色区分「准/偏高/偏低」
4. VIS-04：反馈前先做八度误差剔除（避免把正确音误判为错误）
5. VIS-05：用户可触发参考音播放（Web Audio 振荡器）
6. 静音/噪声场景下可视化无鬼点/抖动（依赖 Phase 2 clarity 门控 + 本阶段平滑）

</domain>

<decisions>
## Implementation Decisions

### 曲线视图样式（Curve View Style）— VIS-01
- **D-01:** **右→左滚动**（心电图式）。新数据从右侧进入，随时间向左流动；左=过去，右=现在。最常见的「时间推进」心智模型，调音器/DAW 主流，实现简单（单缓冲 + 每帧重绘 + 时间偏移）。
- **D-02:** **钢琴卷帘网格**纵轴。每个半音一条横线 + 音名标签（C4/C#4/D4...），用户直接看到自己唱到哪个琴键。与 VIS-02 音名显示天然对齐，对声乐训练最直观。纵轴范围覆盖用户音域（默认 C3~C6，~130~1050Hz，覆盖男低音到女高音）。
- **D-03:** 时间窗口 **最近 10 秒**。平衡：够长看到一句乐句，够短细节清晰，滚动节奏舒适。
- **D-04:** **断线留空**（D-04 of Phase 2 在可视化的直接体现）。clarity 低于 0.9 时 Phase 2 引擎发 `null`，曲线在此断开留空 —— 用户明确看到自己唱断了/没唱准。**不连线插值**（会掩盖唱断事实，违反 Phase 2 D-04）。

### 目标音来源（Target Source）— VIS-03 前提
- **D-05:** **目标音 = 当前播放的参考音（VIS-05）**。这是把 VIS-03 与 VIS-05 自然耦合的 MVP 决策：
  - **未播放参考音时**：不画目标线，仅显示实时曲线 + 当前音名（VIS-02）。可视化仍完整可用。
  - **播放参考音时**：该参考音的频率即目标线（钢琴卷帘上的一条高亮横线），反馈颜色对比用户实时音高与该目标（VIS-03）。
  - 理由：Phase 4 才有练习模式/目标旋律提供器；Phase 3 用固定默认音（如 A4）过于任意；参考音（VIS-05 本就要做）天然就是用户想对准的目标。这给 Phase 3 一个清晰 MVP 用户流程：**选音 → 播放参考音 → 看到目标线 → 跟唱 → 看到准/偏高/偏低**。
  - **不引入 Phase 4 的 ExerciseMode/TargetProvider 接口**（那是 Phase 4 的事）；Phase 3 的参考音选择器是 UI 层的简单控件，不是可插拔策略模块。

### 反馈精度（Feedback Accuracy）— VIS-03
- **D-06:** 容差窗口（相对目标音的 cents 偏差）：
  - **准**：within ±10 cents → 绿 `#22c55e`（人耳对音高差感知阈值约 5-10 cents，声乐训练常见「准」门槛）
  - **偏高**：+10 ~ +50 cents → 蓝 `#3b82f6`
  - **偏低**：-10 ~ -50 cents → 橙 `#f59e0b`
  - 超过 ±50 cents：仍按方向着色（蓝/橙），仅表示偏离更大
  - **色盲友好**：绿/蓝/橙组合避开最常见的红绿对立，对多数色觉异常类型可区分。
- **D-07:** 反馈**逐帧实时**（与曲线同步着色），不做分段聚合。简单直接，与 rAF 渲染对齐。

### 八度误差剔除（Octave-Error Suppression）— VIS-04
- **D-08:** **基于近期稳定音的 hysteresis + 八度折叠**。复用 Phase 2 已验证的 `isOctaveError` scorer（`src/audio/pitch/pitch-utils.ts`）：
  - 维护一个**滚动参考音**（近期 voiced 帧频率的 EMA 或短窗口中值，例如最近 ~5 个 voiced 帧的中值）。
  - 新 voiced 帧若 `isOctaveError(newPitch, reference)`（即新帧是参考音的 2× 或 0.5×，在 tol=0.02 内）且 clarity 可比 → **折叠到参考音的八度内**（除以或乘以 2，取离参考音最近者）。
  - 该层位于「检测输出」与「可视化/反馈」之间，是纯函数管线，不污染 Phase 2 检测器（Phase 2 D-07 的反馈管线职责在此落地）。
  - 理由：MVP 最小可行的八度抑制；直接复用 Phase 2 的 `isOctaveError`/`centsOffNearest`/`centsOffTarget`，零新算法成本；不引入中值滤波/重 DSP。

### 参考音播放（Reference Tone）— VIS-05
- **D-09:** Web Audio **Oscillator**，**sine 波**（最纯、最易听清音高、最少泛音干扰 —— 做音高参考最合适）。
- **D-10:** 音量默认 **0.3 amplitude**（~-10dBFS，避免惊吓），暴露为可调。
- **D-11:** 交互：**音名选择器**（按钮组，C3~C6 范围，复用 Phase 2 `frequencyToNoteName` 的逆映射）+ **播放/停止切换按钮**（持续播放至再按，方便用户边听边跟唱）。播放时该音即 VIS-03 目标线（D-05）。
- 参考音用**独立** OscillatorNode + GainNode，连到现有的 AudioContext（Phase 1 已建）；**不影响**检测管线（参考音不进 frameQueue，不回灌检测器）。

### 架构：Worklet 迁移推迟（Worklet Migration Deferred）— 显式更新 Phase 2 D-01
- **D-12:** **Phase 3 不迁移 MPM 到 AudioWorklet**。Phase 2 的主线程 PitchDetectorEngine 继续服务。Phase 2 D-01 原计划「Phase 3 迁移」在此显式推迟。理由：
  1. PC 目标上主线程实现已满足 SC4 <100ms（分解 ~68ms，Phase 2 实测签字）。
  2. 迁移成本高：`pitchy` 无法在 `AudioWorkletGlobalScope` 中 import（Phase 2 code_context 已标注），迁移需手写/内联 MPM 算法 —— 大工程。
  3. **VIS-01「不阻塞音频处理」已由现有架构满足**：音频采集在 AudioWorklet 线程（Phase 1 rms-source-processor），检测 + Canvas 渲染在主线程 rAF —— 两者互不阻塞。Phase 3 引入的「主线程外环形缓冲」实为主线程上的**音高结果环形缓冲**（pitch-result ring buffer，存最近 10s 的 PitchResult 供 Canvas 读取），与音频采集线程解耦。
  4. Phase 3 的价值焦点是可视化，不是性能优化。
  - **触发条件**（未来再迁）：实测延迟超预算，或 Phase 6 加入移动端低规格目标。更新 STATE.md Blocker。

### Carrying Forward（上游已锁定，不再讨论）
- **CF-01:** 技术栈 = Vite + vanilla TypeScript + 原生 DOM/Canvas + `requestAnimationFrame`，不用 React / 元框架 / `setInterval`（Phase 1/2 CF-05）。
- **CF-02:** PitchResult 线格式 `{ pitch, clarity, time }`（Phase 2 D-02）不变。可视化消费此格式。
- **CF-03:** clarity 0.9 门控 + 低于阈值发 `null`（Phase 2 D-03/D-04）—— 曲线断线的来源（D-04 本阶段）。
- **CF-04:** 不硬编码采样率（Phase 1/2 CF-03）—— 参考音 Oscillator 的频率从音名换算，与采样率无关；Canvas 时间轴用 wall-clock 时间（PitchResult.time），不依赖采样率。
- **CF-05:** AudioWorklet-only 采集架构（Phase 1 D-02），无 AnalyserNode 主线程回退。
- **CF-06:** 集成点 = `main.ts` 的 `startRafLoop`。可视化/反馈在**同一 rAF tick** 内扩展（排水 frameQueue → 检测 → 八度剔除 → 写入 pitch-result 环形缓冲 → Canvas 重绘 + DOM 音名/反馈更新），不新增第二 rAF 循环（Phase 2 CF-05/Pattern 2）。

### Claude's Discretion（架构细节，交由 researcher/planner 产出）
- Canvas 具体渲染策略（每帧全重绘 vs 脏区域、是否 OffscreenCanvas + Worker 渲染迁移 —— 仅在主线程 jank 实测超标时考虑，CLAUDE.md 标注为 v1 不需要）
- pitch-result 环形缓冲的具体数据结构（复用 Phase 2 `RingBuffer` 类 vs 专用定长数组 + 写指针）
- D-08 滚动参考音的具体窗口长度与 EMA 平滑系数（建议 ~5 voiced 帧中值，可调）
- 钢琴卷帘网格的具体绘制密度（每个半音一条线 vs 仅画 C/白键 + 偏音淡线）
- 参考音音量调节的 UI 控件形式（滑块 vs 按钮）
- Canvas devicePixelRatio 处理（高分屏锐利度）
- 音域默认范围 C3~C6 是否可由用户调整（v1 默认即可，可调留后续）

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### 项目规划（权威范围与验收）
- `.planning/ROADMAP.md` §Phase 3 — 目标、5 条 Success Criteria、依赖 Phase 2、需求映射 VIS-01..05
- `.planning/REQUIREMENTS.md` §VIS-01..05 — 可视化与反馈需求的逐条定义
- `.planning/PROJECT.md` — Core Value、Constraints（性能：不阻塞 UI）、Key Decisions 表
- `.planning/STATE.md` §Blockers/Concerns — Phase 3 真声八度跳变基线、移动端延迟触发条件（本阶段 D-12 更新）

### Phase 2 产物（Phase 3 的直接上游与可复用资产）
- `.planning/phases/02-pitch-detection-algorithm/02-CONTEXT.md` — **Phase 2 决策全集**，特别是 D-02（push/emit）、D-03（0.9 门控）、D-04（null 不持有）、D-07（八度抑制留 Phase 3）、CF-05（vanilla TS + rAF）
- `.planning/phases/02-pitch-detection-algorithm/02-02-SUMMARY.md` — PitchDetectorEngine API + SC4 PC 签字记录（延迟分解 <68ms）
- `src/audio/pitch/pitch-engine.ts` — **PitchDetectorEngine + PitchResult 类型**（Phase 3 可视化的数据源）
- `src/audio/pitch/pitch-utils.ts` — **Phase 3 直接复用**：`centsOffNearest`/`centsOffTarget`（反馈精度 D-06）、`isOctaveError`（八度剔除 D-08）、`frequencyToNoteName`（音名显示 VIS-02 + 参考音选择器 D-11）
- `src/audio/pitch/ring-buffer.ts` — RingBuffer 类（pitch-result 环形缓冲可复用，CF discretion）
- `src/ui/pitch-readout.ts` — Phase 2 的 Hz 文字读数；Phase 3 升级为音名/八度（VIS-02）+ 保留 Hz
- `src/ui/level-bar.ts` — DOM 驱动类的模板（Canvas PitchCurve 类的结构参考）
- `src/main.ts` — **唯一集成点**：`startRafLoop`（rAF 排水 → 检测 → 本阶段在此扩展：八度剔除 → pitch-result 缓冲 → Canvas 重绘）、`startCapture`（engine 构造）、release path（`state.engine?.reset()`）

### Phase 1 产物（采集架构，本阶段不修改）
- `src/audio/audio-pipeline.ts` — AudioPipelineHandle（sampleRate、frameQueue）、ReleaseHooks
- `src/audio/worklets/rms-source-processor.ts` — 当前 AudioWorklet processor（音频采集线程，本阶段不动 —— D-12）
- `src/audio/frame-types.ts` — FrameMessage 输入类型

### 技术栈研究（权威实现模式与陷阱）
- `.claude/CLAUDE.md` — **downstream 必读**。包含：
  - Recommended Stack（Canvas 2D + requestAnimationFrame）
  - **What NOT to Use**：`setInterval`（用 rAF）、SVG/D3（流式曲线 re-render 太贵 —— 仅静态目标线可用 SVG，但本阶段统一 Canvas 更简）、PixiJS/WebGL（单条 2D 曲线 overkill）
  - **Alternatives**：Canvas 2D vs OffscreenCanvas + Worker（仅主线程 jank 实测超标时迁移，v1 不需要）
  - **Sources**：Canvas API basic animations（rAF canonical）、OffscreenCanvas 升级路径

### 外部 spec / ADR
- 无独立 spec/ADR —— 需求完整捕获在上述规划文档与 CLAUDE.md 中。

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets（Phase 2 已建好 Phase 3 需要的几乎所有数学）
- **`PitchDetectorEngine` + `PitchResult`**（`pitch-engine.ts`）— Phase 3 的数据源。`onResult({pitch, clarity, time} | null)` 直接喂给 pitch-result 环形缓冲。
- **`pitch-utils.ts` 四个纯函数** — Phase 3 直接 import，零新算法：
  - `centsOffTarget(f0, target)` → VIS-03 反馈精度判定（D-06）
  - `centsOffNearest(f0)` → 备用音准显示
  - `isOctaveError(detected, truth, tol=0.02)` → VIS-04 八度剔除（D-08）
  - `frequencyToNoteName(f0)` → VIS-02 音名显示 + D-11 参考音选择器
- **`RingBuffer` 类**（`ring-buffer.ts`）— pitch-result 环形缓冲可复用其形状（O(1) append、定长、按时间窗口快照）。或专用 Float32Array 结构存 {pitch, time, clarity} 元组。
- **`PitchReadout` 类**（`pitch-readout.ts`）— Phase 2 的 DOM 文字驱动；Phase 3 升级其 `setPitch` 显示音名+八度（复用 frequencyToNoteName）+ 保留 Hz + 准/偏高/偏低标记。
- **`LevelBar` 类**（`level-bar.ts`）— DOM 驱动类模板；Canvas `PitchCurve` 类的结构参考（constructor 存 canvas/ctx，writer 方法，reset 方法）。
- **`setStatus`**（`status.ts`）— 中文 UI 字符串规则（Phase 1 已立）。

### Established Patterns
- **rAF 排水模式**（`main.ts` `startRafLoop`）— `while (queue.length > 0) { shift + process }`。Phase 3 在同一 tick 内扩展：排水 → engine.push → 八度剔除 → 写 pitch-result 缓冲 → Canvas 重绘 + 音名/反馈 DOM 更新。**不新增第二 rAF 循环**。
- **纯函数 DSP / 模块化**（`rms.ts` / `pitch-utils.ts`）— 八度剔除层（D-08）应为独立纯函数模块（如 `src/audio/pitch/octave-suppressor.ts`），零依赖、可单测，遵循 rms.ts 约定。
- **DOM 驱动类 + reset 生命周期**（`level-bar.ts` / `pitch-readout.ts`）— Canvas PitchCurve + 音名显示 + 反馈标记都遵循此模式，并在 release path 调 reset()（清缓冲、清 canvas）。
- **中文 UI 字符串**（`status.ts` 规则）— 所有用户可见文字用中文（如「开始」「播放参考音」「准」「偏高」「偏低」）；音名/数字/HZ 语言中立。

### Integration Points
- **`main.ts` `startRafLoop`** — 唯一集成点。Phase 3 在 `engine.push(frame)` 之后、DOM 写入之前插入：八度剔除 → pitch-result 缓冲追加 → Canvas 重绘 → 音名/反馈 DOM 更新。所有这些在 rAF tick 内同步完成。
- **`main.ts` `startCapture`** — 在此构造 PitchCurve / 音名显示 / 参考音控件（Oscillator）等 Phase 3 UI 组件，与 Phase 2 engine 同生命周期。
- **`main.ts` release path**（`releaseMicKeepCaptureFlag`）— Phase 3 UI 组件的 reset() 也要在此调用（清空 pitch-result 缓冲、清 Canvas、停参考音），与 Phase 2 `state.engine?.reset()` 并列。
- **参考音 Oscillator** — 连到 Phase 1 的 AudioContext（手势内创建，AUDIO-04）；独立 GainNode 控音量；**不**进 frameQueue、**不**回灌检测器。
- **`index.html`** — 新增：`<canvas id="pitch-curve">`、音名显示元素、参考音控件（音名按钮组 + 播放/停止按钮 + 音量）。

</code_context>

<specifics>
## Specific Ideas

- **MVP 用户流程（Phase 3 完成后）**：用户打开应用 → 看到 Canvas 钢琴卷帘网格（C3~C6）→ 点「开始」→ 唱一个音 → 实时曲线从右滚入 + 当前音名显示（如「C4 · 262Hz」）→ 停唱则曲线断线、显示「—」→ 选一个参考音（如点「A4」按钮）→ 点「播放参考音」→ 钢琴卷帘上出现 A4 目标线（高亮）+ 喇叭响 A4 → 跟唱 A4 → 曲线在目标线附近变绿（准），偏高变蓝、偏低变橙 → 再点「播放参考音」停止。
- 钢琴卷帘网格：白键/全音用稍亮横线 + 音名标签，黑键/偏音用淡线（视觉层次）。
- 参考音按钮组：C3..C6 共 36 个半音太多，可分组（如仅显示 C3..C5 自然音 + 一个「+」展开半音），或下拉选择。具体形式交 planner。
- 当前 Phase 2 的 `pitch-readout` 已显示 Hz；Phase 3 在同一行加音名（如「C4 · 262.3 Hz · ✓」），不另开元素。

</specifics>

<deferred>
## Deferred Ideas

- **AudioWorklet 内部 MPM 检测迁移**（Phase 2 D-01 原计划）— **显式推迟**（本阶段 D-12）。触发条件：实测延迟超预算，或 Phase 6 加入移动端低规格目标。
- **OffscreenCanvas + Worker 渲染迁移** — 仅在主线程 jank 实测超标时考虑（CLAUDE.md 标注 v1 不需要）。
- **练习模式 / 目标旋律来源 / 评分 / ExerciseMode 接口** — Phase 4。本阶段参考音选择器是简单 UI 控件，不是可插拔策略。
- **自适应容差窗口**（根据练习难度调整 ±10 cents）— Phase 4 可调难度（EXER-04 已 deferred）。
- **可视化主题/外观自定义**（深色模式、配色方案）— v1.x。
- **整段练习回看 / 录制回放** — Phase 5 持久化的延伸。

</deferred>

---

*Phase: 3-可视化与反馈（Visualization + Feedback）*
*Context gathered: 2026-07-04*
