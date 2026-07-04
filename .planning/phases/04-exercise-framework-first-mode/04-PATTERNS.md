# Phase 4: 练习框架与首个模式（Exercise Framework + First Mode）- Pattern Map

**Mapped:** 2026-07-04
**Files analyzed:** 11（9 NEW + 2 MODIFIED）
**Analogs found:** 11 / 11（全部命中；其中 4 exact、7 role-match）

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|-------------------|------|-----------|----------------|---------------|
| `src/exercise/types.ts` (NEW) | model (共享类型) | — (静态类型，无 flow) | `src/audio/frame-types.ts` | exact（interface + JSDoc + 模块头注释风格） |
| `src/exercise/target-provider.ts` (NEW) | provider (pull 接口 + 单实现) | request-response（`getTarget(time) → Target\|null`） | `src/audio/pitch/pitch-utils.ts` + `src/audio/frame-types.ts` | role-match（纯函数/接口模块模板） |
| `src/exercise/scoring-strategy.ts` (NEW) | service (流式评分接口 + 类) + utility (纯函数) | streaming（`onResult` 每帧增量）+ transform（counts → accuracy） | `src/audio/pitch/pitch-engine.ts`（有状态类 + onResult + reset）+ `src/ui/feedback-color.ts`（纯函数 + 中文 label + ±10 边界） | exact（两类对位：类 ↔ engine；纯函数 ↔ feedback-color） |
| `src/exercise/exercise-mode.ts` (NEW) | service (状态机接口 + 类) | event-driven（rAF tick 驱动 + 状态机） | `src/audio/pitch/pitch-engine.ts` + `src/ui/reference-tone.ts` | exact（有状态对象 + 生命周期 reset + 幂等 guard） |
| `src/ui/score-display.ts` (NEW) | component (DOM 驱动显示类) | streaming（每 rAF tick 写入 DOM） | `src/ui/pitch-readout.ts` + `src/ui/level-bar.ts` | exact（constructor 存元素 + writer + reset + PLACEHOLDER + textContent-only） |
| `tests/target-provider.test.ts` (NEW) | test | — | `tests/pitch-utils.test.ts`（纯函数边界） | role-match |
| `tests/scoring-strategy.test.ts` (NEW) | test | — | `tests/feedback-color.test.ts`（纯函数边界）+ `tests/reference-tone.test.ts`（有状态类 + 接口契约） | exact（两类对位） |
| `tests/exercise-mode.test.ts` (NEW) | test | — | `tests/reference-tone.test.ts`（有状态类状态机 + 重置 + 幂等） | exact |
| `tests/score-display.test.ts` (NEW) | test | — | `tests/pitch-readout.test.ts`（DOM 类 + makeEl stub + textContent 断言） | exact |
| `src/main.ts` (MODIFIED) | controller (集成点) | request-response + streaming（rAF tick + onResult 链） | `src/main.ts` 自身（被修改的函数即模拟源）+ `wireReferenceToneControls` / `resetReferenceToggleToIdle` | exact（自镜像：复刻既有约定） |
| `index.html` (MODIFIED) | config (DOM 结构) | — | `index.html` 现有 `#reference-tone-controls` block | exact（同模式追加） |

---

## Pattern Assignments

### `src/exercise/types.ts`（model，静态类型）

**Analog:** `src/audio/frame-types.ts`

**模块头注释约定**（frame-types.ts:1-11）：每个新文件以「路径注释 + 一段段说明本模块在管线中的角色 + 关键设计决策的引用（CONTEXT.md / RESEARCH.md 编号）」开篇。types.ts 应说明：Target / Score / Grade 是「ExerciseMode ↔ TargetProvider ↔ ScoringStrategy ↔ ScoreDisplay 之间的内部线格式」。

**接口 + JSDoc 模式**（frame-types.ts:12-20）—— 复刻到 `Target` / `Score`：
```typescript
// frame-types.ts:12-20
export interface FrameMessage {
  type: 'frame';
  /** mono PCM samples for one render quantum (128 at 44.1/48kHz) */
  samples: Float32Array;
  /** AudioWorkletGlobalScope.currentTime at the quantum this frame came from */
  time: number;
  /** ctx.sampleRate read at AudioContext construction (never hardcoded — CF-04) */
  sampleRate: number;
}
```

**约定（Convention to follow）:**
- 每个字段必须配 JSDoc `/** ... */`，引用对应的 D-XX 或 CF-XX 编号（如「hz 是评分唯一所需；label 仅供 UI 显示」）。
- `readonly` 字段标识不可变（CF-02 风格——PitchResult 字段虽未标 readonly，但 Phase 4 RESEARCH §Code Examples 全部用 `readonly hz: number`，遵循 RESEARCH 推荐）。
- 文件内不放运行时逻辑——types.ts 只导出 `interface` / `type`（frame-types.ts 同时含 `isFrameMessage` 类型守卫，但那是「跨线程信任边界」特例；Phase 4 类型在进程内传递，无需 type guard）。

---

### `src/exercise/target-provider.ts`（provider，request-response pull）

**Analog:** `src/audio/pitch/pitch-utils.ts`（纯函数/零依赖模块模板）+ `src/audio/frame-types.ts`（interface + 实现同文件）

**模块头模板**（pitch-utils.ts:1-14）—— 复刻「This module is intentionally dependency-free: zero npm imports, zero relative imports」段落，改为「zero npm imports, one relative import (./types)」。

**接口 JSDoc 模式**（pitch-engine.ts:62-91 `PitchDetectorEngineOptions`）—— 复刻到 `TargetProvider`：
```typescript
// pitch-engine.ts:62-91 (节选 — 接口 + 字段 JSDoc + 决策编号引用)
/**
 * Construction options for {@link PitchDetectorEngine}.
 *
 * `sampleRate` is REQUIRED (CF-03 — never hardcode; source it from
 * `handle.sampleRate` in main.ts). `windowSize` and `clarityThreshold` have
 * Phase-2-blessed defaults (D-08 / D-03) and exist for calibration spikes.
 */
export interface PitchDetectorEngineOptions {
  /** ... 字段级 JSDoc ... */
  sampleRate: number;
  /** @param ... 默认值引用 ... */
  onResult: (r: PitchResult | null) => void;
}
```

**默认值常量 + 实现**（reference-tone.ts:29-30 + pitch-engine.ts:42-46）—— ConstantTargetProvider 镜像：
```typescript
// reference-tone.ts:29-30 — A4 常量定义模板（single source of truth 候选）
/** Reference tuning: A4 = 440Hz (ISO 16 standard). */
const A4_HZ = 440;

// pitch-engine.ts:42-46 — 默认常量 + JSDoc + 决策编号
/** Default analysis window size: 2048 samples = 16 AudioWorklet quanta (D-08). */
const DEFAULT_WINDOW_SIZE = 2048;
```

**约定（Convention to follow）:**
- 文件顶部：路径注释 → 段角色说明 → 引用 D-13 决策 → 「intentionally dependency-free」段落。
- 接口在前，实现类在后；接口每个方法配 `@param` / `@returns` JSDoc 并引用 CONTEXT 编号（D-13 pull 形状、与 `snapshotInto` 同构）。
- 实现类的 `#target` 字段用 TC39 `#` 私有字段（与 PitchDetectorEngine、ReferenceToneControl 一致），构造参数带默认值 `hz: number = 440`（pitch-engine.ts 风格：构造时 `?? DEFAULT_*`）。
- **A4_HZ 复用决策**：RESEARCH §Don't Hand-Roll 推荐「`reference-tone.ts` 的 `A4_HZ` 或新建 single source of truth」。Planner 选择：要么 import `A4_HZ`（注意它当前未 export——见 No Analog Found 备注），要么在 types.ts/target-provider.ts 新建一个并标注 single source of truth。

---

### `src/exercise/scoring-strategy.ts`（service + utility，streaming + transform）

**Analog 1（有状态类 + onResult + reset）:** `src/audio/pitch/pitch-engine.ts`

**类结构 + TC39 #私有字段模板**（pitch-engine.ts:109-131）—— `AccuracyScorer` 直接镜像：
```typescript
// pitch-engine.ts:109-131
export class PitchDetectorEngine {
  /** pitchy MPM detector — reused across every findPitch call (zero alloc). */
  readonly #detector: PitchDetector<Float32Array>;
  /** Fixed-capacity ring buffer backing the analysis window (Plan 01). */
  readonly #buffer: RingBuffer;
  // ... 每个字段配 JSDoc 注释 ...
  readonly #sampleRate: number;
  readonly #onResult: (r: PitchResult | null) => void;

  constructor(opts: PitchDetectorEngineOptions) {
    const windowSize = opts.windowSize ?? DEFAULT_WINDOW_SIZE; // D-08
    // ...
    this.#threshold = opts.clarityThreshold ?? DEFAULT_CLARITY_THRESHOLD; // D-03
    this.#sampleRate = opts.sampleRate; // CF-03 — sampleRate from opts, never a hardcoded constant
    this.#onResult = opts.onResult;
  }
```

**push/emit + 门控 + null 处理模板**（pitch-engine.ts:142-155）—— `onResult(r, target)` 镜像此模式：
```typescript
// pitch-engine.ts:142-155 — 关键的「单入口 + early return + 门控 + emit」结构
push(frame: FrameMessage): void {
  this.#buffer.append(frame.samples);
  if (!this.#buffer.isFull()) return; // only fire when ≥ windowSize present (D-02)
  // ...
  // D-03 gate + D-04 emit null below — NEVER hold the last voiced value.
  this.#onResult(clarity >= this.#threshold ? { pitch, clarity, time: frame.time } : null);
}
```

**reset 生命周期 + 模块尾注释**（pitch-engine.ts:157-167）—— `AccuracyScorer.reset()` 完全镜像：
```typescript
// pitch-engine.ts:157-167
/**
 * Reset the analysis state — clears the ring buffer so a stale 2048 window
 * cannot bleed into the next capture (T-02-07 / RESEARCH §Runtime State
 * Inventory). The detector + window Float32Array are REUSED (not nulled).
 *
 * Wired into EVERY release path in main.ts (Stop click, visibilitychange hide,
 * pagehide, beforeunload) via releaseMicKeepCaptureFlag.
 */
reset(): void {
  this.#buffer.clear();
}
```

**Analog 2（纯函数 + 中文 label + ±10 边界）:** `src/ui/feedback-color.ts`

**纯函数 + 边界常量 + 中文 label 模板**（feedback-color.ts:24-81）—— `isInTune` / `classifyGrade` 完全镜像：
```typescript
// feedback-color.ts:24-48 — 常量定义模板（每个常量独立 export + JSDoc + 决策编号 + Tailwind 出处）
/**
 * In-tune color (准): green. Used when |cents| <= 10 (D-06 boundary inclusive).
 * Tailwind green-500.
 */
export const COLOR_IN_TUNE = '#22c55e';

// feedback-color.ts:63-66 — 纯函数 + ±10 inclusive 边界 + 决策编号
/**
 * Map a cents deviation to one of the three D-06-locked feedback colors.
 *
 * Boundary: ±10 INCLUSIVE returns green ...
 */
export function centsToColor(cents: number): string {
  if (cents >= -10 && cents <= 10) return COLOR_IN_TUNE;
  return cents > 0 ? COLOR_SHARP : COLOR_FLAT;
}

// feedback-color.ts:78-81 — 中文 label 函数（CF-08 中文 UI 字符串规则）
export function centsToLabel(cents: number): string {
  if (cents >= -10 && cents <= 10) return '准';
  return cents > 0 ? '偏高' : '偏低';
}
```

**约定（Convention to follow）:**
- 文件结构：模块头注释 → 「intentionally dependency-free」段落（此处允许 import：`pitch-utils.centsOffTarget` + `../audio/pitch/pitch-engine.PitchResult` + `./types`）→ 顶部常量（IN_TUNE_CENTS=10 / GRADE_EXCELLENT=0.9 / GRADE_GOOD=0.7 / MIN_VOICED_FRAMES=15，每个配 JSDoc + 决策编号）→ interface ScoringStrategy → class AccuracyScorer → 纯函数 isInTune / classifyGrade。
- 中文分级 label（'优秀' / '良好' / '再练' / '采样不足'）遵循 feedback-color.ts 的 '准' / '偏高' / '偏低' 风格——字符串字面量直接出现在代码里，未抽常量。**Phase 4 推荐**：因 Grade 是 union type（'优秀' | '良好' | '再练' | '采样不足'），已具类型安全，可保留字面量风格（与 feedback-color.ts 一致）。
- `onResult(r, target)` 的 null 早返回镜像 pitch-engine.ts:154 的 `null` emit 逻辑（D-11 null 不计分母）：`if (r === null) return;`。
- `reset()` JSDoc **必须**说明「wired into release path（T-02-07），与 X 并列」——镜像 pitch-engine.ts:163-166 的「Wired into EVERY release path in main.ts ... via releaseMicKeepCaptureFlag」段落。

---

### `src/exercise/exercise-mode.ts`（service，event-driven 状态机）

**Analog:** `src/audio/pitch/pitch-engine.ts`（有状态对象生命周期）+ `src/ui/reference-tone.ts`（closure-over-mutable-state + 幂等 guard）

**状态机 + 生命周期 + 注释密度模板**（pitch-engine.ts:93-108）—— `PitchMatchMode` 类 JSDoc 完全镜像此「Lifecycle」段落结构：
```typescript
// pitch-engine.ts:93-108
/**
 * Stateful MPM pitch detector — the Phase 2 heart of the app.
 *
 * Lifecycle:
 *   - Construct once per capture session with the AudioContext sampleRate and
 *     an onResult callback (main.ts constructs it after pipeline.start()).
 *   - Call push(frame) for every 128-sample FrameMessage drained from the rAF
 *     tick. ...
 *   - Call reset() on every release path (Stop click, tab-hide, pagehide,
 *     beforeunload) so a stale 2048 window never bleeds into the next capture.
 *
 * The push/emit shape mirrors the future AudioWorklet postMessage (D-02): ...
 */
```

**幂等 guard + mutable state cell 模板**（reference-tone.ts:200-235）—— `tick` 的 `if (!running) return` 与 `reset` 完全镜像：
```typescript
// reference-tone.ts:200-207 — 幂等 guard 模板（Phase 4 PitchMatchMode.tick 镜像此模式）
/**
 * Idempotency guard (release.ts `if (released) return;` analog): if there is
 * no active osc/gain pair, return immediately. Safe to call any number of
 * times; safe to call before any play().
 */
private stopInternal(notify: boolean): void {
  const osc = this.#osc;
  const gain = this.#gain;
  if (!osc || !gain) return; // idempotency — no-op when not playing.
```

**「自由态 no-op」守护注释**（pitch-engine.ts:144）—— `if (!this.#running) return` 镜像：
```typescript
// pitch-engine.ts:144 — 关键的 early return 守护注释风格
if (!this.#buffer.isFull()) return; // only fire when ≥ windowSize present (D-02)
```

**约定（Convention to follow）:**
- 文件结构：模块头注释 → DEFAULT_DURATION_SEC=10 常量（JSDoc + D-06 引用）→ interface ExerciseMode（四个方法 start/tick/isFinished/getResult/reset，每个 JSDoc 引用 D-15 / CF-06 / D-06 / D-07）→ class PitchMatchMode。
- 4 个 `#` 私有字段：`#provider`、`#scorer`、`#durationSec`（readonly 构造期定）、`#startTime`、`#running`（mutable cell，类 reference-tone.ts:105-109 的 `#osc: OscillatorNode | null = null` 模式）。
- **关键守护注释**（Pitfall 1）：`tick` 首行 `if (!this.#running) return;` 必须配注释「EXER-01 关键：自由态 no-op，main.ts 无条件调用无需条件分支」——直接镜像 pitch-engine.ts:144 的早返回注释风格。
- `start(startTime)` 必须先调 `this.#scorer.reset()`（D-14 自带状态从练习首帧开始计），再设 `#startTime` 与 `#running`。注释说明「不调 buffer.clear() —— D-14 与可视化解耦」。
- `reset()` JSDoc 必须说明「D-07 中断作废 + 与 scoreDisplay.reset 并列于 releaseMicKeepCaptureFlag」——镜像 reference-tone.ts:181-191 的「Wired into releaseMicKeepCaptureFlag BEFORE `state = createIdleState()` (T-02-07)」段落。

---

### `src/ui/score-display.ts`（component，streaming DOM 写入）

**Analog:** `src/ui/pitch-readout.ts`（首选，结构完全镜像）+ `src/ui/level-bar.ts`（备选最简参考）

**类结构 + PLACEHOLDER + writer + reset 完整模板**（pitch-readout.ts:55-82）—— `ScoreDisplay` 逐行镜像：
```typescript
// pitch-readout.ts:40-82 — DOM 驱动类完整模板
import type { PitchResult } from '../audio/pitch/pitch-engine';
import { frequencyToNoteName } from '../audio/pitch/pitch-utils';

/** Placeholder shown when no voiced pitch is detected (D-04 — never hold last). */
const PLACEHOLDER = '—';

/**
 * Minimal DOM pitch readout. Structural analog of LevelBar: a class wrapping a
 * single HTMLElement, a writer method driven from the rAF tick, and a reset()
 * method called on the release path alongside levelBar.reset().
 */
export class PitchReadout {
  readonly #el: HTMLElement;

  constructor(el: HTMLElement) {
    this.#el = el;
  }

  /**
   * Write the readout. Called from the engine's onResult callback (which fires
   * synchronously inside the rAF tick — CF-05-compliant).
   */
  setPitch(result: PitchResult | null): void {
    if (result === null) {
      this.#el.textContent = PLACEHOLDER;
      return;
    }
    const noteName = frequencyToNoteName(result.pitch);
    this.#el.textContent = `${noteName} · ${result.pitch.toFixed(1)} Hz`;
  }

  /** Reset the readout to the placeholder (called on release alongside levelBar.reset). */
  reset(): void {
    this.#el.textContent = PLACEHOLDER;
  }
}
```

**textContent-only XSS 防御约定**（pitch-readout.ts:29-34）—— `ScoreDisplay` 必须复刻：
```
// pitch-readout.ts:29-34
// T-03-04 (XSS defense-in-depth): setPitch writes via textContent ONLY — the
// HTML-parsing assignment path is forbidden. Even though `frequencyToNoteName`
// returns a name from a fixed 12-tone algorithm (no user input, no injection
// vector), the rule is enforced defensively.
```

**多元素构造（LevelBar 单元素 vs PitchReadout 单元素 → ScoreDisplay 三元素）** 模板：ScoreDisplay 需要 accuracy / grade / countdown 三个 HTMLElement，构造函数签名扩展为 `constructor(accuracyEl, gradeEl, countdownEl)`（RESEARCH §Code Examples 已给出）。每个 `readonly #xxxEl: HTMLElement`，三处 writer 方法（setScore / setCountdown / setFinal）+ reset。

**约定（Convention to follow）:**
- 文件头注释引用：CF-05（DOM 写入只在 rAF tick）+ T-03-04（textContent-only）+ T-02-07（reset 与 PitchReadout.reset 并列）+ D-10（实时滚动）+ CF-08（中文 UI 字符串：「准确率：」「完成」）。
- PLACEHOLDER = '—'（与 PitchReadout 共享语义，语言中立）。
- 中文 UI 字符串规则（CF-08 / status.ts 模板）：「准确率：」「完成」用中文；数字 % 和音名语言中立。
- 模块头说明「ScoreDisplay 是 PitchReadout 的多元素扩展模板」——镜像 pitch-readout.ts:47-54 的「Structural analog of LevelBar」段。

---

### `tests/target-provider.test.ts`（test）

**Analog:** `tests/pitch-utils.test.ts`（纯函数边界测试）+ `tests/feedback-color.test.ts:22-60`

**纯函数测试模板**（feedback-color.test.ts:22-41）—— `ConstantTargetProvider.getTarget` 镜像：
```typescript
// feedback-color.test.ts:22-41 — 边界值 + 决策编号注释 + 字面量断言
describe('centsToColor — D-06 boundary (±10 inclusive -> green)', () => {
  it("centsToColor(0) === '#22c55e' (准 green — center)", () => {
    expect(centsToColor(0)).toBe('#22c55e');
  });
  it("centsToColor(+10) === '#22c55e' (boundary INCLUSIVE — green per D-06)", () => {
    expect(centsToColor(10)).toBe('#22c55e');
  });
});
```

**约定（Convention to follow）:**
- 文件头 `// @vitest-environment node` 注释（无 DOM 需求；与 pitch-utils.test.ts、feedback-color.test.ts 一致）。
- 每个 `describe` 块标题引用决策编号（「ConstantTargetProvider — D-13 pull / D-01 恒定 A4」）。
- 断言 `expect(provider.getTarget(0)).toEqual({ hz: 440, label: 'A4' })`；多个 time 输入（0 / 5 / 100 / 负数）验证恒定返回。

---

### `tests/scoring-strategy.test.ts`（test）

**Analog 1（纯函数边界）:** `tests/feedback-color.test.ts`
**Analog 2（有状态类 + 接口契约）:** `tests/reference-tone.test.ts`

**有状态类测试模板**（reference-tone.test.ts:138-184）—— `AccuracyScorer` 状态累加测试镜像：
```typescript
// reference-tone.test.ts:138-149 — 类行为 + 多 mock 调用断言
describe('ReferenceToneControl — play() fresh osc+gain, ...', () => {
  it('play("A4") creates one osc + one gain, sine type, freq=440, gain starts at 0', () => {
    const { ctx, oscs, gains } = makeMockAudioContext();
    const onTarget = vi.fn();
    const rtc = new ReferenceToneControl(ctx, onTarget);
    rtc.play('A4');
    expect(...).toBe(1);
  });
});
```

**辅助工厂函数模式**（reference-tone.test.ts:43-106 `makeMockAudioContext` / pitch-readout.test.ts:23-30 `makeEl`）—— `makePitchResult` 工厂镜像此模式：
```typescript
// pitch-readout.test.ts:28-30 — 合成 PitchResult 工厂
function makePitchResult(pitch: number, time = 0, clarity = 0.95): PitchResult {
  return { pitch, clarity, time };
}
```

**约定（Convention to follow）:**
- 顶部 import：`{ describe, it, expect } from 'vitest'`（不需 vi 除非用 mock fn）+ 被测导出。
- 三个 describe 块：`isInTune — D-09 ±10 inclusive 边界` / `classifyGrade — D-09/D-11 分级 + 采样不足` / `AccuracyScorer — D-14 O(1) 增量 + D-11 null 不计分母`。
- `it('...')` 标题含决策编号 + 边界值描述（与 feedback-color.test.ts 一致）。
- 边界测试用例：`accuracy = 0.90 exact`（边界 inclusive）/ `0.8999`（刚好低于）/ `voicedFrames < minVoiced`（D-11 采样不足）。
- RESEARCH §Code Examples §纯函数单测面 已给出完整测试体——直接复刻。

---

### `tests/exercise-mode.test.ts`（test）

**Analog:** `tests/reference-tone.test.ts`（状态机 + 重置 + 幂等 + 生命周期）

**状态机测试 describe 组织模板**（reference-tone.test.ts:208-249）—— PitchMatchMode 状态机测试结构镜像：
```typescript
// reference-tone.test.ts:208-249 — 状态机多分支 describe 组织
describe('ReferenceToneControl — one-shot oscillator lifecycle', () => {
  it('play() twice without explicit stop creates a FRESH osc ...', () => { ... });
  it('play → stop → play works without throwing ...', () => { ... });
});

describe('ReferenceToneControl — idempotency', () => {
  it('stop() with no osc playing is a no-op ...', () => { ... });
  it('stop() twice in a row: second is a no-op', () => { ... });
});
```

**约定（Convention to follow）:**
- 5 个 describe 块对应 5 个状态机行为：`start 前 tick 是 no-op（EXER-01）` / `isFinished: 10s 边界` / `reset 后状态（D-07 中断作废）` / `start 重置 scorer（D-14）` / `tick 在 running=false 时 no-op`。
- 使用真实 `ConstantTargetProvider` + `AccuracyScorer`（无需 mock——它们是纯逻辑）；mock 只针对 DOM/AudioContext，exercise-mode 无 DOM 依赖。
- RESEARCH §Code Examples §纯函数单测面 已给出完整测试体——直接复刻。

---

### `tests/score-display.test.ts`（test）

**Analog:** `tests/pitch-readout.test.ts`（DOM 类 + makeEl stub + textContent 断言）

**makeEl stub + textContent 断言模板**（pitch-readout.test.ts:22-58）—— `ScoreDisplay` 测试逐行镜像：
```typescript
// pitch-readout.test.ts:22-58 — DOM 类测试完整模板
/** Build a stub HTMLElement whose only surface is textContent (no jsdom). */
function makeEl(): HTMLElement {
  return { textContent: '' } as unknown as HTMLElement;
}

describe('PitchReadout — VIS-02 extension (noteName + hz)', () => {
  it("setPitch(null) sets el.textContent to '—' (D-04 placeholder preserved)", () => {
    const el = makeEl();
    const readout = new PitchReadout(el);
    readout.setPitch(null);
    expect(el.textContent).toBe('—');
  });
  // ...
  it('uses textContent only — never innerHTML (T-03-04 XSS defense)', () => { ... });
});
```

**约定（Convention to follow）:**
- 顶部 **不要** `// @vitest-environment node`（pitch-readout.test.ts 也没有——makeEl stub 绕过 jsdom）。
- `makeEl()` 扩展为返回三元素 `{ accuracy, grade, countdown }` 的对象工厂。
- 必须有「uses textContent only — never innerHTML (T-03-04 XSS defense)」测试用例（与 pitch-readout.test.ts:76-89 对位）。
- `reset()` 测试断言三元素都回到 PLACEHOLDER。

---

### `src/main.ts`（MODIFIED — controller，request-response + streaming）

**Analog:** `src/main.ts` 自身（被修改的函数即最佳模拟源）+ `wireReferenceToneControls` / `resetReferenceToggleToIdle`

**修改点 1: onResult 链插入 mode.tick（Pitfall 8 顺序）**

现有 onResult 链顺序（main.ts:307-317）—— Phase 4 在 `buffer.append(suppressed)` 之后、`readout.setPitch` 之前插入：
```typescript
// main.ts:307-317 (现有 — Phase 4 在 315 与 316 之间插入 mode.tick)
const onResult = (r: PitchResult | null): void => {
  if (probe) { /* latency log */ }
  // Pitfall 8: suppress FIRST, then append — visualization reads post-suppression.
  const suppressed = suppressor.process(r);
  buffer.append(suppressed);
  readout.setPitch(suppressed); // VIS-02 — noteName + hz
};
```

**修改点 2: startRafLoop tick 后段扩展（isFinished 轮询 + 实时滚动）**

现有 tick 后段（main.ts:243-250）—— Phase 4 在 `buffer.snapshotInto` 之前插入 isFinished 判定 + 实时滚动：
```typescript
// main.ts:243-250 (现有 — Phase 4 在 247 与 248 之间插入 mode 轮询)
// Phase 3 Plan 02 (CF-06): Canvas redraw runs ONCE per tick AFTER the while-drain ...
const nowTime = handle.ctx.currentTime;
const n = buffer.snapshotInto(snapBuf, nowTime);
pitchCurve.redraw(snapBuf.slice(0, n), nowTime);
state.rafId = requestAnimationFrame(tick);
```

**修改点 3: releaseMicKeepCaptureFlag reset 顺序（T-02-07）**

现有 reset 顺序（main.ts:420-442）—— Phase 4 在 `state.pitchCurve?.reset()` 之后、`state.engine?.reset()` 之前插入 mode/scoreDisplay reset：
```typescript
// main.ts:420-442 (现有 — Phase 4 在 426 与 427 之间插入 mode/scoreDisplay reset)
function releaseMicKeepCaptureFlag(): void {
  state.referenceTone?.reset();
  state.pitchCurve?.reset();          // line 426
  state.suppressor?.reset();          // line 427 — Phase 4 插入点之前
  state.buffer?.clear();
  state.engine?.reset();
  state.pipeline?.releaseMic();
  state = createIdleState();
}
```

**修改点 4: 新增 wireExerciseControls 函数**

镜像 `wireReferenceToneControls`（main.ts:529-589）+ `resetReferenceToggleToIdle`（main.ts:464-468）：
```typescript
// main.ts:464-468 — 按钮 reset 模板（resetPracticeToggleToIdle 镜像）
function resetReferenceToggleToIdle(els: ReturnType<typeof getElements>): void {
  els.referenceToggle.disabled = true;
  els.referenceToggle.setAttribute('aria-pressed', 'false');
  els.referenceToggle.textContent = REFERENCE_TOGGLE_PLAY_LABEL;
}

// main.ts:369 — mic 开启后启用按钮的模式（Phase 4 镜像：els.practiceToggle.disabled = false）
// Enable the reference-tone toggle now that the AudioContext exists.
els.referenceToggle.disabled = false;
```

**修改点 5: AppState 接口 + createIdleState 扩展**

现有 AppState（main.ts:73-89）+ createIdleState（main.ts:91-103）—— Phase 4 加 `exerciseMode` / `scoreDisplay` 字段：
```typescript
// main.ts:73-89 — AppState 接口扩展模板
interface AppState {
  // ... 现有字段 ...
  /** Phase 3 VIS-05 reference tone control. */
  referenceTone: ReferenceToneControl | null;
  // Phase 4 NEW:
  /** Phase 4 EXER-01 exercise mode state machine. */
  exerciseMode: ExerciseMode | null;
  /** Phase 4 EXER-02 DOM score display. */
  scoreDisplay: ScoreDisplay | null;
}
```

**约定（Convention to follow）:**
- **onResult 链顺序严格**：`suppress → buffer.append → mode.tick(suppressed.time, suppressed) → readout.setPitch(suppressed)`。Pitfall 8 守护：mode.tick 必须接收 `suppressed`（post-suppression），不是 `r`（原始）——SC3 路径。
- **getResult 必须在 reset 之前调用**（Pitfall 4）：`const finalScore = mode.getResult(); mode.reset();` ——先读定格值，再清状态。
- **startCapture 构造顺序**：在 ReferenceToneControl 构造之后、`pipeline.setReleaseHooks` 之前，构造 `ConstantTargetProvider` → `AccuracyScorer` → `PitchMatchMode` → `ScoreDisplay`（组合顺序：底层依赖先行）。
- **「开始练习」控件启用模式**：`els.practiceToggle.disabled = false` 在 startCapture 内（镜像 main.ts:369）；reset 路径在 `releaseMicKeepCaptureFlag` + catch + visibility visible 三处都调 `resetPracticeToggleToIdle(els)`（镜像 resetReferenceToggleToIdle 的三处调用：line 390 catch / 483 stopCapture / 510 visibility）。
- **state 字段注释密度**：每个新字段配 JSDoc「Phase 4 EXER-XX ...」（镜像现有字段的 Phase 2/3 注释）。
- **本地状态旗**：`practiceActive` / `practiceStartTime` / `exerciseModeDuration` 是模块级 `let`（与 `wasCapturing` 同模式——main.ts:139）。
- **中文 UI 字符串常量**（CF-08）：`const PRACTICE_TOGGLE_START_LABEL = '开始练习';` / `const PRACTICE_TOGGLE_STOP_LABEL = '结束练习';`（镜像 main.ts:53-58 的 TOGGLE_START_LABEL / REFERENCE_TOGGLE_PLAY_LABEL 模式）。

---

### `index.html`（MODIFIED — config，DOM 结构）

**Analog:** `index.html` 现有 `#reference-tone-controls` block（line 75-80）

**控件组容器模板**（index.html:75-80）—— `#practice-controls` 完全镜像：
```html
<!-- index.html:75-80 — Phase 3 控件组模板（Phase 4 镜像此结构） -->
<div id="reference-tone-controls" class="reference-tone-controls" role="group" aria-label="参考音控制">
  <div id="note-selector" class="note-selector" aria-label="参考音音名选择">
    <!-- note buttons generated by main.ts -->
  </div>
  <button id="reference-toggle" type="button" aria-pressed="false" disabled>播放参考音</button>
</div>
```

**disabled + aria-pressed 初始状态约定**（index.html:79）—— practice-toggle 必须复刻：
```html
<!-- index.html:79 — 按钮 initial state：disabled + aria-pressed="false" + 中文 label -->
<button id="reference-toggle" type="button" aria-pressed="false" disabled>播放参考音</button>
```

**status role + aria-live 模板**（index.html:38）—— score-display 镜像：
```html
<!-- index.html:38 — status 容器模板（score-display 镜像 role="status" + aria-live="polite"） -->
<p id="status" class="status" role="status" aria-live="polite">就绪</p>
```

**约定（Convention to follow）:**
- 位置：`#practice-controls` 追加在 `#reference-tone-controls`（line 80）之后、`</main>`（line 81）之前。
- 中文 UI 字符串（CF-08）：按钮初始 label 「开始练习」；得分显示「准确率：」「—」placeholder。
- 按钮初始 `disabled`（mic 未开前不可点）+ `aria-pressed="false"`（与 reference-toggle 一致）。
- HTML 注释密度：每个新元素块配「Phase 4 ... (D-XX / EXER-XX)」头注释（镜像 line 67-74 的 reference-tone-controls 块注释）。
- RESEARCH §Code Examples §index.html 已给出完整 DOM 片段——直接复刻。

---

## Shared Patterns（跨多文件的横切模式）

### 1. TC39 `#` 私有字段 + readonly 构造期定

**Source:** `src/audio/pitch/pitch-engine.ts:110-122`、`src/ui/reference-tone.ts:103-111`、`src/audio/pitch/pitch-result-buffer.ts:54-61`

**Apply to:** `target-provider.ts`（ConstantTargetProvider.#target）、`scoring-strategy.ts`（AccuracyScorer.#voicedFrames / #inTuneFrames / #minVoiced）、`exercise-mode.ts`（PitchMatchMode.#provider / #scorer / #durationSec / #startTime / #running）、`score-display.ts`（#accuracyEl / #gradeEl / #countdownEl）

```typescript
// pitch-engine.ts:110-122（统一模板）
export class PitchDetectorEngine {
  readonly #detector: PitchDetector<Float32Array>;
  readonly #buffer: RingBuffer;
  readonly #threshold: number;
  // ...
}
```

**约定：** 构造期定的不可变字段用 `readonly #xxx`；可变状态 cell（如 `#running`、`#startTime`、AccuracyScorer 的两个计数器）用 `#xxx` 不加 readonly。

### 2. reset() 生命周期 + T-02-07 顺序

**Source:** `src/main.ts:420-442` `releaseMicKeepCaptureFlag`、`src/audio/pitch/pitch-engine.ts:157-167` reset JSDoc 模板

**Apply to:** `AccuracyScorer.reset()`、`PitchMatchMode.reset()`、`ScoreDisplay.reset()` —— 三个 reset 方法 + main.ts `releaseMicKeepCaptureFlag` 在 `state.pitchCurve?.reset()` 之后插入调用。

**T-02-07 顺序契约**（main.ts:413-419 注释段落）：reset() 必须在 `state = createIdleState()` **之前** 调用，否则可选链短路为 silent no-op。

### 3. 模块头注释模板（路径 + 角色 + 决策编号 + 隐私段落）

**Source:** 全部 Phase 1-3 源文件（pitch-engine.ts:1-37、pitch-utils.ts:1-14、feedback-color.ts:1-22、pitch-readout.ts:1-43、reference-tone.ts:1-28）

**Apply to:** 全部 5 个 NEW `.ts` 源文件。模板：
```
// src/exercise/xxx.ts
//
// Phase 4 ... (EXER-XX / D-XX 一行角色说明).
//
// Per RESEARCH §Xxx + D-XX (locked decision — 04-CONTEXT.md): ...
//
// 设计 honored (see 04-CONTEXT.md / 04-RESEARCH.md):
//   - D-XX: ...
//   - CF-XX: ...
//
// Privacy (T-01-08 / T-02-05): ...
//
// Structural shape mirrors src/audio/pitch/xxx.ts: ...
```

### 4. 中文 UI 字符串规则（CF-08 / status.ts）

**Source:** `src/ui/status.ts:14-32`（中文状态字符串常量 + StatusText as const 对象）、`src/ui/feedback-color.ts:78-81`（centsToLabel 中文返回值）、`src/main.ts:53-60`（中文 label 常量）

**Apply to:** `src/ui/score-display.ts`（「准确率：」「完成」、Grade 字面量 '优秀' / '良好' / '再练' / '采样不足'）、`src/main.ts`（PRACTICE_TOGGLE_START_LABEL = '开始练习'、PRACTICE_TOGGLE_STOP_LABEL = '结束练习'）、`index.html`（初始 button label「开始练习」、score display placeholder）

**约定：** 用户可见文字用中文；音名（A4）/ 数字（440）/ Hz / % 语言中立直接拼接；字符串字面量可抽 `const XXX_LABEL` 或直接写（feedback-color 风格直接写，status.ts 风格抽常量——按文件规模选择）。

### 5. textContent-only XSS 防御（T-03-04）

**Source:** `src/ui/pitch-readout.ts:29-34`、`tests/pitch-readout.test.ts:76-89`

**Apply to:** `src/ui/score-display.ts` 所有 writer 方法（setScore / setCountdown / setFinal / reset）—— 一律 `el.textContent = ...`，**禁止** `innerHTML`。

```typescript
// pitch-readout.ts:29-34（防御性规则段落模板，ScoreDisplay 文件头复刻）
// T-03-04 (XSS defense-in-depth): setScore writes via textContent ONLY — the
// HTML-parsing assignment path is forbidden. Even though `accuracy` and `grade`
// come from internal constants (no user input, no injection vector), the rule
// is enforced defensively.
```

### 6. 同一 rAF tick 调用（CF-06）

**Source:** `src/main.ts:210-253` `startRafLoop`

**Apply to:** 全部 Phase 4 main.ts 集成点 —— `mode.tick`（在 onResult 链内，engine.push 内同步）、`mode.isFinished(nowTime)` + `scoreDisplay.setScore` + `scoreDisplay.setCountdown`（在 tick 后段，buffer.snapshotInto 之前）。

**禁用：** `setInterval`、`Date.now()`、`new Date()`、第二 `requestAnimationFrame`。CF-04：唯一时间源 `handle.ctx.currentTime`。

---

## No Analog Found

**全部 11 个文件均找到对位 analog。** 无需 planner 凭空发明模式。

唯一**边界提示**（非无 analog，而是常量复用决策）：
- `A4_HZ = 440` 常量：RESEARCH §Don't Hand-Roll 推荐「`reference-tone.ts` 的 `A4_HZ` 或新建 single source of truth」。**现状**：`reference-tone.ts:30` 的 `const A4_HZ = 440` **当前未 export**（私有模块常量）。Planner 决策：
  - 选项 A：在 `reference-tone.ts` 加 `export` 给 `A4_HZ`，target-provider.ts import —— 改一个既有文件（一行改动）。
  - 选项 B：在 `target-provider.ts` 新建本地 `const A4_HZ = 440`，注释「与 reference-tone.ts 保持一致；formal single-source-of-truth 留待未来重构」——零既有文件改动，但牺牲 DRY。
  - **推荐 A**（一行 export 改动符合 DRY，与 RESEARCH 哲学一致）。

---

## Metadata

**Analog search scope:**
- `src/audio/pitch/`（pitch-engine.ts、pitch-utils.ts、pitch-result-buffer.ts、octave-suppressor.ts、ring-buffer.ts 间接）
- `src/audio/frame-types.ts`
- `src/ui/`（feedback-color.ts、pitch-readout.ts、level-bar.ts、reference-tone.ts、status.ts）
- `src/main.ts`
- `index.html`
- `tests/`（reference-tone.test.ts、pitch-readout.test.ts、feedback-color.test.ts、pitch-utils.test.ts 间接）

**Files scanned:** 13（11 模拟源 + 2 测试模拟源；ring-buffer.ts 与 pitch-utils.test.ts 经由相关模拟源间接确认）

**Pattern extraction date:** 2026-07-04

**Coverage:**
- Files with exact analog: 8（types、scoring-strategy、exercise-mode、score-display、3 个测试文件除 target-provider、main.ts、index.html）
- Files with role-match analog: 3（target-provider、tests/target-provider.test.ts）
- Files with no analog: 0

**Key conventions extracted（planner 复刻清单）:**
- TC99 `#` 私有字段 + `readonly` 构造期定
- reset() 生命周期 + T-02-07 顺序（reset 在 createIdleState 之前）
- 模块头注释模板（路径 + 角色 + D-XX/CF-XX 决策编号 + 隐私段落 + 「Structural shape mirrors ...」段）
- textContent-only XSS 防御（T-03-04）
- 中文 UI 字符串（CF-08）+ 音名/数字语言中立
- 同一 rAF tick（CF-06）+ `handle.ctx.currentTime` 唯一时间源（CF-04）
- Pitfall 8 onResult 链顺序：suppress → buffer.append → mode.tick → readout
- Pitfall 4 顺序契约：getResult 必须在 reset 之前
- 测试组织：`describe` 块标题含决策编号 + 边界值；`it('...')` 标题风格
