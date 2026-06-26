---
phase: 1
slug: audio-pipeline-foundation
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-06-26
---

# Phase 1 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.
> Derived from `01-RESEARCH.md` § Validation Architecture.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest 4.1.9 (Vite-native; pin `^4.1.9`) |
| **Config file** | `vitest.config.ts` — Wave 0 creates it (extends Vite config) |
| **Quick run command** | `npx vitest run` |
| **Full suite command** | `npx vitest run --coverage` (coverage optional in Phase 1) |
| **Estimated runtime** | ~5 seconds (pure-fn + OfflineAudioContext tests) |

---

## Sampling Rate

- **After every task commit:** Run `npx vitest run`
- **After every plan wave:** Run `npx vitest run` + manual desktop smoke (open dev server, click 开始, see RMS bar move)
- **Before `/gsd-verify-work`:** Full suite green + **real-device checklist** (iOS Safari + Android Chrome over mkcert HTTPS)
- **Max feedback latency:** 5 seconds

---

## Per-Task Verification Map

> Task IDs populated during planning (`/gsd-plan-phase`). Requirement→test mapping is fixed below; planner assigns each to a concrete task.

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| TBD | TBD | 0 | AUDIO-01 | privacy/V8 | constraints AEC/AGC/NS=false + getSettings verify | unit + manual | `npx vitest run tests/constraints.test.ts` | ❌ W0 | ⬜ pending |
| TBD | TBD | 0 | AUDIO-02 | — | worklet forwards 128-sample frames via port | unit (OfflineAudioContext) | `npx vitest run tests/worklet-offline.test.ts` | ❌ W0 | ⬜ pending |
| TBD | TBD | TBD | AUDIO-04 | drive-by-mic | AudioContext created in gesture, resume from suspended | manual + integration | manual checklist | n/a | ⬜ pending |
| TBD | TBD | 0 | AUDIO-05 | insecure-context | isSecureContext gate blocks non-HTTPS | unit (mock isSecureContext) | `npx vitest run tests/secure-context.test.ts` | ❌ W0 | ⬜ pending |
| TBD | TBD | 0 | AUDIO-06 | covert-retention | releaseMic idempotent, stops track, closes ctx | unit (mock track+ctx) | `npx vitest run tests/release.test.ts` | ❌ W0 | ⬜ pending |
| TBD | TBD | 0 | (D-01) | — | computeRMS / rmsToLevel correctness | unit (pure fn) | `npx vitest run tests/rms.test.ts` | ❌ W0 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `vitest.config.ts` — Vite-native runner config (extends Vite config)
- [ ] `tests/rms.test.ts` — covers D-01 / computeRMS pure fn
- [ ] `tests/constraints.test.ts` — covers AUDIO-01 constraint builder + verifier
- [ ] `tests/secure-context.test.ts` — covers AUDIO-05 gate logic
- [ ] `tests/release.test.ts` — covers AUDIO-06 idempotent release
- [ ] `tests/worklet-offline.test.ts` — covers AUDIO-02 worklet forwarding (OfflineAudioContext deterministic render)
- [ ] Framework install: `npm install -D vitest`

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Real mic capture + constraint verification | AUDIO-01 / SC1 | Real getUserMedia + permission flow can't run headless | iOS Safari AND Android Chrome over HTTPS (mkcert): click 开始 → grant → `track.getSettings()` logs AEC/AGC/NS `false` (Safari AEC may show `true` → log warn, don't block) |
| Off-main-thread, no jank | AUDIO-02 / SC2 | Main-thread freedom observed via DevTools Performance timeline | During capture: DevTools shows main-thread free of audio work; RMS bar animates 60fps; UI interactions responsive |
| Gesture resume over HTTPS | AUDIO-04 / SC3 | Autoplay policy can't be unit-tested | Force-stop ctx (background/foreground or Stop→Start) → `ctx.resume()` succeeds in-gesture; verify on HTTPS not just localhost |
| Secure-context gate | AUDIO-05 / SC4 | Browser-controlled origin | Open over `http://<lan-ip>:<port>/` → full-screen block + →HTTPS button; click rewrites to `https://` and loads |
| Mic release on hide | AUDIO-06 / SC5 | OS-level mic indicator + tab visibility | Start → switch tabs/background → OS mic indicator off → return → app shows "stopped", requires explicit 开始 (no auto-resume per D-04) |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 5s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
