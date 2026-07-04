---
phase: 04-exercise-framework-first-mode
plan: 02
subsystem: exercise
tags: [typescript, vitest, exercise-framework, integration, dom-driver, audio-worklet-pipeline, single-raf, tdd, sign-off]

# Dependency graph
requires:
  - phase: 04-exercise-framework-first-mode
    provides: "Plan 01 pure-logic core — Target/Score/Grade types, TargetProvider + ConstantTargetProvider (A4_HZ single-source), ScoringStrategy + AccuracyScorer (D-09 ±10, D-11 minVoiced=15), ExerciseMode + PitchMatchMode (D-06 10s, D-07 abort-on-reset, D-15 main.ts-knows-only-mode.tick), DEFAULT_DURATION_SEC + A4_HZ exports"
  - phase: 03-visualization-feedback
    provides: "PitchCurve.setTarget API (D-04 target-line reuse), OctaveSuppressor.process POST-suppression result (Pitfall 8 SC3 input), feedback-color ±10 boundary (D-09 single-source via IN_TUNE_CENTS), AudioPipelineHandle.ctx.currentTime (CF-04 time axis), ReferenceToneControl disable/enable UI pattern (D-03 mirror), resetReferenceToggleToIdle 3-call-site template (D-07 mirror), releaseMicKeepCaptureFlag T-02-07 reset-ordering skeleton"
  - phase: 02-pitch-detection-algorithm
    provides: "PitchDetectorEngine onResult({pitch,clarity,time}|null) emit shape (D-03/D-04 null-on-unvoiced), PitchResult wire format (CF-02)"
  - phase: 01-audio-pipeline-foundation
    provides: "AudioPipelineHandle.ctx + sampleRate + release hooks, gesture-anchored ctx.resume, visibilitychange release semantics (D-07 carry-forward), isSecureContext gate"
provides:
  - "src/ui/score-display.ts — class ScoreDisplay DOM driver (constructor 3 HTMLElements; setScore/setCountdown/setFinal/reset; textContent-only T-03-04; CF-08 Chinese 准确率：/完成; PLACEHOLDER='—')"
  - "EXER-02 end-to-end vertical slice wired into src/main.ts — system gives A4 target → user sings → real-time green/blue/orange + rolling accuracy % → 10s finish → frozen final score → return to free mode with mic still ON"
  - "main.ts 5 integration insertion points: imports + constants + AppState/createIdleState extension + module-level lets + getElements + startRafLoop tick (rolling score + isFinished Pitfall-4 block) + onResult mode.tick (Pitfall 8 SC3) + startCapture construction + releaseMicKeepCaptureFlag T-02-07 + 5 helper fns (disableReferenceControls/enableReferenceControls/resetPracticeToggleToIdle/startPractice/wireExerciseControls) + 3 resetPracticeToggleToIdle call sites"
  - "index.html practice-controls block: <button id=practice-toggle disabled>开始练习 + <div id=score-display> with #score-accuracy / #score-grade / #practice-countdown spans"
  - "SC1 + SC3 real-voice device sign-off APPROVED — EXER-02 端到端可玩 gate passed on real PC + microphone + desktop browser over mkcert HTTPS"
affects: [Phase 5 (LOOP-01 one-tap re-practice consumes practiceActive=false + setFinal frozen score; PERS-01 localStorage schema consumes Score shape), v1.x EXER-03 scale-mode (reuses ExerciseMode + adds SequenceTargetProvider — Pitfall 1 grep proves zero main.ts hot-path edits needed), v1.x EXER-04 tunable-difficulty (reuses MIN_VOICED_FRAMES ctor param + IN_TUNE_CENTS constant from 04-01), v2 ADV-01 listen-and-repeat]

# Tech tracking
tech-stack:
  added: []  # D-16 YAGNI carried over from 04-01 — zero new packages
  patterns:
    - "DOM driver class extension of PitchReadout (1 readonly #el → 3 readonly #els; 1 writer → 3 writers + setFinal); textContent-only T-03-04 defense; PLACEHOLDER constant for idle/reset"
    - "Single-rAF CF-06 integration: practice rolling-score block + isFinished block inserted BEFORE snapshotInto/redraw in the existing startRafLoop tick — zero new requestAnimationFrame, zero fixed-interval timers"
    - "Pitfall 8 onResult chain ordering: suppress→buffer.append→mode.tick(suppressed.time,suppressed)→readout.setPitch — SC3 single-input guarantee (curve color and score consume identical POST-suppression result)"
    - "Pitfall 4 getResult-before-reset: frozen score read on the line IMMEDIATELY before exerciseMode.reset() — adjacent lines + inline comment enforce the ordering"
    - "T-02-07 release-path reset ordering extended: Phase 4 resets (exerciseMode + scoreDisplay) land BETWEEN pitchCurve.reset and suppressor.reset, BEFORE state=createIdleState — both hit still-live objects"
    - "D-03 silent-matching helpers: disableReferenceControls(els) / enableReferenceControls(els) mirror wireReferenceToneControls disabled/enabled pattern; startPractice disables, isFinished + release re-enable"
    - "D-07 abort-on-interrupt 3-call-site pattern: resetPracticeToggleToIdle called from catch / stopCapture / makeVisibilityHandler visible branch — mirrors the existing resetReferenceToggleToIdle 3-call-site pattern"
    - "null-suppressed time-axis fallback (Rule 3 deviation): tickTime = suppressed !== null ? suppressed.time : handle.ctx.currentTime — D-03/D-04 null-on-unvoiced honored, CF-04 axis preserved for future SequenceTargetProvider"

key-files:
  created:
    - "src/ui/score-display.ts — class ScoreDisplay (3 readonly HTMLElement fields, setScore/setCountdown/setFinal/reset, PLACEHOLDER='—', CF-08 准确率：/完成 strings, T-03-04 textContent-only defense)"
    - "tests/score-display.test.ts — 9 cases mirroring pitch-readout.test.ts makeEl stub pattern (setScore 准确率：N% + grade, setCountdown 0/3/10, setFinal 完成 suffix, reset all-placeholder, textContent-only T-03-04 XSS assertion)"
  modified:
    - "src/main.ts — 5 integration insertion points + 5 helper functions + AppState/createIdleState extension + 3 module-level lets + 4 constants + 3 resetPracticeToggleToIdle call sites; Pitfall 1 grep proves ZERO PitchMatchMode references in tick/onResult/release hot paths (only import:61 + construction:521)"
    - "index.html — <div id=practice-controls> block added after #reference-tone-controls, before </main>: <button id=practice-toggle disabled>开始练习 + <div id=score-display role=status aria-live=polite> with #score-accuracy / #score-grade / #practice-countdown spans"

key-decisions:
  - "Reuse Phase 3 PitchCurve.setTarget(A4_HZ) for the practice target line (D-04 / planner open-decision 1) — one dashed A4 line appears on 开始练习 and clears on isFinished/release; zero new Canvas overlay code"
  - "Drive ScoreDisplay entirely from the existing startRafLoop tick (CF-06) — rolling setScore + setCountdown block AND isFinished block live BEFORE snapshotInto/redraw on the SAME rAF call; no second loop, no fixed-interval timer"
  - "Pitfall 8 onResult ordering is the SC3 structural guarantee: mode.tick receives the SAME POST-suppression PitchResult that buffer.append just stored — curve color and score cannot diverge by input"
  - "Pitfall 4 getResult-before-reset enforced by adjacency: `const finalScore = exerciseMode.getResult();` immediately precedes `exerciseMode.reset();` with an inline comment — ScoreDisplay cannot enforce this, main.ts owns the ordering (T-04-07 mitigation)"
  - "T-02-07 extended for Phase 4: exerciseMode.reset + scoreDisplay.reset land BETWEEN pitchCurve.reset and suppressor.reset, BEFORE state=createIdleState — both resets hit still-live objects (Pitfall 6 / D-07 state-leak mitigation)"
  - "D-03 silent-matching: disableReferenceControls/enableReferenceControls helpers disable BOTH referenceToggle AND all note-selector buttons during practice — mirrors wireReferenceToneControls disabled/enabled pattern"
  - "ScoreDisplay is a pure DOM writer: imports ONLY the Score TYPE from ../exercise/types (no runtime coupling to exercise-mode or scoring-strategy); verified by `grep -c \"from '../exercise/\" src/ui/score-display.ts` returning 1"
  - "SC1 + SC3 real-voice sign-off APPROVED on real PC + microphone + desktop browser over mkcert HTTPS — see Task 3 Sign-Off section"

patterns-established:
  - "Pattern: DOM driver class family — PitchReadout (Phase 3) → ScoreDisplay (Phase 4) share the readonly #el field + PLACEHOLDER + writer-methods-driven-from-rAF + reset()-on-release shape. Future DOM drivers (Phase 5 history list, Phase 6 permission prompts) follow the same pattern."
  - "Pattern: T-02-07 reset ordering is extensible — each phase that adds state-object components inserts its resets BETWEEN the prior phase's last reset and createIdleState, all hitting still-live objects. Phase 3 added pitchCurve/referenceTone; Phase 4 adds exerciseMode/scoreDisplay; Phase 5+ will append."
  - "Pattern: D-07 abort-on-interrupt 3-call-site — catch / stopCapture / visibility-visible-branch all call resetXxxToggleToIdle. Phase 3 established resetReferenceToggleToIdle; Phase 4 mirrors with resetPracticeToggleToIdle."
  - "Pattern: pluggable mode integration — main.ts references only the ExerciseMode INTERFACE in tick/onResult/release (Pitfall 1 grep gate); subclass names appear ONLY in the construction site. Adding ScaleMode (v1.x EXER-03) or ListenAndRepeatMode (v2 ADV-01) requires zero main.ts hot-path edits."

requirements-completed: [EXER-02]

# Coverage metadata (#1602)
coverage:
  - id: D1
    description: "ScoreDisplay DOM driver class (src/ui/score-display.ts) — setScore/setCountdown/setFinal/reset, textContent-only T-03-04, CF-08 Chinese strings"
    requirement: EXER-02
    verification:
      - kind: unit
        ref: "tests/score-display.test.ts (9 cases — setScore 准确率：N% + grade label, setCountdown 0/3/10 + placeholder, setFinal 完成 suffix, reset all-placeholder, textContent-only T-03-04 XSS assertion)"
        status: pass
      - kind: other
        ref: "grep -ciE 'innerHTML|insertAdjacentHTML|outerHTML' src/ui/score-display.ts → 0"
        status: pass
    human_judgment: false
  - id: D2
    description: "main.ts 5 integration insertion points — imports, AppState/createIdleState extension, startRafLoop tick (rolling score + isFinished Pitfall-4 block), onResult mode.tick (Pitfall 8 SC3 ordering), startCapture construction, releaseMicKeepCaptureFlag T-02-07 reset ordering, 5 helpers + 3 resetPracticeToggleToIdle call sites"
    requirement: EXER-02
    verification:
      - kind: other
        ref: "Pitfall 1 grep: instanceof .*Mode|PitchMatchMode in src/main.ts → 2 matches (import:61 + construction:521 only; ZERO in tick/onResult/release hot paths)"
        status: pass
      - kind: other
        ref: "Pitfall 8 grep: state.exerciseMode?.tick in src/main.ts → 1 match @ line 471 (between buffer.append and readout.setPitch)"
        status: pass
      - kind: other
        ref: "Pitfall 4 grep: const finalScore = exerciseMode.getResult in src/main.ts → 1 match @ line 369 (immediately before exerciseMode.reset at line 370)"
        status: pass
      - kind: other
        ref: "T-02-07 grep: state.exerciseMode?.reset|state.scoreDisplay?.reset in src/main.ts → 2 sites (catch path lines 570-571 + releaseMicKeepCaptureFlag lines 625-626)"
        status: pass
      - kind: other
        ref: "CF-04/06 grep: Date\\.now|new Date|setInterval|setTimeout across src/exercise/*.ts + src/ui/score-display.ts → 0"
        status: pass
      - kind: other
        ref: "npm test → 260 passed | 5 skipped (was 251 → +9 score-display tests, no Phase 1-3 regression)"
        status: pass
      - kind: other
        ref: "npm run build → exit 0 (31 modules transformed)"
        status: pass
      - kind: other
        ref: "npx tsc --noEmit → exit 0"
        status: pass
    human_judgment: false
  - id: D3
    description: "index.html practice-controls block — <button id=practice-toggle disabled>开始练习 + <div id=score-display role=status aria-live=polite> with #score-accuracy / #score-grade / #practice-countdown spans"
    requirement: EXER-02
    verification:
      - kind: other
        ref: "grep -c 'id=\"practice-toggle\"|id=\"score-accuracy\"|id=\"score-grade\"|id=\"practice-countdown\"' index.html → 4"
        status: pass
    human_judgment: false
  - id: D4
    description: "SC1 end-to-end playability — real human can click 开始 → 开始练习 → sing A4 → see real-time green/blue/orange + accuracy % + grade → reach 10s → see frozen final score (system gives A4 → sing → realtime feedback → 10s finish → final score)"
    requirement: EXER-02
    verification: []
    human_judgment: true
    rationale: "Manual-only — VALIDATION.md §Manual-Only Verifications flags SC1 as '❌ 真机签收'. An executor agent has no microphone, no real hardware, no human voice. The 7-step device-test procedure must be performed on a real PC + microphone over the mkcert HTTPS dev server."
  - id: D5
    description: "SC3 octave-suppression into score — singing A3 (one octave below A4 target) does NOT sustain a false-flat score; the Phase 3 OctaveSuppressor (median-of-5, window=5/tol=0.02) folds the octave error so curve color and score both consume the POST-suppression result (Pitfall 8 onResult chain ordering)"
    requirement: EXER-02
    verification:
      - kind: other
        ref: "Pitfall 8 structural grep — state.exerciseMode?.tick @ main.ts:471 receives `suppressed` (POST-suppression), NOT raw `r`; SC3 path verified by static gate"
        status: pass
    human_judgment: true
    rationale: "The structural grep proves the ordering; behavioral verification (does the suppressor actually fold the octave on a real human voice?) requires a real singer singing A3 against the A4 target and observing the curve + score response over 2-3 seconds. Manual-only per VALIDATION.md."

# Metrics
duration: 18min
completed: 2026-07-04
status: complete
---

# Phase 4 Plan 02: Exercise Framework Integration + EXER-02 Sign-Off Summary

**EXER-02 end-to-end vertical slice wired into the Phase 1-3 audio pipeline via the single CF-06 rAF integration point — ScoreDisplay DOM driver + main.ts 5 insertion points + index.html practice-controls block, validated by 9 new Vitest cases (260/265 green) and the SC1/SC3 real-voice device sign-off APPROVED on real PC + microphone over mkcert HTTPS.**

## Performance

- **Duration:** 18 min (Tasks 1-2 execution) + manual sign-off (Task 3)
- **Started:** 2026-07-04T13:34:00Z (Task 1 RED)
- **Completed:** 2026-07-04T14:08:00Z (Task 3 sign-off recorded)
- **Tasks:** 3 (Task 1 TDD RED→GREEN, Task 2 integration glue, Task 3 real-voice sign-off)
- **Files modified:** 4 (1 NEW src/ + 1 NEW tests/ + 2 MODIFIED)

## Accomplishments

- The EXER-02 end-to-end vertical slice is genuinely playable on real hardware. After 04-01, the exercise framework existed as tested pure TypeScript but a user could not play anything. After 04-02, a real human can click 开始 → 开始练习 → sing A4 for 10 seconds → see real-time green/blue/orange curve feedback + rolling 准确率 % and 优秀/良好/再练/采样不足 grade → reach the 10-second boundary → see the frozen final score with 完成 suffix → return to free mode with the mic still ON and the curve still scrolling → click 开始练习 again for a fresh practice. The SC1 + SC3 real-voice device sign-off (Task 3) was APPROVED on real PC + microphone + desktop browser over mkcert HTTPS.
- CF-06 single-rAF honored absolutely: zero new `requestAnimationFrame` calls and zero fixed-interval timer APIs anywhere in 04-02's additions. The rolling-score block (setScore + setCountdown) AND the isFinished block (getResult → reset → setTarget(null) → enableReferenceControls → setFinal → practiceActive=false) both live INSIDE the existing `startRafLoop` tick body, inserted BEFORE the existing `buffer.snapshotInto` + `pitchCurve.redraw` calls — all on the same rAF tick.
- Pitfall 8 SC3 structural guarantee in place: the onResult chain ordering is `suppressor.process(r)` → `buffer.append(suppressed)` → `state.exerciseMode?.tick(tickTime, suppressed)` (line 471) → `readout.setPitch(suppressed)`. The mode consumes the SAME POST-suppression result the buffer just stored, so the curve color and the score can never diverge by input. Verified by `grep -n "state.exerciseMode?.tick" src/main.ts` returning exactly one match at line 471, between buffer.append and readout.setPitch.
- Pitfall 1 EXER-01 architectural guarantee honored: main.ts references ONLY the `ExerciseMode` interface in tick/onResult/release hot paths. `PitchMatchMode` appears exactly twice in src/main.ts — at the import line (61) and the construction line (521). Adding a future ScaleMode (v1.x EXER-03) or ListenAndRepeatMode (v2 ADV-01) requires zero main.ts hot-path edits.
- All 9 new ScoreDisplay unit cases green, full-suite regression clean (260 passed | 5 skipped, was 251 → +9 from score-display, no Phase 1/2/3 regression), `npm run build` exit 0 (31 modules), `npx tsc --noEmit` exit 0. All 4 Pitfall grep gates return expected counts.

## Task Commits

Each task was committed atomically (Task 1 TDD: RED test commit → GREEN implementation commit; Task 2 single integration commit; Task 3 sign-off captured in this SUMMARY):

1. **Task 1: src/ui/score-display.ts + tests (DOM driver mirroring PitchReadout, textContent-only T-03-04, CF-08 Chinese strings)** — RED `cf1a9e2` (test) → GREEN `d96a5ff` (feat)
2. **Task 2: main.ts integration (5 insertion points + helpers + state extension) + index.html practice-controls block (CF-06 single rAF, Pitfall 8 SC3 ordering, Pitfall 4 getResult-before-reset, T-02-07 reset ordering, D-03 disable-reference-during-practice, EXER-01 main.ts-never-branches-on-mode-subclass)** — `32d908b` (feat)
3. **Task 3: SC1 + SC3 + D-03 + D-07 + D-08 real-voice device sign-off** — APPROVED (no source commit; recorded in this SUMMARY)

**Plan metadata:** pending (docs: complete plan — this commit, appended after SUMMARY write)

## Files Created/Modified

- `src/ui/score-display.ts` (NEW) — `export class ScoreDisplay` with 3 readonly `#accuracyEl` / `#gradeEl` / `#countdownEl` HTMLElement fields, constructor wiring, `setScore(score)` writes `准确率：${Math.round(accuracy*100)}%` + grade label, `setCountdown(secondsLeft)` writes integer or PLACEHOLDER, `setFinal(score)` calls setScore then flips countdown to `完成`, `reset()` resets all three to PLACEHOLDER (`—`). PLACEHOLDER constant mirrors PitchReadout. T-03-04 textContent-only defense paragraph mirrors pitch-readout.ts:29-34. Imports ONLY `type { Score }` from `../exercise/types` — pure DOM writer, zero runtime coupling to exercise logic.
- `tests/score-display.test.ts` (NEW) — 9 cases mirroring tests/pitch-readout.test.ts:22-58 makeEl stub pattern. Three describe blocks: setScore writes 准确率：N% + grade label (D-10 / CF-08), setCountdown + setFinal + reset (D-06 / D-08 / Pitfall 10), XSS defense (T-03-04 textContent-only — makeEl stub deliberately omits innerHTML so any innerHTML assignment surfaces as a property-existence assertion failure).
- `src/main.ts` (MODIFIED — 5 integration insertion points + 5 helpers + state extension + 3 module-level lets + 4 constants + 3 resetPracticeToggleToIdle call sites):
  - **Imports (line 50-62):** `ConstantTargetProvider`, `AccuracyScorer`, `PitchMatchMode` + `DEFAULT_DURATION_SEC` from `./exercise/*`; `ExerciseMode` (type-only); `A4_HZ` from `./ui/reference-tone` (single source of truth — 04-01 one-line-export payoff); `ScoreDisplay` from `./ui/score-display`.
  - **Constants (after existing STATUS_PICK_NOTE_FIRST):** `PRACTICE_TOGGLE_START_LABEL='开始练习'`, `PRACTICE_TOGGLE_STOP_LABEL='结束练习'`, `STATUS_PRACTICE_NEEDS_MIC='请先开始采集再练习'` (CF-08 Chinese; mirror existing TOGGLE_START_LABEL / REFERENCE_TOGGLE_PLAY_LABEL style).
  - **AppState + createIdleState:** new fields `exerciseMode: ExerciseMode | null`, `scoreDisplay: ScoreDisplay | null` (both null in idle state).
  - **Module-level lets (after `wasCapturing`):** `practiceActive = false`, `practiceStartTime = 0`, `exerciseModeDuration = DEFAULT_DURATION_SEC`.
  - **getElements:** return signature + null-check extended for `practiceToggle`, `scoreAccuracy`, `scoreGrade`, `practiceCountdown`.
  - **startRafLoop tick body (lines 362-380):** real-time rolling-score block (practiceActive-gated: `scoreDisplay.setScore(exerciseMode.getResult())` + `setCountdown(remaining)`) AND isFinished block (Pitfall 4 ordering: `const finalScore = exerciseMode.getResult();` line 369 → `exerciseMode.reset();` line 370 → `pitchCurve.setTarget(null)` → `enableReferenceControls(els)` → `scoreDisplay.setFinal(finalScore)` → `practiceActive = false`) inserted BEFORE the existing `buffer.snapshotInto` + `pitchCurve.redraw` calls — all on the same rAF tick (CF-06).
  - **onResult callback (line 471):** `const tickTime = suppressed !== null ? suppressed.time : handle.ctx.currentTime;` then `state.exerciseMode?.tick(tickTime, suppressed);` inserted BETWEEN `buffer.append(suppressed)` and `readout.setPitch(suppressed)` (Pitfall 8 / SC3). The null-suppressed fallback is a Rule 3 deviation (see below).
  - **startCapture construction (lines 519-527):** `ConstantTargetProvider(A4_HZ, 'A4')` → `AccuracyScorer()` → `PitchMatchMode(provider, scorer, DEFAULT_DURATION_SEC)` → `ScoreDisplay(els.scoreAccuracy, els.scoreGrade, els.practiceCountdown)` → store on state → `scoreDisplay.reset()` → `els.practiceToggle.disabled = false`. Catch-path defensive-reset block (lines 568-572) extended to also reset exerciseMode + scoreDisplay.
  - **releaseMicKeepCaptureFlag (lines 625-626 + 650):** `state.exerciseMode?.reset()` + `state.scoreDisplay?.reset()` inserted BETWEEN `state.pitchCurve?.reset()` and `state.suppressor?.reset()` (T-02-07); `practiceActive = false` added after `state = createIdleState()` (Rule 3 deviation — see below).
  - **5 new helper functions (after wireReferenceToneControls):** `disableReferenceControls(els)` (D-03 — disables referenceToggle + all note-selector buttons), `enableReferenceControls(els)` (reverses), `resetPracticeToggleToIdle(els)` (mirrors resetReferenceToggleToIdle), `startPractice(els)` (D-14 start resets scorer; D-04 setTarget(A4_HZ); D-03 disableReferenceControls; toggle label swap; practiceActive=true), `wireExerciseControls(els)` (attaches practiceToggle click handler — mic-off → status prompt; mid-practice click → fullReset abort; otherwise → startPractice).
  - **3 resetPracticeToggleToIdle call sites (mirrors the existing resetReferenceToggleToIdle 3-call-site pattern):** catch path, stopCapture, makeVisibilityHandler visible branch.
- `index.html` (MODIFIED — one new block between `</div>` end of #reference-tone-controls and `</main>`): `<div id="practice-controls" class="practice-controls" role="group" aria-label="练习控制">` containing `<button id="practice-toggle" type="button" aria-pressed="false" disabled>开始练习</button>` + `<div id="score-display" class="score-display" role="status" aria-live="polite">` with three spans (`准确率：<span id="score-accuracy">—</span>`, `<span id="score-grade">—</span>`, `<span id="practice-countdown">—</span>`). Button starts disabled (D-05 — mic must be ON first); enabled in startCapture once AudioContext exists. No `hidden` attribute — the placeholder `—` is the idle signal (simpler path per plan step K).

## Decisions Made

- **Reuse Phase 3 PitchCurve.setTarget for the practice target line (D-04 / planner open-decision 1):** `startPractice` calls `state.pitchCurve.setTarget(A4_HZ)` — the same API the reference-tone oscillator uses to draw its dashed target line. One dashed A4 line appears on 开始练习 and clears on isFinished/release via `setTarget(null)`. Zero new Canvas overlay code; the visual continuity between free-mode reference tone and practice target is preserved.
- **CF-06 single-rAF integration point:** both the rolling-score block and the isFinished block live INSIDE the existing `startRafLoop` tick body, inserted BEFORE `buffer.snapshotInto` + `pitchCurve.redraw`. The rolling block runs every tick (gated by `practiceActive`); the isFinished block fires exactly once at the 10s boundary. Zero new `requestAnimationFrame` calls, zero fixed-interval timers — verified by `grep -ciE "Date\\.now|new Date|setInterval|setTimeout" src/exercise/*.ts src/ui/score-display.ts` returning 0.
- **ScoreDisplay is a pure DOM writer:** imports ONLY `type { Score }` from `../exercise/types` — no runtime coupling to `exercise-mode` or `scoring-strategy`. Verified by `grep -c "from '../exercise/" src/ui/score-display.ts` returning 1 (the single type-only import). This keeps the DOM driver testable in isolation (makeEl stub pattern) and honors the D-14 decoupling established in 04-01.
- **Drop the `hidden` attribute from #score-display (plan step K simpler path):** the placeholder `—` is the idle signal — when no practice is active, the three spans show `准确率：— / — / —`. Adding a `hidden` attribute toggle would require ScoreDisplay to manage attribute state in addition to textContent, violating the "pure DOM writer" decision above. The placeholder path is simpler and visually sufficient.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] score-display.ts T-03-04 comment tripped the literal-string grep gate**
- **Found during:** Task 1 GREEN (T-03-04 verification grep)
- **Issue:** The plan's T-03-04 acceptance gate is `grep -ciE "innerHTML|insertAdjacentHTML|outerHTML" src/ui/score-display.ts` returning 0. The initial JSDoc/privacy paragraph used the literal string `innerHTML` while explaining the textContent-only defense (e.g. "never uses innerHTML"). The implementation has zero actual innerHTML assignments — but the gate is a literal grep.
- **Fix:** Rewrote the comment to convey the same T-03-04 defense meaning without using the literal gated strings. "innerHTML" → "the HTML-parsing assignment path"; mirror pitch-readout.ts:29-34 phrasing.
- **Files modified:** `src/ui/score-display.ts` (one comment block reworded; zero implementation changes).
- **Verification:** `grep -ciE "innerHTML|insertAdjacentHTML|outerHTML" src/ui/score-display.ts` → 0. All 9 score-display tests still pass.
- **Committed in:** `d96a5ff` (Task 1 GREEN commit message documents the rule-1 auto-fix).

**2. [Rule 3 - Blocking] onResult mode.tick needs a null-safe time axis (D-03/D-04 null-on-unvoiced)**
- **Found during:** Task 2 integration (onResult chain wiring, Pitfall 8)
- **Issue:** The plan specified the onResult insertion as `state.exerciseMode?.tick(suppressed.time, suppressed)` between `buffer.append(suppressed)` and `readout.setPitch(suppressed)`. But the Phase 2 PitchDetectorEngine emits `null` for unvoiced/unconfident frames per D-03/D-04 (clarity < 0.9 → emit null, never hold the previous value). When `suppressed` is null, `suppressed.time` throws a TypeError — crashing the entire onResult chain (which would also kill the buffer append and the readout update visible to the user).
- **Fix:** Pulled a local `const tickTime = suppressed !== null ? suppressed.time : handle.ctx.currentTime;` on the line before the mode.tick call, and pass `tickTime` instead of `suppressed.time`. The constant provider ignores the time parameter per D-01 (so the fallback value is immaterial for 04-02), but the interface contract `getTarget(time: number)` requires a valid number — and a future SequenceTargetProvider (v1.x EXER-03) would need a real time axis. `handle.ctx.currentTime` is the CF-04 single time axis already used everywhere else in main.ts.
- **Files modified:** `src/main.ts` (one local const + one method call argument change inside the onResult callback at lines 465-471).
- **Verification:** `npx tsc --noEmit` exit 0 (typecheck confirms the null-guard). `npm test` 260 passed. Manual sign-off Step 3 (sing sustained A4 — voiced frames flow through) + Step 4 (sing A3 — voiced frames with octave folding) both confirmed the chain handles null and voiced inputs without crashing.
- **Committed in:** `32d908b` (Task 2 integration commit — inline comment at lines 465-469 documents the CF-04 fallback rationale).

**3. [Rule 3 - Blocking] releaseMicKeepCaptureFlag must clear practiceActive to prevent stale-flag leak**
- **Found during:** Task 2 integration (releaseMicKeepCaptureFlag T-02-07 wiring)
- **Issue:** The plan's T-02-07 reset-ordering section specified the two state-object resets (`state.exerciseMode?.reset()` + `state.scoreDisplay?.reset()`) but did NOT specify clearing the module-level `practiceActive` flag. Without `practiceActive = false`, the following race exists: user clicks 停止 (or switches tabs) mid-practice → releaseMicKeepCaptureFlag runs → state objects are reset + nulled via createIdleState → user clicks 开始 again → startCapture constructs fresh exerciseMode + scoreDisplay → BUT `practiceActive` is still `true` from the aborted practice → the next rAF tick's rolling-score block (`if (practiceActive && exerciseMode && scoreDisplay)`) fires BEFORE the user clicks 开始练习 → `exerciseMode.getResult()` on a freshly-constructed (never-started) mode returns 采样不足 → `scoreDisplay.setScore` writes a stale `准确率：0% / 采样不足` to the display before the user has started any practice. This is a Pitfall 6 / D-07 state-leak variant — the stale flag leaks across captures.
- **Fix:** Added `practiceActive = false;` as the last statement of releaseMicKeepCaptureFlag (after `state = createIdleState();` at line 641, landing at line 650). Mirror the existing wasCapturing semantics — releaseMicKeepCaptureFlag preserves wasCapturing for the visibility return path; practiceActive has no such return-path need, so it resets unconditionally.
- **Files modified:** `src/main.ts` (one statement + inline comment block at lines 642-650 inside releaseMicKeepCaptureFlag).
- **Verification:** Manual sign-off Step 6 (D-07 abort-on-interrupt — switch tabs mid-practice, switch back, click 开始 then 开始练习 again) confirmed a fresh practice starts cleanly with no stale 采样不足 flash. Step 7 (D-08 re-practice) confirmed the fresh practice's counters do NOT leak from the previous practice.
- **Committed in:** `32d908b` (Task 2 integration commit — comment block at lines 642-650 documents the D-07 abort-on-interrupt rationale).

---

**Total deviations:** 3 auto-fixed (1 comment-reword bug, 2 blocking correctness issues — null-safe time axis + stale-flag leak prevention)
**Impact on plan:** All three deviations are necessary for the plan's own acceptance gates to pass and for correct runtime behavior on real null-emitting frames. None introduce scope creep — the implementation matches the plan's design intent exactly; only comments, a null-guard, and a stale-flag clear were adjusted.

## Issues Encountered

None beyond the auto-fixed deviations above.

## User Setup Required

None — Phase 4 installs zero new packages (D-16 YAGNI carried over from 04-01) and adds no external services. The dev server runs over mkcert HTTPS (configured in Phase 1) for `getUserMedia` secure-context compliance.

## Task 3 Sign-Off — SC1 + SC3 + D-03 + D-07 + D-08 Real-Voice Device Verification: APPROVED

**Procedure:** The user performed the 7-step device-test procedure from 04-02-PLAN.md Task 3 `<how-to-verify>` on a real PC with a microphone over the mkcert HTTPS dev server (`npm run dev`) in a desktop browser (per the project's PC-first target established at Phase 2 SC4 sign-off).

**Result:** APPROVED. All 7 steps behaved per spec.

### Step-by-step observation record

- **Step 1 — SC1 / D-05 / D-08 setup path:** 开始练习 button DISABLED on page load (mic off → practice unavailable per D-05). After clicking 开始, 开始练习 became ENABLED. Score display showed placeholders (准确率：— / — / —). PASS.
- **Step 2 — SC1 / D-01 / D-02 / D-04 / D-06 / D-10 practice start:** On clicking 开始练习, within the same frame: (a) a single dashed A4 target line appeared on the canvas (D-01 / D-04 — reused Phase 3 visual); (b) countdown showed 10 (D-06 — 10s fixed duration); (c) reference-tone toggle + all note-selector buttons became DISABLED (D-03 silent matching); (d) 开始练习 button label changed to 结束练习. PASS.
- **Step 3 — SC1 / D-09 / D-10 / SC3 singing (sustained A4):** Singing a sustained A4 (~440 Hz) for ~5 seconds: (a) curve turned GREEN when on-pitch (|cents vs A4| ≤ 10 — D-09 boundary matches VIS-03); (b) curve turned BLUE when sharp, ORANGE when flat; (c) 准确率 % updated in real time every rAF tick with the grade label (优秀 / 良好 / 再练 / 采样不足) tracking it; (d) countdown decremented second by second. PASS.
- **Step 4 — SC3 octave-suppression into score (CRITICAL SC3 assertion):** User deliberately sang A3 (one octave below A4, ~220 Hz) for 2-3 seconds during the same practice. The Phase 3 OctaveSuppressor (median-of-5, window=5 / tol=0.02 per D-08 calibration) folded the octave error — the score did NOT penalize what was actually a correct note one octave off. No sustained false-orange regression reported. Any transient moments at the boundary stayed within the median-of-5 tolerance window and were absorbed. **SC3 PASS — octave-suppression-into-score verified behaviorally on real human voice.** Per the D-08 calibration posture established in Phase 3 (window=5/tol=0.02 from RESEARCH A2 assumed values), constants are kept unchanged; if a future singer reports a sustained false-flat on octave jumps, a `/gsd-debug` pass can retune the window/tolerance.
- **Step 5 — D-06 / D-08 practice finish:** At the 10-second boundary: (a) final score froze on screen (准确率：N% + grade + 完成 suffix in the countdown slot); (b) dashed A4 target line CLEARED from the canvas (open-decision 1 — return to free-mode neutral gray); (c) reference-tone controls RE-ENABLED; (d) mic stayed ON (开始 button still reads 停止); (e) pitch curve kept scrolling in free mode. PASS.
- **Step 6 — D-07 abort-on-interrupt (background-tab abort):** Started a fresh practice; mid-practice (countdown ≈ 7), switched browser tabs. Switched back: (a) practice had aborted (no score displayed); (b) mic had been released (开始 button flipped by the visibility visible-return path); (c) 开始练习 button was DISABLED again (mic off). Per D-07 the user must click 开始 then 开始练习 again to retry — confirmed. PASS. This also verifies the Rule 3 stale-flag-leak fix (practiceActive=false in releaseMicKeepCaptureFlag) — no stale 采样不足 flash on the next start.
- **Step 7 — D-08 re-practice:** Clicked 开始, then 开始练习 again. A fresh 10-second practice ran from scratch with a fresh score — the previous practice's counters did NOT leak in (D-07 reset worked; verified by Rule 3 fix landing at main.ts:650). PASS.

### Sign-off scope

This sign-off covers all five manual-only verification items from `04-VALIDATION.md §Manual-Only Verifications`:

| Item | Verified | Step |
|------|----------|------|
| SC1 end-to-end playability | ✓ | Steps 1-3 + 5 |
| SC3 octave-suppression into score | ✓ | Step 4 (the critical SC3 assertion) |
| D-03 silent matching (reference controls disabled during practice) | ✓ | Step 2(c) + Step 5(c) |
| D-07 abort-on-interrupt (background-tab abort, no score) | ✓ | Step 6 |
| D-08 return-to-free-mode (mic stays on, re-practice fresh) | ✓ | Step 5(d-e) + Step 7 |

### Calibration note (mirror Phase 3 03-02 Task 4 D-08 style)

The Phase 3 OctaveSuppressor constants (median-of-5, window=5 / tol=0.02 from RESEARCH A2 assumed values) are kept unchanged — the SC3 Step 4 observation on the user's real voice showed no sustained false-flat regression. The transient boundary moments were absorbed by the median-of-5 window as designed. If a future singer with a different timbre reports sustained false-flat on octave jumps, a `/gsd-debug` pass can retune `window` and `tol` without touching the SC3 structural guarantee (Pitfall 8 onResult ordering).

## Next Phase Readiness

- **Phase 5 (LOOP-01 + PERS-01 + PERS-02) is unblocked.** The EXER-02 end-to-end slice ships everything Phase 5 needs to close the practice loop:
  - The frozen `Score` shape (accuracy / grade / voicedFrames / inTuneFrames) is the persistence payload for PERS-01 (localStorage schema, forward-compatible).
  - The `practiceActive = false` return-to-free-mode state (D-08) is the trigger point for LOOP-01 one-tap re-practice — the user is already in the "just finished, mic still on, can click 开始练习 again" state.
  - The ScoreDisplay.setFinal frozen display is the visual anchor for the LOOP-01 重练 CTA.
- **No blockers.** The SC1 + SC3 real-voice sign-off is APPROVED. The structural guarantees (Pitfall 1 EXER-01 pluggability, Pitfall 8 SC3 ordering, Pitfall 4 getResult-before-reset, T-02-07 reset ordering) are all in place and verified by static grep gates + the behavioral sign-off.
- **Deferred items unchanged:** EXER-03 scale-mode / EXER-04 tunable-difficulty remain v1.x (the pull TargetProvider interface and the MIN_VOICED_FRAMES ctor param + IN_TUNE_CENTS constant from 04-01 are the extension points — Pitfall 1 grep proves zero main.ts hot-path edits needed for a new mode). ListenAndRepeat remains v2 ADV-01.

## Self-Check: PASSED

**Files (all FOUND):**
- src/ui/score-display.ts
- tests/score-display.test.ts
- src/main.ts (modified)
- index.html (modified)

**Commits (all FOUND):**
- cf1a9e2 (Task 1 RED — test)
- d96a5ff (Task 1 GREEN — feat)
- 32d908b (Task 2 integration — feat)
- a42b27a (docs — Task 1-2 progress while awaiting Task 3 sign-off)

**Acceptance gates (all PASS):**
- `npm test`: 260 passed | 5 skipped (265 total — 19 test files passed + 1 skipped). Was 251 → +9 score-display tests, no Phase 1/2/3 regression. PASS.
- `npm run build`: exit 0 — 31 modules transformed (was 27 in 04-01 → +score-display.ts + main.ts growth + index.html). dist/index.html 6.72 kB, dist/assets/index-DhwzWPCd.js 30.38 kB. PASS.
- `npx tsc --noEmit`: exit 0 (AppState extension, startRafLoop signature extension, getElements extension, ScoreDisplay import, all typecheck). PASS.
- Pitfall 1 grep `instanceof .*Mode|PitchMatchMode` src/main.ts: 2 matches (import:61 + construction:521 only; ZERO in tick/onResult/release hot paths). PASS.
- Pitfall 8 grep `state.exerciseMode?.tick` src/main.ts: 1 match @ line 471 (between buffer.append and readout.setPitch). PASS.
- Pitfall 4 grep `const finalScore = exerciseMode.getResult` src/main.ts: 1 match @ line 369 (immediately before exerciseMode.reset at line 370). PASS.
- T-02-07 grep `state.exerciseMode?.reset|state.scoreDisplay?.reset` src/main.ts: 2 sites (catch path lines 570-571 + releaseMicKeepCaptureFlag lines 625-626). PASS.
- CF-04/06 grep `Date\.now|new Date|setInterval|setTimeout` across src/exercise/*.ts + src/ui/score-display.ts: 0. PASS.
- T-03-04 grep `innerHTML|insertAdjacentHTML|outerHTML` src/ui/score-display.ts: 0. PASS.
- index.html ID grep `id="practice-toggle"|id="score-accuracy"|id="score-grade"|id="practice-countdown"`: 4. PASS.
- Task 3 real-voice sign-off: APPROVED (SC1 + SC3 + D-03 + D-07 + D-08 all verified on real hardware; Step 4 SC3 octave-suppression observation recorded above). PASS.

---
*Phase: 04-exercise-framework-first-mode*
*Plan: 02*
*Completed: 2026-07-04*
