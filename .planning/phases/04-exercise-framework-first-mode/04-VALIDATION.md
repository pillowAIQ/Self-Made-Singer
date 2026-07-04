---
phase: 4
slug: exercise-framework-first-mode
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-07-04
---

# Phase 4 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.
> Source: `04-RESEARCH.md` §Validation Architecture. Planner refines the Per-Task Map with concrete task IDs once PLAN.md files exist.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest ^4.1.9 (already installed — Phase 4 adds no new deps, D-16 YAGNI) |
| **Config file** | `vitest.config.ts` (existing) |
| **Quick run command** | `npx vitest run tests/scoring-strategy.test.ts tests/exercise-mode.test.ts tests/target-provider.test.ts -x` |
| **Full suite command** | `npm test` (= `vitest run`, includes Phase 1–3 regression) |
| **Estimated runtime** | ~3 seconds (quick: <1s; full: ~3s) |

---

## Sampling Rate

- **After every task commit:** Run `npx vitest run tests/scoring-strategy.test.ts tests/exercise-mode.test.ts tests/target-provider.test.ts -x`
- **After every plan wave:** Run `npm test`
- **Before `/gsd-verify-work`:** Full suite must be green AND SC1/SC3 real-device sign-off recorded
- **Max feedback latency:** 1 second (quick) / 3 seconds (full)

---

## Per-Task Verification Map

> Task IDs finalized by planner. Behavior → test mapping lifted from `04-RESEARCH.md` §Validation Architecture.

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| TBD | 01 | 0 | EXER-01 | — | N/A | unit | `npx vitest run tests/target-provider.test.ts -x` | ❌ W0 | ⬜ pending |
| TBD | 01 | 0 | EXER-01 | — | N/A | unit | `npx vitest run tests/scoring-strategy.test.ts -x` | ❌ W0 | ⬜ pending |
| TBD | 01 | 0 | EXER-01 | — | N/A | unit | `npx vitest run tests/exercise-mode.test.ts -x` | ❌ W0 | ⬜ pending |
| TBD | 01 | 1 | EXER-01/SC2 | — | N/A | unit | (exercise-mode.test.ts: PitchMatchMode 组合 state machine) | ❌ W0 | ⬜ pending |
| TBD | 01 | 1 | D-09 | — | N/A | unit | (scoring-strategy.test.ts: isInTune ±10 inclusive) | ❌ W0 | ⬜ pending |
| TBD | 01 | 1 | D-11 | — | N/A | unit | (scoring-strategy.test.ts: null 不计分母 + minVoiced 采样不足) | ❌ W0 | ⬜ pending |
| TBD | 01 | 1 | D-14 | — | N/A | unit | (scoring-strategy.test.ts: scorer 自维护计数器不读 buffer) | ❌ W0 | ⬜ pending |
| TBD | 01 | 1 | D-07 | — | N/A | unit | (exercise-mode.test.ts: reset 中断作废) | ❌ W0 | ⬜ pending |
| TBD | 02 | 2 | EXER-02 | — | N/A | smoke | `npm run build` (tsc + Vite) | ✅ existing | ⬜ pending |
| TBD | 02 | 2 | CF-06 | — | N/A | smoke | `grep -n 'setInterval' src/exercise/` (应无 setInterval) | ✅ grep | ⬜ pending |
| TBD | 02 | 2 | EXER-02/SC1 | — | N/A | manual | 真机：开 mic→开始练习→A4 目标线→唱→绿/蓝/橙→10s→出分 | ❌ 真机签收 | ⬜ pending |
| TBD | 02 | 2 | SC3 | — | N/A | manual | 真机：故意唱八度(A3 vs A4)验证不误判 | ❌ 真机签收 | ⬜ pending |
| TBD | 02 | 2 | D-03 | — | N/A | manual | 真机：练习中无参考音 + 参考音控件 disabled | ❌ 真机签收 | ⬜ pending |
| TBD | 02 | 2 | D-07 | — | N/A | manual | 真机：练习中切 tab → 回来已停止无得分 | ❌ 真机签收 | ⬜ pending |
| TBD | 02 | 2 | D-08 | — | N/A | manual | 真机：出分后 mic 仍开、曲线继续、可再练 | ❌ 真机签收 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `tests/target-provider.test.ts` — stubs for EXER-01 (TargetProvider pull contract) + D-13 (ConstantTargetProvider 恒定 A4)
- [ ] `tests/scoring-strategy.test.ts` — stubs for EXER-01 (ScoringStrategy contract) / D-09 (±10 inclusive, classifyGrade 0.90/0.70/minVoiced) / D-11 (null 不计分母) / D-14 (自维护计数器)
- [ ] `tests/exercise-mode.test.ts` — stubs for EXER-01 (ExerciseMode contract) / SC2 (PitchMatchMode 组合) / D-06 (10s isFinished) / D-07 (reset 中断作废) / D-15

*Framework (vitest ^4.1.9) already installed — no Wave 0 framework install needed.*

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| SC1 端到端可玩 | EXER-02 | 需真实麦克风+真声+视觉确认 | 开 mic → 开始练习 → 钢琴卷帘见 A4 目标线 → 跟唱 → 曲线进绿(准)/蓝(偏高)/橙(偏低) → 10s 到 → 出分定格 |
| SC3 八度剔除进得分 | SC3 | 需真声 + OctaveSuppressor 实际行为 | 故意唱 A3 对 A4 目标 → 验证被折叠不误判为错误得分 |
| D-03 静默匹配 | D-03 | 需听觉确认无参考音 | 练习中确认无声 + 参考音控件 disabled |
| D-07 切后台作废 | D-07 | 需真实 tab 切换 + visibilitychange | 练习中切 tab → 回来确认已停止、无得分、需重新开始练习 |
| D-08 回自由态 | D-08 | 需视觉确认 mic 状态 | 出分后确认 mic 仍开、曲线继续滚动、可再点开始练习 |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references (3 test files above)
- [ ] No watch-mode flags (`-x` / `run` mode only, never `--watch`)
- [ ] Feedback latency < 3s
- [ ] `nyquist_compliant: true` set in frontmatter (after planner finalizes task IDs + SC1/SC3 sign-off plan)

**Approval:** pending
