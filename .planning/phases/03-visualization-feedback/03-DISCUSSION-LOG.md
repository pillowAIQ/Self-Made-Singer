# Phase 3: 可视化与反馈 - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-07-04
**Phase:** 3-可视化与反馈（Visualization + Feedback）
**Areas discussed:** 曲线视图样式, 目标音来源, 反馈精度+八度剔除, 参考音+Worklet迁移

**Discussion mode:** default (interactive). Area 1 resolved via AskUserQuestion; Areas 2-4 delegated to Claude's judgment per user instruction ("你自己判断每种选项那种比较好，不用再问我").

---

## 曲线视图样式（Curve View Style）

### 滚动方式
| Option | Description | Selected |
|--------|-------------|----------|
| 右→左滚动 | 心电图式，新数据从右进入向左流动；时间推进心智模型最自然，实现简单 | ✓ |
| 中心固定指针 | 当前音在中央固定，历史向左卷动（唱吧式）；当前音易读但实现略复杂 | |
| 你决定 | 交由 researcher/planner 权衡 | |

**User's choice:** 右→左滚动（推荐项）

### 纵轴标尺
| Option | Description | Selected |
|--------|-------------|----------|
| 钢琴卷帘网格 | 每半音一条横线 + 音名标签，用户直接看到唱到哪个琴键；与 VIS-02 对齐 | ✓ |
| 对数频率+音名刻度 | 对数频率纵轴，仅关键音名画刻度；更简洁但音名不连续 | |
| 你决定 | 交由 researcher/planner | |

**User's choice:** 钢琴卷帘网格（推荐项）

### 时间窗口
| Option | Description | Selected |
|--------|-------------|----------|
| 最近 10 秒 | 平衡：够长看到乐句，够短细节清晰 | ✓ |
| 最近 5 秒 | 聚焦当前音，曲线粗大但缺上下文 | |
| 最近 30 秒 | 看整段练习但曲线密集 | |

**User's choice:** 最近 10 秒（推荐项）

### 断音显示
| Option | Description | Selected |
|--------|-------------|----------|
| 断线留空 | D-04 null 处曲线断开，用户明确看到唱断；符合 Phase 2 D-04 设计 | ✓ |
| 灰色淡化断点 | 断开处淡灰短线提示，明确且不突兀 | |
| 连线插值 | 跨静音连线（掩盖唱断，违反 D-04，不推荐） | |

**User's choice:** 断线留空（推荐项）

---

## Claude's Discretion

用户在中途指示「你自己判断每种选项那种比较好，不用再问我」。以下 3 个领域由 Claude 基于项目目标（声乐训练、MVP、PC 目标）、Phase 2 已锁决策（D-02/D-03/D-04/D-07、CF-05）与最佳实践裁定。

### 目标音来源（VIS-03 前提）

考虑的备选：
- 固定默认音（如 A4 440Hz 可调）— 过于任意，用户未必想对准 A4
- 跟唱参考音（VIS-05 播的音即目标）— 自然耦合 VIS-03 与 VIS-05
- 用户先录一句作基准 — 引入录音状态机，超出 Phase 3 范围
- Phase 3 只画当前曲线、目标叠加留 Phase 4 — 但 VIS-03 明确要求目标叠加

**Claude's choice:** 目标音 = 当前播放的参考音（耦合 VIS-05）。未播参考音时无目标线；播放时该音即目标线。
**Rationale:** Phase 4 才有练习模式/目标旋律提供器；参考音本身就是要对准的目标；给 Phase 3 清晰 MVP 流程（选音→播放→看目标线→跟唱→看反馈）。不引入 Phase 4 接口。

### 反馈精度 + 八度剔除（VIS-03 + VIS-04）

反馈精度备选：
- 容差窗口：±5 / ±10 / ±15 cents；颜色：红绿（色盲不友好）vs 绿/蓝/橙（色盲友好）

**Claude's choice:** 准 = ±10 cents（绿 #22c55e）；偏高 = +10~50 cents（蓝 #3b82f6）；偏低 = -10~50 cents（橙 #f59e0b）；>±50 仍按方向着色。色盲友好。逐帧实时。
**Rationale:** ±10 cents 是声乐训练常见「准」门槛（人耳感知阈值 ~5-10 cents）；绿/蓝/橙避开红绿对立，对多数色觉异常可区分。

八度剔除备选：
- hysteresis（基于上一帧合理范围）/ 中值滤波 / 音域先验 / 三者组合

**Claude's choice:** 基于近期稳定音的 hysteresis + 八度折叠；复用 Phase 2 `isOctaveError` scorer；滚动参考音用近期 ~5 voiced 帧中值。
**Rationale:** 直接复用 Phase 2 已验证的 `isOctaveError`/`centsOffNearest`/`centsOffTarget`，零新算法成本；MVP 最小可行；不引入重 DSP（中值滤波）或音域先验的复杂状态。

### 参考音 + Worklet 迁移（VIS-05 + Phase 2 D-01）

参考音备选：
- 波形：sine / 三角 / 方波；交互：点按钮短促 vs 长按 vs 持续切换

**Claude's choice:** sine 波（最纯、最少泛音干扰）；音量默认 0.3 可调；音名选择器 + 播放/停止切换按钮（持续播放方便跟唱）；独立 Oscillator+Gain，不进 frameQueue。
**Rationale:** sine 是音高参考的最优波形；持续切换便于边听边唱；独立通路不影响检测。

Worklet 迁移备选：
- Phase 3 迁移（Phase 2 D-01 原计划）/ 推迟迁移

**Claude's choice:** **推迟迁移**（显式更新 Phase 2 D-01）。Phase 3 保持 MPM 在主线程。
**Rationale:** PC 目标 SC4 已 <100ms（~68ms）；worklet 无法 import pitchy，迁移需手写 MPM（大工程）；VIS-01「不阻塞音频处理」已由现有架构满足（采集在 worklet 线程，检测+渲染在主线程 rAF）；Phase 3 聚焦可视化价值。触发条件：实测延迟超预算或 Phase 6 加移动端目标。

---

## Deferred Ideas

- AudioWorklet 内部 MPM 迁移 — 显式推迟（CONTEXT D-12）
- OffscreenCanvas + Worker 渲染迁移 — 仅主线程 jank 超标时考虑
- 练习模式 / 目标旋律 / 评分 / ExerciseMode 接口 — Phase 4
- 自适应容差窗口（按练习难度调整）— Phase 4 EXER-04
- 可视化主题/深色模式 — v1.x
- 整段回看/录制回放 — Phase 5 延伸
