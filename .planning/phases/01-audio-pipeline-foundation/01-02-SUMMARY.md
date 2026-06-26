---
phase: 01-audio-pipeline-foundation
plan: 02
subsystem: audio-pipeline
tags: [audio, secure-context, lifecycle, idempotent-release, gesture-resume, visibilitychange, d-03, d-04, audio-04, audio-05, audio-06]
requires:
  - "01-01-PLAN.md walking skeleton (AudioPipeline.start()/stop(), AudioWorklet rms-source-processor, frameQueue, main.ts DOMContentLoaded wiring, index.html element ids)"
  - "PROJECT.md core value (real-time mic capture proof-of-life over HTTPS)"
  - "STATE.md D-03 (load-time isSecureContext gate) and D-04 (visibilitychange→release, NO auto-resume) locked decisions"
provides:
  - "src/audio/secure-context.ts: isSecureContextNow() / toHttpsUrl(href) / shouldBlock(isSecure,hostname) — pure decision logic for the load-time gate (D-03/AUDIO-05)"
  - "src/audio/release.ts: createReleaseMic(actions) — idempotent release factory (RESEARCH Pattern 3, AUDIO-06)"
  - "src/ui/secure-context-gate.ts: installSecureContextGate() — mounts the full-screen block overlay + →HTTPS button"
  - "pipeline.releaseMic + pipeline.setReleaseHooks({cancelRaf, resetBar}) — single idempotent release entrypoint that main.ts wires to visibilitychange/pagehide/beforeunload (Phase 4 exercise state machine reuses this)"
  - "audio-pipeline.ts start() gesture-anchored ctx.resume() (AUDIO-04) — works on production HTTPS, not just localhost"
affects:
  - "src/audio/audio-pipeline.ts (start() resume + stop() delegates to releaseMic; exposes releaseMic + setReleaseHooks)"
  - "src/main.ts (installSecureContextGate() before toggle; visibilitychange/pagehide/beforeunload → releaseMic; NO auto-resume)"
  - "index.html (#secure-context-block overlay + #to-https-btn)"
  - "src/style.css (overlay styles)"
  - "src/ui/status.ts (unchanged — status strings already established by plan 01)"
tech_stack:
  added: []
  patterns:
    - "Load-time isSecureContext gate BEFORE any mic API (D-03; RESEARCH Anti-Pattern: use isSecureContext, NOT location.protocol)"
    - "Pure shouldBlock(isSecure, hostname) with localhost/127.0.0.1/[::1] exemption (D-03 mandates localhost NEVER blocked)"
    - "toHttpsUrl() pure http→https rewrite (preserves host:port:path:hash; idempotent on https; throws on non-http schemes)"
    - "Gesture-anchored ctx.resume() inside the 开始 click when ctx.state==='suspended', BEFORE addModule (AUDIO-04 / RESEARCH Pattern 2)"
    - "createReleaseMic() idempotent factory: single `let released = false` guard flipped FIRST; each action wrapped in try/catch; partial-failure safe (RESEARCH Pattern 3, Pitfall 6)"
    - "DOM lifecycle events route to the SAME idempotent releaseMic: visibilitychange(hidden) + pagehide + beforeunload (D-04/AUDIO-06)"
    - "Two release entrypoints in main.ts: releaseMicKeepCaptureFlag (hidden branch — preserves wasCapturing for the visible-branch UI flip) and fullReset (Stop/pagehide/beforeunload — full reset incl flag)"
    - "visibility visible branch: setStatus(已停止) + flip button to 开始 ONLY; NEVER calls pipeline.start() (D-04 NO auto-resume)"
key_files:
  created:
    - src/audio/secure-context.ts
    - src/audio/release.ts
    - src/ui/secure-context-gate.ts
    - tests/secure-context.test.ts
    - tests/release.test.ts
  modified:
    - src/audio/audio-pipeline.ts
    - src/main.ts
    - index.html
    - src/style.css
decisions:
  - "D-03 honored: load-time isSecureContext gate (NOT lazy at Start click); full-screen block overlay + 跳转 HTTPS button; localhost/127.0.0.1/[::1] exempt"
  - "D-04 honored: visibilitychange(hidden) + pagehide + beforeunload → releaseMic; NO auto-resume — user must click 开始 again"
  - "AUDIO-04 honored: ctx.resume() called INSIDE the 开始 gesture when ctx.state==='suspended', BEFORE addModule; throws 'AudioContext could not be resumed inside the user gesture' if state stays non-running (Pitfall 4 regression guard)"
  - "AUDIO-06 honored: releaseMic idempotent (createReleaseMic guard); Pitfall 6 (double track.stop / closed-ctx close) mitigated"
  - "toHttpsUrl partial-failure policy: throws on non-http schemes (file://, about:, data:) — surfaces URL bugs immediately rather than silently looping. Documented in SUMMARY."
  - "createReleaseMic partial-failure policy: guard flips FIRST (re-entrant safe); each action in try/catch; caught errors logged via console.warn (not console.error — expected on duplicate events); guard still flips on throw so retry never double-invokes (Pitfall 6 regression test)"
  - "Two release entrypoints in main.ts: releaseMicKeepCaptureFlag vs fullReset — split so the visibility visible branch can read wasCapturing to flip the UI on return"
  - "rAF handle ownership unchanged from plan 01: lives in main.ts state.rafId; passed to pipeline.setReleaseHooks({cancelRaf: cancelRafLoop}) after start() so releaseMic owns the cancel"
metrics:
  duration: "13 min"
  completed: "2026-06-26"
  tasks: 3
  files: 9
  tests_passed: "44 passed, 5 skipped (worklet-offline env gap from plan 01), 0 failed"
status: complete
---

# Phase 01 Plan 02: Lifecycle Hardening (Secure-Context Gate + Gesture Resume + Idempotent Release) Summary

Hardened the Phase 1 walking skeleton's lifecycle: added the load-time `isSecureContext` gate with an http→https redirect button (D-03/AUDIO-05), made `AudioContext.resume()` explicit inside the gesture when the context arrives suspended (AUDIO-04), and wired an idempotent `releaseMic()` to `visibilitychange` (hidden-only) / `pagehide` / `beforeunload` so the mic hardware is released on every tab-hide with no auto-resume (D-04/AUDIO-06). Closed the two remaining Wave 0 test gaps (`tests/secure-context.test.ts`, `tests/release.test.ts`) left open by plan 01. Plan 02 adds ZERO npm dependencies (all browser-native APIs); all five Wave 0 automated tests now exist and pass; TypeScript strict build is clean.

## What Was Built

**Secure-context gate (Task 1, commit `88488ab`)**: `src/audio/secure-context.ts` exports three pure / near-pure functions: `isSecureContextNow()` (thin wrapper over the global `isSecureContext` — never parses `location.protocol`, per RESEARCH Anti-Pattern), `toHttpsUrl(href)` (pure http→https rewrite that preserves host/port/path/query/hash, is idempotent on already-https URLs, and throws on non-http schemes), and `shouldBlock(isSecure, hostname)` (pure decision fn returning true iff insecure AND hostname is not in the localhost/127.0.0.1/[::1] exemption set — D-03 mandates localhost is NEVER blocked). `src/ui/secure-context-gate.ts` exposes `installSecureContextGate()` which unhides the `#secure-context-block` overlay (display:flex) and wires the `#to-https-btn` click to `location.assign(toHttpsUrl(location.href))` ONLY when `shouldBlock()` is true; on the localhost/HTTPS happy path it touches no DOM. `index.html` gained the full-screen overlay container (display:none initially) with the 跳转 HTTPS button; `src/style.css` gained overlay styles (position:fixed; inset:0; z-index:9999 so the user cannot reach 开始 while insecure). `src/main.ts` calls `installSecureContextGate()` at the top of `wireUi()` BEFORE the toggle handler is attached (D-03 load-time, not lazy). `tests/secure-context.test.ts` has 17 Wave 0 tests covering every behavior bullet.

**Idempotent release + gesture resume (Task 2, commit `64491d9`)**: `src/audio/release.ts` exports `createReleaseMic(actions): () => void` per RESEARCH Pattern 3 — a single `let released = false` guard flipped FIRST (so a re-entrant call during cleanup is safe), then each provided action invoked in fixed order (stop → disconnect → close → cancelRaf → resetBar), each wrapped in try/catch so one throwing does not skip the rest. Caught errors log via `console.warn` (expected on duplicate lifecycle events, not errors); the guard still flips on partial failure so a retry never double-invokes (Pitfall 6 regression). `src/audio/audio-pipeline.ts` was EXTENDED in place: `start()` now does `if (ctx.state === 'suspended') { await ctx.resume(); }` INSIDE the gesture and BEFORE `addModule` (AUDIO-04 / RESEARCH Pattern 2), and throws `AudioContext could not be resumed inside the user gesture` if the state stays non-running (Pitfall 4 regression guard — never silently proceed on suspended). `stop()` was refactored to delegate to a `releaseMic` instance built via `createReleaseMic` (no double-stop / double-close throw). The pipeline exposes `pipeline.releaseMic` and `pipeline.setReleaseHooks({cancelRaf, resetBar})` so main.ts can wire the DOM lifecycle events without reaching into pipeline internals. `tests/release.test.ts` has 10 Wave 0 tests covering single-call order, N-call idempotency (no-throw), partial-failure policy across all positions, and optional-actions handling.

**DOM lifecycle wiring (Task 3, commit `34071b4`)**: `src/main.ts` was extended: after a successful `pipeline.start()`, it calls `pipeline.setReleaseHooks({cancelRaf: cancelRafLoop, resetBar: () => levelBar.reset()})` so the pipeline's idempotent releaseMic owns BOTH audio cleanup AND the rAF/bar reset. Two release entrypoints: `releaseMicKeepCaptureFlag()` (used by the visibility `hidden` branch — releases the mic but preserves `wasCapturing` so the subsequent `visible` branch can flip the UI) and `fullReset()` (used by Stop click / pagehide / beforeunload — full reset incl the flag). `makeVisibilityHandler` checks `document.visibilityState === 'hidden'` → `releaseMicKeepCaptureFlag()`; on `visible` → if `wasCapturing`, `setStatus(已停止)` + flip button to 开始, then drop the flag — and NEVER calls `pipeline.start()` (D-04 NO auto-resume). `wireUi` registers `document.addEventListener('visibilitychange', onVisibility)`, `window.addEventListener('pagehide', fullReset)`, `window.addEventListener('beforeunload', fullReset)` — all three route to the SAME idempotent pipeline.releaseMic (Pitfall 6 double-fire safe). `stopCapture` now calls `fullReset()` (pipeline.releaseMic) instead of the bare `pipeline.stop()` from plan 01, and the redundant `levelBar.reset()` is removed (releaseMic's resetBar action is the single source of truth).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] createReleaseMic action ordering required careful ref-null sequencing**
- **Found during:** Task 2 implementation
- **Issue:** The fixed action order (stop → disconnect → close → cancelRaf → resetBar) combined with the desire to null out the audio refs on release created an ordering hazard: if `disconnect` nulled `#ctx`, then `close` would have nothing to close; if `close` nulled `#releaseHooks`, then `cancelRaf`/`resetBar` would have nothing to call.
- **Fix:** Each action reads + nulls ONLY its own refs: `stop` reads+nulls `#stream`; `disconnect` reads+nulls `#source`/`#node`; `close` reads+nulls `#ctx`; `cancelRaf` reads `#releaseHooks`; `resetBar` reads `#releaseHooks` then nulls it (last action — safe to drop the UI ref). No action reads a ref that an earlier action nulled. createReleaseMic's guard guarantees this order on the first call and a total no-op on every subsequent call.
- **Files modified:** src/audio/audio-pipeline.ts
- **Commit:** 64491d9

**2. [Rule 1 - Bug] TypeScript strict caught test-stub return-type mismatch in tests/release.test.ts**
- **Found during:** Task 2 verification (npm run build)
- **Issue:** `() => order.push('close')` returns `number` (Array.push's return type), which is assignable to `() => void` (the type of stop/disconnect/cancelRaf/resetBar in ReleaseActions) but NOT to `() => void | Promise<void>` (the type of close, because close may be async). TS strict flagged 2 occurrences.
- **Fix:** Changed the arrow-expression bodies to arrow-block bodies (`() => { order.push('close'); }`) so they explicitly return void. Pure test-side fix; production code unchanged.
- **Files modified:** tests/release.test.ts
- **Commit:** 64491d9 (folded into the Task 2 commit — discovered during the same RED→GREEN cycle)

**3. [Rule 1 - Bug] TypeScript strict flagged unused wasCapturing after first refactor**
- **Found during:** Task 3 verification (npm run build)
- **Issue:** The first main.ts refactor set `wasCapturing = true` in startCapture and `wasCapturing = false` in releaseAndReset, but never READ it — the initial visibility visible-branch logic checked `state.handle === null` + button aria-pressed instead. `noUnusedLocals` flagged the write-only flag.
- **Fix:** Restructured into two release entrypoints: `releaseMicKeepCaptureFlag()` (hidden branch — preserves wasCapturing) and `fullReset()` (Stop/pagehide/beforeunload — full reset incl flag). The visible branch now reads wasCapturing to decide whether to flip the UI to 已停止, matching the plan's exact design ("track a wasCapturing boolean; when state flips to visible AND wasCapturing was true, call setStatus('已停止') and flip the button label").
- **Files modified:** src/main.ts
- **Commit:** 34071b4

## Decisions Made

- **toHttpsUrl partial-failure policy: THROW on non-http schemes.** The plan offered "throws (or returns the input unchanged — documented choice) on non-http schemes like 'file://' or 'about:blank' — pick one and assert it." We chose THROW because a bug that feeds a garbage URL to the →HTTPS button should surface immediately (a silent return-changed-input could loop or do nothing visible). Asserted by 3 tests (file://, about:blank, data:). Documented here per the plan's instruction.
- **createReleaseMic partial-failure policy: catch + warn + continue + flip guard.** Recommended by the plan; implemented exactly. The guard flips FIRST (before any action) so a re-entrant call during cleanup is safe; each action is in try/catch; caught errors log via console.warn (these are expected on duplicate lifecycle events, not real errors); the guard still flips on throw so a retry never double-invokes (Pitfall 6 regression test asserts this).
- **rAF handle ownership: stays in main.ts.** Plan 01 put the rAF handle in main.ts's `state.rafId`. Plan 02 keeps it there and passes `cancelRaf: cancelRafLoop` into `pipeline.setReleaseHooks()` after a successful start, so the pipeline's releaseMic owns the cancel via the hook closure. This avoids the pipeline reaching into main.ts internals and keeps the rAF lifecycle in the UI layer where it belongs.
- **Two release entrypoints in main.ts.** Split `releaseMicKeepCaptureFlag` (hidden branch) from `fullReset` (Stop/pagehide/beforeunload) so the visibility visible branch can read `wasCapturing` to flip the UI on return. The underlying pipeline.releaseMic is the same idempotent function in both cases; the split is purely about whether to drop the wasCapturing flag.
- **No `AnalyserNode` anywhere in production src/** (D-02 preserved). The only mentions are in code comments in plan-01 files documenting the deliberate omission. Plan 02 adds zero AnalyserNode references.
- **No `location.protocol` parsing in src/audio/secure-context.ts** (RESEARCH Anti-Pattern preserved). The gate uses the global `isSecureContext` exclusively; localhost exemption lives in `shouldBlock`, not in protocol parsing.

## Desktop Smoke Self-Check (Task 3, not the Task 4 real-device sign-off)

The executor ran the desktop smoke self-check (NOT the held-out real-device sign-off in Task 4):

- **Dev server boots**: `npx vite` starts (VITE v8.1.0 ready in ~391ms), prints `https://localhost:<port>/` and `https://192.168.10.12:<port>/` (LAN). HTTP 200 on the served URL.
- **index.html serves with all 6 element ids**: `#toggle`, `#status`, `#level-bar`, `#level-bar-fill`, `#secure-context-block`, `#to-https-btn` all present.
- **Transformed main.ts carries all plan-02 wiring identifiers**: `installSecureContextGate`, `releaseMic`, `visibilitychange`, `wasCapturing`, `setReleaseHooks` all present in the served `/src/main.ts`.

The three Task-3 smoke observations the plan asks the executor to record:
- **(a) Stop→release produces no "Cannot close a closed AudioContext" / double-stop console error**: CANNOT be directly observed by the executor (no interactive click). MITIGATED by the idempotent `createReleaseMic` guard + the `tests/release.test.ts` partial-failure regression test (which explicitly asserts a throwing `close()` does not skip remaining actions and the guard flips so a retry is a no-op). The real-device sign-off in Task 4 SC5 confirms this on a physical device.
- **(b) tab-switch on return shows 已停止 + button 开始 with NO auto-capture**: CANNOT be directly observed by the executor (no interactive tab-switch). IMPLEMENTED per D-04 in `makeVisibilityHandler`: hidden branch calls `releaseMicKeepCaptureFlag()`; visible branch reads `wasCapturing` and if true calls `setStatus(已停止)` + `resetToggleToStart` — and the visible branch contains ZERO `pipeline.start()` calls (verified by grep: `pipeline.start() count in visible branch: 0`). The real-device sign-off in Task 4 SC5 confirms this on a physical device.
- **(c) localhost HTTP is correctly exempt from the secure-context block**: CANNOT be directly observed by the executor on a real HTTP origin (the dev server serves HTTPS by design via mkcert). UNIT-TESTED via `shouldBlock(false, 'localhost') === false`, `shouldBlock(false, '127.0.0.1') === false`, `shouldBlock(false, '[::1]') === false` in `tests/secure-context.test.ts`. The real-device sign-off in Task 4 SC4 confirms the full-screen block appears on a real non-localhost HTTP origin.

The interactive mic smoke (click 开始 → speak → bar moves → click 停止 → tab-switch → observe OS mic indicator) requires a real microphone and manual interaction, which is outside an automated executor's capability. That is Task 4's held-out real-device sign-off.

## Threat Model Adherence

All eight threats in the plan's STRIDE register are mitigated by the implemented code:

| Threat ID | Severity | Mitigation (this plan) | Verified by |
|-----------|----------|------------------------|-------------|
| T-01-SC | n/a | accept — no new npm installs in plan 02 (browser-native APIs only) | n/a |
| T-01-05 | high | Load-time isSecureContext gate (Task 1); shouldBlock exempts localhost only | tests/secure-context.test.ts (17 tests) + SC4 manual |
| T-01-06a | high | Idempotent createReleaseMic (Task 2) + all three lifecycle events routed to pipeline.releaseMic (Task 3) | tests/release.test.ts (10 tests) + SC5 manual |
| T-01-06b | medium | Same idempotency guard; each action in try/catch so throwing close() does not skip track.stop() or skip the guard flip | tests/release.test.ts partial-failure tests |
| T-01-04 | high | ctx.resume() inside the 开始 gesture when suspended, before addModule (Task 2) | SC3 manual (resume works on HTTPS, no "not allowed to start") |
| T-01-07 | medium | toHttpsUrl pure fn with unit tests (preserves port/path/hash; idempotent on https; throws on non-http) | tests/secure-context.test.ts (8 tests on toHttpsUrl) |
| T-01-08 | low | accept — release path logs only console.warn of caught error string messages, never sample buffers | code review (release.ts line 87-90) |

No new threat surface introduced beyond the plan's register.

## Known Limitations

**1. Real-device manual sign-off (Task 4) is the held-out checkpoint — NOT executed by this plan.**

Tasks 1-3 are complete and committed; Task 4 (`checkpoint:human-verify`, `gate="blocking"`) is the real-device manual sign-off for SC1–SC5 on iOS Safari + Android Chrome over mkcert HTTPS. This is a `checkpoint:human-verify` task with `gate="blocking"` for a real-device test that genuinely cannot be automated (autoplay policy, OS-level mic indicator, real getUserMedia permission flow are all browser/OS-level surfaces). Per the checkpoint protocol, the executor STOPPED at Task 4 and returned structured checkpoint state for the user to perform the manual verification.

**2. worklet-offline.test.ts still skipped on Node (carried over from plan 01)**

Same env gap as plan 01: Node 24's Web Audio surface does not expose OfflineAudioContext + AudioWorklet. The test uses `describe.skipIf(!hasOfflineAudioContext)` to skip cleanly. Coverage is preserved by the `isFrameMessage` guard test (5th test in the file, runs unconditionally). Plan 02 did not touch this test file.

## Self-Check: PASSED

**Files exist (all plan-02 files):**
- FOUND: src/audio/secure-context.ts
- FOUND: src/audio/release.ts
- FOUND: src/ui/secure-context-gate.ts
- FOUND: src/audio/audio-pipeline.ts (extended in place)
- FOUND: src/ui/status.ts (unchanged — plan 01's strings already cover this plan)
- FOUND: src/main.ts (extended in place)
- FOUND: index.html (extended with #secure-context-block + #to-https-btn)
- FOUND: tests/secure-context.test.ts
- FOUND: tests/release.test.ts

**Commits exist:**
- FOUND: 88488ab (feat(01-02): secure-context gate module + Wave 0 test)
- FOUND: 64491d9 (feat(01-02): idempotent releaseMic + gesture resume() + Wave 0 test)
- FOUND: 34071b4 (feat(01-02): wire visibilitychange/pagehide/beforeunload to releaseMic)

**Forbidden-pattern scan (executable lines, plan-02 files):**
- `AnalyserNode` in production src/: NONE (D-02 preserved)
- `setInterval` in production src/: NONE (CF-05 preserved)
- `location.protocol` in src/audio/secure-context.ts: 0 matches (RESEARCH Anti-Pattern preserved — uses global isSecureContext)
- `pipeline.start()` inside the visibility `visible` branch of src/main.ts: 0 matches (D-04 NO auto-resume preserved)

**Test suite:** 44 passed, 5 skipped (worklet-offline env gap from plan 01), 0 failed. All 5 Wave 0 test files exist and pass (rms, constraints, worklet-offline from plan 01; secure-context + release from plan 02).

**TypeScript strict build:** clean (`npm run build` exit 0, TS strict + noUnusedLocals + noUnusedParameters).

**Production build:** clean (`npm run build` exit 0, dist/index.html 2.43kB, dist/assets/index-*.js 8.68kB gzipped to 4.54kB, dist/assets/index-*.css 1.83kB gzipped to 0.74kB).

**Dev server smoke:** boots cleanly (VITE v8.1.0 ready), serves index.html (HTTP 200) with all 6 element ids, serves transformed /src/main.ts containing all plan-02 wiring identifiers.

## Next Step: Task 4 Real-Device Manual Sign-Off (Checkpoint)

Task 4 is the held-out `checkpoint:human-verify` (gate="blocking") — the real-device manual sign-off for SC1–SC5 on iOS Safari + Android Chrome over mkcert HTTPS. The executor returned structured checkpoint state for this task; the user must perform the manual verification and respond with "approved" (or describe failures for triage). This is the phase sign-off gate for Phase 1.
