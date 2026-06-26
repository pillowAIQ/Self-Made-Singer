---
status: testing
phase: 01-audio-pipeline-foundation
source: [01-VERIFICATION.md]
started: 2026-06-26T17:13:04Z
updated: 2026-06-26T17:13:04Z
---

## Current Test

number: 1
name: SC1 — getUserMedia 权限 + AEC/AGC/NS 验证（iOS Safari + Android Chrome）
expected: |
  在 iOS Safari 与 Android Chrome 上打开 mkcert HTTPS LAN URL → 点 开始 → 授权麦克风 →
  状态显示「采集中...」→ DevTools 控制台 verifyConstraints 日志显示 echoCancellation /
  autoGainControl / noiseSuppression 均为 false。iOS Safari 若 AEC 显示 true（WebKit #179411），
  应仅看到单条 warning，启动不被阻断。
awaiting: user response

## Tests

### 1. SC1 — getUserMedia 权限 + AEC/AGC/NS 验证

**设备：** iOS Safari + Android Chrome，经 mkcert HTTPS LAN URL
**操作：** 打开 HTTPS LAN URL → 点 开始 → 授权 → 打开 DevTools 控制台检查 verifyConstraints 三 flag
**Expected:** 权限弹窗出现；授权后状态「采集中...」；控制台 echoCancellation/autoGainControl/noiseSuppression 均为 false。iOS Safari 若 AEC=true（WebKit #179411）仅单条 warning，不阻断。
**Why human:** 真实 getUserMedia 权限流 + OS/浏览器 DSP 行为是浏览器/OS 层，vitest 不可达；需物理设备 + 真麦克风。
**覆盖需求：** AUDIO-01
result: [pending]

### 2. SC2 — AudioWorklet 离主线程 + 主线程不饱和（同时关闭 Truth 1 behavior-unverified）

**设备：** iOS Safari + Android Chrome
**操作：** 采集中唱/哼稳态音 → 观察电平条随声音动 → 打开 Safari Timelines / Chrome Performance 录制约 5s → 检查主线程是否被音频工作饱和
**Expected:** 电平条随声音幅度可见移动；主线程大部分空闲 + rAF 节拍（AudioWorklet 在渲染线程）；点 停止 / 滚动等交互流畅无卡顿。
**Why human:** 真音频负载下主线程饱和/卡顿只能在真 CPU profile 观察；Node 无 Online/OfflineAudioContext 执行 128-frame 路径（worklet-offline 在 Node skip）。
**覆盖需求：** AUDIO-02（此项通过同时将 VERIFICATION Truth 1「AudioWorklet 128-frame 运行时转发」从 PRESENT_BEHAVIOR_UNVERIFIED 升级为 VERIFIED）
result: [pending]

### 3. SC3 — 生产 HTTPS 上的手势内 ctx.resume()

**设备：** iOS Safari + Android Chrome
**操作：** 点 停止 → 再点 开始 → 采集应恢复；控制台检查是否出现 'AudioContext was not allowed to start' 警告
**Expected:** 采集正常恢复；无 'not allowed to start' 警告（resume 成功 / 手势被识别）。必须在 HTTPS（非仅 localhost）上工作。
**Why human:** Autoplay policy + 手势内 resume 语义是浏览器层 + HTTPS 上下文依赖；production HTTPS 上 resume 的真实结果只能设备验证。
**覆盖需求：** AUDIO-04
result: [pending]

### 4. SC4 — 真实非 localhost HTTP origin 的 secure-context 阻塞 overlay

**设备：** 手机访问非 localhost HTTP origin（如 http://<dev-machine-LAN-ip>:<port>/）
**操作：** 访问 HTTP origin → 观察全屏阻塞 overlay + 跳转 HTTPS 按钮 → 确认 开始 按钮不可达 → 点 跳转 HTTPS
**Expected:** 全屏 overlay 显示，开始 按钮被 z-index 遮盖不可达；点 跳转 HTTPS → URL 重写为 https:// 并加载。
**Why human:** gate 纯逻辑（shouldBlock/toHttpsUrl）已单测（17 测），但真实 overlay 渲染 + location.assign 重定向只能针对真实非 localhost HTTP origin 验证（localhost 按设计豁免）。
**覆盖需求：** AUDIO-05
result: [pending]

### 5. SC5 — 标签隐藏时 OS 麦克风指示灯熄灭 + 返回时无自动恢复

**设备：** iOS Safari + Android Chrome
**操作：** 点 开始 → 授权 → 确认采集中 → 后台化浏览器（iOS 上划 home；Android 点 app-switcher/home）→ 观察 OS 麦克风指示灯 → 返回标签
**Expected:** iOS 状态栏橙色麦克风点 ~1s 内熄灭；Android 状态栏麦克风图标消失。返回后状态显示「已停止」、按钮读「开始」（无自动恢复）。再点 开始 → 采集正常恢复。
**Why human:** OS 级麦克风指示灯 + 真实 visibilitychange 触发需物理设备；代码路径已实现（main.ts:209-231）且幂等已单测（10 测），端到端隐私保证只能在真机观察。
**覆盖需求：** AUDIO-06
result: [pending]

## Summary

total: 5
passed: 0
issues: 0
pending: 5
skipped: 0
blocked: 0

## Gaps

<!-- 任一 SC 失败时，在此记录：设备 + SC 编号 + 观察到的行为，然后走 /gsd-plan-phase 01 --gaps 或 /gsd-debug。 -->
