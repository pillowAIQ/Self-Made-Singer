# Phase 1: 音频管线地基（Audio Pipeline Foundation）- Context

**Gathered:** 2026-06-26
**Status:** Ready for planning

<domain>
## Phase Boundary

Phase 1 交付一个**可在真实设备上验证的音频采集 + 处理管线骨架**：用户点击「开始」→ 应用安全拿到麦克风音频（显式关闭 AEC/AGC/NS）→ 在 **AudioWorklet 音频渲染线程**上离主线程处理 → 以事件流形式吐出可被后续阶段消费的管线骨架 → AudioContext 在用户手势内懒创建且 suspended 时可 resume → 安全上下文守卫 → 停止/页面隐藏时正确释放麦克风。

**本阶段明确不做（属于后续阶段）：**
- ❌ 音高检测引擎（AUDIO-03 → Phase 2）—— Phase 1 只搭管线骨架，不做 MPM/YIN 检测
- ❌ 音高曲线可视化、音名显示、目标音叠加、反馈（→ Phase 3）
- ❌ 练习模式、评分、目标音来源（→ Phase 4）
- ❌ 持久化、重练闭环（→ Phase 5）
- ❌ NotAllowedError 恢复引导页、iOS Safari 深度加固、HTTPS 部署配置（→ Phase 6；Phase 1 只需基础错误展示）

**验收要点（来自 ROADMAP Success Criteria）：** 必须在真实 iOS Safari / Android Chrome 上、通过 **HTTPS（非仅 localhost）** 可验证采集、离主线程处理、手势内 resume、安全上下文守卫、麦克风释放。

</domain>

<decisions>
## Implementation Decisions

### 管线工作的可见证明（Phase 1 proof-of-life）
- **D-01:** Phase 1 的用户可见反馈 = **状态文字「采集中」+ 实时音量电平条（RMS level meter）**。
  - 理由：最小代价给出可信证明（用户在手机 HTTPS 上能确认「它在听我」），且音量条是独立 DOM 元素，**不引入 Phase 3 会重写的 Canvas + requestAnimationFrame 渲染循环**，避免重复工作。
  - 不画原始波形示波器（time-domain waveform）—— 那会提前引入 Phase 3 要重画的 Canvas 渲染路径。
  - RMS 计算：worklet 或主线程从音频块算 RMS，驱动一个 DOM 电平条（width/height 随电平变化）。

### AudioWorklet 兼容性与降级策略
- **D-02:** **AudioWorklet-only**。所有 v1 目标浏览器（Chrome / Edge / Firefox / Safari 14.1+）均支持 AudioWorklet；feature-detection 失败时**明确报错提示**（告知用户升级浏览器），**不维护 AnalyserNode 主线程回退路径**。
  - 理由：符合 STATE.md「不要走 cwilso/PitchDetect 主线程 AnalyserNode 路线」的承重决策，避免维护两条管线带来的长期成本。
  - 注意：CLAUDE.md 研究曾建议保留 AnalyserNode 回退 —— 本决策**否决**该建议，以架构洁净度优先（产品立场已由用户拍板）。
  - 已知风险：移动端 AudioWorklet 有 quirk（WebAudio issue #2632），需在最低规格目标设备上实测验证，但以「实测修复」而非「预置回退」应对。

### 安全上下文守卫 UX
- **D-03:** 应用**加载即检测 `isSecureContext`**，若非 HTTPS / 非 localhost → 显示**全屏拦截页**，告知用户需通过 HTTPS 访问，并提供**「跳转 HTTPS」按钮**（将 `http://` 替换为 `https://`）。
  - 理由：不让用户点了「开始」才在 getUserMedia 处失败（体验差、错误信息晦涩）；一进来就拦截最清晰。
  - 不采用「点开始时才懒检测」的方案。

### 后台 / 切标签 / 关页面的采集行为
- **D-04:** `visibilitychange`（切后台 / 切标签 / 页面隐藏）触发时 → **立即停止采集并释放麦克风流**（指示灯熄灭、无残留录制状态、`track.stop()`）。用户切回前台后**需重新点击「开始」**才能恢复，**不自动恢复**。
  - 理由：最符合「隐私优先、音频不离设备」的产品定位；状态机最简单（无需处理 AudioContext resume + 权限状态 + 缓冲清理的复杂恢复路径）；避免「后台仍持有麦克风」的隐私张力。
  - `pagehide` / `beforeunload` 同样触发释放路径。

### Carrying Forward（上游已锁定，不再讨论）
- **CF-01:** Phase 1 用 **AudioWorklet 离主线程处理**（STATE.md 承重决策）。
- **CF-02:** AUDIO-03（音高检测引擎）属 Phase 2，Phase 1 只搭管线骨架、吐出原始帧/检测管线骨架。
- **CF-03:** getUserMedia 显式禁用 `echoCancellation / autoGainControl / noiseSuppression`，并用 `track.getSettings()` 校验（WebKit bug #179411：Safari 可能忽略 echoCancellation:false，需运行时验证、优雅降级）。
- **CF-04:** **不硬编码采样率** —— 读 `audioContext.sampleRate`（常 44100 或 48000）传入所有频率/缓冲计算。
- **CF-05:** 技术栈 = Vite + 原生 TypeScript + 原生 DOM（v1 不用 React / 元框架）；渲染循环用 `requestAnimationFrame` 不用 `setInterval`。
- **CF-06:** 纯前端、无后端、无账号；localStorage 仅存最终练习结果（Phase 5），不进音频帧路径。

### Claude's Discretion（架构细节，交由 researcher/planner 产出）
- **AudioWorklet → 主线程的帧数据契约形态**（postMessage 原始 Float32Array 块？批量？是否含 RMS？）—— 需兼顾 Phase 2 的 MPM 检测消费。
- **Worklet 内部缓冲策略**（Phase 1 是否在 worklet 内缓冲到 2048 样本，还是每 128-sample quantum 直传）—— 注意 2048 缓冲是 Phase 2 MPM 的关注点，Phase 1 倾向于只传原始帧、把检测缓冲留给 Phase 2。
- **「开始/停止」按钮 UI 形态**（单 toggle 按钮推荐）。
- **错误展示组件的最小形态**（安全上下文拦截页、AudioWorklet 不支持提示、getUserMedia 失败的基础提示；深度恢复引导留 Phase 6）。
- **本地 HTTPS 开发环境**（mkcert + vite-plugin-mkcert + `vite --host`，供手机 LAN 测试）—— 研究阶段确认 Node 版本决定 Vite 7.x vs 8.x。

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### 项目规划（权威范围与验收）
- `.planning/ROADMAP.md` §Phase 1 — 目标、5 条 Success Criteria、Requirements 映射（AUDIO-01/02/04/05/06）、6 阶段依赖链上下文
- `.planning/REQUIREMENTS.md` §Audio Pipeline — AUDIO-01/02/04/05/06 的逐条定义；§Out of Scope — 明确排除项
- `.planning/PROJECT.md` — Core Value、Constraints（纯前端/HTTPS/低延迟/localStorage）、Key Decisions 表
- `.planning/STATE.md` §Blockers/Concerns — Phase 1 AudioWorklet 承重架构标记、iOS Safari echoCancellation 风险

### 技术栈研究（权威实现模式与陷阱）—— 最关键
- `.claude/CLAUDE.md` — **downstream 必读**。包含：
  - Recommended Stack（Vite 8.x、TS 6.0.x、pitchy 4.1.x、Web Audio 1.1）
  - **Stack Patterns by Variant** —— `getUserMedia → AudioContext → MediaStreamSource → AudioWorklet` 的接线模式
  - **What NOT to Use** —— ScriptProcessorNode（禁用）、FFT-only 检测（禁用）、`echoCancellation:true`（禁用）、Tone.js（v1 不用）、元框架（禁用）、`setInterval`（禁用）
  - **Version Compatibility** —— pitchy@4.x、vite@8.x 需 Node 20.19+、AudioWorklet 浏览器支持矩阵、**永不硬编码 sampleRate**
  - **Sources** —— AudioWorklet issue #2632、echoCancellation issue #1187、WebKit bug #179411 等一手链接

### 外部 spec / ADR
- 无独立 spec/ADR —— 需求已完整捕获在上述规划文档与 CLAUDE.md 研究中。

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- 无 —— greenfield 项目，尚无 `src/` 源码。Phase 1 将建立项目首个音频管线模块，成为后续所有阶段的基座。

### Established Patterns
- 无既有代码模式。约定（来自 CLAUDE.md）：原生 TS、原生 DOM、`requestAnimationFrame`、AudioWorklet 离主线程、localStorage 不进帧路径。

### Integration Points
- Phase 1 产出的「音频管线 + 帧事件流」是 Phase 2（MPM 检测）的直接输入 —— 帧数据契约（见 Claude's Discretion）必须为 Phase 2 消费而设计。
- 「开始/停止」生命周期与麦克风释放逻辑，将被 Phase 4（练习框架）的练习状态机复用。

</code_context>

<specifics>
## Specific Ideas

- 验收时「看到的东西」= 状态文字「采集中」+ 实时音量电平条（RMS）—— 这是 Phase 1 在真实手机 HTTPS 上「真的能工作」的最小可信证明。
- 安全上下文拦截页要提供「跳转 HTTPS」按钮（http→https），不只是文字提示。
- 隐私优先基调：麦克风在停止/隐藏/关页时立即释放，宁可让用户重新点「开始」，也不后台持有。

</specifics>

<deferred>
## Deferred Ideas

- **AudioWorklet 不支持时的 AnalyserNode 主线程回退** —— 本次明确否决（D-02），记录为「曾考虑但拒绝」；若未来需支持极旧浏览器再评估。
- **原始波形示波器 / 频谱显示** —— 属 Phase 3 可视化范畴，Phase 1 不画 Canvas。
- **NotAllowedError 设备特定恢复引导页** —— Phase 6（PLAT-02/03）；Phase 1 只做基础错误提示。
- **iOS Safari 深度加固 + HTTPS 部署配置（Vercel/Netlify）** —— Phase 6（PLAT-04）；Phase 1 只需本地 mkcert HTTPS 供手机测试。
- **多麦克风设备选择器** —— v1 用默认设备即可，设备选择属后续优化。

</deferred>

---

*Phase: 1-音频管线地基（Audio Pipeline Foundation）*
*Context gathered: 2026-06-26*
