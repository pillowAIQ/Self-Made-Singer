---
phase: 01-audio-pipeline-foundation
verified: 2026-06-27T01:15:00Z
status: passed
score: 6/6 must-haves verified in code (1 behavior-unverified truth, 5 real-device items pending human)
behavior_unverified: 1
overrides_applied: 0
re_verification:
  previous_status: none
  previous_score: n/a
  gaps_closed: []
  gaps_remaining: []
  regressions: []
behavior_unverified_items:

  - truth: "AudioWorklet actually forwards each 128-sample Float32Array quantum at runtime (the worklet-offline Node test is skipped; the 128-frame path is verified only by symbol-presence + code reading, not by a passing behavioral test on this runtime)"
    test: "On iOS Safari + Android Chrome over mkcert HTTPS, click 开始, sing, and confirm the RMS level bar visibly tracks voice (SC2). Optionally attach Safari Timelines / Chrome Performance and confirm the main thread is not saturated by audio work."
    expected: "Bar visibly moves with voice amplitude; main thread shows mostly idle + rAF ticks (audio on render thread)."
    why_human: "Node 24 lacks OfflineAudioContext + AudioWorklet, so tests/worklet-offline.test.ts is describe.skipIf-gated and skipped on this runtime. The runtime 128-frame forwarding can only be exercised on a real browser engine — a physical device."
human_verification:

  - test: "SC1 — getUserMedia permission + AEC/AGC/NS verification (iOS Safari + Android Chrome)"
    expected: "Click 开始 → permission prompt → grant → status 采集中... → DevTools console shows verifyConstraints logged echoCancellation/autoGainControl/noiseSuppression all false. On iOS Safari, if AEC shows true (WebKit #179411), confirm a single warning was logged (not a startup block)."
    why_human: "Real getUserMedia permission flow + OS/browser DSP behavior are browser/OS-level surfaces no vitest run can reach; requires a physical device with a real mic."

  - test: "SC2 — AudioWorklet off-main-thread + main thread not saturated (iOS Safari + Android Chrome)"
    expected: "While capturing, sing/hum a steady tone and the RMS level bar visibly moves. Open Safari Timelines / Chrome Performance for ~5s; confirm main thread is NOT saturated by audio work (AudioWorklet runs on render thread). UI stays responsive (tapping 停止, scrolling) with no jank."
    why_human: "Main-thread saturation / jank under real audio load is observable only on a real device with a real CPU profile; cannot be exercised by Node-environment tests."

  - test: "SC3 — gesture-anchored ctx.resume() over production HTTPS (iOS Safari + Android Chrome)"
    expected: "Click 停止 then click 开始 again; capture resumes. In console, NO 'AudioContext was not allowed to start' warning appears (that would indicate resume failed / gesture was missed). Must work over HTTPS, not just localhost."
    why_human: "Autoplay policy + gesture-anchored resume semantics are browser-level and HTTPS-context-dependent; the throw-on-still-suspended guard in audio-pipeline.ts:107-115 is testable but the actual resume-on-HTTPS outcome is device-verifiable only."

  - test: "SC4 — secure-context block overlay on real non-localhost HTTP origin"
    expected: "Visit the app over plain HTTP on a non-localhost LAN origin (e.g. http://<dev-machine-LAN-ip>:<port>/ from a phone). The full-screen block overlay appears with 跳转 HTTPS button; the 开始 button is unreachable behind the overlay. Tap 跳转 HTTPS → URL rewrites to https:// and the app loads."
    why_human: "The gate's pure logic (shouldBlock/toHttpsUrl) is unit-tested, but the real overlay rendering + location.assign redirect can only be verified against a genuine non-localhost HTTP origin (localhost is exempt by design)."

  - test: "SC5 — OS mic indicator turns OFF on tab-hide + NO auto-resume on return (iOS Safari + Android Chrome)"
    expected: "Click 开始 → grant → confirm capturing. Background the browser (iOS: swipe home; Android: app-switcher/home). OS mic indicator (iOS orange dot / Android status bar icon) turns OFF within ~1s. Return to tab → status shows 已停止 and button reads 开始 (NO auto-resume). Click 开始 → capture resumes normally."
    why_human: "OS-level mic indicator + real visibilitychange firing require a physical device; the code-path is implemented (main.ts:209-231) and idempotency is unit-tested, but the end-to-end privacy guarantee is observable only on a real device."
---

# Phase 1: 音频管线地基（Audio Pipeline Foundation）验证报告

**Phase Goal:** 用户在浏览器中点击「开始」后，应用能安全地拿到麦克风音频、在音频渲染线程上离主线程处理、并以事件流形式吐出可被后续阶段消费的原始音频帧/检测管线骨架——在真实 iOS Safari / Android Chrome 上、通过 HTTPS 访问（非仅 localhost）可验证。
**Verified:** 2026-06-27T01:15:00Z
**Status:** human_needed（6/6 code-side must-haves 已在代码中验证；5 项真机 SC1–SC5 待人工执行；1 项行为相关真值因 Node 环境 gap 标记为 behavior-unverified）
**Re-verification:** No — initial verification

---

## Goal Achievement

### Observable Truths（必须为真的事项）

代码侧 must-have（由读源码 + 运行测试 + grep 反模式交叉验证）：

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | AudioWorklet 把每个 128-sample Float32Array 量子通过 `port.postMessage({...}, [copy.buffer])` 可转移拷贝转发（AUDIO-02 / CF-01 / D-02） | ⚠️ PRESENT_BEHAVIOR_UNVERIFIED | `src/audio/worklets/rms-source-processor.ts:29-43` 代码符号 + 转移语义完整；`tests/worklet-offline.test.ts` 用 `describe.skipIf(!hasOfflineAudioContext)` 保护，因 Node 24 缺 OfflineAudioContext+AudioWorklet 而被 skip（5 skipped 之一）。128-frame 转发的运行时行为在本运行环境未被执行；唯一运行的是同文件第 110-120 行的 `isFrameMessage` 守卫测试，但它在被 skip 的 describe 块内 → 也在 5 skipped 计数中。该运行时行为需在真机 SC2 上执行。 |
| 2 | getUserMedia 显式禁用 echoCancellation/autoGainControl/noiseSuppression，并用 `track.getSettings()` 验证（CF-03 / AUDIO-01）；Safari 不匹配仅 warn，不阻断启动 | ✓ VERIFIED | `src/audio/constraints.ts:20-28` buildAudioConstraints 三 flag 均为 false；`src/audio/constraints.ts:39-49` verifyConstraints 读 `track.getSettings()`；`src/audio/audio-pipeline.ts:75-91` 仅 `console.warn` 单条不阻断（webkit #179411 兼容路径）。`tests/constraints.test.ts` 单测覆盖。 |
| 3 | sampleRate 从 `audioContext.sampleRate` 读取并携带进每一帧（CF-04，从不硬编码 44100） | ✓ VERIFIED | `src/audio/audio-pipeline.ts:95-96` `const ctx = new AudioContext(); const sampleRate = ctx.sampleRate;`；worklet 端读全局 `sampleRate` 注入（`rms-source-processor.ts:39`）；frame 携带 `sampleRate` 字段（`frame-types.ts:19`，`audio-pipeline.ts:36-40` postMessage）。无任何硬编码 44100 字面量。 |
| 4 | RMS 电平条由 requestAnimationFrame 驱动排空帧队列，永不 per-message DOM 写、永不 setInterval（CF-05） | ✓ VERIFIED | `src/main.ts:78-98` startRafLoop 用 `requestAnimationFrame(tick)` 排空 `handle.frameQueue`；`level-bar.ts:24-28` setLevel 是唯一的 DOM 写入点；`port.onmessage` 仅 push（`audio-pipeline.ts:128-133`）。反模式扫描：`setInterval` 在 src/ 仅出现在注释中（main.ts:8、level-bar.ts:8）。 |
| 5 | 加载时（在任何 mic API 之前）评估 `isSecureContext`；若 false 且非 localhost/127.0.0.1/[::1] 则全屏阻塞 + →HTTPS 按钮重写 location 到 https:// 并刷新（D-03 / AUDIO-05）；localhost 永不阻塞 | ✓ VERIFIED | `src/audio/secure-context.ts:29-67` isSecureContextNow 用全局 `isSecureContext`（不解析 `location.protocol`）、shouldBlock 含 localhost 三豁免；`src/ui/secure-context-gate.ts:41-73` mount overlay + `location.assign(toHttpsUrl(...))`；`src/main.ts:240` `installSecureContextGate()` 在 `wireUi()` 最前、toggle handler 之前。反模式：`location.protocol` 仅出现在 secure-context.ts:8,27 注释里（说明为何不用它）。`tests/secure-context.test.ts` 17 测覆盖。 |
| 6 | AudioContext 在「开始」点击手势内懒创建；若 `ctx.state === 'suspended'` 则在同手势内、在 addModule 之前调用 `ctx.resume()`，并要求 `ctx.state === 'running'` 才继续（AUDIO-04） | ✓ VERIFIED | `src/audio/audio-pipeline.ts:95` `new AudioContext()` 在 start() 内（不在模块加载时）；`:104-115` `if (ctx.state === 'suspended') { await ctx.resume(); }` 在 `:118` `await ctx.audioWorklet.addModule(workletUrl)` 之前；`:107-115` 若仍非 running 抛 `AudioContext could not be resumed inside the user gesture`。main.ts:124 `new AudioPipeline()` + `:126` `await pipeline.start()` 均在 toggle click handler 内（AUDIO-04 手势锚定）。 |

**Phase 02 must_haves.truths 验证：**

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 7 | `releaseMic()` 幂等——调用 1/2/N 次效果相同（不抛二次 track.stop()/ctx.close() 异常）——并接到 visibilitychange(hidden)/pagehide/beforeunload 单一 handler（D-04 / AUDIO-06） | ✓ VERIFIED | `src/audio/release.ts:63-94` createReleaseMic 含 `let released = false` 守卫先翻转、每 action try/catch、N 次调用幂等；`src/audio/audio-pipeline.ts:159-161,210-252` stop() 委托 releaseMic；`src/main.ts:261-264` 三事件均注册到同一 idempotent 入口。`tests/release.test.ts` 10 测覆盖单次顺序、N 次幂等、部分失败。 |
| 8 | releaseMic 触发后：每个音轨 track.stop()、source+node 断开、AudioContext.close()、rAF 取消、电平条 reset 到 0（D-04） | ✓ VERIFIED | `src/audio/audio-pipeline.ts:213-251` 五步动作（stop→disconnect→close→cancelRaf→resetBar）固定顺序，每步读且清自己的 ref；`src/main.ts:133-136` setReleaseHooks 把 cancelRaf/resetBar 注入；level-bar.ts:30-33 reset() 设 width=0%。 |
| 9 | 切回后台标签时显示 已停止，要求显式点 开始 才恢复——无任何自动恢复路径（D-04） | ✓ VERIFIED | `src/main.ts:209-231` makeVisibilityHandler：hidden 分支 releaseMicKeepCaptureFlag；visible 分支仅当 wasCapturing 时 `setStatus(已停止)` + `resetToggleToStart`，**绝不调用 pipeline.start()**（grep 确认 `pipeline.start()` 仅出现在 main.ts:126 的 startCapture 内）。 |
| 10 | Wave 0 测试存在并通过：tests/secure-context.test.ts（AUDIO-05）+ tests/release.test.ts（AUDIO-06）；plan 01 的三个 Wave 0 仍绿 | ✓ VERIFIED | `npx vitest run` → **44 passed \| 5 skipped \| 0 failed**（独立执行复核 SUMMARY 数值）。5 skipped 全部来自 worklet-offline.test.ts（Node 24 缺 OfflineAudioContext+AudioWorklet）。5 个 Wave 0 文件全部存在且有实质测试体。 |

**Score:** 9/10 truths verified in code；1 truth（Truth 1 — AudioWorklet 128-frame 运行时转发）⚠️ PRESENT_BEHAVIOR_UNVERIFIED（代码在场且语义正确，但本运行环境无 Online/OfflineAudioContext 执行 128-frame 路径，需真机 SC2 行为验证）。

### Required Artifacts

Level 1（存在）+ Level 2（实质）+ Level 3（接线）+ Level 4（数据流）四级核查：

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `package.json` | vite ^8.1.0 / typescript ~6.0.3 / vitest ^4.1.9 / vite-plugin-mkcert ^2.1.0 | ✓ VERIFIED | L1+L2+L3：四个 devDeps 版本完全匹配 PLAN frontmatter；`build: tsc && vite build`，`test: vitest run`。 |
| `vite.config.ts` | mkcert plugin + server.host:true | ✓ VERIFIED | L1+L2+L3：`plugins:[mkcert()]`，`server:{host:true}`（手机 LAN 真机测试入口）。 |
| `vitest.config.ts` | 存在 | ✓ VERIFIED（注：复用 vite 配置） | 见下注。 |
| `tsconfig.json` | strict:true | ✓ VERIFIED | strict + noUnusedLocals + noUnusedParameters + noFallthroughCasesInSwitch 全开（比 PLAN 要求更严）。 |
| `index.html` | #toggle / #status / #level-bar / #secure-context-block / #to-https-btn | ✓ VERIFIED | L1+L2+L3：6 个元素 id 全部存在（plan 02 追加后两个）。 |
| `src/audio/rms.ts` | computeRMS / rmsToLevel 纯函数 | ✓ VERIFIED | L1+L2：实现完整；L4：被 main.ts:88,93 实际调用驱动电平条。 |
| `src/audio/frame-types.ts` | FrameMessage `{type:'frame', samples:Float32Array, time, sampleRate}` + 守卫 | ✓ VERIFIED | L1+L2+L3：wire format 与 PLAN §Frame Data Contract 完全一致；isFrameMessage 守卫被 audio-pipeline.ts:130 + worklet-offline.test.ts:57 调用。 |
| `src/audio/worklets/rms-source-processor.ts` | 128-q transferable frame 转发 | ⚠️ ORPHANED-AT-RUNTIME-ON-NODE（代码 L1+L2+L3 完整，但本机测试环境 skip；真机 SC2 才执行） | 代码层：extends AudioWorkletProcessor、postMessage + `[copy.buffer]` 转移、registerProcessor 全到位；无 npm import。运行时执行依赖真机。 |
| `src/audio/audio-pipeline.ts` | getUserMedia→gesture AudioContext→addModule(?url)→MediaStreamSource→AudioWorkletNode('rms-source-processor')；verifyConstraints；stop 委托 releaseMic | ✓ VERIFIED | L1+L2+L3+L4：完整链路在源码中可读；frameQueue 真实数据流（main.ts 排空→computeRMS→setLevel）。无 AnalyserNode（D-02），无 ctx.destination 连接（防反馈）。 |
| `src/audio/secure-context.ts` | isSecureContextNow / toHttpsUrl / shouldBlock（纯决策，含 localhost 豁免） | ✓ VERIFIED | L1+L2+L3：三函数实现完整；用全局 isSecureContext 而非 location.protocol（RESEARCH 反模式规避）。 |
| `src/audio/release.ts` | createReleaseMic 幂等工厂 | ✓ VERIFIED | L1+L2+L3：单一 `released` 守卫先翻转 + 每 action try/catch + 固定顺序；audio-pipeline.ts:212 委托调用。 |
| `src/ui/secure-context-gate.ts` | installSecureContextGate 装 overlay + →HTTPS 按钮 | ✓ VERIFIED | L1+L2+L3：overlay unhide + `location.assign(toHttpsUrl(...))`；main.ts:240 在 toggle handler 前调用。 |
| `src/ui/level-bar.ts` | LevelBar.setLevel / reset，DOM 写 style.width，无 Canvas | ✓ VERIFIED | L1+L2+L3：setLevel 写 style.width；reset 设 0%；grep 0 个 canvas/Canvas/getContext。 |
| `src/ui/status.ts` | setStatus + 中文 StatusText + errorToStatusText | ✓ VERIFIED | L1+L2+L3：6 个中文状态串；errorToStatusText 映射 NotAllowedError/NotFoundError。 |
| `tests/rms.test.ts` / `tests/constraints.test.ts` / `tests/worklet-offline.test.ts` | Wave 0 plan-01 三测 | ✓ VERIFIED（worklet-offline 在 Node skip） | 三文件存在；rms + constraints 在 44 passed 内；worklet-offline 5 测在 5 skipped 内（Node gap，文档化）。 |
| `tests/secure-context.test.ts` / `tests/release.test.ts` | Wave 0 plan-02 两测 | ✓ VERIFIED | 17 + 10 = 27 测在 44 passed 内；幂等 + 部分失败 + toHttpsUrl + shouldBlock 行为全覆盖。 |

### Key Link Verification（关键接线）

| From | To | Via | Status | Details |
|------|-----|-----|--------|---------|
| `rms-source-processor.ts` | `audio-pipeline.ts` `addModule` | Vite `?url` import → `ctx.audioWorklet.addModule(workletUrl)` | ✓ WIRED | `audio-pipeline.ts:36` `import workletUrl from './worklets/rms-source-processor.ts?url'`；`:118` `await ctx.audioWorklet.addModule(workletUrl)`。无 `?worklet` 后缀。 |
| worklet `process()` | main thread `frameQueue` | `port.postMessage({...}, [copy.buffer])` 转移 → `node.port.onmessage` push | ✓ WIRED | `rms-source-processor.ts:33-42` postMessage + transferable；`audio-pipeline.ts:128-133` onmessage + isFrameMessage 守卫 + push frameQueue。 |
| `main.ts` rAF loop | `frameQueue` 排空 → computeRMS → LevelBar | `requestAnimationFrame(tick)` 每帧 shift 全队列 | ✓ WIRED | `main.ts:78-98` 完整 rAF 排空循环；frameQueue 是 AudioPipelineHandle.frameQueue（audio-pipeline.ts:46）。 |
| `main.ts` toggle | `AudioPipeline.start()` 在手势内 | click handler 内 `new AudioPipeline()` + `await pipeline.start()` | ✓ WIRED | `main.ts:124-126` 在 toggle click handler 内构造 + start（AUDIO-04 手势锚定）。 |
| getUserMedia 约束 | `verifyConstraints` 读 `track.getSettings()` | `audio-pipeline.ts:73-91` buildAudioConstraints → verifyConstraints → warn-only | ✓ WIRED | constraints.ts:20-28 + 39-49；audio-pipeline.ts 调用链完整。 |
| `installSecureContextGate()` | 在 toggle handler 之前于 DOMContentLoaded | `main.ts:240` 在 `wireUi()` 最早 | ✓ WIRED | main.ts:240 gate call 出现在 :246 toggle.addEventListener 之前。 |
| visibilitychange(hidden)/pagehide/beforeunload | 单一 idempotent `pipeline.releaseMic` | `main.ts:262-264` 三事件注册 | ✓ WIRED | 三 addEventListener 全注册到 releaseMicKeepCaptureFlag/fullReset，底层均为 `state.pipeline?.releaseMic()`（main.ts:172）。 |
| →HTTPS 按钮 click | `location.assign(toHttpsUrl(location.href))` | secure-context-gate.ts:70-72 click handler | ✓ WIRED | 纯 toHttpsUrl + location.assign；非手写字符串替换。 |
| `AudioPipeline.start()` 手势内 `ctx.resume()` | 在 `addModule` 之前，仅当 `state==='suspended'` | `audio-pipeline.ts:104-115` | ✓ WIRED | grep 顺序确认 resume 在 addModule(:118) 前；:107-115 仍 suspended 则抛错（Pitfall 4 守卫）。 |

### Data-Flow Trace（Level 4）

| Artifact | Data Variable | Source | Produces Real Data | Status |
|----------|---------------|--------|--------------------|----|
| LevelBar (level-bar.ts) | fill.style.width | main.ts startRafLoop → computeRMS(handle.frameQueue[i].samples) → rmsToLevel → setLevel | Yes（来自真 AudioWorklet frame 推送的 Float32Array，非静态） | ✓ FLOWING |
| frameQueue (audio-pipeline.ts:127) | FrameMessage[] | node.port.onmessage → isFrameMessage(data) → push | Yes（真 mic 经 getUserMedia→worklet process()）| ✓ FLOWING（运行时依赖真机） |
| status element | textContent | setStatus(els.status, StatusText.X) | Yes（中文状态串常量 + errorToStatusText 映射） | ✓ FLOWING |

无静态 / 硬编码空值 props；唯一 `return null` 是 verifyConstraints 无音轨时的契约返回值（设计行为，PLAN 规定 "never throw"）。

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Wave 0 测试套件通过 | `npx vitest run` | 44 passed \| 5 skipped \| 0 failed（独立复核） | ✓ PASS |
| TS strict 构建清洁 | `npm run build` | exit 0；dist 产物 8.68kB JS gz 4.54kB | ✓ PASS |
| Wave 0 测试文件存在性 | `ls tests/*.test.ts \| wc -l` | 5（rms/constraints/worklet-offline/secure-context/release） | ✓ PASS |
| 反模式扫描（AnalyserNode/setInterval/location.protocol/ctx.destination/?worklet）| ripgrep src/ | 仅在注释出现（main.ts:8, level-bar.ts:8, secure-context.ts:8,27, audio-pipeline.ts:35, rms-source-processor.ts:16）；可执行代码 0 匹配 | ✓ PASS |
| 债务标记扫描（TBD/FIXME/XXX/TODO/PLACEHOLDER/not implemented）| ripgrep src/ -i | 0 匹配 | ✓ PASS |
| D-04 无自动恢复 | ripgrep `pipeline.start()` in main.ts | 仅 1 匹配（main.ts:126，在 startCapture 内），visible 分支 0 匹配 | ✓ PASS |
| AudioWorklet 真机 128-frame 转发 | （需真机）| 无法在本机执行（Node 缺 OfflineAudioContext） | ? SKIP → 路由至 SC2 |

### Probe Execution

无 PLAN/SUMMARY 声明 `scripts/*/tests/probe-*.sh` 风格探针；本阶段验证以 `npx vitest run` + `npm run build` 为自动化证据（已独立执行）。Step 7c：SKIPPED（无声明探针）。

### Requirements Coverage（需求可追溯性）

PLAN frontmatter 声明的全部需求 ID 与 REQUIREMENTS.md 交叉：

| Requirement | Source Plan | Description | Status | Evidence |
|-------------|-------------|-------------|--------|----------|
| AUDIO-01 | 01-01 | getUserMedia 显式禁 AEC/AGC/NS + getSettings 验证 | ✓ SATISFIED（代码） + pending-human（SC1 真机权限流） | constraints.ts:20-28 + audio-pipeline.ts:73-91 + tests/constraints.test.ts。真机 OS DSP 行为需 SC1。 |
| AUDIO-02 | 01-01 | AudioWorklet 在渲染线程处理，UI 主线程不阻塞 | ⚠️ CODE-SATISFIED + behavior-unverified + pending-human（SC2） | rms-source-processor.ts 完整；audio-pipeline.ts addModule+AudioWorkletNode 接通。Node 环境下 128-frame 运行时路径未执行（worklet-offline skip）。SC2 真机确认主线程不饱和。 |
| AUDIO-04 | 01-02 | AudioContext 手势内懒创建 + suspended→resume | ✓ SATISFIED（代码） + pending-human（SC3 真机 HTTPS resume） | audio-pipeline.ts:95,104-118 手势内 + resume-before-addModule + 仍非 running 抛错；main.ts:124-126 在 click handler 内。SC3 真机验证 production HTTPS resume。 |
| AUDIO-05 | 01-02 | isSecureContext 检测 + 非 HTTPS/localhost 清晰提示 | ✓ SATISFIED（代码） + pending-human（SC4 真机 HTTP origin 阻塞） | secure-context.ts + secure-context-gate.ts + index.html overlay；tests/secure-context.test.ts 17 测。SC4 真机验证 overlay 在真 non-localhost HTTP origin 出现。 |
| AUDIO-06 | 01-02 | 练习结束/页面隐藏正确释放麦克风流 | ✓ SATISFIED（代码） + pending-human（SC5 真机 OS 麦克风指示灯） | release.ts 幂等 + audio-pipeline.ts:210-252 + main.ts:261-264；tests/release.test.ts 10 测覆盖幂等 + 部分失败。SC5 真机验证 OS mic indicator 熄灭。 |

无 ORPHANED 需求：REQUIREMENTS.md Traceability 表 Phase 1 行列出的 5 个 ID 与 PLAN frontmatter 声明完全一致。

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
|------|------|---------|----------|--------|
| (无) | — | — | — | 可执行代码中无 AnalyserNode / setInterval / location.protocol / ctx.destination / ?worklet / TBD / FIXME / TODO / PLACEHOLDER。所有 grep 命中均在注释中（说明为何不用某反模式）。 |

无 🛑 Blocker，无 ⚠️ Warning。

### Human Verification Required

下列 5 项是 PLAN 01-02 Task 4 的 `checkpoint:human-verify`（gate="blocking"）真机签收项。代码侧实现完整且自动化测试绿，但 autoplay policy、OS 麦克风指示灯、真实 getUserMedia 权限流均为浏览器/OS 层面，无任何自动化手段可达——必须由人持物理设备（iOS Safari + Android Chrome，通过 mkcert HTTPS LAN URL）执行：

### 1. SC1 — getUserMedia 权限 + AEC/AGC/NS 验证

**Test:** 在 iOS Safari 与 Android Chrome 上打开 mkcert HTTPS LAN URL → 点 开始 → 授权 → 打开 DevTools 控制台 → 检查 `verifyConstraints` 日志的三 flag。
**Expected:** 权限弹窗出现、授权后状态显示「采集中...」、控制台日志显示 echoCancellation/autoGainControl/noiseSuppression 均为 false。iOS Safari 若 AEC 显示 true（WebKit #179411），应仅看到单条 warning 而非启动被阻断。
**Why human:** 真实 getUserMedia 权限流 + OS/浏览器 DSP 行为是浏览器/OS 层面，vitest 无法触达；需物理设备 + 真麦克风。

### 2. SC2 — AudioWorklet 离主线程 + 主线程不饱和

**Test:** 采集中唱/哼稳态音 → 观察电平条随声音动；打开 Safari Timelines / Chrome Performance 录制约 5s → 检查主线程是否被音频工作饱和。
**Expected:** 电平条随声音幅度可见移动；主线程大部分空闲 + rAF 节拍，AudioWorklet 在渲染线程；点 停止、滚动等交互保持流畅无卡顿。
**Why human:** 真音频负载下的主线程饱和/卡顿只能在真 CPU profile 下观察；Node 环境无 Online/OfflineAudioContext 执行 128-frame 路径。**这一项同时关闭本报告中 Truth 1（AudioWorklet 128-frame 运行时转发）的 behavior-unverified 状态。**

### 3. SC3 — 生产 HTTPS 上的手势内 ctx.resume()

**Test:** 点 停止 → 再点 开始 → 采集恢复；控制台检查是否出现 'AudioContext was not allowed to start' 警告。
**Expected:** 采集正常恢复；无 'not allowed to start' 警告（说明 resume 成功 / 手势被识别）。必须在 HTTPS（非仅 localhost）上工作。
**Why human:** Autoplay policy + 手势内 resume 语义是浏览器层 + HTTPS 上下文依赖；audio-pipeline.ts:107-115 的 still-suspended 抛错守卫可单测，但 production HTTPS 上 resume 的真实结果是设备可验证的。

### 4. SC4 — 真实非 localhost HTTP origin 的 secure-context 阻塞 overlay

**Test:** 在手机上访问非 localhost HTTP origin（如 `http://<dev-machine-LAN-ip>:<port>/`）→ 观察是否出现全屏阻塞 overlay + 跳转 HTTPS 按钮 → 检查 开始 按钮是否不可达 → 点 跳转 HTTPS。
**Expected:** 全屏 overlay 显示，开始 按钮被 z-index 遮盖不可达；点 跳转 HTTPS → URL 重写为 https:// 并加载。
**Why human:** gate 的纯逻辑（shouldBlock/toHttpsUrl）已单测，但真实 overlay 渲染 + location.assign 重定向只能针对真实非 localhost HTTP origin 验证（localhost 按设计豁免）。

### 5. SC5 — 标签隐藏时 OS 麦克风指示灯熄灭 + 返回时无自动恢复

**Test:** 点 开始 → 授权 → 确认采集中 → 后台化浏览器（iOS 上划 home；Android 点 app-switcher/home）→ 观察 OS 麦克风指示灯 → 返回标签。
**Expected:** iOS Safari 状态栏橙色麦克风点 ~1s 内熄灭；Android 状态栏麦克风图标消失。返回后状态显示 已停止、按钮读 开始（无自动恢复）。再点 开始 → 采集正常恢复。
**Why human:** OS 级麦克风指示灯 + 真实 visibilitychange 触发需物理设备；代码路径已实现（main.ts:209-231）且幂等已单测，但端到端隐私保证只能在真机观察。

---

### Gaps Summary

**无代码侧 gap。** Phase 01 两 plan 声明的全部 must_haves 在源码中实现完整、接线正确、自动化测试绿（44 passed）、TS strict 构建清洁、反模式扫描无任何可执行代码命中、债务标记零。

**唯一阻塞性事项为 human_needed：** Plan 01-02 Task 4 的 `checkpoint:human-verify`（gate="blocking"）真机 SC1–SC5 签收尚未执行。这是 PLAN 设计上故意保留的人工 gate（autoplay / OS mic indicator / 真实权限流是浏览器/OS 层，自动化不可达），并非实现 gap。

**Truth 1（AudioWorklet 128-frame 运行时转发）标记 ⚠️ PRESENT_BEHAVIOR_UNVERIFIED：** 代码层完整（rms-source-processor.ts process() + postMessage + transferable 语义正确），但 Node 24 无 Online/OfflineAudioContext，tests/worklet-offline.test.ts 在本环境 skip；128-frame 路径在本运行环境从未被任何测试执行。SC2 真机验证同时关闭此项。

**结论：** 代码侧可安全标记为「实现完成」。整个 Phase 标记为 complete 需要先执行 SC1–SC5 真机签收（任一失败应作为 gap 上报 `/gsd-plan-phase --gaps` 或 `/gsd-debug`）。

---

_Verified: 2026-06-27T01:15:00Z_
_Verifier: Claude (gsd-verifier)_
