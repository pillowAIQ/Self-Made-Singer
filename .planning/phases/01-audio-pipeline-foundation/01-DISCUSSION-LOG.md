# Phase 1: 音频管线地基（Audio Pipeline Foundation）- Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-06-26
**Phase:** 1-音频管线地基（Audio Pipeline Foundation）
**Areas discussed:** 管线工作的可见证明, AudioWorklet 降级策略, 安全上下文守卫 UX, 后台/切标签采集行为

---

## 管线工作的可见证明

| Option | Description | Selected |
|--------|-------------|----------|
| 状态文字 + 音量电平条（RMS） | 最小代价；不引入 Phase 3 会重写的 Canvas 渲染循环 | ✓ |
| 原始波形示波器（time-domain waveform） | Canvas 画波形，更直观；但 Phase 1 提前引入 Canvas+rAF（Phase 3 重写） | |
| 几乎不显示 | 只留录制指示灯，可视化全留给 Phase 3 | |

**User's choice:** 状态文字 + 音量电平条（RMS）
**Notes:** Phase 1 没有音高曲线，需在真实设备（手机 HTTPS）上确认管线真的在采集/处理。RMS 电平条作为独立 DOM 元素，不与 Phase 3 的 Canvas 音高曲线渲染冲突。

---

## AudioWorklet 降级策略

| Option | Description | Selected |
|--------|-------------|----------|
| AudioWorklet-only，不支持就报错 | 聚焦现代浏览器，架构最干净，符合 STATE「不走主线程路线」 | ✓ |
| 保留 AnalyserNode 主线程运行时回退 | feature detection 后回退；兼容性广但维护两条管线 | |
| 让我决定（技术权衡） | Claude 基于 CLAUDE.md 研究 + STATE 标记拍板 | |

**User's choice:** AudioWorklet-only，不支持就报错
**Notes:** 明确**否决** CLAUDE.md 研究中「保留 AnalyserNode 回退」的建议，以架构洁净度优先。移动端 quirk（issue #2632）以「实测修复」而非「预置回退」应对。

---

## 安全上下文守卫 UX

| Option | Description | Selected |
|--------|-------------|----------|
| 加载即检测，全屏拦截页 + 跳转 HTTPS 按钮 | isSecureContext 一进来就查；提供 http→https 跳转 | ✓ |
| 点「开始」时才检测提示 | 懒检测，按钮点击时就地报错；UI 简单但体验差 | |
| 让我决定 | Claude 拍板 | |

**User's choice:** 加载即检测，全屏拦截页
**Notes:** 不让用户点了「开始」才在 getUserMedia 处晦涩失败；一进来就拦截最清晰。

---

## 后台/切标签时的采集行为

| Option | Description | Selected |
|--------|-------------|----------|
| 立即释放麦克风，回前台重新开始 | 最符合隐私优先定位；状态机最简单 | ✓ |
| 暂停但保留状态，回前台自动恢复 | 更「自然」；但需处理 resume/权限/缓冲，复杂度上升 | |
| 让我决定 | Claude 拍板 | |

**User's choice:** 立即释放麦克风，回前台重新开始
**Notes:** 宁可让用户重新点「开始」，也不后台持有麦克风 —— 与「隐私优先、音频不离设备」定位一致。

---

## Claude's Discretion

用户未对任何区域选「让我决定」。以下架构细节交由 researcher/planner 产出（已记入 CONTEXT.md）：
- AudioWorklet → 主线程的帧数据契约形态
- Worklet 内部缓冲策略
- 「开始/停止」按钮 UI 形态
- 错误展示组件最小形态
- 本地 HTTPS 开发环境（mkcert）

## Deferred Ideas

- AudioWorklet 不支持时的 AnalyserNode 主线程回退（本次明确否决）
- 原始波形示波器 / 频谱显示（Phase 3）
- NotAllowedError 设备特定恢复引导页（Phase 6）
- iOS Safari 深度加固 + HTTPS 部署配置（Phase 6）
- 多麦克风设备选择器（后续优化）
