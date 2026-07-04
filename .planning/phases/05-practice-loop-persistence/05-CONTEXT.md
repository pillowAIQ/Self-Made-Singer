# Phase 5: 练习闭环与持久化（Practice Loop + Persistence）- Context

**Gathered:** 2026-07-05
**Status:** Ready for planning

<domain>
## Phase Boundary

Phase 5 在 Phase 1–4 已建好的「采集 → 检测 → 八度剔除 → 可视化/反馈 → 可插拔练习框架 + 端到端可玩「音高匹配」模式」之上，**闭合练习循环 + 落地本地持久化**：

1. **LOOP-01** —— 一键「重练」：练习结束后立即以相同内容（固定 A4）再次练习，反复直到满意。
2. **PERS-01** —— 练习结果（得分等**派生数据**，不含原始音频）保存到浏览器 localStorage，刷新/重开页面后仍在。
3. **PERS-02** —— 数据 schema 向前兼容：为未来云同步预留扩展空间，后续接入云同步无需重写本地存储层。
4. **SC4** —— localStorage 写入不发生在音频帧处理路径上（不阻塞检测/可视化）。

**本阶段明确不做（属于其它阶段）：**
- ❌ 练习历史/成绩**查看界面**（列表、趋势、薄弱音区分析）→ v1.x **HIST-01**。Phase 5 只**存**，不做**看**的 UI。
- ❌ 音阶练声、可调难度/容差、听音复唱 → v1.x EXER-03/EXER-04，v2 ADV-01。
- ❌ 移动端加固、iOS Safari 适配、HTTPS 部署配置 → Phase 6。
- ❌ 云同步、账号系统 → v2+（PROJECT.md Out of Scope；PERS-02 只为它预留 schema 扩展位）。
- ❌ 「最佳成绩」/连胜/徽章游戏化 → PROJECT.md Out of Scope（本阶段不做任何游戏化呈现）。

**验收要点（来自 ROADMAP Success Criteria）：**
1. 用户在一次练习结束后，可通过一键「重练」立即以相同内容再次练习，反复进行直到满意（LOOP-01）
2. 应用把练习结果（得分等派生数据，不含原始音频）保存到浏览器 localStorage，刷新/重开页面后结果仍在（PERS-01 / SC2）
3. 数据 schema 向前兼容：为未来云同步预留扩展空间，后续接入云同步时无需重写本地存储层（PERS-02）
4. localStorage 写入不发生在音频帧处理路径上（不阻塞检测/可视化）（SC4）

**⚠️ 关键代码侦察结论（影响 LOOP-01 范围）：** Phase 4 的 `isFinished` 分支（`main.ts` 10s 自动结束）**没有重新启用 `#practice-toggle`、也未把标签从「结束练习」复位回「开始练习」**。即：当前一次练习正常 10s 结束后，练习按钮卡在 `disabled` + 「结束练习」，用户**无法一键重练**（得先「停止」关麦再「开始」重开麦）。因此 **LOOP-01 并非"已被 Phase 4 满足"** —— 闭合这个缺口（`isFinished` 后复位 `#practice-toggle` + 落盘本次结果）正是 Phase 5 的具体工作。详见 `<code_context>` Integration Points。

</domain>

<decisions>
## Implementation Decisions

> 用户将全部 4 个灰色地带**委派为推荐默认**（"按推荐默认交给 researcher/planner"）。以下每条都是**具体决策**（非 TBD），标 **[委派默认]** 表示用户已批准此默认、可在 plan 阶段微调；标 **[侦察发现]** 表示源于代码侦察的硬约束。

### 一键重练形态（LOOP-01）
- **D-01 [委派默认 + 侦察发现]:** **复用现有「开始练习」按钮作为一键重练**，不新增独立「重练」按钮（YAGNI；新增按钮与「开始练习」功能完全重叠）。Phase 4 D-02 已锁目标固定 A4，故"同一内容"= A4，重练=再跑一次 A4 10s 匹配，天然满足。
- **D-02 [侦察发现·必须修]:** **`isFinished` 分支必须复位 `#practice-toggle`** —— 重新 `disabled = false` + 标签置回「开始练习」+ `aria-pressed="false"`，与现有 `resetPracticeToggleToIdle` 不同（后者会把按钮置 disabled，因它假设 mic 已关；重练场景 mic 仍开）。这是 LOOP-01 端到端可用的**必要修复**——否则练习正常结束后按钮卡死、重练断裂。复位后用户点「开始练习」→ `startPractice` → 新的 10s A4 练习，即一键重练。
- **D-03 [委派默认]:** **重练需 mic 开启**（练习是 mic 期内的叠加层，Phase 4 D-05）。若用户在 mic 关闭时尝试触发练习/重练，复用现有 `STATUS_PRACTICE_NEEDS_MIC`（"请先开始采集再练习"）提示，不自动开麦（开麦必须由用户手势触发，AUDIO-04）。
- **D-04 [委派默认]:** **重练与落盘的时序**：10s `isFinished` 触发 → `getResult()` 取最终分（Pitfall 4：必须在 `reset()` 之前）→ **落盘本次结果（PERS-01）** → 复位 `#practice-toggle`（D-02）→ `setFinal` 定格显示 → 回自由态，等待用户一键重练。落盘与按钮复位在同一 `isFinished` 分支内完成，闭环成立。

### 持久化的可见呈现（PERS-01 + SC2）
- **D-05 [委派默认·最可商榷项]:** **v1 静默持久化、不做查看界面**。Phase 5 只交付**存储层 + 向前兼容 schema + 重练闭环**；任何"看历史"的 UI（列表/趋势/最佳）归 v1.x HIST-01。SC2「刷新/重开页面后结果仍在」按**数据存活**理解：重载后 localStorage 中记录仍在（可供未来 HIST-01 读取），真机签收方式 = "做一次练习 → 刷新 → DevTools 检查 localStorage 记录存在" 或一个 dev-only 临时读数。
- **D-06 [备选·未锁]:** 若 researcher/planner 认为 SC2 需对用户**可感知**，最低成本的变体是加**一行极简「上次成绩」回显**（单 DOM 槽，复用 `ScoreDisplay`/`PitchReadout` 模式；非列表、非分析、非游戏化）。这是 HIST-01 边界内可接受的灰色地带——**默认不做**，但 planner 可在"SC2 真机签收可验证性"与"HIST-01 边界严守"之间权衡后启用。任何超出"上次一条"的呈现（列表/最佳/趋势）一律推迟到 HIST-01。

### 记录内容与留存策略（PERS-01）
- **D-07 [委派默认]:** **每条记录字段** = `{ target: { hz, label }, score: { accuracy, grade, voicedFrames, inTuneFrames }, durationSec, timestamp, schemaVersion }`。
  - `target` —— 复用 Phase 4 `Target` 形状（`{ hz, label? }`），当前固定 `{ hz: A4_HZ, label: 'A4' }`。存目标而非隐含，便于未来多目标/序列模式（EXER-03）记录区分。
  - `score` —— **原样复用 Phase 4 `Score` 四字段**（`accuracy`/`grade`/`voicedFrames`/`inTuneFrames`）。这是已定义的派生数据线格式（types.ts），无原始音频、无 PII（呼应 Phase 4 隐私姿态 T-01-08/T-03）。
  - `durationSec` —— 练习时长（当前固定 10，DEFAULT_DURATION_SEC）。存值而非隐含，为未来可调时长（EXER-04）与 HIST-01 分析预留。
  - `timestamp` —— 练习**结束时刻**（`Date.now()` 毫秒数；main-thread 业务代码可用，Workflow 脚本禁用与此处无关）。HIST-01 列表排序键。
  - `schemaVersion` —— 见 D-09。
- **D-08 [委派默认]:** **留存策略 = 单 localStorage key 存数组，滚动上限最近 50 条**（FIFO 丢弃最旧）。单设备个人应用，每条 ~100B，50 条 ~5KB 远低于 5MB localStorage 预算。上限暴露为命名常量（如 `MAX_RECORDS = 50`），可调。不按天数淘汰（个人练习频次低，条数上限更可预测）。
- **D-09 [委派默认]:** **「采样不足」结果存；中断/abort 不存。**
  - 「采样不足」（voicedFrames < MIN_VOICED_FRAMES，grade='采样不足'）是一次真实但质量低的尝试 → **存**（诚实记录，契合 PROJECT.md「诚实测量」；HIST-01 将如实展示）。
  - 中断/abort（Phase 4 D-07：用户停 mic / 切后台 / 提前「结束练习」）→ **不存**（abort 路径走 `fullReset`/`releaseMicKeepCaptureFlag`，从不进入 `isFinished` 分支、从不出分，`getResult()` 在 reset 后读为 0/采样不足 —— 故落盘只发生在正常 10s 结束的 `isFinished` 分支，天然排除 abort）。

### localStorage 写入时机与 SC4（SC4）
- **D-10 [委派默认]:** **写入点 = `isFinished` 分支**（`main.ts` `startRafLoop` tick 内，10s 边界触发，**每练习仅 1 次**）。该分支位于逐帧 `while-drain`（`computeRMS` + `engine.push` + suppressor + buffer + `mode.tick`）**之外** —— 按字面 SC4「不在音频帧处理路径上」已满足。
- **D-11 [委派默认·planner 裁量]:** 实际 `localStorage.setItem` **用 `queueMicrotask` 延后到 tick 让出之后**执行，严格离开 rAF 渲染/计算路径，杜绝结束瞬间的任何潜在卡顿。`setItem` 是同步阻塞 API，但单次 ~5KB 写入是亚毫秒级；microtask 延后是边际稳健性提升。是否延后、是否用 `requestIdleCallback` 包装，交 planner 在「最简直接写」与「严格 off-tick」间权衡（倾向 microtask：实现成本几乎为零）。
- **D-12 [委派默认]:** **读取时机 = 应用加载（`wireUi` / DOMContentLoaded）**，在 `installSecureContextGate` 之后、mic 相关逻辑之前。读一次到内存模块级状态，供 D-06（若启用「上次成绩」回显）与未来 HIST-01 使用。**读取不得发生在任何音频帧路径**（加载期一次性读取天然满足）。
- **D-13 [委派默认]:** **localStorage 不可用 / 解析失败 / schema 不兼容 → 优雅降级**：`try/catch` 包裹读写；失败时静默（不阻断应用，mic/检测/可视化/重练全不受影响），可选 `console.warn`。SSR/隐私模式/配额满/QuotaExceededError 都不应让训练器挂掉（呼应 Phase 6 的"加固"精神，但本阶段只做不崩）。

### Carrying Forward（上游已锁定，不再讨论）
- **CF-01:** 目标固定 A4（Phase 4 D-02）——「同一内容」= A4，重练天然成立；用户自选目标/随机留未来扩展。
- **CF-02:** `Score { accuracy, grade, voicedFrames, inTuneFrames }` 已是纯派生数据线格式（Phase 4 types.ts）——持久化输入已就绪，无原始音频、无 PII。
- **CF-03:** 10s 固定练习 + 结束在 `isFinished` 分支 + **`getResult()` 必须在 `reset()` 之前**（Phase 4 D-06 / Pitfall 4）—— 天然的持久化写入点，落盘必须读 `finalScore` 后再 `reset()`。
- **CF-04:** 中断即作废·不出分（Phase 4 D-07）—— abort 路径无落盘（D-09）。
- **CF-05:** 单 rAF 循环、中文 UI 字符串规则（`status.ts` CF-08）、vanilla TS / 无 React / 无元框架 / 无 `setInterval`（Phase 1/2/3/4）。
- **CF-06:** AudioWorklet-only 采集架构（Phase 1 D-02），Phase 5 不动采集/检测/可视化/八度剔除层。
- **CF-07:** 「诚实测量、无重度游戏化」（PROJECT.md Core Value + Out of Scope）—— 本阶段不做最佳/连胜/徽章呈现（D-05/D-06）。

### Claude's Discretion（架构细节，交由 researcher/planner 产出）
- **存储模块的文件位置与形状** —— 倾向新建 `src/persistence/` 目录（如 `practice-store.ts`），纯函数 + 模块级缓存，与 `src/exercise/`、`src/ui/` 平级；不污染 `src/audio/` 音频路径。精确 API（`loadAll()` / `append(record)` / 内部 `prune()`）由 planner 定。
- **版本化信封的精确形状（PERS-02）** —— 倾向 `{ version: number, records: PracticeRecord[] }` 顶层信封 + 每条记录自带 `schemaVersion`；未来云同步时可整体上传/合并信封。`version` 的初始值、迁移函数（`migrate(old) → new`）形状交 planner（为 PERS-02「无需重写本地层」预留）。
- **localStorage key 命名** —— 倾向带命名空间前缀防冲突，如 `sms:practice-records:v1`（key 内嵌版本便于人工调试）。planner 定。
- **复位 `#practice-toggle` 的精确实现（裁量 D-02）** —— 是新增一个 `resetPracticeToggleToFreeMode(els)`（mic 开、按钮可用、标签「开始练习」）区别于 `resetPracticeToggleToIdle`（mic 关、按钮 disabled），还是在 `isFinished` 分支内联复位；planner 权衡（倾向前者，与现有 reset* 家族对称）。
- **microtask 延后的精确包装（裁量 D-11）** —— 内联 `queueMicrotask(() => store.append(...))` vs 在 store 模块内自带异步写；planner 定。
- **「上次成绩」回显是否启用（裁量 D-06）** —— 默认不启用（D-05）；若 planner 评估 SC2 真机签收需要可感知性，可启用单行回显，精确 DOM 槽位复用 `ScoreDisplay` 模式。
- **timestamp 的呈现格式（若 D-06 启用）** —— Date.now() 存储，呈现时格式化（planner 定，CF-08 中文）。
- **单元测试覆盖** —— store 的纯函数（append/prune/migrate/schema 兼容）应 Wave-0 单测（mirror Phase 2/3/4 纯函数测试模式）；`isFinished` 分支的复位 + 落盘时序（Pitfall 4）应有回归守护。

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### 项目规划（权威范围与验收）
- `.planning/ROADMAP.md` §Phase 5 —— 目标、4 条 Success Criteria（含 SC4 写入路径约束）、依赖 Phase 4、需求映射 LOOP-01/PERS-01/PERS-02
- `.planning/REQUIREMENTS.md` §LOOP-01, PERS-01, PERS-02 —— 逐条定义；§v1.x HIST-01（历史查看，本阶段不做的边界）；§Out of Scope（账号/云同步/重度游戏化排除，呼应 D-05/D-06/CF-07）
- `.planning/PROJECT.md` —— Core Value（「达到目标或自我满意」呼应重练闭环 LOOP-01）、Constraints（**Browser storage: v1 练习结果仅存 localStorage** —— 本阶段权威约束）、Out of Scope（云同步/账号留后续 → PERS-02 只为它预留）、Key Decisions（「v1 纯前端、无账号 — Pending」）
- `.planning/STATE.md` §Deferred Items —— EXER-03/EXER-04/HIST-01 均为 v1.x，本阶段不触碰

### Phase 4 产物（Phase 5 直接上游 + 最大复用源）
- `.planning/phases/04-exercise-framework-first-mode/04-CONTEXT.md` —— **D-08（出分后回自由态、mic 仍开、可再点「开始练习」重练 —— LOOP-01 的语义来源，但实现未补复位，见 D-02）**、D-02（目标固定 A4 → CF-01）、D-06（10s 固定 → CF-03）、D-07（中断作废 → CF-04/D-09）、D-09/D-11（Score/分级 → D-07）、CF-08（中文 UI）
- `src/exercise/types.ts` —— **`Score` 与 `Target` 接口**（D-07 记录字段直接复用）；`Grade` 联合（含「采样不足」→ D-09）
- `src/exercise/exercise-mode.ts` —— **`ExerciseMode.getResult()` / `reset()` / `isFinished()` 契约 + Pitfall 4（getResult-before-reset）**（D-04 落盘时序权威）
- `src/ui/score-display.ts` —— `ScoreDisplay` DOM 驱动类模式（constructor 存元素、textContent-only writer、reset 生命周期）—— D-06「上次成绩」回显与任何新 DOM 槽的结构模板（T-03-04 XSS 防御：仅 textContent）
- `src/main.ts` —— **唯一集成点**：`startRafLoop` 的 `isFinished` 分支（D-02/D-04/D-10 写入点）、`startPractice`（D-02 复位参照）、`resetPracticeToggleToIdle`（D-02 区别于此）、`wireExerciseControls`（重练触发路由）、`releaseMicKeepCaptureFlag`（T-02-07 reset 顺序，新增 store 不应插入音频路径）
- `index.html` —— `#practice-controls` / `#practice-toggle` / `#score-display` 现有 DOM（D-02 复位目标；D-06 若启用「上次成绩」回显的新槽位添加处）

### Phase 1–3 产物（管线，本阶段不修改其内部）
- `.planning/phases/01-audio-pipeline-foundation/01-CONTEXT.md` —— D-04（visibilitychange 释放 → CF-04 中断作废）、AudioWorklet 架构（CF-06）
- `src/audio/audio-pipeline.ts` —— `AudioPipelineHandle.ctx`（main.ts 集成参照；Phase 5 不动）
- `.claude/CLAUDE.md` §Constraints **Browser storage: v1 仅 localStorage**（本阶段权威）、§What NOT to Use **localStorage 不用于音频帧路径，仅最终结果**（SC4 / D-10 法则来源）、§Stack Patterns（vanilla TS / 无 React / 无元框架）

### 技术栈研究
- `.claude/CLAUDE.md` —— **downstream 必读**。Constraints「Browser storage」+ What NOT to Use「localStorage for anything but final results」直接定义 SC4 与 D-10；无 React/元框架/`setInterval` 约束沿用

### 外部 spec / ADR
- 无独立 spec/ADR —— 需求完整捕获在上述规划文档、Phase 4 产物与 CLAUDE.md 中

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets（Phase 1–4 已建好 Phase 5 需要的几乎一切）
- **`Score { accuracy, grade, voicedFrames, inTuneFrames }`**（`exercise/types.ts`）—— 持久化记录的核心字段，**原样复用**，零新计算、零原始音频。
- **`Target { hz, label? }`**（`exercise/types.ts`）—— 记录中的 `target` 字段形状（D-07）。
- **`A4_HZ` 常量**（`ui/reference-tone.ts`，Phase 4 已 single-source-of-truth）—— 记录 `target.hz` 来源；`label` 固定 `'A4'`。
- **`DEFAULT_DURATION_SEC = 10`**（`exercise/exercise-mode.ts`）—— 记录 `durationSec` 来源。
- **`ScoreDisplay` DOM 驱动类模式**（`ui/score-display.ts`：constructor 存 HTMLElement、textContent-only writer、`reset()` 生命周期）—— D-06「上次成绩」回显（若启用）与任何新 DOM 槽的结构模板；T-03-04 XSS 防御（仅 `textContent` 赋值）沿用。
- **`PitchReadout` / `LevelBar`**（`ui/pitch-readout.ts` / `ui/level-bar.ts`）—— 同上 DOM 驱动类参照。
- **`setStatus` / `StatusText` / `errorToStatusText`**（`ui/status.ts`）—— 中文 UI 字符串与错误降级（D-13 优雅降级参照，CF-08）。
- **`resetPracticeToggleToIdle` / `resetReferenceToggleToIdle` / `disableReferenceControls`**（`main.ts`）—— D-02 复位 `#practice-toggle` 的对称参照（注意区别：重练复位 = mic 开 + 按钮可用；idle 复位 = mic 关 + 按钮 disabled）。
- **`wireExerciseControls` click 路由**（`main.ts`）—— 重练触发入口（mic off → `STATUS_PRACTICE_NEEDS_MIC`；practiceActive → abort；否则 `startPractice`）。Phase 5 重练复用此路由，无需新增按钮。

### Established Patterns
- **rAF 单 tick + `isFinished` 一次性分支**（`main.ts` `startRafLoop`，CF-06 from Phase 3/4）—— D-10 写入点；该分支每练习仅触发 1 次，位于逐帧 `while-drain` 之外。
- **Pitfall 4 时序（getResult-before-reset）**（Phase 4，`exercise-mode.ts`/`score-display.ts` JSDoc）—— D-04 落盘必须读 `finalScore` 后再 `reset()`，否则读 0/采样不足。
- **T-02-07 reset 顺序**（`releaseMicKeepCaptureFlag`，reset 必须在 `state = createIdleState()` 之前）—— 若 store 有任何需在释放路径 reset 的状态，遵循此顺序（倾向 store 不持有需 reset 的运行态，仅模块级缓存 + append-only，释放时无需 reset）。
- **纯函数模块 + Wave-0 单测**（Phase 2 `pitch-utils` / Phase 3 `feedback-color` / Phase 4 `scoring-strategy`）—— store 的纯函数（append/prune/migrate/schema 校验）应为独立可单测模块；有状态部分（localStorage I/O）`try/catch` 降级。
- **DOM 驱动类 + textContent-only**（`score-display.ts` T-03-04）—— 任何新 DOM 槽（D-06「上次成绩」）仅 `textContent` 赋值，禁 HTML 解析路径。
- **中文 UI 字符串规则**（`status.ts` CF-08）—— 任何用户可见文字（「重练」「上次成绩」等）用中文；数字/Hz/百分号语言中立。

### Integration Points
- **`main.ts` `startRafLoop` 的 `isFinished` 分支（line ~365-383）** —— **Phase 5 核心改动点**。在现有 `getResult → reset → setTarget(null) → enableReferenceControls → setFinal → practiceActive=false` 序列中插入：(1) 落盘 `finalScore`（D-04/D-10，microtask 延后 D-11）；(2) **复位 `#practice-toggle`**（D-02：disabled=false + 标签「开始练习」+ aria-pressed false）—— 这是 LOOP-01 端到端可用的必要修复（当前缺失 → 重练断裂）。
- **`main.ts` `wireUi` / DOMContentLoaded（line ~940）** —— D-12 读取时机：`installSecureContextGate()` 之后加 `loadPracticeRecords()` 一次性读取到内存。
- **`main.ts` `releaseMicKeepCaptureFlag`（T-02-07 顺序）** —— store 倾向不持有需 reset 的运行态（append-only + 模块级缓存），故释放路径**无需新增 store reset**；若 planner 引入运行态则须按 T-02-07 在 `state = createIdleState()` 之前 reset。
- **`index.html` `#practice-controls`** —— D-02 复位目标 `#practice-toggle` 已存在；D-06 若启用「上次成绩」回显，新增单 DOM 槽（如 `#last-result`）于此区块内。
- **新增 `src/persistence/practice-store.ts`（建议）** —— 纯函数 + 模块级缓存 + `try/catch` 降级（D-13）；`loadAll()` / `append(record)` / 内部 `prune(MAX_RECORDS=50)` / `migrate()`；不导入任何 `src/audio/` 模块（守 SC4 —— 持久化层与音频路径零耦合）。

</code_context>

<specifics>
## Specific Ideas

- **MVP 用户流程（Phase 5 完成后）**：用户打开应用 → 点「开始」开 mic → 点「开始练习」→ 10s A4 静默匹配 → 实时反馈 + 滚动得分 → 10s 到 → 出分定格（「完成」）+ **本次结果静默落盘 localStorage** + **「开始练习」按钮自动复位可用** → 用户**一键点「开始练习」重练同一 A4**，反复直到满意 → 刷新/重开页面 → 记录仍在 localStorage（v1 不展示，等 HIST-01）。
- **重练的"一键"语义**：练习正常结束后，`#practice-toggle` 自动复位为可用的「开始练习」，用户**单次点击**即开始下一次相同 A4 练习 —— 满足 SC1「一键重练立即以相同内容再次练习」。无需独立「重练」按钮（D-01）。
- **落盘的"诚实"边界**：只落盘正常 10s 结束的练习（`isFinished` 分支）；abort/中断不落盘（D-09，天然由"落盘只在 isFinished"保证）；「采样不足」也落盘（诚实记录低质量尝试）。
- **SC4 的字面满足**：写入发生在 `isFinished` 一次性分支（非逐帧 `while-drain`），microtask 延后进一步离开 tick（D-10/D-11）；读取发生在加载期一次性（D-12）。localStorage I/O 与音频帧路径零交集。
- **PERS-02 的最小实现**：顶层信封 `{ version, records[] }` + 每条 `schemaVersion` + `migrate()` 钩子 —— 未来加字段或接云同步时，`migrate` 升级旧记录、`version` 区分信封版本，**无需重写 store 的 load/append/prune 主体**。

</specifics>

<deferred>
## Deferred Ideas

- **练习历史与成绩查看界面**（列表、趋势、薄弱音区分析）—— v1.x **HIST-01**。Phase 5 的 store 已为其铺路（`loadAll()` + timestamp 排序键）；任何超出"上次一条"的呈现归 HIST-01。
- **「最佳成绩」/连胜/徽章游戏化呈现** —— PROJECT.md Out of Scope（重度游戏化排除）；Phase 5 不做（D-05）。"上次成绩"单行回显（D-06）非游戏化，可由 planner 启用。
- **云同步 / 账号系统** —— v2+（PROJECT.md Out of Scope）；PERS-02 只为它预留 schema 扩展位（D-07 schemaVersion + 信封 version + migrate）。
- **可调练习时长 / 难度容差** —— v1.x EXER-04；记录已存 `durationSec`（D-07）为其预留。
- **多目标 / 序列目标 / 音阶模式** —— v1.x EXER-03；记录已存 `target`（D-07）而非隐含 A4，为多目标区分预留。
- **数据导出 / 清除历史控件** —— 倾向随 HIST-01 一同交付（有"看"的界面时才有"清"的需要）；Phase 5 不做清除 UI（store 可内部 prune，但无用户清除按钮）。

</deferred>

---

*Phase: 5-练习闭环与持久化（Practice Loop + Persistence）*
*Context gathered: 2026-07-05*
