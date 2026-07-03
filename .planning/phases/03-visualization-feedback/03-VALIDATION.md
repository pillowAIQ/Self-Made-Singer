---
phase: 03
slug: visualization-feedback
status: draft
nyquist_compliant: true
wave_0_complete: false
created: 2026-07-04
---

# Phase 03 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution. Derived from `03-RESEARCH.md` §Validation Architecture.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | vitest 4.1.9 (existing — Phase 1/2) |
| **Config file** | `vitest.config.ts` (existing; `environment: 'node'`, `pool: 'forks'`, `include: ['tests/**/*.test.ts']`) |
| **Quick run command** | `npm test -- <name>` (single file via vitest name filter) |
| **Full suite command** | `npm test` (runs all of `tests/**/*.test.ts`) |
| **Build command** | `npm run build` (tsc strict + vite build) |
| **Estimated runtime** | ~2 s full suite (Phase 2 baseline ~50 cases; Phase 3 adds ~30) |

---

## Sampling Rate

- **After every task commit:** `npm test` (full suite; <2 s)
- **After every plan wave merge:** `npm test && npm run build`
- **Before `/gsd-verify-work`:** Full suite green + `npm run build` clean + manual SC5 real-voice smoke
- **Max feedback latency:** 5 seconds

---

## Per-Requirement Verification Map

> Exact task IDs (e.g. `03-01-02`) fill in after the planner runs. The planner MUST map every task to one of these verification rows via its `requirements` + `<verify>` fields.

| Req | Behavior | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|-----|----------|------------|-----------------|-----------|-------------------|-------------|--------|
| VIS-01 | PitchResultBuffer append + time-bounded snapshot + null-gap retention | — | Fixed-capacity ring, no unbounded growth (Pitfall 7) | unit | `npm test -- pitch-result-buffer` | ❌ Wave 0 | ⬜ pending |
| VIS-01 | Piano-roll Hz→Y log-mapping: C3 bottom, C6 top, equal semitone step, NaN for hz≤0 | — | N/A (pure fn) | unit | `npm test -- piano-roll` | ❌ Wave 0 | ⬜ pending |
| VIS-01 | Canvas redraw does not throw on empty/single/many frames | — | N/A | smoke (optional) | manual (or `npm test -- pitch-curve-smoke`) | ❌ Wave 0 (optional) | ⬜ pending |
| VIS-02 | PitchReadout shows noteName + cents + 准/偏高/偏低 (reuses Phase 2 `frequencyToNoteName` + `centsOffTarget`) | T-03-XSS | textContent only, never innerHTML | unit | `npm test -- pitch-readout` (extend) | ✓ (extend) | ⬜ pending |
| VIS-03 | feedback-color cents→hex at D-06 boundaries (±10/±50) + green≠blue≠orange distinctness | — | N/A (pure fn) | unit | `npm test -- feedback-color` | ❌ Wave 0 | ⬜ pending |
| VIS-04 | OctaveSuppressor folds 2×/0.5× injection toward reference median; passes nulls through; cold-start; recovery after 5 frames | — | N/A (pure fn between onResult and buffer) | unit | `npm test -- octave-suppressor` | ❌ Wave 0 | ⬜ pending |
| VIS-04 | OctaveSuppressor does NOT fold real interval leaps once median shifts (5 frames at new octave) | — | N/A | unit | `npm test -- octave-suppressor` | ❌ Wave 0 | ⬜ pending |
| VIS-05 | ReferenceToneControl play creates osc+gain, fade-in via setTargetAtTime (mock AudioContext) | T-03-feedback | Graph connects ONLY to ctx.destination, NEVER to mic graph (Pitfall 2) | unit | `npm test -- reference-tone` | ❌ Wave 0 | ⬜ pending |
| VIS-05 | stop schedules fade-out + oscillator.stop with tail; does NOT call stop() synchronously | — | Click-free ramp (Pitfall 4) | unit | `npm test -- reference-tone` | ❌ Wave 0 | ⬜ pending |
| VIS-05 | noteNameToHz round-trips with Phase 2 `frequencyToNoteName`; regex `[A-G][#b]?[0-9]` rejects invalid | T-03-XSS | Fixed button group input, regex-validated | unit | `npm test -- reference-tone` | ❌ Wave 0 | ⬜ pending |
| VIS-05 | Reference tone graph NEVER connects to MediaStreamSource/frameQueue (mock connection log) | T-03-feedback | Structural isolation assert | unit | `npm test -- reference-tone` | ❌ Wave 0 | ⬜ pending |
| SC5 (noise/silence) | Visualization shows no ghost/jitter under silent/noisy input (Phase 2 gate + Phase 3 octave-suppress + null-gap) | — | N/A | integration (manual) | manual smoke + full suite | n/a | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `tests/octave-suppressor.test.ts` — VIS-04 (synthetic PitchResult sequences: 2×/0.5× injections, cold-start, vibrato, real-leap recovery). Inline `makePitchResult(pitch, time)` helper (Phase 2 inlining convention).
- [ ] `tests/piano-roll.test.ts` — VIS-01 (Hz→Y: assert C3.y > C4.y > C5.y; equal vertical delta per semitone; NaN for hz≤0).
- [ ] `tests/feedback-color.test.ts` — VIS-03 (D-06 boundaries: ±9→green, ±10→green, ±11→blue/orange, ±49→blue/orange, ±50→blue/orange, ±51→blue/orange; assert green≠blue≠orange hex).
- [ ] `tests/pitch-result-buffer.test.ts` — VIS-01 (append voiced/null mix; snapshot drops entries older than `windowSeconds`; nulls WITHIN the window retained as gap markers; capacity wrap).
- [ ] `tests/reference-tone.test.ts` — VIS-05 (`MockAudioContext` recording `createOscillator`/`createGain`/`connect`/`start`/`stop`; assert graph connects ONLY to destination, never to mic-source mock; assert `setTargetAtTime` scheduling; assert `oscillator.stop` called with `now + STOP_TAIL`).
- [ ] `tests/pitch-readout.test.ts` (extend) — VIS-02 (noteName + cents + 准/偏高/偏低 label formatting).
- [ ] Optional shared fixture: `tests/helpers/mocks.ts` — `MockAudioContext`, `makePitchResult`. If per-test inlining (Phase 2 convention) feels cleaner, skip the shared file.
- [ ] No framework install needed — vitest 4.1.9 already in `package.json` devDependencies; `node` environment correct for all pure-fn tests. The reference-tone test needs `MockAudioContext` (NOT `OfflineAudioContext`) because we assert graph topology + scheduling, not rendered audio.

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Canvas redraw visual correctness (curve scrolls R→L, piano-roll grid renders, breaks on silence, colors visible) | VIS-01 / VIS-03 | Pixel-assertion on Canvas is brittle; visual inspection is the trustworthy proof | `npm run dev` → 开始 → sing a steady tone → confirm curve scrolls R→L on piano-roll grid, breaks when you stop |
| Real-voice SC5: no ghost/jitter on real harmonic voice; octave jumps suppressed (VIS-04) under live singing | VIS-04 / SC5 | Harmonic-rich human voice can't be CI-synthesized; octave-suppression constants are `[ASSUMED]` (A2) pending real-voice calibration | Sing a slow C4→G4 scale → confirm curve tracks voice, occasional raw-octave jumps are folded (no 2× spikes on curve), '—'/break on silence |
| Reference tone audibility + click-free start/stop | VIS-05 | Audio output can't be CI-asserted | Select A4 → 播放参考音 → confirm smooth tone (no click), 再点 → clean stop |

---

## Validation Sign-Off

- [x] All Wave 0 test files listed (planner maps each task to one)
- [x] Sampling continuity: every task has `<automated>` verify (no 3 consecutive without)
- [x] Wave 0 covers all MISSING references (all new test files listed)
- [x] No watch-mode flags (`vitest run`, not `vitest watch`)
- [x] Feedback latency < 5 s
- [x] `nyquist_compliant: true` set in frontmatter

**Approval:** pending planning (planner must map task IDs into the Per-Requirement Verification Map above)
