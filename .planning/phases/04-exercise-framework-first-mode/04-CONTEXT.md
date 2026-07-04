# Phase 4: 练习框架与首个模式（Exercise Framework + First Mode）- Context

**Gathered:** 2026-07-04
**Status:** Ready for planning

<domain>
## Phase Boundary

Phase 4 在 Phase 1–3 已建好的「采集 → 检测 → 八度剔除 → 可视化/反馈」管线上，叠加**练习框架与第一个真正可玩的练习模式**：

1. **EXER-01** —— 抽出可插拔的练习框架接口（`ExerciseMode` / `TargetProvider` / `ScoringStrategy`），使新增练习模式无需改动核心音频管线。接口用「音高匹配」这一个真实实现验证，而非空抽象（SC2）。
2. **EXER-02** —— 端到端可玩的「音高匹配」模式：系统给目标音 → 用户跟唱 → 实时对比 → 给出准/偏高/偏低反馈 → 给出得分。
3. **SC3** —— 反馈与得分基于经过八度误差剔除（Phase 3 VIS-04 `OctaveSuppressor`）的对比结果，不把正确的音误判为错误。

**本阶段明确不做（属于后续阶段）：**
- ❌ 一键重练闭环、localStorage 持久化、练习历史（→ Phase 5 LOOP-01 / PERS-01 / PERS-02）
- ❌ 音阶练声模式、可调难度/容差、听音复唱（→ v1.x EXER-03/EXER-04，v2 ADV-01）
- ❌ 移动端加固、iOS Safari 适配、HTTPS 部署配置（→ Phase 6）
- ❌ 目标音序列/关卡玩法、用户自选目标音（→ 未来模式扩展；本阶段 pull 接口已预留）

**验收要点（来自 ROADMAP Success Criteria）：**
1. 用户可完成一次端到端「音高匹配」：系统给目标音 → 用户跟唱 → 实时对比 → 准/偏高/偏低反馈 → 得分
2. 可插拔接口（ExerciseMode / TargetProvider / ScoringStrategy）已用一个真实实现验证，新增模式无需改核心管线
3. 反馈与得分基于八度剔除后的对比结果

</domain>

<decisions>
## Implementation Decisions

### 玩法形态（Exercise Play Form）
- **D-01:** **单目标持续音**模式。系统给一个恒定目标音（默认 A4 = 440Hz），用户持续跟唱固定时长，实时反馈 + 结束得分。`TargetProvider` 形状 = 恒定频率（最简形态，SC2 最小但真实的实现）。
- **D-02:** 目标音由**系统固定给出**（默认 A4）。契合 EXER-02「系统给出目标音」措辞；配合 Phase 5 LOOP-01 一键重练形成「反复练同一音直到达标」闭环。不随机、不由用户选（用户选/随机留作未来扩展）。
- **D-03:** **静默匹配** —— 练习进行中**不播放参考音**，仅显示钢琴卷帘目标线，用户凭内心音高感唱。这是「音高匹配」相对 Phase 3「边听边跟」的新价值（训练内心音高 + 音准）。`TargetProvider` 只供视觉目标，**不耦合 `ReferenceToneControl` / OscillatorNode**。Phase 3 自由态参考音功能在非练习时保留。
- **D-04:** 目标线视觉**复用 Phase 3** —— 单根虚线目标线（`PitchCurve.setTarget`）+ 曲线逐段绿/蓝/橙（`centsToColor`）。零新渲染代码。

### 练习生命周期（Practice Lifecycle）
- **D-05:** **可选叠加层**编排。保留 Phase 1/3「开始/停止」mic toggle 不变（开 mic = 自由可视化）；新增独立「开始练习」控件，仅 mic 开启后可用（复用 `main.ts` `referenceToggle` 的 disabled/enabled 模式）。练习是 mic 期内一段可选括号：开始练习 → 计时评分 → 结束 → 出分 → 回自由态（mic 仍开，可再练或停止）。
- **D-06:** **固定时长 10 秒**。点「开始练习」后计时 10 秒，到时自动结束 + 出分。状态机简单（running → finished）。10s 与 `PitchResultBuffer` 的 10s 可视化窗口**巧合但概念不同**（练习时长 = 评分采样区间；缓冲窗口 = 滚动可视范围）。时长可调留后续。
- **D-07:** **中断即作废·不评分**。任何中断（用户停 mic / 切后台触发 Phase 1 D-04 `visibilitychange` 释放 / 提前结束）都作废本次练习、不出分，需重新「开始练习」。与 D-04「切后台即释放 mic、需重新开始」语义一致（练习与 mic 同生命周期）。10 秒短任务重练成本低。
- **D-08:** **出分后回自由态 + 得分临时显示**。10 秒到时：练习结束，显示得分（准确率% + 分级），mic 保持开启、曲线继续自由滚动。用户可再点「开始练习」重练（目标固定 A4 = 重练同一内容）。正式「一键重练闭环 + localStorage 持久化」留 Phase 5。

### 评分模型（Scoring）
- **D-09:** 主公式 = **准确率% + 分级标签**。10 秒练习期内 voiced 帧中 `|centsOffTarget(pitch, targetHz)| ≤ 10` 的占比 → 百分比；映射分级（初值门槛 ≥90% = 优秀 / ≥70% = 良好 / <70% = 再练，可调）。复用 `feedback-color` ±10 cents 门 + Phase 2 `centsOffTarget`。SC3 满足（基于 `OctaveSuppressor` 八度剔除后的 `PitchResult`）。
- **D-10:** **实时滚动 + 结束定格**。练习中得分实时更新（O(1) 增量累计：维护 `inTuneFrames` / `voicedFrames` 计数），到时定格最终值。与 Phase 3 D-07 逐帧实时哲学一致。**不**每帧重算缓冲。
- **D-11:** **null 不计分母·仅统计 voiced**。准确率 = inTune voiced / 总 voiced。静音/换气/噪声（clarity < 0.9 → null，Phase 2 D-04）不参与，不惩罚「没在唱的瞬间」。配**最小 voiced 样本门槛**（初值可调）防「只唱一下碰巧准」→ 不足则提示采样不足、不出分。
- **D-12:** 分级为**反馈参照·无强制过关**。出分显示% + 分级作为参照，用户自评是否满意（契合 PROJECT.md「达到目标或自我满意」）。不设「过关打断」（D-06 固定 10 秒已定）。门槛初值 Claude discretion。**不**引入连胜/徽章游戏化（PROJECT.md Out of Scope）。

### 接口抽象形状（Pluggable Interfaces — EXER-01 / SC2）
- **D-13:** `TargetProvider` = **pull**。`getTarget(time): Target | null` —— 给定 wall-clock time（`handle.ctx.currentTime`，与 `PitchResult.time` 同轴 CF-04）返回当前应唱目标。单目标实现（如 `ConstantTargetProvider`）恒定返回 A4（忽略 time）；未来序列模式按 time 查表。与 `PitchResultBuffer.snapshotInto(time)` 同构。**不**引入新定时器/事件调度（守 CF-06 单 rAF 循环）。
- **D-14:** `ScoringStrategy` = **流式增量**。`onResult(r: PitchResult | null, target: Target)` 每帧增量更新（O(1)：inTune/voiced 计数）+ `getScore(): { accuracy, grade, voicedFrames, inTuneFrames }`。与 `PitchDetectorEngine.onResult` 回调同构（同一 rAF tick 内调用）。`voicedFrames` 字段用于 D-11 最小样本门槛判定。ScoringStrategy 自带状态、在 `mode.start()` 时构造/重置 → 评分从练习首个帧开始计，**不依赖 buffer 清空**，与可视化解耦。
- **D-15:** `ExerciseMode` **持状态机**。接口：`start(startTime)` / `tick(time, latestResult)` / `isFinished(time): boolean` / `getResult(): Score`。`PitchMatchMode` 实现持有 10 秒计时（D-06）+ running/finished 状态 + 中断作废（D-07）+ 组合一个 `TargetProvider`（D-13）和 `ScoringStrategy`（D-14）。`main.ts` rAF tick 只调 `mode.tick` / `mode.isFinished` / `mode.getResult` —— 新增模式不改 `main.ts`（守 EXER-01「新增模式无需改动核心管线」）。
- **D-16:** **最小接口 + 单实现验证**（YAGNI）。只抽 `PitchMatchMode` 实际用到的接口，**不**为未来模式做投机性抽象。SC2 由 `PitchMatchMode` 这一个真实实现验证。未来加音阶模式（v1.x EXER-03）时若接口不够再扩展（那时有双实现参照，抽象更准）。契合 CLAUDE.md「ship the simplest thing that visibly works」。D-13/D-14 已保证接口可扩展（pull `TargetProvider` 支持未来序列）。

### Carrying Forward（上游已锁定，不再讨论）
- **CF-01:** 技术栈 = Vite + vanilla TypeScript + 原生 DOM/Canvas + `requestAnimationFrame`，不用 React / 元框架 / `setInterval`（Phase 1/2/3）。
- **CF-02:** `PitchResult` 线格式 `{ pitch, clarity, time }`（Phase 2 D-02）不变。评分与可视化都消费此格式。
- **CF-03:** clarity 0.9 门控 + 低于阈值发 `null`（Phase 2 D-03/D-04）—— 评分 null 不计分母的来源（D-11）。
- **CF-04:** 不硬编码采样率（Phase 1/2）；wall-clock 用 `handle.ctx.currentTime`（与 `PitchResult.time` 同轴）。
- **CF-05:** AudioWorklet-only 采集架构（Phase 1 D-02），无 AnalyserNode 回退。Phase 4 不动采集层。
- **CF-06:** 集成点 = `main.ts` `startRafLoop`，同一 rAF tick 内扩展（Phase 3 CF-06）；`ExerciseMode.tick` / `ScoringStrategy.onResult` 在此 tick 内同步调用，**不新增第二 rAF / 定时器**。
- **CF-07:** 八度剔除层（`OctaveSuppressor`，Phase 3 VIS-04）位于反馈之前 —— 评分消费的是 buffer 中**已剔除**的 `PitchResult`（SC3）。Phase 4 不重复做八度抑制。
- **CF-08:** 中文 UI 字符串规则（`status.ts`）——「开始练习」「结束练习」「准确率」「优秀/良好/再练」等用户可见文字用中文；音名/数字/Hz 语言中立。

### Claude's Discretion（架构细节，交由 researcher/planner 产出）
- `Target` / `Score` 类型的精确字段形状（`Target` 可为 `{ hz, label? }`；`Score` 含 `{ accuracy, grade, voicedFrames, inTuneFrames }` + 可能的 `durationSec`）。
- `ExerciseMode.tick` 的精确签名 —— mode 内部调 `provider.getTarget(time)` 喂 `scorer.onResult`，故 `tick(time, r)` 只需 time + 最新 PitchResult。
- `ScoringStrategy` 的 `reset()` 时机（`mode.start()` 调用）与 D-11 最小样本门槛的精确阈值。
- 分级门槛初值（90% / 70%）与是否暴露为可配置常量。
- 「开始练习」控件的 DOM 形态（单按钮触发 10 秒练习 / 是否显示倒计时读数）。
- 得分显示区的 DOM 形态（临时浮层 vs 固定区域；实时滚动与定格的呈现）。
- **练习进行中是否禁用 Phase 3 参考音控件**（`referenceToggle` + `noteSelector`）—— 倾向**禁用**（D-03 静默匹配语义；练习中播参考音会破坏练习价值）。
- 练习态与自由态是否共用同一 `PitchCurve` —— 倾向共用（D-04 复用），练习态只是 `setTarget(A4)` 持续 + 评分叠加。
- 练习态是否在 Canvas 上叠加倒计时/进度条 —— MVP 倾向 DOM 文字读数（复用 `PitchReadout` 模式），Canvas 不改。
- 时序细节：练习开始瞬间 `ScoringStrategy` 重置（自带状态，不碰 buffer）；`PitchResultBuffer` 可不清空（可视化连续滚动无断）—— 若希望练习态曲线「从零开始」，可在 `mode.start()` 调 `buffer.clear()`，planner 权衡。

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### 项目规划（权威范围与验收）
- `.planning/ROADMAP.md` §Phase 4 — 目标、3 条 Success Criteria、依赖 Phase 3、需求映射 EXER-01/02
- `.planning/REQUIREMENTS.md` §EXER-01, EXER-02 — 框架接口 + 音高匹配模式逐条定义；§Out of Scope（重度游戏化排除，呼应 D-12）
- `.planning/PROJECT.md` — Core Value（「达到目标或自我满意」呼应 D-12）、Constraints、Key Decisions（「练习模式先留接口」）
- `.planning/STATE.md` §Blockers/Concerns — 无 Phase 4 特异 blocker（上游音频/检测/可视化/八度剔除皆已解决）

### Phase 3 产物（Phase 4 直接上游 + 最大复用源）
- `.planning/phases/03-visualization-feedback/03-CONTEXT.md` — Phase 3 决策全集，特别是 **D-05（目标 = 参考音 → Phase 4 泛化为 TargetProvider）**、D-06（±10 cents 反馈门 → D-09 评分复用）、D-07（逐帧实时 → D-10 实时滚动沿用）、CF-06（单 rAF 集成点）
- `src/main.ts` — **唯一集成点**：`startRafLoop`（rAF 排水 → engine.push → onResult 链）、`startCapture`（组件构造）、`releaseMicKeepCaptureFlag`（reset 顺序 T-02-07）、`wireReferenceToneControls`（disabled/enabled 模式，D-05 复用）
- `src/ui/pitch-curve.ts` — `PitchCurve.setTarget(hz)`（D-04 目标线复用，已就位）
- `src/ui/feedback-color.ts` — `centsToColor` / `centsToLabel` ±10 cents 门（D-09 评分准线 + 中文标签复用）
- `src/audio/pitch/pitch-result-buffer.ts` — `PitchResultBuffer`（10s 窗口、`snapshotInto`；D-06 时长巧合）
- `src/audio/pitch/octave-suppressor.ts` — `OctaveSuppressor`（CF-07 评分输入的八度剔除层）
- `src/ui/reference-tone.ts` — `ReferenceToneControl`（Phase 3 D-05；Phase 4 练习模式 D-03 **不耦合**，自由态保留）

### Phase 2 产物（管线 + 数学）
- `.planning/phases/02-pitch-detection-algorithm/02-CONTEXT.md` — D-02（push/emit）、D-03/D-04（0.9 门控 + null）
- `src/audio/pitch/pitch-engine.ts` — `PitchDetectorEngine` + `PitchResult` + `onResult`（D-14 `ScoringStrategy.onResult` 的同构模板）
- `src/audio/pitch/pitch-utils.ts` — `centsOffTarget`（D-09 评分核心）、`isOctaveError`、`frequencyToNoteName`

### Phase 1 产物（采集 + 生命周期，本阶段不修改其内部）
- `.planning/phases/01-audio-pipeline-foundation/01-CONTEXT.md` — D-04（visibilitychange 释放，D-07 中断作废沿用）
- `src/audio/audio-pipeline.ts` — `AudioPipelineHandle`（`ctx.currentTime`、`frameQueue`、`sampleRate`）

### 技术栈研究（权威实现模式与陷阱）
- `.claude/CLAUDE.md` — **downstream 必读**。Stack Patterns by Variant 明确「`TargetProvider` / `Scorer` 可插拔策略模块」（D-13 / D-14 / D-15 的架构依据）；What NOT to Use（无 React / 元框架 / `setInterval`）；「ship the simplest thing that visibly works」（D-16 YAGNI 依据）

### 外部 spec / ADR
- 无独立 spec/ADR —— 需求完整捕获在上述规划文档与 CLAUDE.md 中。

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets（Phase 1–3 已建好 Phase 4 需要的几乎所有计算与 UI）
- **`PitchResult { pitch, clarity, time }`**（`pitch-engine.ts`）— 评分输入。
- **`centsOffTarget(pitch, targetHz)`**（`pitch-utils.ts`）— D-09 评分核心，`|cents| ≤ 10` 判定（直接复用，零新算法）。
- **`centsToColor` / `centsToLabel`**（`feedback-color.ts`）— ±10 cents 门 + 中文标签（准/偏高/偏低），D-09 评分与展示复用。
- **`PitchCurve.setTarget(hz)`**（`pitch-curve.ts`）— D-04 目标线，已就位（Phase 3 D-05 已接 `ReferenceToneControl.onTargetChange`）。
- **`PitchResultBuffer.snapshotInto(snapBuf, nowTime)`**（`pitch-result-buffer.ts`）— 可视化源；D-06 10s 巧合。
- **`OctaveSuppressor`**（`octave-suppressor.ts`）— `onResult` 链中已位于 `buffer.append` 之前（CF-07）—— 评分输入天然已八度剔除，无需重做。
- **`PitchDetectorEngine.onResult`**（`pitch-engine.ts`）— `ScoringStrategy.onResult` 的同构模板（有状态对象 + 回调 + reset 生命周期）。
- **`referenceToggle` 的 disabled/enabled 模式**（`main.ts` `wireReferenceToneControls`）— 「开始练习」控件启用模式模板（D-05，mic 开启前 disabled）。
- **`PitchReadout` / `LevelBar`**（DOM 驱动类）— 得分显示类 / 倒计时读数类的结构参考（constructor 存元素、writer 方法、reset）。
- **`setStatus` / `StatusText`**（`status.ts`）— 中文 UI 字符串规则（CF-08）。

### Established Patterns
- **rAF 排水 + 同 tick 扩展**（`main.ts` `startRafLoop`，CF-06）— `ExerciseMode.tick` / `ScoringStrategy.onResult` 在 `engine.push` 的 `onResult` 回调内同步调用，不新增第二循环。
- **onResult 回调链顺序（Pitfall 8）**— 现为 `suppress → buffer.append → readout`；Phase 4 在此链挂 `mode.tick(r)`：`suppress → buffer.append → mode.tick → readout`（评分与显示解耦；精确位置 planner 定）。
- **纯函数 DSP / 模块化**（`pitch-utils.ts` / `feedback-color.ts`）— `ScoringStrategy` 的纯计算（counts → accuracy%）应为独立可单测模块；有状态部分（计数器）遵循 `PitchDetectorEngine` 类模式。
- **DOM 驱动类 + reset 生命周期**（`pitch-readout.ts` / `level-bar.ts`）— 得分显示类、`ExerciseMode` UI 遵循此模式，`reset()` 在 `releaseMicKeepCaptureFlag` 调用（T-02-07 顺序，与 `referenceTone.reset` / `pitchCurve.reset` 并列）。
- **中文 UI 字符串**（`status.ts`）— 「开始练习」「结束练习」「准确率」「优秀/良好/再练」用中文。

### Integration Points
- **`main.ts` `startRafLoop` tick** — 唯一集成点。在 `onResult` 回调链内（`suppress → buffer.append` 之后）插入 `mode.tick(time, suppressed)` → 内部 `scorer.onResult(r, target)`（O(1) 增量）；tick 后查 `mode.isFinished(time)`，到时触发结束 + 出分 + 回自由态（D-08）。
- **`main.ts` `startCapture`** — 在此构造 `ExerciseMode`（`PitchMatchMode`，组合 `ConstantTargetProvider(A4)` + `AccuracyScorer`），与 Phase 3 组件同生命周期；mode 与 mic 采集绑定（D-05 叠加层，仅 mic 开启后「开始练习」可用）。
- **`main.ts` `releaseMicKeepCaptureFlag`（T-02-07 顺序）**— `ExerciseMode` / scorer 的 reset 也要在此调用（与 `referenceTone.reset` / `pitchCurve.reset` 并列），确保中断作废（D-07）与下次练习干净开始。
- **「开始练习」控件** — 新增 DOM 元素（`index.html`），复用 `referenceToggle` 的 disabled/enabled 模式（mic 开启前 disabled）。
- **得分显示区** — 新增 DOM 元素（`index.html`），实时滚动显示准确率% + 分级（D-10）。
- **`index.html`** — 新增：开始练习按钮、得分显示元素（可能含倒计时读数）。

</code_context>

<specifics>
## Specific Ideas

- **MVP 用户流程（Phase 4 完成后）**：用户打开应用 → 点「开始」（开 mic，自由可视化）→ 点「开始练习」→ 钢琴卷帘出现 A4 目标线（静默，无参考音）→ 倒计时 10 秒，边唱边看曲线进绿（准）/蓝（偏高）/橙（偏低），得分实时滚动（如「准确率 65% · 良好」）→ 10 秒到 → 出分定格（如「准确率 82% · 优秀」）→ 回自由态（mic 仍开、曲线继续滚动）→ 可再点「开始练习」重练，或点「停止」关 mic。
- 目标音默认 A4 = 440Hz（ISO 16 标准，`reference-tone.ts` `A4_HZ` 常量可复用作 single source of truth）。
- 得分实时滚动：练习中每帧 `onResult` 更新计数 → `getScore` → DOM 写入（同 rAF tick，CF-06）；分级标签随百分比变化（优秀/良好/再练）。
- **评分与可视化解耦**：`ScoringStrategy` 自带计数器（从 `mode.start` 开始计），**不碰** `PitchResultBuffer`；buffer 继续供 `PitchCurve` 滚动。两者都消费同一个 post-suppression `PitchResult`（CF-07 / SC3）。
- **「反复练习直到满意」（PROJECT.md）**：Phase 4 目标固定 A4，「开始练习」可反复点 = 重练同一内容；Phase 5 LOOP-01 正式化为明确「重练上一次」+ PERS-01 localStorage 存得分。

</specifics>

<deferred>
## Deferred Ideas

- **音阶练声模式**（序列目标、逐音评分）— v1.x EXER-03。Phase 4 的 pull `TargetProvider`（D-13）与 `ExerciseMode` 持状态机（D-15）已为其铺路：届时新增 `ScaleMode` + `SequenceTargetProvider`，不改 `main.ts`。
- **可调难度/容差**（±10 cents 门可调）— v1.x EXER-04。Phase 4 用固定 ±10 cents（复用 Phase 3 D-06）。
- **听音复唱模式**（录音窗口状态机）— v2 ADV-01，最高复杂度。
- **用户自选目标音练习**（复用 Phase 3 note-selector 作为练习目标）— Phase 4 D-02 选系统给固定；用户选留作未来扩展（D-13 pull 接口已支持）。
- **目标音序列/关卡玩法** — Phase 4 D-01 选单目标持续音；序列玩法留未来（D-13 支持但 MVP 不做）。
- **一键重练闭环 + localStorage 持久化** — Phase 5 LOOP-01 / PERS-01 / PERS-02。Phase 4 出分后回自由态、不存数据。
- **练习历史与成绩查看** — v1.x HIST-01。
- **参考音在练习中的辅助**（预览式 2 秒提示）— Phase 4 D-03 选静默匹配；预览式留未来。
- **过关线/轻量游戏化**（达标 UI 提示）— Phase 4 D-12 选反馈参照无强制过关；PROJECT.md 排除重度游戏化。

</deferred>

---

*Phase: 4-练习框架与首个模式（Exercise Framework + First Mode）*
*Context gathered: 2026-07-04*
