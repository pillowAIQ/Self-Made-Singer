# Phase 2: 音高检测算法（Pitch-Detection Algorithm）- Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-06-30
**Phase:** 2-音高检测算法（Pitch-Detection Algorithm）
**Areas discussed:** 运行位置, 置信度门控, 校准验证, MPM窗口大小

---

## 运行位置（Detection Location）

| Option | Description | Selected |
|--------|-------------|----------|
| 主线程消费 frameQueue | 保持 Phase 1 worklet 不变，主线程 rAF 循环中累积 128→2048 窗口跑 MPM | |
| AudioWorklet 内部 | 新建 worklet processor，音频渲染线程内累积并跑 MPM，postMessage 输出 (Hz, clarity) | |
| 两阶段渐进 | Phase 2 主线程先跑（快速验证 MPM 效果），Phase 3 迁移到 AudioWorklet | ✓ |

**User's choice:** 两阶段渐进
**Notes:** 先在主线程验证算法效果，降低风险。Phase 3 有可视化上下文时再优化延迟关键路径。Phase 2 主线程代码要设计成 Phase 3 迁移时代价最小。

### 检测器接口（Detector Interface）— 跟进问题

| Option | Description | Selected |
|--------|-------------|----------|
| 纯函数：detect(buffer) → result | input = Float32Array(2048)，返回 {pitch, clarity} 或 null | |
| 有状态对象：push(frame) → onResult | 内部管理缓冲，push 128-sample 帧，emit 结果事件 | ✓ |
| 不抽抽象，直接用 | MVP 阶段不要求前向兼容，Phase 3 再重构 | |

**User's choice:** 有状态对象 push(frame) → onResult
**Notes:** 模拟最终 AudioWorklet 的 postMessage 模型。Phase 3 迁移时消费方适配器从「调用 push()」换成「监听 worklet port message」。

---

## 置信度门控（Clarity Gating）

### clarity 阈值

| Option | Description | Selected |
|--------|-------------|----------|
| 0.9（严格） | 宁可丢音，不报鬼点 | ✓ |
| 0.85（标准） | 平衡丢音与误报 | |
| 0.8（宽松） | 宁可误报，不丢音 | |

**User's choice:** 0.9 严格模式
**Notes:** pitchy 作者建议 0.9 为「高置信度」分界。严格门控保证 Phase 3 可视化干净度。轻声/弱音丢音留待实测调优。

### 门控后行为

| Option | Description | Selected |
|--------|-------------|----------|
| 输出 null（留空） | 下游知道这一帧无有效音高，可视化可断线 | ✓ |
| 输出上一有效值（保持） | 曲线连续不断，但可能显示旧值 | |

**User's choice:** 输出 null
**Notes:** 用户能看到自己唱断了。hold 旧值会产生误导。

---

## 校准验证（Calibration & Verification）

### 真人样本来源

| Option | Description | Selected |
|--------|-------------|----------|
| 自己录——即兴 | 执行时对着麦克风即兴录制 | |
| 录制固定样本——存入仓库 | 固定旋律 WAV 文件进仓库，可复现回归测试 | ✓ |
| 手动 smoke test | 不进仓库，仅手动验证 | |

**User's choice:** 录制固定样本存入仓库
**Notes:** 可复现的回归测试素材。建议用 Git LFS 或直接存小型 WAV 文件。

### 八度后处理

| Option | Description | Selected |
|--------|-------------|----------|
| MPM 本身足够 | 相信 MPM 的八度鲁棒性 | |
| 加轻量 hysteresis 过滤 | 2×/½× 跳变时用滞后过滤 | |
| Phase 3 VIS-04 处理 | Phase 2 检测器不管八度跳变 | ✓ |

**User's choice:** Phase 3 VIS-04 处理
**Notes:** VIS-04 是「反馈之前」的剔除层，属于 Phase 3 反馈管线。Phase 2 SC2 通过合成扫频信号验证。

---

## MPM 窗口大小（MPM Buffer Size）

| Option | Description | Selected |
|--------|-------------|----------|
| 固定 2048 | ~46ms @44.1kHz，CLAUDE.md 推荐甜蜜点 | |
| 固定 4096 | ~93ms 延迟，更好的低频精度 | |
| 可配置 + 默认 2048 | 暴露为参数，默认 2048 | ✓ |

**User's choice:** 可配置 + 默认 2048
**Notes:** 允许未来根据设备性能/用户音域调整。

---

## Claude's Discretion

- pitchy npm 包的精确版本锁定（4.1.x）
- 主线程累积缓冲的具体实现（环形缓冲 vs 帧队列拼接）
- MPM 内部参数配置
- 合成测试音的具体频率点/扫频模式设计
- 真人样本的具体旋律选择
- 延迟测量方法的具体实现
- 主线程检测与现有 rAF RMS 循环的共存策略

## Deferred Ideas

- AudioWorklet 内部 MPM 检测 → Phase 3
- 八度跳变 hysteresis / 中值滤波 → Phase 3 VIS-04
- 自适应置信度门控 → 后续迭代
- pitchfinder (YIN) A/B 对比 → 后续（如果 pitchy 不够用）
- 重叠窗口输出（更高输出频率）→ 后续优化
