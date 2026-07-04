# Phase 4: 练习框架与首个模式（Exercise Framework + First Mode）- Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-07-04
**Phase:** 4-练习框架与首个模式（Exercise Framework + First Mode）
**Areas discussed:** 玩法形态, 练习生命周期, 评分模型, 接口抽象形状

---

## 玩法形态

### Q1: 「音高匹配」练习的核心玩法形态选哪种？

| Option | Description | Selected |
|--------|-------------|----------|
| 单目标持续音 | 系统给一个目标音→用户持续跟唱→实时反馈→结束给分。最贴 MVP，TargetProvider=恒定频率，复用 Phase 3 目标线+反馈色。SC2 最小但真实实现。 | ✓ |
| 目标音序列 | 依次给 C4→E4→G4，逐音限时/限段、逐音评分汇总。可玩性高，但需时间推进状态机，复杂度高于 MVP。 | |
| 用户自选音 | 复用 Phase 3 note-selector，用户挑音→练→看分。改动最小，但「系统给目标」成分弱、练习感低。 | |

**User's choice:** 单目标持续音
**Notes:** 决定 TargetProvider 形状（恒定频率）。

### Q2: 单目标持续音模式下，目标音怎么产生？

| Option | Description | Selected |
|--------|-------------|----------|
| 系统给·固定 | 默认固定目标（如 A4=440Hz），每次练习同一音。最忠实 EXER-02「系统给出目标音」，零状态；配合 Phase 5 一键重练形成「反复练同一音」闭环。 | ✓ |
| 系统给·随机 | 每次随机给一个限定舒适音域（如 C3-C5）内的音，增加变化；需限定范围避免超音域。 | |
| 用户选·复用选择器 | 复用 Phase 3 note-selector，用户挑要练的音。复用现有 UI，但与「系统给出」语义略偏。 | |

**User's choice:** 系统给·固定（默认如 A4）

### Q3: 练习进行中参考音是否同时播放？

| Option | Description | Selected |
|--------|-------------|----------|
| 静默匹配·仅目标线 | 只显示目标线不发声，用户凭内心音高感唱。「音高匹配」本质训练，Phase 4 相对 Phase 3 的新价值。TargetProvider 不耦合振荡器。 | ✓ |
| 边听边唱·参考音持续播 | 复用 Phase 3 ReferenceToneControl 边播边练。最简单，但退化为「跟唱」、降低练习价值。 | |
| 预览式·2秒后静默 | 开始播约2秒参考音提示，随后静默唱。兼顾新手友好与练习价值，但需「预览→静默」状态切换。 | |

**User's choice:** 静默匹配·仅目标线
**Notes:** 练习模式不耦合 ReferenceToneControl；Phase 3 自由态参考音功能保留。

### Q4: 练习时目标音的视觉呈现用哪种？

| Option | Description | Selected |
|--------|-------------|----------|
| 复用 Phase3 视觉 | 沿用单根目标虚线 + 曲线逐段绿/蓝/橙。零新渲染代码，Phase 4 只叠加评分。PitchCurve.setTarget 已就位。 | ✓ |
| 增加容差绿带 | 目标线两侧画 ±10 cents 半透明绿色容差带，直观看到「唱进绿带=准」。提示更强，但需 PitchCurve 新增带状渲染。 | |
| 你决定 | 交由 researcher/planner 根据实测可读性决定。 | |

**User's choice:** 复用 Phase3 视觉

---

## 练习生命周期

### Q1: 练习流程与 Phase 1/3 现有的「开始/停止」mic toggle 如何编排？

| Option | Description | Selected |
|--------|-------------|----------|
| 可选叠加层 | 保留 mic toggle 不变（开 mic 即自由可视化）；新增独立「开始练习/结束练习」控件，仅 mic 开启后可用（复用 referenceToggle disabled/enabled 模式）。练习是 mic 期内一段可选括号。最小入侵。 | ✓ |
| 顶层模式切换 | UI 提供「自由/练习」模式选择（契合 EXER-01 ExerciseMode 可插拔语义）。为 Phase 4+ 扩展铺路，但需引入模式状态管理。 | |
| 练习与 mic 同步 | 点「开始」即开 mic + 进入练习；「停止」即结束+出分+释放 mic。单 toggle 最简，但牺牲 Phase 3 自由探索玩法。 | |

**User's choice:** 可选叠加层

### Q2: 一次练习的时长/结束条件怎么定？

| Option | Description | Selected |
|--------|-------------|----------|
| 固定时长·10秒 | 计时 10 秒到时自动结束+出分。状态机简单（running→finished）；10s 与 PitchResultBuffer 窗口巧合，评分可复用缓冲快照。时长可调留后续。 | ✓ |
| 用户手动结束 | 点「结束练习」才结束，时长不固定、灵活；准确率按占比仍可比，但缺统一节奏。 | |
| 达标即止 | in-tune 占比达门槛即自动「过关」结束。游戏感强，但需定义达标条件，状态机最复杂。 | |

**User's choice:** 固定时长·10秒
**Notes:** 练习时长（评分采样区间）与 PitchResultBuffer 窗口（滚动可视范围）概念不同，仅数字巧合。

### Q3: 练习进行中被中断（停 mic/切后台 D-04/提前结束）怎么处理？

| Option | Description | Selected |
|--------|-------------|----------|
| 中断即作废·不评分 | 任何中断都作废、不出分，需重新「开始练习」。与 D-04「切后台即释放 mic、需重新开始」一致（练习与 mic 同生命周期）；10秒短任务重练成本低。 | ✓ |
| 已采集部分评分 | 采集达最小门槛（如 ≥3 秒）即按已有样本算分，不足则作废。更宽容，但被动中断样本可能不准。 | |
| 主动算分/被动作废 | 用户主动「结束练习」算分；mic 停止/切后台作废。折中，状态机更复杂。 | |

**User's choice:** 中断即作废·不评分

### Q4: 10 秒练习到时出分后，UI 进入什么状态？

| Option | Description | Selected |
|--------|-------------|----------|
| 回自由态+得分显示 | 出分（准确率/分级）以临时区域显示，mic 保持开启、曲线继续自由滚动；可再点「开始练习」重练。低摩擦；正式「一键重练闭环+持久化」留 Phase 5。 | ✓ |
| 停在结果态 | 进入「结果」屏显示得分 + 「再练/返回自由」按钮。仪式感强，但多一次点击。 | |
| 出分后关闭 mic | 出分 + 释放 mic 回 idle。最干净，但每次重练要重新开 mic+手势激活 ctx（AUDIO-04），摩擦大。 | |

**User's choice:** 回自由态+得分显示

---

## 评分模型

### Q1: 得分的主公式用哪种？

| Option | Description | Selected |
|--------|-------------|----------|
| 准确率%+分级 | 10秒内 voiced 帧中 |cents|≤10 占比→百分比，映射分级（≥90%=优秀/≥70%=良好/<70%=再练，门槛可调）。复用 feedback-color ±10 cents 门 + centsOffTarget；契合 PROJECT.md「达到目标或自我满意」；SC3 满足。 | ✓ |
| 平均 cents 偏差 | 所有 voiced 帧平均 |cents|，越小越好。反映精度，但不如百分比直观、对 outlier 敏感。 | |
| 两者都报 | 同时显示准确率% 与平均 cents，信息最全，但 UI 更杂、新手不易解读。 | |

**User's choice:** 准确率%+分级

### Q2: 得分是实时滚动显示还是结束才显示？

| Option | Description | Selected |
|--------|-------------|----------|
| 实时滚动+结束定格 | 练习中得分实时更新，到时定格最终值。与 Phase 3 D-07 逐帧实时哲学一致；O(1) 增量累计，不每帧重算缓冲，不破坏 rAF 性能。 | ✓ |
| 仅结束显示 | 练习中只看曲线颜色反馈，到时一次性出分。聚焦「唱」本身，但缺过程激励。 | |
| 实时百分比·分级仅结束 | 百分比实时滚动，分级标签仅结束给出，避免过程中分级频繁跳变干扰。 | |

**User's choice:** 实时滚动+结束定格

### Q3: 静音/null 帧（clarity<0.9）怎么计入得分分母？

| Option | Description | Selected |
|--------|-------------|----------|
| null 不计·仅 voiced | 准确率=inTune voiced/总 voiced。静音/换气/噪声不参与，不惩罚「没在唱的瞬间」，符合音准训练语义。配最小 voiced 样本门槛防「只唱一下碰巧准」。 | ✓ |
| null 计为不准 | 准确率=inTune/总帧（含 null）。迫使持续发声，但惩罚正常换气，不合理。 | |
| null 不计·无门槛 | 最宽容，但用户只唱几帧碰巧准也得高分，得分失真。 | |

**User's choice:** null 不计·仅 voiced

### Q4: 分级标签（优秀/良好/再练）是「反馈参照」还是「过关判定」？

| Option | Description | Selected |
|--------|-------------|----------|
| 反馈参照·无强制过关 | 出分显示% + 分级作为参照反馈，用户自评是否满意（契合 PROJECT.md「达到目标或自我满意」）。无「过关打断」；门槛初值（如 90%/70%）可调，Claude discretion。 | ✓ |
| 明确过关线 | 设过关线（如 ≥90%），达标 UI 明示「过关 ✓」。目标感、游戏化更强。 | |
| 无分级·仅裸百分比 | 只给数字。最简，但新手无参照、不知 82% 算好算差。 | |

**User's choice:** 反馈参照·无强制过关
**Notes:** 不引入连胜/徽章游戏化（PROJECT.md Out of Scope）。

---

## 接口抽象形状

### Q1: TargetProvider 用 pull 还是 push 访问模式？

| Option | Description | Selected |
|--------|-------------|----------|
| Pull·按 time 查询 | getTarget(time) 返回当前应唱目标。单目标实现：恒定返回 A4；未来序列实现：按 time 查表。与 PitchResultBuffer snapshotInto(time) 同构；不引入新定时器/事件调度（守 CF-06）。 | ✓ |
| Push·事件驱动 | 主动 emit onTargetChange，调用方订阅（类似 Phase 3 ReferenceToneControl 回调）。事件驱动，但单目标下 over-engineering，需额外定时器调度。 | |
| 恒定值对象 | 无 time 概念的常量 {hz}。最简，但无法支持未来序列模式，违背 EXER-01 可插拔扩展初衷。 | |

**User's choice:** Pull·按 time 查询

### Q2: ScoringStrategy 的契约形状用哪种？

| Option | Description | Selected |
|--------|-------------|----------|
| 流式增量+getScore | onResult(r, target) 每帧增量更新（inTune/voiced 计数）+ getScore() 返回 {accuracy, grade}。练习中实时调 getScore 滚动、结束定格。与 PitchDetectorEngine onResult 同构；O(1) 增量；voicedFrames 字段用于最小样本门槛。 | ✓ |
| 批量算一次 | score(results[], target) 结束才把整段缓冲传入算分。简单，但不支持实时滚动（与已定的实时显示冲突）。 | |
| 纯函数·无状态 | score(results, target) 纯函数，实时滚动需调用方自维护累计，违背「封装评分逻辑」初衷。 | |

**User's choice:** 流式增量+getScore

### Q3: 练习计时/状态机由谁持有？

| Option | Description | Selected |
|--------|-------------|----------|
| ExerciseMode 持状态机 | ExerciseMode 暴露 start(time)/tick(time,r)/isFinished(time)/getResult()；PitchMatchMode 持 10 秒计时+状态+组合 TargetProvider+ScoringStrategy。main.ts rAF tick 只调 mode.tick / mode.isFinished。契合 EXER-01「新增模式无需改核心管线」。 | ✓ |
| main.ts 持状态机 | 计时/状态留 main.ts，策略无状态。更简单，但 main.ts 随模式增多膨胀，违背 EXER-01。 | |
| 独立 Controller 解释配置 | ExerciseMode 退化为配置对象，通用 Controller 解释执行。解耦彻底，但 MVP 对单模式做通用解释器 over-engineering。 | |

**User's choice:** ExerciseMode 持状态机

### Q4: 现在只有1个模式，接口抽到什么程度？

| Option | Description | Selected |
|--------|-------------|----------|
| 最小接口·单实现 | 只抽 PitchMatchMode 实际用到的接口，不为未来模式做投机抽象。SC2 由 PitchMatchMode 单实现验证。未来加音阶模式时若不够再扩展（双实现参照下抽象更准）。契合 CLAUDE.md「ship simplest thing」。 | ✓ |
| 完整接口·预留扩展点 | 现在就为序列/多段/可调难度预留钩子。EXER-01 更完整，但单实现下抽象易偏，违反 YAGNI、增 MVP 复杂度。 | |
| 接口+stub 双验证 | 再写一个最小 stub 模式双验证接口。SC2 最充分，但 stub 是废弃代码、浪费。 | |

**User's choice:** 最小接口·单实现

---

## Claude's Discretion

- `Target` / `Score` 类型的精确字段形状
- `ExerciseMode.tick` 的精确签名（mode 内部调 provider.getTarget 喂 scorer）
- `ScoringStrategy.reset()` 时机与最小 voiced 样本门槛阈值
- 分级门槛初值（90%/70%）与是否暴露为可配置
- 「开始练习」控件与得分显示区的 DOM 形态
- 练习进行中是否禁用 Phase 3 参考音控件（倾向禁用，保 D-03 静默语义）
- 练习态与自由态是否共用同一 PitchCurve（倾向共用）
- Canvas 上是否叠加倒计时/进度条（倾向 DOM 文字读数，Canvas 不改）
- 练习开始瞬间是否清 PitchResultBuffer（ScoringStrategy 自带状态可不碰 buffer；planner 权衡）

## Deferred Ideas

- 音阶练声模式（序列目标、逐音评分）— v1.x EXER-03（D-13/D-15 已铺路）
- 可调难度/容差（±10 cents 门可调）— v1.x EXER-04
- 听音复唱模式 — v2 ADV-01
- 用户自选目标音练习 — 未来扩展（D-13 已支持）
- 目标音序列/关卡玩法 — 未来模式（D-13 支持但 MVP 不做）
- 一键重练闭环 + localStorage 持久化 — Phase 5 LOOP-01/PERS-01/PERS-02
- 练习历史与成绩查看 — v1.x HIST-01
- 参考音在练习中的辅助（预览式 2 秒提示）— 未来
- 过关线/轻量游戏化 — PROJECT.md 排除重度游戏化；D-12 选反馈参照
