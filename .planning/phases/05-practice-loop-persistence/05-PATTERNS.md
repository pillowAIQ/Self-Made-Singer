# Phase 5: 练习闭环与持久化（Practice Loop + Persistence）- Pattern Map

**Mapped:** 2026-07-05
**Files analyzed:** 5 (2 new, 2 modify, 1 conditional modify)
**Analogs found:** 5 / 5 (every new file has a strong in-repo analog)

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|-------------------|------|-----------|----------------|---------------|
| **NEW** `src/persistence/practice-store.ts` | service (pure-fn + stateful class) + storage adapter | file-I/O (localStorage) + in-memory cache | `src/exercise/scoring-strategy.ts` (stateful class + pure-fn helpers + TC99 `#` private fields + reset lifecycle) | **exact** (role + lifecycle shape; only the I/O surface differs) |
| **NEW** `tests/practice-store.test.ts` | unit test | request-response (pure-fn in/out assertions) | `tests/scoring-strategy.test.ts` (vitest node env + describe/it + decision numbers in titles) | **exact** |
| **MODIFY** `src/main.ts` — `isFinished` branch (insert persist + D-02 reset) | controller (rAF tick) integration | event-driven (one-shot per practice) | `src/main.ts:365-383` itself (the exact block being extended) | **exact** (in-place edit) |
| **MODIFY** `src/main.ts` — `wireUi`/DOMContentLoaded (insert load) | controller bootstrap | request-response (load-time) | `src/main.ts:940-989` itself + `installSecureContextGate` ordering precedent | **exact** (in-place edit) |
| **MODIFY** `src/main.ts` — add `resetPracticeToggleToFreeMode(els)` | controller helper (DOM reset) | request-response | `src/main.ts:855-859 resetPracticeToggleToIdle` + `673-677 resetReferenceToggleToIdle` | **exact** (the reset* family the new fn joins) |
| **POSSIBLY MODIFY** `index.html` — `#last-result` slot (only if planner enables D-06) | DOM template | n/a | `index.html:98-105 #practice-controls` block + `#score-display` slot pattern | **exact** (extend the same control block) |

---

## Pattern Assignments

### 1. `src/persistence/practice-store.ts` (service, file-I/O + in-memory cache)

**Primary analog:** `src/exercise/scoring-strategy.ts` (full read above — 215 lines)
**Why:** practice-store is a stateful class (module-level cache + reset/append lifecycle) plus pure-fn helpers (prune, migrate, schema-validate) plus a `try/catch` I/O boundary. `AccuracyScorer` is the closest in-repo shape: TC99 `#` private fields, `reset()` lifecycle with idempotency guarantee, JSDoc that references decisions and Pitfalls, single-responsibility writers. The only structural difference is *where state lives* — scorer state is per-instance; store state is module-level cache backed by localStorage.

**Module-head comment pattern** (mirror `scoring-strategy.ts:1-43`):
```
// src/persistence/practice-store.ts
//
// Phase 5 PERS-01 / PERS-02 / SC4 — practice-result persistence. Wraps a
// localStorage-backed append-only record store with a module-level in-memory
// cache. NO imports from src/audio/* (SC4 — persistence layer is zero-coupled
// from the audio frame path).
//
// Design honored (see 05-CONTEXT.md):
//   - D-07: record shape = { target, score, durationSec, timestamp,
//     schemaVersion }. `score` and `target` reuse Phase 4 types verbatim.
//   - D-08: MAX_RECORDS=50 FIFO.
//   - D-09: '采样不足' results ARE stored; abort paths never enter this module.
//   - D-11: writes are NOT done here — caller wraps append() in queueMicrotask.
//   - D-13: every read/write wrapped in try/catch; failure is silent +
//     console.warn (mirror status.ts errorToStatusText graceful posture).
//
// Privacy (T-01-08 / T-03): records carry only derived data (Score four-field
// line format + Target + scalars). No raw audio, no PII — same posture as
// exercise/types.ts.
//
// Structural shape mirrors src/exercise/scoring-strategy.ts (stateful class
// + pure-fn helpers + TC99 # private fields + reset lifecycle).
```

**Imports pattern** (mirror `scoring-strategy.ts:40-42` — type-only imports, zero `src/audio/*`):
```typescript
import type { Score, Target } from '../exercise/types';
// FORBIDDEN: any import from '../audio/*' (SC4 — zero coupling to audio path).
```

**Exported constants pattern** (mirror `scoring-strategy.ts:44-73` — named, JSDoc'd, decision-tagged):
```typescript
/**
 * D-08 FIFO cap. ~5KB at ~100B/record. Exposed so the planner/user can tune.
 */
export const MAX_RECORDS = 50;
/**
 * D-07 / PERS-02 record-schema version. Bump when the record shape changes;
 * migrate() upgrades older records.
 */
export const RECORD_SCHEMA_VERSION = 1;
/**
 * PERS-02 envelope version. Bump when the *envelope* shape changes.
 */
export const ENVELOPE_VERSION = 1;
/**
 * D-13 localStorage key. `:v1` is human-debug aid; real versioning is via
 * ENVELOPE_VERSION inside the parsed value.
 */
export const STORAGE_KEY = 'sms:practice-records:v1';
```

**Stateful class + pure-fn helper split** (mirror `scoring-strategy.ts:128-214` — `AccuracyScorer` class + standalone `isInTune`/`classifyGrade` pure fns). Store should expose:
- Module-level mutable cache (NOT a class field — main.ts `practiceActive`/`wasCapturing` at `main.ts:166-199` is the in-repo precedent for module-level state).
- Pure fns: `prune(records, max)` and `migrate(envelope)` — independently unit-testable (the test analog below locks onto these).
- Stateful surface: `loadAll()` (read-through cache, try/catch) and `append(record)` (write-through cache + localStorage, try/catch).

**Lifecycle / reset pattern** (mirror `scoring-strategy.ts:166-172 reset()` + `exercise-mode.ts:200-211 reset()`):
```typescript
// scoring-strategy.ts:166-172 — the canonical "zero the state" pattern
reset(): void {
  this.#voicedFrames = 0;
  this.#inTuneFrames = 0;
}
```
The store SHOULD follow `releaseMicKeepCaptureFlag` T-02-07 ordering paragraph (`main.ts:599-625`): the CONTEXT author already decided the store holds NO runtime state needing reset on mic release (append-only + module-level cache), so the store does NOT need a `reset()` — but if the planner disagrees, the reset must run BEFORE `state = createIdleState()`.

**try/catch graceful-degradation pattern** (mirror `status.ts:38-48 errorToStatusText` + `reference-tone.ts:225-230 swallow` posture):
```typescript
// status.ts:38-48 — map error → user-facing Chinese string, fall through to generic
export function errorToStatusText(error: unknown): string {
  if (error instanceof DOMException) { /* ... */ }
  return STATUS_GENERIC_ERROR;
}
// reference-tone.ts:225-230 — silent catch on best-effort cleanup
try {
  osc.disconnect();
  gain.disconnect();
} catch {
  // Already disconnected — idempotent (mirrors release.ts partial-failure policy).
}
```
Store's `loadAll()` / `append()` should each wrap the entire body in `try { ... } catch (e) { console.warn('practice-store: ...', e); return fallback; }`. SSR/private-mode/QuotaExceededError must never throw to the caller.

**Versioned envelope pattern** (PERS-02 — no exact in-repo analog; closest is the existing `RECORD_SCHEMA_VERSION` constant pattern in scoring-strategy.ts):
```typescript
// D-07 / PERS-02 — record & envelope shapes. The JSDoc style mirrors
// types.ts:42-97 (interface + field-by-field readonly + decision-tag).
export interface PracticeRecord {
  readonly target: Target;          // D-07 — Phase 4 Target verbatim
  readonly score: Score;            // D-07 — Phase 4 Score four fields verbatim
  readonly durationSec: number;     // D-07 — DEFAULT_DURATION_SEC=10 source
  readonly timestamp: number;       // D-07 — Date.now() at isFinished
  readonly schemaVersion: number;   // D-07/PERS-02 — RECORD_SCHEMA_VERSION
}
export interface PracticeRecordsEnvelope {
  readonly version: number;                  // PERS-02 envelope version
  readonly records: readonly PracticeRecord[];
}
```

**Pure-fn signature precedent** (mirror `classifyGrade(accuracy, voicedFrames, minVoiced)` at `scoring-strategy.ts:203-214` — all inputs as parameters, all outputs as return value, no I/O):
```typescript
export function prune(
  records: readonly PracticeRecord[],
  max: number,
): PracticeRecord[] { /* slice the oldest beyond `max` by timestamp */ }

export function migrate(envelope: unknown): PracticeRecordsEnvelope | null {
  // null return = unparseable; caller (loadAll) falls back to empty store
}
```

---

### 2. `tests/practice-store.test.ts` (unit test)

**Primary analog:** `tests/scoring-strategy.test.ts` (full read above — 161 lines)
**Why:** Same runner (`vitest run` per `package.json:11`), same environment (`// @vitest-environment node` per `vitest.config.ts:7-13`), same describe/it-with-decision-numbers style, same module-head comment block. The store's pure fns (`prune`, `migrate`) and the cache-miss/hit paths of `loadAll`/`append` are pure-fn-testable exactly like `classifyGrade`/`AccuracyScorer`.

**File header pattern** (mirror `tests/scoring-strategy.test.ts:1-20`):
```typescript
// @vitest-environment node
//
// tests/practice-store.test.ts — Phase 5 PERS-01 / PERS-02 store tests.
// D-08 (MAX_RECORDS=50 FIFO prune), D-13 (try/catch graceful degradation),
// PERS-02 (migrate + envelope version) coverage.
//
// Test shape mirrors tests/scoring-strategy.test.ts (boundary-value
// describe/it with decision numbers in titles + stateful-class lifecycle).
// localStorage is mocked via vi.stubGlobal('localStorage', ...) — see the
// "no jsdom needed" note in tests/score-display.test.ts:12-15.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { prune, migrate, loadAll, append, MAX_RECORDS } from '../src/persistence/practice-store';
import type { PracticeRecord } from '../src/persistence/practice-store';
import type { Score, Target } from '../src/exercise/types';
```

**Decision-number-in-test-title pattern** (mirror `tests/scoring-strategy.test.ts:67-98`):
```typescript
describe('prune — D-08 MAX_RECORDS=50 FIFO', () => {
  it('prune([], 50) === [] (empty stays empty)', () => { ... });
  it('prune of 50 records keeps all 50 (boundary inclusive at the cap)', () => { ... });
  it('prune of 51 records drops the OLDEST by timestamp (FIFO)', () => { ... });
});
describe('migrate — PERS-02 schema forward-compat', () => {
  it('migrate({version:1, records:[...]}) returns the records unchanged at v1', () => { ... });
  it('migrate(null) === null (unparseable → null)', () => { ... });
  it('migrate({version:999, records:[]}) === null (future version → null, graceful)', () => { ... });
});
```

**Stub-factory pattern** (mirror `tests/score-display.test.ts:33-44 makeEl` + `makeScore` + `tests/scoring-strategy.test.ts:35-39 makePitchResult`):
```typescript
// tests/scoring-strategy.test.ts:35-37
function makePitchResult(pitch: number, time = 0, clarity = 0.95): PitchResult {
  return { pitch, clarity, time };
}
const A4_TARGET: Target = { hz: 440, label: 'A4' };
```
For the store test:
```typescript
function makeRecord(overrides: Partial<PracticeRecord> = {}): PracticeRecord {
  return {
    target: { hz: 440, label: 'A4' },
    score: { accuracy: 0.8, grade: '良好', voicedFrames: 100, inTuneFrames: 80 },
    durationSec: 10,
    timestamp: Date.now(),
    schemaVersion: 1,
    ...overrides,
  };
}
```

**localStorage mock pattern** (no exact analog — every existing test is pure-fn or DOM-stub; this is the one place Phase 5 needs a new pattern). Suggested:
```typescript
beforeEach(() => {
  // Minimal localStorage stub — only the surface practice-store uses.
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
    clear: () => store.clear(),
  });
});
```
For the D-13 graceful-degradation cases, the stub's `setItem` throws `QuotaExceededError` to verify the store never rethrows.

**T-03-04-style "“forbidden property never assigned” assertion** (mirror `tests/score-display.test.ts:126-148` — applies IF D-06 last-result echo is enabled; otherwise not needed for store tests).

---

### 3. MODIFY `src/main.ts` — `isFinished` branch (insert persist + D-02 reset)

**Primary analog:** the existing block itself — `src/main.ts:362-383`. The planner extends THIS block, no other file.

**Current code (the exact text to extend)** — `main.ts:362-383`:
```typescript
    // Phase 4 EXER-02 (Pitfall 4 — getResult BEFORE reset; D-08 return to free
    // mode; D-03 re-enable reference controls; open-decision 1 clear target
    // line). Polled every tick; fires exactly once at the 10s boundary.
    if (practiceActive && exerciseMode && exerciseMode.isFinished(nowTime)) {
      // Pitfall 4: read the frozen score BEFORE zeroing the state — a
      // reset-then-getResult sequence would read 0/采样不足 and freeze the
      // wrong value (T-04-07 / SC3 regression).
      const finalScore = exerciseMode.getResult();
      exerciseMode.reset();
      // D-08 / open-decision 1 — clear the dashed target line back to neutral
      // gray (mirror referenceTone.onTargetChange(null)).
      pitchCurve.setTarget(null);
      // D-03 — re-enable the reference toggle + note-selector buttons (they
      // were disabled by startPractice's disableReferenceControls).
      enableReferenceControls(els);
      // D-08 — freeze the display + flip the countdown slot to '完成'.
      scoreDisplay.setFinal(finalScore);
      // D-08 — return to free mode: the rAF tick stops writing the display
      // until the next startPractice. The mic stays ON; the curve keeps
      // scrolling (the user can click 开始练习 again to re-practice the same A4).
      practiceActive = false;
    }
```

**Insertion pattern (D-04 / D-10 / D-11)** — between the `getResult()` call (line 369) and `exerciseMode.reset()` (line 370) is the ONLY correct persist point. Pitfall 4 (JSDoc at `exercise-mode.ts:99-106` and `score-display.ts:121-134`) makes the ordering non-negotiable:
```typescript
const finalScore = exerciseMode.getResult();        // line 369 — frozen score
// === Phase 5 INSERT: persist (D-04/D-10/D-11) ===
// D-11 — microtask-deferred so the setItem NEVER runs inside this rAF tick
// (off-tick; SC4 belt-and-suspenders — the isFinished branch already sits
// outside the per-frame while-drain).
queueMicrotask(() => {
  appendPracticeRecord({
    target: { hz: A4_HZ, label: 'A4' },            // CF-01 + D-07
    score: finalScore,                              // CF-02 verbatim
    durationSec: exerciseModeDuration,              // D-07 + main.ts:199
    timestamp: Date.now(),                          // D-07
    schemaVersion: RECORD_SCHEMA_VERSION,           // PERS-02
  });
});
// === end Phase 5 INSERT ===
exerciseMode.reset();                               // line 370
```
`A4_HZ` is already imported (`main.ts:50`); `exerciseModeDuration` already exists (`main.ts:199`); only the store import + `RECORD_SCHEMA_VERSION` are new.

**D-02 reset insert pattern** — AFTER `scoreDisplay.setFinal(finalScore)` (line 378) and BEFORE `practiceActive = false` (line 382):
```typescript
scoreDisplay.setFinal(finalScore);                  // line 378
// === Phase 5 INSERT: D-02 reset #practice-toggle to free-mode ===
resetPracticeToggleToFreeMode(els);                 // new helper (see §5 below)
// === end Phase 5 INSERT ===
practiceActive = false;                             // line 382
```
The reset MUST run before `practiceActive = false` so a single setAttribute sequence is consistent — but functionally the order is not load-bearing (DOM state, not gate state).

---

### 4. MODIFY `src/main.ts` — `wireUi` / DOMContentLoaded (insert load-once)

**Primary analog:** the existing `wireUi` itself — `main.ts:940-989`. The planner inserts ONE line after `installSecureContextGate()`.

**Current code (the exact anchor)** — `main.ts:940-949`:
```typescript
function wireUi(): void {
  // D-03 / AUDIO-05: install the load-time secure-context gate BEFORE any
  // mic-related handler is attached. ...
  installSecureContextGate();

  const els = getElements();
  const levelBar = new LevelBar(els.fill);
  // ...
```

**D-12 insert pattern** — between `installSecureContextGate()` (line 947) and `const els = getElements()` (line 949):
```typescript
installSecureContextGate();
// === Phase 5 INSERT: D-12 load-once from localStorage (BEFORE mic handlers) ===
// try/catch lives inside loadAll(); failure is silent + console.warn (D-13).
loadAllPracticeRecords();
// === end Phase 5 INSERT ===
const els = getElements();
```
Reads happen ONCE per page load; the cache serves all future reads. NO reads happen on any audio-frame path (SC4).

---

### 5. MODIFY `src/main.ts` — add `resetPracticeToggleToFreeMode(els)`

**Primary analog:** `src/main.ts:855-859 resetPracticeToggleToIdle` + `src/main.ts:673-677 resetReferenceToggleToIdle` (the existing reset* family the new fn joins).

**Current code (the exact sibling to mirror)** — `main.ts:842-859`:
```typescript
/**
 * Phase 4 EXER-02 — reset the practice-toggle UI to the idle appearance:
 * disabled (the mic is off, so no AudioContext — no practice can start), label
 * reverted to 开始练习, aria-pressed false. ...
 */
function resetPracticeToggleToIdle(els: ReturnType<typeof getElements>): void {
  els.practiceToggle.disabled = true;
  els.practiceToggle.setAttribute('aria-pressed', 'false');
  els.practiceToggle.textContent = PRACTICE_TOGGLE_START_LABEL;
}
```

**D-02 new helper (the ONLY structural difference: disabled=false instead of true)** — mirror the JSDoc + signature + 3-line body:
```typescript
/**
 * Phase 5 LOOP-01 / D-02 — reset the practice-toggle UI to the FREE-MODE
 * appearance: ENABLED (mic is still ON — AudioContext alive), label reverted
 * to 开始练习, aria-pressed false. Distinct from {@link resetPracticeToggleToIdle}
 * which disables (mic-off assumption). Called from the isFinished branch AFTER
 * scoreDisplay.setFinal + the persist microtask, BEFORE practiceActive = false.
 *
 * Without this reset the button stays `disabled` + 「结束练习」 after a normal
 * 10s finish (the Phase 4 gap that breaks one-tap re-practice — see
 * 05-CONTEXT.md D-02 侦察发现·必须修). After this reset, a single tap on
 * 「开始练习」 routes through wireExerciseControls → startPractice → new 10s
 * A4 practice (LOOP-01 one-tap re-practice).
 */
function resetPracticeToggleToFreeMode(els: ReturnType<typeof getElements>): void {
  els.practiceToggle.disabled = false;                                  // ← ONLY diff from idle
  els.practiceToggle.setAttribute('aria-pressed', 'false');
  els.practiceToggle.textContent = PRACTICE_TOGGLE_START_LABEL;
}
```
The three DOM writes (disabled / aria-pressed / textContent) exactly match the sibling pattern; only the boolean flips. The `textContent = PRACTICE_TOGGLE_START_LABEL` reuses the existing constant (`main.ts:78`).

---

### 6. POSSIBLY MODIFY `index.html` — `#last-result` slot (only if planner enables D-06)

**Primary analog:** `index.html:98-105` — the existing `#practice-controls` / `#score-display` block. Default decision is D-05 (do NOT enable); planner may enable D-06 only if SC2 real-device sign-off needs it.

**Current code (the block to extend)** — `index.html:98-105`:
```html
<div id="practice-controls" class="practice-controls" role="group" aria-label="练习控制">
  <button id="practice-toggle" type="button" aria-pressed="false" disabled>开始练习</button>
  <div id="score-display" class="score-display" role="status" aria-live="polite">
    <span class="score-display__accuracy">准确率：<span id="score-accuracy">—</span></span>
    <span class="score-display__grade" id="score-grade">—</span>
    <span class="score-display__countdown" id="practice-countdown">—</span>
  </div>
</div>
```

**D-06 insert pattern (gated on planner decision)** — append a single line inside `#practice-controls`, mirroring the `#score-display` slot id convention:
```html
<!-- Phase 5 D-06 (conditional) — single-slot "last result" echo. textContent-only
     writer in main.ts (mirror ScoreDisplay T-03-04); populated from
     practice-store.loadAll()[last] on DOMContentLoaded. NEVER a list, NEVER
     analytics, NEVER gamification — HIST-01 boundary. -->
<p class="last-result" role="status" aria-live="polite">
  <span class="last-result__label">上次成绩：</span><span id="last-result">—</span>
</p>
```
And the corresponding `getElements()` extension mirrors `main.ts:209-216` exactly (add a typed field + null check inside the existing `if (...)` chain at `main.ts:229-241`). The display class (if introduced) follows `ScoreDisplay` (`src/ui/score-display.ts:74-151`) verbatim: TC99 `#el` field, textContent-only writer, `reset()` to PLACEHOLDER.

---

## Shared Patterns

### A. Module-head comment style (every Phase 5 file)
**Source:** every existing `src/**/*.ts` file (canonical at `scoring-strategy.ts:1-43`, `exercise-mode.ts:1-47`, `score-display.ts:1-44`).
**Apply to:** `practice-store.ts`, the new test file, and the new helper in `main.ts`.
The pattern is: 1-line path header → 1-paragraph purpose → bullet list of decisions honored (`D-XX:`) → privacy posture paragraph → "Structural shape mirrors ..." paragraph. **All five elements appear in every existing module**; missing any triggers a Phase 4 grep-gate regression (per ROADMAP "all 4 Pitfall grep gates green").

### B. TC99 `#` private fields + readonly
**Source:** `scoring-strategy.ts:128-143` (`#voicedFrames`, `#inTuneFrames`, `readonly #minVoiced`), `score-display.ts:75-80`, `exercise-mode.ts:139-144`, `target-provider.ts:84-85`.
**Apply to:** any class-shaped code in `practice-store.ts` (if the planner wraps state in a class) and any D-06 last-result display class.
```typescript
readonly #accuracyEl: HTMLElement;   // score-display.ts:76
#voicedFrames = 0;                    // scoring-strategy.ts:130
```

### C. textContent-only DOM writers (T-03-04 XSS defense)
**Source:** `score-display.ts:31-44, 103-150`, `pitch-readout.ts`, `status.ts:21-23`, `main.ts:751-758`.
**Apply to:** any D-06 last-result display class. The convention is enforced by the `makeEl()` stub that omits `innerHTML`/`insertAdjacentHTML`/`outerHTML` and a describe-block that asserts those properties never appear (`tests/score-display.test.ts:126-148`).
```typescript
// status.ts:21-23 — the simplest form of the pattern
export function setStatus(element: HTMLElement, text: string): void {
  element.textContent = text;
}
```

### D. Pitfall 4 ordering (getResult-before-reset)
**Source:** `exercise-mode.ts:99-106 getResult JSDoc`, `score-display.ts:121-134 setFinal JSDoc`, `main.ts:365-369` (the comment + the `const finalScore = exerciseMode.getResult();` line that MUST precede `exerciseMode.reset()`).
**Apply to:** the Phase 5 persist insertion inside the `isFinished` branch — the `appendPracticeRecord(...)` call MUST read `finalScore` (captured before `reset()`), never call `getResult()` itself after reset. Re-state Pitfall 4 in the new code's comment.

### E. T-02-07 reset ordering (BEFORE createIdleState)
**Source:** `main.ts:599-650` (the long block comment explains why every `state.x?.reset()` call must run BEFORE `state = createIdleState()`).
**Apply to:** the Phase 5 decision that the store needs NO reset hook in `releaseMicKeepCaptureFlag` (CONTEXT.md `<code_context>` Integration Points line 3 — "store 倾向不持有需 reset 的运行态"). If the planner adds runtime state to the store, the reset MUST be inserted into `releaseMicKeepCaptureFlag` between `state.scoreDisplay?.reset();` (`main.ts:626`) and `state.engine?.reset();` (`main.ts:635`), following the same pattern.

### F. Chinese UI strings (CF-08)
**Source:** `status.ts:14-32` (`就绪` / `采集中...` / `已停止` / `麦克风权限被拒绝`), `main.ts:65-101` (`开始` / `停止` / `播放参考音` / `开始练习` / `结束练习` / `请先开始采集再练习`).
**Apply to:** any user-visible string in D-06 last-result echo (e.g. `上次成绩：` prefix), and any D-13 graceful-degradation status message. Numbers / Hz / `%` stay language-neutral.
```typescript
// main.ts:78,90 — the named-constant pattern (NOT inline string literals)
const PRACTICE_TOGGLE_START_LABEL = '开始练习';
const STATUS_PRACTICE_NEEDS_MIC = '请先开始采集再练习';
```

### G. try/catch graceful degradation (D-13)
**Source:** `status.ts:38-48 errorToStatusText`, `reference-tone.ts:225-230` (silent disconnect catch), `main.ts:561-583` (catch path that resets every component).
**Apply to:** every `localStorage.getItem` / `setItem` call in `practice-store.ts`. The store is the primary D-13 surface in Phase 5; SSR/private-mode/QuotaExceededError must never propagate to the caller.

### H. Decision-tagged JSDoc + Pitfall references
**Source:** every Phase 1-4 module — e.g. `scoring-strategy.ts:50-73` (every constant references its decision), `exercise-mode.ts:67-115` (every interface method references Pitfall 1/4/8/9 and decision numbers).
**Apply to:** every exported symbol in `practice-store.ts`. The test file titles follow the same pattern (`tests/scoring-strategy.test.ts:42-98`).

---

## No Analog Found

| File | Role | Data Flow | Reason |
|------|------|-----------|--------|
| _none_ | — | — | Every Phase 5 file has at least an exact role-match analog. The two genuinely new patterns (localStorage I/O mocking in tests, versioned envelope migration) are minor extensions of existing patterns (`status.ts` graceful catch + `RECORD_SCHEMA_VERSION` constant convention), not greenfield. |

---

## Metadata

**Analog search scope:**
- `src/**/*.ts` (28 files) — full read of the 6 priority files (types, score-display, scoring-strategy, exercise-mode, reference-tone, status), targeted reads of `main.ts` (990 lines, 7 non-overlapping sections), `target-provider.ts`.
- `tests/**/*.test.ts` (20 files) — full read of `scoring-strategy.test.ts` + `score-display.test.ts` as the two strongest test-pattern analogs; directory listing of all 20 test files confirms `tests/<module>.test.ts` flat-file naming.
- `vitest.config.ts`, `package.json`, `index.html` — full read.

**Files scanned:** 11 fully + 7 targeted sections of `main.ts`.
**Pattern extraction date:** 2026-07-05.
**Test runner:** `vitest run` (`package.json:11`), default env `node` (`vitest.config.ts:9`), include `tests/**/*.test.ts` (`vitest.config.ts:10`).
