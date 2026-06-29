---
status: complete
phase: 01-audio-pipeline-foundation
source: [01-VERIFICATION.md]
started: 2026-06-26T17:13:04Z
updated: 2026-06-30T00:20:00Z
---

## Current Test

[testing complete]

## Tests

### 1. SC1 — getUserMedia 权限 + AEC/AGC/NS 验证

**设备：** 桌面 Chrome/Edge（localhost HTTPS 或 LAN HTTPS URL）
**操作：** 打开 `npm run dev` 输出的 URL → 点 开始 → 授权 → F12 控制台检查 verifyConstraints 三 flag
**Expected:** 权限弹窗出现；授权后状态「采集中...」；控制台 echoCancellation/autoGainControl/noiseSuppression 均为 false
**覆盖需求：** AUDIO-01
result: pass

### 2. SC2 — AudioWorklet 离主线程 + 主线程不饱和（同时关闭 Truth 1 behavior-unverified）

**设备：** 桌面 Chrome/Edge（localhost HTTPS 或 LAN HTTPS URL）
**操作：** 采集中唱/哼稳态音 → 观察电平条随声音动 → 打开 Chrome DevTools Performance 录制约 5s → 检查主线程是否被音频工作饱和
**Expected:** 电平条随声音幅度可见移动；主线程大部分空闲 + rAF 节拍（AudioWorklet 在渲染线程）；点 停止 / 滚动等交互流畅无卡顿。
**Why human:** 真音频负载下主线程饱和/卡顿只能在真 CPU profile 观察；Node 无 Online/OfflineAudioContext 执行 128-frame 路径（worklet-offline 在 Node skip）。
**覆盖需求：** AUDIO-02（此项通过同时将 VERIFICATION Truth 1「AudioWorklet 128-frame 运行时转发」从 PRESENT_BEHAVIOR_UNVERIFIED 升级为 VERIFIED）
result: pass

### 3. SC3 — HTTPS 上的手势内 ctx.resume()

**设备：** 桌面 Chrome/Edge（localhost HTTPS 或 LAN HTTPS URL）
**操作：** 点 停止 → 再点 开始 → 采集应恢复；F12 控制台检查是否出现 'AudioContext was not allowed to start' 警告
**Expected:** 采集正常恢复；无 'not allowed to start' 警告（resume 成功 / 手势被识别）。
**Why human:** Autoplay policy + 手势内 resume 语义是浏览器层 + HTTPS 上下文依赖，自动化测试只能在 vitest 中验证 throw-on-failure 边界，真实 HTTPS 上 resume 的产出只能在浏览器观察。
**覆盖需求：** AUDIO-04
result: pass

### 4. SC4 — 非 localhost HTTP origin 的 secure-context 阻塞 overlay

**设备：** 桌面浏览器访问 HTTP LAN URL（如 `http://192.168.x.x:5174/`，非 localhost）
**操作：** 访问 HTTP origin → 观察全屏阻塞 overlay + 跳转 HTTPS 按钮 → 确认 开始 按钮不可达 → 点 跳转 HTTPS
**Expected:** 全屏 overlay 显示，开始 按钮被 z-index 遮盖不可达；点 跳转 HTTPS → URL 重写为 https:// 并加载。
**Why human:** gate 纯逻辑（shouldBlock/toHttpsUrl）已单测（17 测），但真实 overlay 渲染 + location.assign 重定向只能针对真实非 localhost HTTP origin 验证（localhost 按设计豁免）。
**覆盖需求：** AUDIO-05
result: pass

### 5. SC5 — 切标签时 releaseMic 释放 + 返回无自动恢复

**设备：** 桌面 Chrome/Edge
**操作：** 点 开始 → 授权 → 确认采集中 → 切到另一个标签 / 最小化浏览器 → 等 2s → 切回标签
**Expected:** 返回后状态显示「已停止」、按钮读「开始」（无自动恢复）。再点 开始 → 采集正常恢复。
**Why human:** 代码路径已实现（main.ts:209-231）且幂等已单测（10 测），端到端 visibilitychange 行为只能在真实浏览器观察。
**覆盖需求：** AUDIO-06
result: pass

## Summary

total: 5
passed: 5
issues: 0
pending: 0
skipped: 0
blocked: 0

## Gaps

[无]
