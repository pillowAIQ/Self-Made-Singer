---
phase: 02-pitch-detection-algorithm
plan: 01
subsystem: audio/pitch
tags: [dsp, ring-buffer, pitch-utils, pure-fn]
requires:
  - "Phase 1: AudioPipeline 128-sample FrameMessage stream (the worklet output this buffer consumes)"
  - "RESEARCH §Package Legitimacy Audit: pitchy@4.1.0 verdict OK (no blocking checkpoint)"
provides:
  - "src/audio/pitch/ring-buffer.ts: RingBuffer class (append/isFull/length/snapshotInto/clear) — the detector's fixed-window backing store"
  - "src/audio/pitch/pitch-utils.ts: centsOffNearest / centsOffTarget / isOctaveError / frequencyToNoteName — the SC2 scorer + note-name math"
  - "package.json: pitchy@4.1.0 (exact pin) as the first runtime dependency"
affects:
  - "Plan 02-02 (pitch-engine): imports RingBuffer, isOctaveError, centsOffNearest, and pitchy's PitchDetector"
tech-stack:
  added:
    - "pitchy@4.1.0 (exact pin) — McLeod Pitch Method detector, ESM, no postinstall"
  patterns:
    - "Pure-fn module with bounded-return contracts (mirrors Phase 1 rms.ts)"
    - "Factory/closed mutable state with TC39 #private fields (mirrors Phase 1 release.ts pattern)"
    - "O(1) modular-write ring buffer (no Array.shift on the rAF path)"
    - "Constructor invariant guarding a downstream throw (windowSize%128===0 prevents pitchy findPitch length-throw)"
key-files:
  created:
    - src/audio/pitch/ring-buffer.ts
    - src/audio/pitch/pitch-utils.ts
    - tests/ring-buffer.test.ts
    - tests/pitch-utils.test.ts
  modified:
    - package.json
    - package-lock.json
decisions:
  - "snapshotInto returns false (no-op) when not full — chosen over throw; the engine checks isFull() first, making this belt-and-suspenders"
  - "RingBuffer constructor THROWS on non-multiple-of-128 windowSize — Pitfall 2 prevention at construction rather than as a runtime findPitch throw"
  - "centsOffNearest / centsOffTarget return NaN for non-positive input (documented, asserted) rather than throwing"
  - "frequencyToNoteName does NOT throw on f0<=0 — guarded callers may pass a placeholder; result is meaningless but the call is safe"
  - "Locked pitchy to exact 4.1.0 (not ^4.1.0 as npm wrote) per T-02-01-SC tamper mitigation"
metrics:
  duration: 6 min
  completed: 2026-06-30T15:17:37Z
  tasks: 2
  files: 6
requirements: [AUDIO-03]
status: complete
---

# Phase 02 Plan 01: RingBuffer + pitch-utils + pitchy install Summary

Built the two zero-dependency pure-fn leaf modules the Phase 2 MPM detector (Plan 02) and its SC2 validation corpus build on — a fixed-capacity O(1) Float32 ring buffer that feeds pitchy an exact-length 2048-sample window, and a pure frequency-domain math module (cents / octave-error scorer / note-name). Installed pitchy@4.1.0 as the first runtime dependency, legitimacy already verified in RESEARCH.

## What Was Built

### `src/audio/pitch/ring-buffer.ts` — `export class RingBuffer`

Fixed-capacity Float32 ring buffer backed by TC39 `#private` fields (`#buf`, `#write`, `#filled`). API the Plan 02 engine imports:

| Method | Signature | Contract |
|--------|-----------|----------|
| `constructor` | `(windowSize: number)` | Throws unless `windowSize` is a positive multiple of 128 (Pitfall 2 guard at construction). |
| `append` | `(samples: Float32Array): void` | O(1) modular-write append. Handles wrap with two `set` calls. Empty input = no-op (rms.ts precedent). |
| `isFull` | `(): boolean` | True once `#filled >= windowSize`. |
| `length` | `(): number` | Valid sample count, clamped to `[0, windowSize]`. |
| `snapshotInto` | `(target: Float32Array): boolean` | Writes the live window in READ order (oldest-first) when full — `target` ends up exactly `windowSize` long, chronological. Returns false (no-op) when not full. |
| `clear` | `(): void` | Resets indices; backing Float32Array is reused (not reallocated) — wired to releaseMic in Plan 02. |

Zero npm imports, zero relative imports. The exact-windowSize chronological snapshot makes `pitchy.PitchDetector.findPitch`'s length-throw (RESEARCH §Pitfall 2) impossible by construction.

### `src/audio/pitch/pitch-utils.ts` — pure frequency-domain math

Module-local `const A4 = 440`. Four exports the Plan 02 corpus test imports:

| Function | Contract |
|----------|----------|
| `centsOffNearest(f0)` | Cents from nearest ET semitone, `∈ (-50, +50]`. NaN for `f0 <= 0`. |
| `centsOffTarget(f0, target)` | `1200 * log2(f0/target)`; can exceed ±50. NaN for non-positive inputs. |
| `isOctaveError(detected, truth, tol=0.02)` | SC2 scorer: true iff `detected ≈ 2*truth` OR `0.5*truth` within `tol`. Correct-or-gross returns false. |
| `frequencyToNoteName(f0)` | `'A4'`, `'C4'`, `'F#5'` via MIDI rounding. Does not throw on `f0<=0`. |

Zero npm imports, zero relative imports, no sample rate anywhere (CF-03 is N/A — these fns are purely frequency-domain).

### Tests

- `tests/ring-buffer.test.ts` — 16 cases: constructor invariant (throws on non-multiple-of-128), fill progression, exact-windowSize chronological snapshot, O(1) wraparound (oldest frame dropped, frames stay in order), boundary-spanning append, empty-input no-op, clear() reuse.
- `tests/pitch-utils.test.ts` — 22 cases: SC2 2x/0.5x/correct/gross classification matrix, default-vs-explicit tol, cents bounded-range invariant sweep, NaN-on-non-positive edge, note-name derivation against A4=440 / C4=261.63 / C5=523.25 / A5=880 / A3=220 / A#4=466.16.

### Dependency

`pitchy@4.1.0` (exact pin) under `dependencies` — the FIRST runtime dependency. Transitive: `fft.js@^4.0.4`. Verified: `PitchDetector.forFloat32Array(2048)` resolves and returns a `PitchDetector`. Legitimacy already verified in RESEARCH §Package Legitimacy Audit (real repo `ianprime0509/pitchy`, no postinstall, ~14.5k DL/wk) — no `checkpoint:human-verify` was required.

## Verification

All plan-level verification commands run green:

- `npm test -- ring-buffer` → 16 passed (exit 0).
- `npm test -- pitch-utils` → 22 passed (exit 0).
- `npm test` (full suite) → 82 passed | 5 skipped | 0 failed (exit 0). No Phase 1 regressions; the 5 skips are the pre-existing AudioWorklet OfflineAudioContext tests.
- `npx tsc --noEmit` → exit 0 (new files pass strict + noUnusedLocals + isolatedModules).
- `node --input-type=module -e "import('pitchy').then(...)"` → `PitchDetector` is a function; `forFloat32Array(2048)` returns a `PitchDetector`.

Acceptance-criteria greps: ring-buffer has 5 method signatures (≥4), 20 `#private` field uses (≥1), 0 npm imports; pitch-utils exports exactly 4 functions, 0 imports, 0 sample-rate references; package.json has `"pitchy": "4.1.0"` under `dependencies`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 2 - Threat mitigation] Locked pitchy to exact 4.1.0 (not ^4.1.0)**
- **Found during:** Task 1, Step 1 (install).
- **Issue:** `npm install pitchy@4.1.0` wrote `"pitchy": "^4.1.0"` to package.json. The plan's threat model (T-02-01-SC) explicitly requires an exact pin ("Lock to exact 4.1.0 (not ^4.1.0) in package.json") to prevent silent drift to a tampered/minor-bump release.
- **Fix:** Edited package.json to `"pitchy": "4.1.0"` and re-ran `npm install` so package-lock.json reflects the exact pin.
- **Files modified:** package.json, package-lock.json.
- **Commit:** f17966a (same Task 1 commit).

**2. [Rule 1 - Bug] Removed unused `remainder` local in ring-buffer.ts**
- **Found during:** Task 1, Step 3 (verification). `npx tsc --noEmit` flagged `TS6133: 'remainder' is declared but its value is never read` under the project's `noUnusedLocals` strict setting.
- **Issue:** The wrap-branch computed `const remainder = n - head` but used `subarray(head, n)` directly, leaving `remainder` unused.
- **Fix:** Removed the unused local; the two `set` calls remain correct.
- **Files modified:** src/audio/pitch/ring-buffer.ts.
- **Commit:** f17966a (folded into the same Task 1 commit before the TDD cycle was declared complete).

No other deviations. The `snapshotInto` not-full contract (return false, no-op) and the constructor-throws-on-bad-windowSize behavior were explicit `<behavior>` choices named in the plan, not deviations.

## Threat Flags

None. The plan's threat model covered all new surface: T-02-01-SC (mitigated via exact pin + pre-verified legitimacy), T-02-02 (mitigated via O(1) append + construction invariant), T-02-03 (accept — neither module logs; frequency math never touches raw audio). No new network, storage, auth, or trust-boundary surface was introduced beyond what the plan modeled.

## Known Stubs

None. Both modules are fully implemented; every export has a green test and feeds the Plan 02 engine / corpus with no placeholder data.

## Self-Check: PASSED

- src/audio/pitch/ring-buffer.ts — FOUND
- src/audio/pitch/pitch-utils.ts — FOUND
- tests/ring-buffer.test.ts — FOUND
- tests/pitch-utils.test.ts — FOUND
- f17966a — FOUND (feat(02-01): add RingBuffer + install pitchy@4.1.0)
- a59b85b — FOUND (feat(02-01): add pitch-utils pure-fn cents/octave/note-name math)
