# Self-Made-Singer

## What This Is

Self-Made-Singer 是一个**实时声乐训练 Web 应用**。用户打开网页，对着麦克风跟着练习内容唱歌，应用实时分析用户的音高与音准，与目标对比后给出具体反馈（偏高/偏低/正确），帮助用户反复练习、纠正问题，直到达到目标或自我满意。

面向想要自主练习、提升唱歌水平的个人用户，纯浏览器运行，开箱即用。

## Core Value

**让用户对着麦克风唱歌时，能实时看到自己的音高、知道哪里不准、并立即得到纠正反馈。**

如果应用只能做好一件事，必须是这件事：实时音高检测 + 可视化 + 即时反馈。其它一切（多种练习模式、账号、历史记录）都可以后置。

## Requirements

### Validated

- ✓ 通过麦克风实时采集用户演唱的音频信号 — Phase 1（AudioWorklet 在音频渲染线程处理，128-sample 帧转发，AEC/AGC/NS 关闭，安全上下文门 + 幂等 mic 释放）
- ✓ 对采集到的音频实时进行音高检测 — Phase 2（pitchy 4.1.0 / MPM 引擎，2048-sample 窗口，0.9 clarity 门控；逐帧输出 Hz/置信度/时间戳；SC1–SC4 全部验证，含离线 SC2/SC3 八度错误 corpus 与 PC 端 SC4 <100ms 延迟签字）
- ✓ 实时可视化 + 反馈层 — Phase 3（Canvas 2D 滚动音高曲线 + 钢琴卷帘网格，单 rAF 重绘；PitchResultBuffer 10s 环形缓冲；OctaveSuppressor median-of-5 八度剔除 [Pitfall 8：suppress→buffer 顺序]；音名/八度读数 VIS-02；目标线叠加 + 准/偏高/偏低颜色反馈 VIS-03/D-06；ReferenceToneControl click-free 正弦参考音 VIS-05；VIS-01..05 全部验证，含 SC5 真人声真机签收）
- ✓ 可插拔练习框架 + 端到端可玩「音高匹配」模式 — Phase 4（ExerciseMode / TargetProvider / ScoringStrategy 可插拔接口，D-16 最小接口 + PitchMatchMode 单真实实现验证 SC2；单目标 A4 静默匹配 D-03；准确率 % + 分级实时滚动 D-09/D-10；onResult 链 mode.tick 消费八度剔除后结果 SC3；中断作废 / 回自由态 D-07/D-08；EXER-01/02 全部验证，含 SC1/SC3 真人声真机签收）

### Active
- [ ] 完整旋律 / 序列目标对比 + 多练习模式扩展（音阶练声、跟唱、听音复唱等 — 单目标音高匹配评分已在 Phase 4 EXER-02 验证，序列目标 / 多模式留 v1.x EXER-03+）
- [ ] 练习结果可在浏览器本地保存（localStorage） — Phase 5 PERS-01/02
- [ ] 用户可一键重练同一内容直到满意 — Phase 5 LOOP-01

### Out of Scope

- **后端与账号系统** —— v1 纯前端，结果存浏览器本地；账号与云同步留待后续
- **手机原生 App** —— 先 Web-first，移动端通过浏览器访问
- **AI 声音特质/发声方式识别（气声、颤音、共鸣等）** —— 需要训练数据和 ML 模型，复杂度高，留待 v2+
- **实时多人/合唱** —— 非核心，明确排除

## Context

- **音频实时处理是核心难点**：浏览器需要以低延迟采集麦克风音频并逐帧分析音高。Web Audio API（AudioContext、AnalyserNode、getUserMedia）是标准的采集与处理通路。
- **音高检测算法**：时域的 YIN/pYIN 是单声道基频检测的成熟方案，准确度高、可在浏览器 JS 环境实时运行；频域 FFT 方案对泛音/噪声更敏感。MVP 阶段以时域 YIN 为起点最稳妥。
- **可视化**：音高曲线需要画在时间轴上（Canvas 或 SVG），并叠加目标音高线进行对比，让用户直观看到差距。
- **练习模式可扩展性**：音阶练声、跟唱打分、听音复唱三种玩法在「采集→检测→可视化→反馈」这条核心管线上是一致的，区别只在「目标音高的来源」和「反馈/评分逻辑」。框架应把这条管线抽象成可复用的核心，把目标来源与评分逻辑做成可插拔的模块。
- **用户场景**：单人、安静环境、PC 或手机浏览器。对延迟敏感（听到自己唱 vs 看到反馈之间的间隔应尽可能小）。

## Constraints

- **Tech stack**: 纯前端 Web 应用，浏览器原生 API（Web Audio API、getUserMedia）—— 无需后端即可完成核心功能，部署简单
- **Compatibility**: 需支持现代桌面与移动浏览器，且需 HTTPS 或 localhost（getUserMedia 的安全约束）
- **Performance**: 音频采集与音高检测必须低延迟、实时；分析计算不能阻塞 UI 渲染（需关注主线程性能，必要时用 Web Worker / AudioWorklet）
- **Browser storage**: v1 练习结果仅存 localStorage —— 单设备、有限容量，不支持跨设备

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| 形态选 Web 网页应用 | 浏览器原生支持麦克风采集与音频分析，跨 PC/手机，部署最快 | ✓ 确认 — Phase 1 在桌面 Chrome/Edge 上验证通过 |
| AudioWorklet 架构（非主线程 AnalyserNode） | 音频处理跑在渲染线程，主线程不阻塞；Phase 1 以 128-sample 帧转发 + rAF 排空队列实现了该架构 | ✓ 已确立 — Phase 1 |
| 手势内创建 AudioContext + resume() | 浏览器 autoplay policy 要求 AudioContext 必须由用户手势激活；Phase 1 在 开始 click handler 内懒创建 ctx 并调用 resume() | ✓ 已确立 — Phase 1 |
| 幂等 releaseMic() 绑定标签隐藏 | 用户切标签/最小化时释放麦克风硬件，无自动恢复；Phase 1 以 createReleaseMic（单次守卫）实现 | ✓ 已确立 — Phase 1 |
| 安全上下文门（secure-context gate） | 非 HTTPS 非 localhost 的 origin 在加载时即被全屏 overlay 拦截，重定向到 HTTPS | ✓ 已确立 — Phase 1 |
| 先从音高/音准入手（MPM 首选，pitchy） | 成熟算法、可在浏览器实时运行；MPM 对单声道人声的八度错误率低于自相关 | ✓ 已确立 — Phase 2（pitchy 4.1.0 MPM，主线程 push/emit，0.9 clarity 门控，SC1–SC4 验证） |
| 练习模式先留接口不指定具体玩法 | 符合「先搭框架再优化」的思路，三种玩法共享核心管线，把差异点模块化 | — Pending |
| v1 纯前端、无账号 | 最快出框架，去除后端与认证复杂度；账号与云同步作为后续可扩展项 | — Pending |
| MVP 成功标准 = 实时音高可视化跑起来 | 这是「应用真的能工作」的最小可信证明，是所有后续功能的基础 | ✓ Phase 3 达成（真机签收） |

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition** (via `/gsd-transition`):
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active
4. Decisions to log? → Add to Key Decisions
5. "What This Is" still accurate? → Update if drifted

**After each milestone** (via `/gsd-complete-milestone`):
1. Full review of all sections
2. Core Value check — still the right priority?
3. Audit Out of Scope — reasons still valid?
4. Update Context with current state

---
*Last updated: 2026-07-04 after Phase 4 (exercise-framework + first mode) — 「音高匹配」练习模式端到端可玩，可插拔练习框架接口（ExerciseMode / TargetProvider / ScoringStrategy）就位*
