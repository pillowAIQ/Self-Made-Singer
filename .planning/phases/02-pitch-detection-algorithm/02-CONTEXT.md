# Phase 2: 音高检测算法（Pitch-Detection Algorithm）- Context

**Gathered:** 2026-06-30
**Status:** Ready for planning

<domain>
## Phase Boundary

Phase 2 交付一个**实时 MPM 音高检测引擎**：消费 Phase 1 AudioWorklet 转发的 128-sample 音频帧流，输出 `(Hz, clarity, timestamp)` 三元组，覆盖男低音到女高音（~80–1100Hz）范围，端到端延迟 < 100ms，八度误差率可定义且可验证。

**本阶段明确不做（属于后续阶段）：**
- ❌ 音高曲线可视化、音名显示、目标音叠加、准/偏高/偏低反馈（→ Phase 3）
- ❌ 参考音播放（→ Phase 3 VIS-05）
- ❌ 八度误差剔除层（→ Phase 3 VIS-04 —— 那是反馈管线的事，不是检测器的事）
- ❌ 练习模式、评分、目标音来源（→ Phase 4）
- ❌ 持久化、重练闭环（→ Phase 5）

**验收要点（来自 ROADMAP Success Criteria）：**
1. 逐帧输出 (Hz, 置信度, 时间戳) 供后续阶段消费
2. 80–1100Hz 范围八度误差率可定义且可验证
3. 10 秒稳态长音无持续丢音或大幅跳变（基于置信度门控）
4. 最低规格设备上端到端延迟 < 100ms

</domain>

<decisions>
## Implementation Decisions

### 运行位置与架构（Detection Location & Architecture）
- **D-01:** **两阶段渐进**。Phase 2 在**主线程**消费 Phase 1 的 `frameQueue`，累积 128-sample 帧到 2048 窗口后跑 pitchy/MPM。Phase 3（可视化与反馈）时再将 MPM 检测迁移到 **AudioWorklet 内部**，Phase 2 的主线程实现在 Phase 3 被替换。
  - 理由：先在主线程快速验证 MPM 算法在真人声上的效果，降低风险；Phase 3 有可视化上下文时再做延迟关键路径迁移。
  - Phase 3 迁移代价可控：D-02 的接口设计已为此预留。

- **D-02:** 检测器对外暴露为**有状态对象**：`push(frame: FrameMessage) → onResult({ pitch, clarity, time } | null)`。内部管理 2048-sample 环形缓冲，每 push 一个 128-sample 帧即检查是否可做一次检测。
  - 理由：有状态 push/emit 模型直接模拟最终 AudioWorklet 的 `postMessage` 模式。Phase 3 迁移时只需将「内部累积+检测」逻辑移入 worklet processor，外部消费方（Phase 3 的可视化/反馈）的适配器从「调用 push()」换成「监听 worklet port message」——无需改消费逻辑。

### 置信度门控（Clarity Gating）
- **D-03:** clarity 阈值固定为 **0.9**（严格模式——宁可丢音，不报鬼点）。
  - 理由：pitchy 作者建议 0.9 为「高置信度」分界。严格门控保证 Phase 3 可视化的干净度（曲线上不会出现噪声引起的鬼点）。轻声/弱音场景的丢音问题留待后续实测调优。
  
- **D-04:** 低于阈值时输出 **null**（留空），不 hold 上一有效值。
  - 理由：Phase 3 可视化曲线可以断线——用户能明确看到自己唱断了。hold 旧值会产生「明明音高已经变了但显示还卡着」的误导。

### 校准与验证（Calibration & Verification）
- **D-05:** 验证采用**合成音 + 真人样本结合**。
  - 合成音：程序生成的已知频率纯音/扫频（覆盖 80Hz 边界、1100Hz 边界、跳变场景），CI 可自动运行，精确可复现。
  - 真人样本：录制固定旋律（如 C4→G4 音阶），存入仓库作为可复现回归测试素材。

- **D-06:** 真人样本**录制固定样本、存入仓库**（WAV 格式，建议用 Git LFS 或直接存小型文件）。
  - 理由：可复现的回归测试——每次改算法参数可以重放同一段人声看效果。

- **D-07:** **八度跳变后处理留 Phase 3**（VIS-04）。Phase 2 检测器输出的是 MPM 原始结果，不内置 hysteresis / 中值滤波等八度跳变抑制。
  - 理由：VIS-04 是「反馈之前」的剔除层，属于 Phase 3 的反馈管线，不是检测器自身的职责。Phase 2 的 SC2（八度误差率可定义）通过合成扫频信号验证。

### MPM 参数（MPM Configuration）
- **D-08:** 缓冲窗口**可配置**，**默认 2048** 样本（~46ms @44.1kHz，频率分辨率 ~21.5Hz）。
  - 理由：2048 是 CLAUDE.md 推荐的甜蜜点——覆盖 80Hz 低频足够（3.7 个周期），延迟在 100ms 预算内。暴露为可配置参数允许未来根据设备性能/用户音域调整（如换 4096 获得更好低频精度但更高延迟）。

### Carrying Forward（上游已锁定，不再讨论）
- **CF-01:** AudioWorklet-only 架构——Phase 1 D-02 已确立，无 AnalyserNode 主线程回退。
- **CF-02:** 帧契约不变——worklet 每 128-sample quantum 转发 `{ samples: Float32Array(128), time: number, sampleRate: number }`。Phase 2 的检测器直接消费此格式，无需改线格式。
- **CF-03:** **不硬编码采样率**——始终读 `ctx.sampleRate`（CF-04）。
- **CF-04:** getUserMedia 已显式关闭 `echoCancellation / autoGainControl / noiseSuppression`，Phase 1 已验证（含 Safari 的 WebKit #179411 告警）。
- **CF-05:** 技术栈 = Vite + vanilla TypeScript + 原生 DOM + `requestAnimationFrame`，不用 React / 元框架 / `setInterval`。

### Claude's Discretion（架构细节，交由 researcher/planner 产出）
- pitchy npm 包的精确版本锁定（4.1.x）
- 主线程累积缓冲的具体实现（环形缓冲 RingBuffer vs 帧队列排水 + Float32Array 拼接）
- pitchy.PitchDetector 的实例化策略（每个 pipeline 一个 detector，复用）
- 合成测试音的具体频率点/扫频模式设计
- 真人样本的具体旋律选择（覆盖哪些音域、多长）
- 延迟测量方法的具体实现（SC4 < 100ms 验证）
- 主线程检测与现有 rAF RMS 循环的共存策略（同一 rAF tick 内排水 → 累积 → 检测 → 输出，不新增独立循环）

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### 项目规划（权威范围与验收）
- `.planning/ROADMAP.md` §Phase 2 — 目标、4 条 Success Criteria、依赖 Phase 1、需求映射 AUDIO-03
- `.planning/REQUIREMENTS.md` §AUDIO-03 — 音高检测需求的逐条定义；§Out of Scope — 明确排除项
- `.planning/PROJECT.md` — Core Value、Constraints、Key Decisions 表（MPM 首选 pitchy）
- `.planning/STATE.md` §Blockers/Concerns — Phase 2 pitchy vs pitchfinder 校准标记、延迟预算实测提醒

### Phase 1 产物（Phase 2 的直接上游与集成点）
- `.planning/phases/01-audio-pipeline-foundation/01-CONTEXT.md` — Phase 1 决策全集，特别是 D-02（AudioWorklet-only）、帧数据契约、CF-03（echoCancellation 约束）
- `src/audio/frame-types.ts` — **Phase 1→2 帧契约定义**（FrameMessage 接口、isFrameMessage 守卫）—— Phase 2 检测器的输入格式
- `src/audio/worklets/rms-source-processor.ts` — 当前 AudioWorklet processor（每 quantum 转发 128-sample 帧）
- `src/audio/audio-pipeline.ts` — 管线编排（frameQueue 的创建、排水模式、releaseMic 生命周期）
- `src/audio/rms.ts` — 主线程 RMS 计算（Phase 1 proof-of-life；Phase 2 检测器在同一 rAF 循环内共存）
- `src/main.ts` — 应用入口（rAF 循环排水 frameQueue 的模式——Phase 2 检测器在此模式上扩展）

### 技术栈研究（权威实现模式与陷阱）
- `.claude/CLAUDE.md` — **downstream 必读**。包含：
  - Recommended Stack（pitchy 4.1.x、Vite 8.x、TS 6.0.x）
  - **Stack Patterns by Variant** —— MVP 主线程模式（AnalyserNode polling→pitchy）和 Phase 2 升级模式（AudioWorklet MPM）
  - **What NOT to Use** —— ScriptProcessorNode（禁用）、FFT-only（禁用）、Tone.js（v1 不用）
  - **Version Compatibility** —— pitchy@4.x 兼容现代浏览器、bufferSize 2048 推荐、**永不硬编码 sampleRate**
  - **Sources** —— MPM 算法参考、pitchy npm 页面、Web Audio 规范链接

### 外部 spec / ADR
- 无独立 spec/ADR —— 需求已完整捕获在上述规划文档与 CLAUDE.md 研究中。

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- **`frameQueue: FrameMessage[]`**（`audio-pipeline.ts`）— Phase 1 已建好的帧队列，onmessage 只 push、rAF 只 shift。Phase 2 检测器在同一 rAF tick 内消费此队列，无需新建数据通道。
- **`FrameMessage` 类型**（`frame-types.ts`）— 包含 `samples: Float32Array(128)`, `time: number`, `sampleRate: number`。Phase 2 的 `push(frame)` 接口直接接受此类型。
- **`AudioPipelineHandle` 接口**（`audio-pipeline.ts`）— 暴露 `sampleRate`, `frameQueue`, `stream`。Phase 2 检测器通过 `handle.sampleRate` 获取采样率（CF-03），通过 `handle.frameQueue` 获取帧数据。
- **`computeRMS`**（`rms.ts`）— 纯函数，可用于自适应门控的后续迭代（当前 Phase 2 用固定阈值 D-03，但 rms 值可作为未来自适应阈值的输入）。

### Established Patterns
- **rAF 排水模式**（`main.ts` `startRafLoop`）— `while (queue.length > 0) { shift + process }` 在主线程高频率排水。Phase 2 在同一 rAF tick 内扩展此模式：排水 → 累积到环形缓冲 → 检测 → onResult 回调。
- **纯函数 DSP**（`rms.ts`）— Phase 1 的 DSP 逻辑放在独立纯函数模块、不用类、零依赖。Phase 2 的 MPM 辅助逻辑（如窗口管理、频率→音名转换）应遵循相同模式。
- **worklet 零依赖**（`rms-source-processor.ts`）— 当前 worklet processor 不 import 任何 npm 包。Phase 3 迁移 MPM 到 worklet 时需内联或手写 MPM 算法（pitchy 不支持在 AudioWorkletGlobalScope 中 import）。

### Integration Points
- **主 rAF 循环**（`main.ts` `startRafLoop`）— 这是 Phase 2 检测器与现有系统的**唯一集成点**。检测器的 `push(frame)` 调用发生在 rAF 排水的 while 循环内。检测器的 `onResult` 回调由 main.ts 注册（Phase 2 只需 console.log 或简单 DOM 显示，Phase 3 才接 Canvas）。
- **`AudioPipeline.start()` 返回的 handle**—— Phase 2 的检测器初始化需要 `handle.sampleRate`。不需要改 pipeline 内部任何代码。
- **releaseMic 生命周期**— Phase 1 的 `pipeline.releaseMic()` 已正确处理释放（cancelRaf + resetBar）。Phase 2 需在其中加入「重置检测器状态」的 hook（通过扩展 `setReleaseHooks` 的接口或新增回调）。

</code_context>

<specifics>
## Specific Ideas

- Phase 2 的「用户可见证明」应升级为**实时音高文字显示**（如「C4 · 262Hz · ✓」）——比 Phase 1 的 RMS 电平条更直接地证明「应用在听你的音高」。不引入 Canvas（留给 Phase 3），用 DOM 文字即可。
- 合成测试音设计：至少覆盖 80Hz（男低音下限）、261Hz（C4）、523Hz（C5）、1047Hz（C6，接近女高音上限），每个频率做稳态 + 扫频（80→1100Hz）两种测试。
- 真人样本旋律建议：C4→D4→E4→F4→G4 上行五音阶，每个音稳态 2 秒。覆盖 262→392Hz 的核心中音区，也是用户最常见的练习范围。

</specifics>

<deferred>
## Deferred Ideas

- **AudioWorklet 内部 MPM 检测**—— Phase 3 迁移项。Phase 2 的主线程实现是过渡方案（D-01）。
- **八度跳变后处理（hysteresis / 中值滤波）**—— Phase 3 VIS-04 八度误差剔除层（D-07）。
- **自适应置信度门控**—— 基于环境噪声水平动态调整 clarity 阈值。Phase 2 用固定 0.9（D-03），接口预留但算法不做。
- **pitchfinder（YIN）作为备选算法 A/B 对比**—— STATE.md 标记了此风险。Phase 2 用 pitchy/MPM 跑通；如果真人测试发现 MPM 特定场景不足，再引入 pitchfinder 做对比。
- **多麦克风设备选择器**—— v1 优化项。
- **检测器输出频率配置**—— 当前每 2048 窗口出一次结果，未来可能支持重叠窗口（更高输出频率）。

</deferred>

---

*Phase: 2-音高检测算法（Pitch-Detection Algorithm）*
*Context gathered: 2026-06-30*
