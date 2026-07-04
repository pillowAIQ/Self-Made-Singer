---
gsd_state_version: 1.0
milestone: v1.0
milestone_name: milestone
current_phase: 04
current_phase_name: 练习框架与首个模式（Exercise Framework + First Mode）
status: ready-to-verify
stopped_at: Phase 4 plans complete (2/2), SC1/SC3 signed off, ready to verify
last_updated: "2026-07-04T14:09:18.998Z"
last_activity: 2026-07-04
last_activity_desc: 04-02 complete — Task 3 SC1/SC3 device sign-off APPROVED
progress:
  total_phases: 6
  completed_phases: 4
  total_plans: 8
  completed_plans: 8
  percent: 67
---

# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-07-04)

**Core value:** 让用户对着麦克风唱歌时，能实时看到自己的音高、知道哪里不准、并立即得到纠正反馈。
**Current focus:** Phase 04 — 练习框架与首个模式（Exercise Framework + First Mode）

## Current Position

Phase: 04 (练习框架与首个模式（Exercise Framework + First Mode）) — PLANS COMPLETE, READY TO VERIFY
Plan: 2 of 2 (04-02 — Tasks 1-3 complete; SC1/SC3 sign-off APPROVED)
Status: Phase 4 plans complete, SC1/SC3 real-voice sign-off passed, ready to verify
Last activity: 2026-07-04 — 04-02 complete (Task 3 SC1/SC3 device sign-off APPROVED)

Progress: [██████████] 100% of plans shipped (8/8 across Phases 1-4)

## Performance Metrics

**Velocity:**

- Total plans completed: 6
- Average duration: — min
- Total execution time: 0 hours

**By Phase:**

| Phase | Plans | Total | Avg/Plan |
|-------|-------|-------|----------|
| 01 | 2 | - | - |
| 02 | 2 | - | - |
| 03 | 2 | - | - |

**Recent Trend:**

- Last 5 plans: —
- Trend: — (no plans executed yet)

*Updated after each plan completion*
| Phase 01 P01 | 22 min | 3 tasks | 21 files |
| Phase 01 P02 | 13 min | 3 tasks | 9 files |
| Phase 04 P01 | 12 | 3 tasks | 8 files |
| Phase 04 P02 | 18 | 3 tasks | 4 files (score-display.ts + main.ts + index.html + tests/score-display.test.ts) |

## Accumulated Context

### Decisions

Decisions are logged in PROJECT.md Key Decisions table.
Recent decisions affecting current work:

- [Roadmap]: 采用研究建议的 6 阶段结构（采集→检测→可视化+反馈→练习框架→闭环+持久化→移动加固），每个阶段交付端到端用户能力
- [Roadmap]: AUDIO-03（检测引擎）归入 Phase 2，Phase 1 只搭管线骨架（与研究「Phase 1 = 接线，Phase 2 = 真引擎」一致）
- [Roadmap]: VIS-04（八度误差剔除层）归入 Phase 3，因其位于「反馈计算之前」；底层八度算法调优在 Phase 2
- [Phase 01]: Phase 1 plan 01 honored D-02: AudioWorklet-only, no AnalyserNode fallback anywhere in src/audio/ production code
- [Phase 01]: Frame contract forward-compatible: worklet forwards every raw 128-sample quantum so Phase 2 MPM windows with zero wire-format change
- [Phase ?]: Plan 02 honored D-03: load-time isSecureContext gate (NOT lazy) with full-screen block + 跳转 HTTPS button; localhost exempt
- [Phase ?]: Plan 02 honored D-04: visibilitychange(hidden) + pagehide + beforeunload → idempotent releaseMic; NO auto-resume — user must click 开始 again
- [Phase ?]: Plan 02 implemented AUDIO-04 gesture-anchored ctx.resume(): called INSIDE the 开始 click when ctx.state==='suspended', before addModule; throws if state stays non-running (Pitfall 4 guard)
- [Phase ?]: Plan 02 created createReleaseMic() idempotent factory (RESEARCH Pattern 3): guard flips first, each action in try/catch, partial-failure safe (Pitfall 6 mitigated)
- [Phase 02]: PitchDetectorEngine 采用 push/emit 形状（D-02）：push(frame) 累积 128 样本至 2048 RingBuffer，满窗才经 0.9 clarity 门控触发 onResult({pitch,clarity,time}|null)——此形状镜像未来 AudioWorklet postMessage，Phase 3 迁移时消费者逻辑不变
- [Phase 02]: D-03/D-04 门控：clarity≥0.9 发射结果，否则发射 null（绝不保持上一个值）；CF-03 sampleRate 从 opts 读入（绝不硬编码 44100）——双采样率回归测试守护
- [Phase 02]: SC4 延迟在 PC 上签字通过（用户澄清目标为桌面浏览器；移动端低规格情况留作 Phase 3 迁移触发点）
- [Phase 04]: test
- [Phase 04]: Plan 04-01 chose A4_HZ single-source-of-truth via one-line export addition to src/ui/reference-tone.ts (planner open-decision 5 option A — DRY; both free-mode reference tone and exercise target share the same constant)
- [Phase 04]: Plan 04-01 reuses D-09 ±10 inclusive boundary from Phase 2 centsOffTarget + Phase 3 feedback-color centsToColor via exported isInTune(pitch, targetHz); IN_TUNE_CENTS=10 mirrors VIS-03 so score and visualization stay single-source
- [Phase 04]: Plan 04-02 tasks 1-2 wired EXER-02 end-to-end — ScoreDisplay DOM driver (textContent-only T-03-04, CF-08 Chinese 准确率：/完成) + main.ts 5 insertion points (Pitfall 8 onResult chain: suppress→buffer.append→mode.tick→readout; Pitfall 4 getResult-before-reset in isFinished block; T-02-07 reset ordering in releaseMicKeepCaptureFlag; D-03 disableReferenceControls/enableReferenceControls silent-match helpers; wireExerciseControls + startPractice) + index.html practice-controls block. CF-06 single-rAF honored. All 4 Pitfall grep gates green.
- [Phase 04]: Plan 04-02 SC1+SC3 real-voice device sign-off APPROVED on real PC + microphone over mkcert HTTPS — EXER-02 端到端可玩 gate passed. All 7 device-test steps behaved per spec: SC1 端到端可玩 (A4 target → sing → realtime green/blue/orange → rolling 准确率% → 10s finish → frozen final score), SC3 octave-suppression into score (Step 4 — sang A3 against A4 target for 2-3s; OctaveSuppressor median-of-5 window=5/tol=0.02 folded the octave error so the score did NOT penalize the correct note one octave off; no sustained false-flat regression), D-03 silent-match, D-06 10s auto-finish, D-07 abort-on-interrupt (tab-switch mid-practice → no score, mic released), D-08 return-to-free-mode (mic stays on, curve keeps scrolling, re-practice fresh). Constants kept unchanged. Phase 4 ready for verification.

### Pending Todos

[From .planning/todos/pending/ — ideas captured during sessions]

None yet.

### Blockers/Concerns

[Issues that affect future work]

- [Phase 1]: AudioWorklet + Worker + 生命周期架构是承重且最昂贵回填项——必须在 Phase 1 决策正确（不要走 cwilso/PitchDetect 主线程路线）
- [Phase 3 ✓resolved]: 真实谐波人声的八度跳变（MPM 主导误差模式，RESEARCH Pitfall 3）已在 Phase 3 VIS-04 由 OctaveSuppressor（median-of-5 + Phase 2 isOctaveError，main.ts Pitfall 8 suppress→buffer 顺序守护）解决；D-08 真机校准 window=5/tol=0.02（RESEARCH A2 假设值），真声冒烟未报告尖峰泄漏
- [Phase 3]: 若未来加入移动端目标，需在低规格设备实测 SC4 延迟——Phase 2 已按用户澄清收窄为 PC 目标（延迟分解 <68ms 远低于 100ms 预算）；移动端低规格情况会触发 Phase 3 AudioWorklet 迁移（将 MPM 移入 worklet）
- [Phase 6]: iOS Safari echoCancellation:false 可能被忽略（WebKit bug 179411），需运行时验证与优雅降级
- [Phase 4 ✓resolved]: 04-02 Task 3 SC1/SC3 real-voice device sign-off APPROVED on real PC + microphone over mkcert HTTPS. All 7 device-test steps passed (SC1 端到端可玩, SC3 octave-suppression-into-score — OctaveSuppressor median-of-5 folded A3-against-A4, no sustained false-flat; D-03 silent-match; D-06 10s auto-finish; D-07 abort-on-interrupt; D-08 return-to-free-mode). Phase 4 plans 2/2 complete, ready for milestone verification.

## Deferred Items

Items acknowledged and carried forward (v1.x / v2, NOT in v1 roadmap):

| Category | Item | Status | Deferred At |
|----------|------|--------|-------------|
| v1.x | EXER-03: 音阶练声模式 | Tracked | 2026-06-26 (roadmap creation) |
| v1.x | EXER-04: 可调难度/容差 | Tracked | 2026-06-26 (roadmap creation) |
| v1.x | HIST-01: 练习历史与成绩 | Tracked | 2026-06-26 (roadmap creation) |

## Session Continuity

Last session: 2026-07-04T14:08:47.256Z
Stopped at: Phase 4 plans complete (2/2), SC1/SC3 signed off, ready to verify
Resume file: .planning/phases/04-exercise-framework-first-mode/04-02-SUMMARY.md
