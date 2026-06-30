---
phase: 2
slug: pitch-detection-algorithm
status: draft
nyquist_compliant: false
wave_0_complete: false
created: 2026-06-30
---

# Phase 2 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution.
> Source: `02-RESEARCH.md` § Validation Architecture. Task IDs in the map below are finalized once PLAN.md files exist.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest ^4.1.9 (already in devDependencies; Phase 1 uses it) |
| **Config file** | `vitest.config.ts` (exists; `environment: 'node'`, `include: ['tests/**/*.test.ts']`, `pool: 'forks'`) |
| **Quick run command** | `npm test` (= `vitest run`) |
| **Full suite command** | `npm test` |
| **Estimated runtime** | ~5 seconds (pure-fn DSP tests are fast; no Web Audio needed for the core engine/corpus tests) |

---

## Sampling Rate

- **After every task commit:** Run `npm test` (full suite, < 5s)
- **After every plan wave:** Run `npm test` + manual smoke (sing a steady tone, watch the proof-of-life DOM readout)
- **Before `/gsd-verify-work`:** Full suite green + SC2 octave-error corpus ceiling met + SC4 latency probe logged on at least one device
- **Max feedback latency:** 5 seconds

---

## Per-Task Verification Map

> Task IDs (`{N}-XX-YY`) are filled in from PLAN.md frontmatter once plans exist. Requirement→test mapping below is sourced from RESEARCH § Validation Architecture and is the contract the plan must implement.

| Req / SC | Behavior | Plan | Wave | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|----------|----------|------|------|------------|-----------------|-----------|-------------------|-------------|--------|
| AUDIO-03 / SC1 | Detector emits `{pitch, clarity, time}` per 2048-window from a frame stream | TBD | TBD | — | N/A | unit | `npm test -- pitch-engine` | ❌ W0 | ⬜ pending |
| AUDIO-03 / SC1 | `push(frame)` accumulates 128-sample frames; fires only when ≥2048 samples present | TBD | TBD | — | N/A | unit | `npm test -- pitch-engine` | ❌ W0 | ⬜ pending |
| SC2 | Octave-error rate ≤ ceiling on synthesized 80/261/523/1047 Hz + 80→1100 sweep corpus | TBD | TBD | — | N/A | unit (offline corpus) | `npm test -- pitch-corpus` | ❌ W0 | ⬜ pending |
| SC2 | `isOctaveError` scorer classifies 2×/½× correctly | TBD | TBD | — | N/A | unit | `npm test -- pitch-utils` | ❌ W0 | ⬜ pending |
| SC2 | `centsOffTarget`, `centsOffNearest`, note-name math correct | TBD | TBD | — | N/A | unit | `npm test -- pitch-utils` | ❌ W0 | ⬜ pending |
| SC3 | 10s steady sine → clarity ≥ 0.9 throughout → no sustained null gaps | TBD | TBD | — | N/A | unit (offline) | `npm test -- pitch-corpus` | ❌ W0 | ⬜ pending |
| — | Ring buffer: fill ordering, wraparound, exact `windowSize` snapshot, overflow | TBD | TBD | — | N/A | unit | `npm test -- ring-buffer` | ❌ W0 | ⬜ pending |
| SC4 | Latency decomposition documented + runtime probe runs without exception | TBD | TBD | — | N/A | manual + dev probe | (manual on low-spec device; RESEARCH § Latency Budget) | ❌ manual | ⬜ pending |
| — | Real-voice regression (D-05/D-06): C4→G4 scale WAV replays cleanly | TBD | TBD | — | N/A | manual + fixture | `npm test -- pitch-corpus -- voice` (if WAV committed) | ❌ W0/1 | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `tests/ring-buffer.test.ts` — ring-buffer correctness (fill, wraparound, exact-length snapshot, overflow). No deps beyond the pure `RingBuffer` class.
- [ ] `tests/pitch-utils.test.ts` — `centsOffNearest`, `centsOffTarget`, `isOctaveError`, `frequencyToNoteName`. Pure fns.
- [ ] `tests/pitch-engine.test.ts` — SC1: synthesize sine via `makeSine`, feed in 128-sample chunks, assert emitted Hz ≈ truth (±tol) and clarity ≥ 0.9 on a pure tone. No OfflineAudioContext needed.
- [ ] `tests/pitch-corpus.test.ts` — SC2/SC3: 80/261/523/1047 Hz + sweep corpus + steady-tone gap check + octave-error-rate assertion.
- [ ] `src/audio/pitch/ring-buffer.ts`, `src/audio/pitch/pitch-utils.ts`, `src/audio/pitch/pitch-engine.ts` — the three new modules the tests reference.
- [ ] Framework install: **none needed** — `pitchy` is the only new package; `vitest` is already installed.

*No test-infrastructure gap beyond the new test files — vitest + node environment are already configured.*

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| SC4 end-to-end latency < 100ms | AUDIO-03 / SC4 | Requires a real low-spec target device + microphone; cannot be asserted in CI | On the lowest-spec target device: grant mic, sing a steady tone, read the latency probe output logged by the runtime probe (RESEARCH § Latency Budget decomposition). Confirm sing→output < 100ms. |
| Real-voice regression (D-06) | AUDIO-03 | Needs a committed mono 16-bit PCM WAV fixture + hand-rolled WAV decoder; harmonic-rich voice octave behavior is not the SC2 gate | Replay the C4→G4 recorded scale through the detector offline; confirm no sustained dropouts / gross octave locks. Record the octave-error number as a regression baseline (do not hard-fail until Phase 3 smoothing exists). |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 5s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
