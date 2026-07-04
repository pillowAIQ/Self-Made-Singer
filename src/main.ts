// src/main.ts — app entry.
//
// Wires the Phase 1 walking skeleton end-to-end:
//   toggle button (click) → AudioPipeline.start() (INSIDE the gesture, AUDIO-04)
//   → AudioWorklet posts 128-sample frames → frameQueue
//   → requestAnimationFrame drains queue → computeRMS → rmsToLevel → LevelBar
//
// Per CF-05 the render path uses requestAnimationFrame, NEVER a fixed-interval timer.
// Per RESEARCH §Pitfall 5 the DOM is only touched inside the rAF tick — never
// inside the worklet's port.onmessage (which only pushes to frameQueue).
//
// AudioContext is constructed INSIDE the click handler (gesture anchoring,
// AUDIO-04 / RESEARCH Pitfall 4). Plan 02 hardens it with ctx.resume() and
// adds the secure-context gate (D-03/AUDIO-05) + visibilitychange release (D-04).
//
// Plan 02 additions:
//   - installSecureContextGate() runs at DOMContentLoaded BEFORE the toggle
//     handler is attached (D-03 load-time, NOT lazy).
//   - visibilitychange (hidden-only) / pagehide / beforeunload route to the
//     pipeline's idempotent releaseMic (Task 2 + Task 3 wiring).
//   - The visibility `visible` return path sets 已停止 + flips the button back
//     to 开始 — NO auto-resume (D-04).
//
// Plan 02-02 additions (Phase 2 pitch detection — AUDIO-03 / SC1-SC4):
//   - startCapture constructs a PitchDetectorEngine AFTER pipeline.start()
//     returns handle (so handle.sampleRate is available — CF-03) and a
//     PitchReadout wired via onResult.
//   - startRafLoop's while-drain calls engine.push(frame) AFTER computeRMS on
//     the SAME frame (RESEARCH Pattern 2 — the single integration point). The
//     engine's onResult fires synchronously inside push (inside the rAF tick),
//     writing the readout — CF-05-compliant (no second rAF, no fixed-interval timer).
//   - engine.reset() is the FIRST statement in releaseMicKeepCaptureFlag
//     (BEFORE state = createIdleState()) so a stale 2048 window never bleeds
//     into the next capture (T-02-07 — the createIdleState reassignment would
//     otherwise null state.engine and silently no-op a later reset).
//   - SC4 latency probe: dev-only performance.now() delta measurement gated by
//     the ?latency=1 URL query param (RESEARCH §Latency Budget). Logs ONLY
//     timing deltas — NEVER raw audio samples (T-01-08 privacy).

import './style.css';
import { AudioPipeline, type AudioPipelineHandle } from './audio/audio-pipeline';
import { computeRMS, rmsToLevel } from './audio/rms';
import { installSecureContextGate } from './ui/secure-context-gate';
import { LevelBar } from './ui/level-bar';
import { PitchDetectorEngine, type PitchResult } from './audio/pitch/pitch-engine';
import { PitchReadout } from './ui/pitch-readout';
import { OctaveSuppressor } from './audio/pitch/octave-suppressor';
import { PitchResultBuffer } from './audio/pitch/pitch-result-buffer';
import { PitchCurve } from './ui/pitch-curve';
import { A4_HZ, ReferenceToneControl } from './ui/reference-tone';
import { StatusText, errorToStatusText, setStatus } from './ui/status';
// Phase 4 EXER-01 / EXER-02 — exercise framework integration. The pure-logic
// interfaces (TargetProvider / ScoringStrategy / ExerciseMode) and their single
// real implementations (ConstantTargetProvider / AccuracyScorer / the EXER-01
// practice state machine — see import below) come from 04-01;
// ScoreDisplay is the 04-02 Task 1 DOM driver.
// A4_HZ is the single source of truth for A4 (free-mode reference tone AND
// exercise target — planner open-decision 5 option A — one-line Wave 1 export).
import { ConstantTargetProvider } from './exercise/target-provider';
import { AccuracyScorer } from './exercise/scoring-strategy';
import { PitchMatchMode, DEFAULT_DURATION_SEC } from './exercise/exercise-mode';
import type { ExerciseMode } from './exercise/exercise-mode';
import { ScoreDisplay } from './ui/score-display';

const TOGGLE_START_LABEL = '开始';
const TOGGLE_STOP_LABEL = '停止';
/** Phase 3 reference-toggle label while a reference tone is playing. */
const REFERENCE_TOGGLE_PLAY_LABEL = '播放参考音';
/** Phase 3 reference-toggle label while no reference tone is playing. */
const REFERENCE_TOGGLE_STOP_LABEL = '停止参考音';
/** Status prompt when the user clicks the toggle without selecting a note. */
const STATUS_PICK_NOTE_FIRST = '请先选择一个参考音';
/**
 * Phase 4 EXER-02 practice-toggle label while no practice is running (D-05 —
 * the button is disabled until the mic starts; this is the idle/clear label).
 * CF-08 Chinese UI string (mirror TOGGLE_START_LABEL:53 + REFERENCE_TOGGLE_PLAY_LABEL:56).
 */
const PRACTICE_TOGGLE_START_LABEL = '开始练习';
/**
 * Phase 4 EXER-02 practice-toggle label WHILE a practice is running (D-06 —
 * gives the user a manual early-exit alongside the auto-finish at 10s).
 * CF-08 Chinese UI string.
 */
const PRACTICE_TOGGLE_STOP_LABEL = '结束练习';
/**
 * Phase 4 EXER-02 status prompt when the user clicks 开始练习 without an
 * active mic (D-05 — practice is an overlay layer on top of mic capture).
 * CF-08 Chinese UI string.
 */
const STATUS_PRACTICE_NEEDS_MIC = '请先开始采集再练习';
/**
 * D-11 note-selector subset: the natural notes C3..C5. The full chromatic C3..C6
 * (36 buttons) would clutter the UI; this 11-note natural subset covers the
 * common practice range. Sharps/flats are reachable via the reference tone's
 * cousin feature in a later exercise-mode phase (Phase 4 TargetProvider).
 */
const NOTE_SELECTOR_NOTES = [
  'C3', 'D3', 'E3', 'F3', 'G3', 'A3', 'B3',
  'C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4',
  'C5',
] as const;

interface AppState {
  pipeline: AudioPipeline | null;
  handle: AudioPipelineHandle | null;
  rafId: number | null;
  /** Phase 2 pitch engine. Constructed in startCapture, reset on release. */
  engine: PitchDetectorEngine | null;
  /** Phase 3 VIS-04 octave suppressor. Sits BEFORE the buffer (Pitfall 8). */
  suppressor: OctaveSuppressor | null;
  /** Phase 3 VIS-01 ring buffer (10s window, cap=512). Snapshot read per rAF tick. */
  buffer: PitchResultBuffer | null;
  /** Phase 3 VIS-01 Canvas driver. redraw() called once per rAF tick (CF-06). */
  pitchCurve: PitchCurve | null;
  /** Phase 3 VIS-05 reference tone control. Only alive while mic is capturing. */
  referenceTone: ReferenceToneControl | null;
  /** Phase 4 EXER-01 exercise-mode state machine. Null in idle state; constructed in startCapture. */
  exerciseMode: ExerciseMode | null;
  /** Phase 4 EXER-02 DOM score display. Null in idle state; constructed in startCapture. */
  scoreDisplay: ScoreDisplay | null;
  /** Pre-allocated scratch array for buffer.snapshotInto (zero-alloc contract). */
  snapBuf: (PitchResult | null)[] | null;
}

function createIdleState(): AppState {
  return {
    pipeline: null,
    handle: null,
    rafId: null,
    engine: null,
    suppressor: null,
    buffer: null,
    pitchCurve: null,
    referenceTone: null,
    exerciseMode: null,
    scoreDisplay: null,
    snapBuf: null,
  };
}

/**
 * SC4 latency-probe shared state. Non-null only when the `?latency=1` URL query
 * param is present. The rAF tick writes `t0` immediately before engine.push();
 * the engine's onResult callback (registered in startCapture over the same
 * object) reads `t0`, stamps `t1 = performance.now()`, and logs the delta.
 */
interface LatencyProbe {
  /** performance.now() stamped by the tick immediately before engine.push(frame). */
  t0: number;
}

/**
 * Read the SC4 latency-probe flag from the URL ONCE per startCapture. Returns a
 * fresh LatencyProbe when `?latency=1` is present, else null (probe OFF — the
 * normal app-load path). The query-param mechanism is easier to toggle on a
 * mobile device via the URL bar than editing source + rebuilding, which matters
 * for the SC4 on-device sign-off (Task 4 checkpoint).
 */
function createLatencyProbeIfRequested(): LatencyProbe | null {
  if (new URLSearchParams(window.location.search).get('latency') === '1') {
    return { t0: 0 };
  }
  return null;
}

let state: AppState = createIdleState();

/**
 * True between a successful start() and the next releaseMic firing. Used by the
 * visibility `visible` return path to know whether to flip the UI back to
 * 已停止 + 开始 (D-04: NO auto-resume — the user must click 开始 again).
 *
 * Reset to false on every release (Stop click, tab-hide, pagehide, beforeunload).
 */
let wasCapturing = false;

/**
 * Phase 4 EXER-02 — true between startPractice() and either the rAF tick's
 * isFinished branch firing (10s elapsed, D-06) or releaseMicKeepCaptureFlag
 * running (D-07 abort). Gates the rolling-score + countdown block in the rAF
 * tick so free-mode ticks (no practice active) skip the ScoreDisplay writes
 * (D-08 — return to free mode).
 */
let practiceActive = false;

/**
 * Phase 4 EXER-02 — handle.ctx.currentTime captured at startPractice() (CF-04 —
 * same time axis as PitchResult.time and as exerciseMode.start's startTime).
 * Used by the rAF tick to compute the rolling countdown.
 */
let practiceStartTime = 0;

/**
 * Phase 4 EXER-02 — current practice duration in seconds. Defaults to
 * DEFAULT_DURATION_SEC (10, D-06). Stored as a mutable cell (mirror the
 * wasCapturing pattern) so a future configurable-duration mode can flip it
 * without touching the constant.
 */
let exerciseModeDuration = DEFAULT_DURATION_SEC;

function getElements(): {
  toggle: HTMLButtonElement;
  status: HTMLParagraphElement;
  fill: HTMLDivElement;
  pitchReadout: HTMLSpanElement;
  pitchCanvas: HTMLCanvasElement;
  referenceToggle: HTMLButtonElement;
  noteSelector: HTMLDivElement;
  /** Phase 4 EXER-02 — the 开始练习 / 结束练习 toggle. */
  practiceToggle: HTMLButtonElement;
  /** Phase 4 EXER-02 — accuracy slot ('准确率：N%'). */
  scoreAccuracy: HTMLElement;
  /** Phase 4 EXER-02 — grade slot (Chinese union label). */
  scoreGrade: HTMLElement;
  /** Phase 4 EXER-02 — countdown slot (integer / '—' / '完成'). */
  practiceCountdown: HTMLElement;
} {
  const toggle = document.getElementById('toggle');
  const status = document.getElementById('status');
  const fill = document.getElementById('level-bar-fill');
  const pitchReadout = document.getElementById('pitch-readout');
  const pitchCanvas = document.getElementById('pitch-curve');
  const referenceToggle = document.getElementById('reference-toggle');
  const noteSelector = document.getElementById('note-selector');
  const practiceToggle = document.getElementById('practice-toggle');
  const scoreAccuracy = document.getElementById('score-accuracy');
  const scoreGrade = document.getElementById('score-grade');
  const practiceCountdown = document.getElementById('practice-countdown');
  if (
    !toggle ||
    !status ||
    !fill ||
    !pitchReadout ||
    !pitchCanvas ||
    !referenceToggle ||
    !noteSelector ||
    !practiceToggle ||
    !scoreAccuracy ||
    !scoreGrade ||
    !practiceCountdown
  ) {
    throw new Error(
      'Required DOM elements (#toggle, #status, #level-bar-fill, #pitch-readout, #pitch-curve, #reference-toggle, #note-selector, #practice-toggle, #score-accuracy, #score-grade, #practice-countdown) missing',
    );
  }
  return {
    toggle: toggle as HTMLButtonElement,
    status: status as HTMLParagraphElement,
    fill: fill as HTMLDivElement,
    pitchReadout: pitchReadout as HTMLSpanElement,
    pitchCanvas: pitchCanvas as HTMLCanvasElement,
    referenceToggle: referenceToggle as HTMLButtonElement,
    noteSelector: noteSelector as HTMLDivElement,
    practiceToggle: practiceToggle as HTMLButtonElement,
    scoreAccuracy: scoreAccuracy as HTMLElement,
    scoreGrade: scoreGrade as HTMLElement,
    practiceCountdown: practiceCountdown as HTMLElement,
  };
}

/**
 * The rAF tick: drain every queued frame, compute RMS for each, keep the latest,
 * write the level bar ONCE, AND push each frame into the pitch engine
 * (RESEARCH Pattern 2 — same tick, same frame). This is the ONLY place DOM
 * level-bar + pitch-readout writes happen (RESEARCH §Pitfall 5).
 *
 * Per CF-05 there is ONE rAF loop (this one) — no second loop, no fixed-interval timer.
 * The engine's onResult fires synchronously inside push(), so the readout DOM
 * write happens inside this rAF tick — CF-05-compliant.
 *
 * Phase 3 Plan 02 extension (CF-06): the engine's onResult callback (registered
 * in startCapture over the SAME Phase 3 components) calls suppressor.process →
 * buffer.append SYNCHRONOUSLY inside engine.push (inside this tick's while-drain
 * — Pitfall 8 ordering). AFTER the while-drain (once per tick) this tick calls
 * buffer.snapshotInto(snapBuf, nowTime) + pitchCurve.redraw(snapBuf.slice(0, n),
 * nowTime) — the Canvas redraw runs on the SAME rAF tick, NEVER a second rAF,
 * NEVER a fixed-interval timer. handle.ctx.currentTime is the redraw time axis
 * (CF-04 — the AudioContext's wall-clock, the same axis PitchResult.time uses).
 *
 * SC4 latency probe: when `probe` is non-null, the tick stamps `probe.t0`
 * immediately before engine.push(frame); the onResult callback (registered in
 * startCapture, sharing the same `probe` object) stamps performance.now() on
 * each fire and logs the push→onResult delta. This measures stages 4-6
 * (drain+append+MPM compute+gate+invoke); the 46ms buffer-fill (stage 2) is a
 * one-time first-detection cost added separately when reasoning end-to-end.
 * Logs ONLY timing deltas — NEVER raw audio samples (T-01-08 privacy).
 *
 * @param probe shared latency-probe state (null when the ?latency=1 flag is off).
 */
function startRafLoop(
  handle: AudioPipelineHandle,
  levelBar: LevelBar,
  engine: PitchDetectorEngine,
  probe: LatencyProbe | null,
  buffer: PitchResultBuffer,
  pitchCurve: PitchCurve,
  snapBuf: (PitchResult | null)[],
  /**
   * Phase 4 EXER-01 — the practice state machine. main.ts calls
   * exerciseMode.tick (inside the onResult chain) and exerciseMode.isFinished
   * (inside this tick body) UNCONDITIONALLY; the practice mode's own
   * `if (!running) return;` keeps free-mode ticks a no-op (EXER-01 / Pitfall 1
   * — main.ts never branches on the concrete subclass).
   */
  exerciseMode: ExerciseMode,
  /** Phase 4 EXER-02 — the DOM score display driven from this same tick (CF-06). */
  scoreDisplay: ScoreDisplay,
  /**
   * Phase 4 EXER-02 — needed by the isFinished branch to call
   * enableReferenceControls(els) (D-03 — re-enable the reference-toggle +
   * note-selector when the practice ends).
   */
  els: ReturnType<typeof getElements>,
): number {
  const tick = () => {
    let latestRms = 0;
    let sawFrame = false;
    // Drain the whole queue this tick — coalesce the ~344 msg/sec rate into the
    // ~60 fps render rate (RESEARCH §Pitfall 5).
    const queue = handle.frameQueue;
    while (queue.length > 0) {
      const frame = queue.shift();
      if (frame) {
        latestRms = computeRMS(frame.samples);
        sawFrame = true;
        // Phase 2: push the SAME frame to the pitch engine AFTER computeRMS on
        // the same tick (RESEARCH Pattern 2). onResult fires synchronously here.
        // Phase 3 Plan 02: onResult (registered in startCapture) runs
        // suppressor.process → buffer.append INSIDE this push call — so by the
        // time the while-drain completes, the buffer holds every result emitted
        // this tick. Pitfall 8 ordering: suppression BEFORE append.
        // Phase 4 EXER-02: onResult ALSO calls exerciseMode.tick(suppressed.time,
        // suppressed) AFTER buffer.append and BEFORE readout.setPitch — see the
        // callback body in startCapture (Pitfall 8 / SC3 path).
        if (probe) probe.t0 = performance.now();
        engine.push(frame);
      }
    }
    if (sawFrame) {
      levelBar.setLevel(rmsToLevel(latestRms));
    }
    // Phase 4 EXER-02 (CF-04): pull nowTime up so the practice blocks AND the
    // existing snapshot redraw share the SAME timestamp (single ctx.currentTime
    // read per tick — the AudioContext's wall-clock is the same axis
    // PitchResult.time, exerciseMode.start, and exerciseMode.isFinished use).
    const nowTime = handle.ctx.currentTime;

    // Phase 4 EXER-02 (CF-06 single rAF): real-time rolling score + countdown.
    // Runs on the SAME rAF tick as the visualization; gated by practiceActive
    // so free-mode ticks skip the ScoreDisplay writes (D-08 return to free mode).
    if (practiceActive && exerciseMode && scoreDisplay) {
      scoreDisplay.setScore(exerciseMode.getResult()); // D-10 — rolling accuracy + grade
      // D-06 countdown (Pitfall 10 — the display may briefly show — at the 0
      // boundary before isFinished fires; this is expected, not a bug).
      const remaining = Math.max(
        0,
        Math.ceil(exerciseModeDuration - (nowTime - practiceStartTime)),
      );
      scoreDisplay.setCountdown(remaining);
    }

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

    // Phase 3 Plan 02 (CF-06): Canvas redraw runs ONCE per tick AFTER the
    // while-drain, on the SAME rAF loop — never a second rAF, never a
    // fixed-interval timer. handle.ctx.currentTime is the wall-clock axis the
    // buffer's time-based eviction uses.
    const n = buffer.snapshotInto(snapBuf, nowTime);
    pitchCurve.redraw(snapBuf.slice(0, n), nowTime);
    state.rafId = requestAnimationFrame(tick);
  };
  return requestAnimationFrame(tick);
}

function cancelRafLoop(): void {
  if (state.rafId !== null) {
    cancelAnimationFrame(state.rafId);
    state.rafId = null;
  }
}

/**
 * Reset the capture-derived UI to the idle appearance: button reads 开始,
 * aria-pressed false. Used by Stop AND by the visibility `visible` return path
 * (the releaseMic that fired on tab-hide already reset the level bar via its
 * resetBar action; we only flip the button/status here).
 */
function resetToggleToStart(els: ReturnType<typeof getElements>): void {
  els.toggle.textContent = TOGGLE_START_LABEL;
  els.toggle.setAttribute('aria-pressed', 'false');
}

/** Toggle into the START path (called inside the click gesture). */
async function startCapture(
  els: ReturnType<typeof getElements>,
  levelBar: LevelBar,
): Promise<void> {
  // Construct the readout BEFORE the try so it is available in the catch path
  // for a clean reset on failure (it just wraps the DOM element; no resources).
  const readout = new PitchReadout(els.pitchReadout);

  // Build the pipeline INSIDE the gesture (AUDIO-04 gesture anchoring).
  const pipeline = new AudioPipeline();
  try {
    const handle = await pipeline.start();
    state.pipeline = pipeline;
    state.handle = handle;

    // Phase 2: construct the pitch engine AFTER pipeline.start() returns handle
    // so handle.sampleRate is available (CF-03 — never hardcode a sample rate).
    // The onResult callback drives the readout synchronously (it fires inside
    // engine.push, which is called inside the rAF tick — CF-05). When the SC4
    // latency probe is on, stamp t1 inside onResult and log the push→onResult
    // delta against the t0 the tick stamped just before push. Logs ONLY timing
    // deltas — NEVER raw audio samples (T-01-08 privacy).
    //
    // Phase 3 Plan 02 extension (VIS-04 Pitfall 8): the callback ALSO runs
    // suppressor.process(r) → buffer.append(suppressed) BEFORE readout.setPitch.
    // The visualization therefore reads POST-suppression pitch — the curve
    // never shows raw 2×/0.5× octave-error spikes the MPM detector occasionally
    // emits on the monophonic voice. The buffer is the source the rAF tick's
    // snapshotInto reads from once per tick.
    const probe = createLatencyProbeIfRequested();
    const suppressor = new OctaveSuppressor(); // VIS-04 — median-of-5, tol=0.02
    const buffer = new PitchResultBuffer(); // VIS-01 — 10s window, cap=512
    const snapBuf = new Array(512).fill(null) as (PitchResult | null)[]; // zero-alloc
    const onResult = (r: PitchResult | null): void => {
      if (probe) {
        const t1 = performance.now();
        // eslint-disable-next-line no-console
        console.log(`[latency] push→onResult delta=${(t1 - probe.t0).toFixed(2)}ms`);
      }
      // Pitfall 8: suppress FIRST, then append — visualization reads post-suppression.
      const suppressed = suppressor.process(r);
      buffer.append(suppressed);
      // Phase 4 EXER-02 NEW (Pitfall 8 / SC3): exerciseMode.tick consumes the
      // SAME POST-suppression result the buffer just appended — the score and
      // the curve color are computed from identical input. The ordering
      // (suppress → buffer.append → mode.tick → readout.setPitch) is what
      // makes SC3 true; never swap. mode.tick is a no-op when no practice is
      // running (EXER-01 / Pitfall 1 — the running flag is the only branch),
      // so the optional-chain + unconditional call is safe in free mode.
      //
      // CF-04 time axis: for voiced results use the detection timestamp
      // (suppressed.time, same axis as PitchResult.time); for null results
      // fall back to handle.ctx.currentTime so the mode still has a valid time
      // input for provider.getTarget(time). The constant provider ignores
      // time (D-01), but a future SequenceTargetProvider would need it.
      const tickTime = suppressed !== null ? suppressed.time : handle.ctx.currentTime;
      state.exerciseMode?.tick(tickTime, suppressed);
      readout.setPitch(suppressed); // VIS-02 — noteName + hz ('A4 · 440.0 Hz')
    };
    const engine = new PitchDetectorEngine({
      sampleRate: handle.sampleRate, // CF-03 — from the Phase 1 handle
      onResult,
    });
    state.engine = engine;
    state.suppressor = suppressor;
    state.buffer = buffer;
    state.snapBuf = snapBuf;

    // Phase 3 Plan 02 (VIS-01/VIS-03): PitchCurve Canvas driver. Read the 2D
    // context with alpha:false (opaque background — PitchCurve fills with BG_FILL
    // each tick instead of clearRect). The minNoteMidi/maxNoteMidi match the
    // piano-roll grid in D-02 (C3..C6); windowSeconds matches D-03 (10s). The
    // PitchResultBuffer's defaults already match — these constants are kept in
    // sync by convention.
    const canvasCtx = els.pitchCanvas.getContext('2d', { alpha: false });
    if (!canvasCtx) {
      throw new Error('Canvas 2D context unavailable — cannot start visualization');
    }
    const pitchCurve = new PitchCurve({
      canvas: els.pitchCanvas,
      ctx: canvasCtx,
      minNoteMidi: 48, // C3 (D-02)
      maxNoteMidi: 84, // C6 (D-02)
      windowSeconds: 10, // D-03
    });
    state.pitchCurve = pitchCurve;

    // Phase 3 Plan 02 (VIS-05): ReferenceToneControl. The planner decision
    // (extend AudioPipelineHandle.ctx) reuses Phase 1's gesture-created ctx —
    // the reference tone is therefore available only while the mic is ON. The
    // onTargetChange callback routes the reference frequency to PitchCurve's
    // dashed target line (D-05) + per-segment D-06 color.
    const referenceTone = new ReferenceToneControl(handle.ctx, (hz) => {
      pitchCurve.setTarget(hz);
    });
    state.referenceTone = referenceTone;

    // Phase 4 EXER-01 / EXER-02 — construct the exercise framework components.
    // The provider/scorer/mode are the 04-01 pure-logic core; ScoreDisplay is
    // the 04-02 Task 1 DOM driver. A4_HZ is the single source of truth for A4
    // (free-mode reference tone AND exercise target — planner open-decision 5
    // option A — one-line Wave 1 export from reference-tone.ts). All four are
    // reused across every practice attempt during this capture session; the
    // mode.start() / mode.reset() pair owns the per-practice state.
    const targetProvider = new ConstantTargetProvider(A4_HZ, 'A4'); // D-01/D-02 fixed A4
    const scorer = new AccuracyScorer(); // D-14 — default MIN_VOICED_FRAMES=15
    const exerciseMode = new PitchMatchMode(targetProvider, scorer, DEFAULT_DURATION_SEC); // D-06 10s
    const scoreDisplay = new ScoreDisplay(els.scoreAccuracy, els.scoreGrade, els.practiceCountdown);
    state.exerciseMode = exerciseMode;
    state.scoreDisplay = scoreDisplay;
    scoreDisplay.reset(); // defensive — clear any stale DOM text before the user starts
    // D-05 — mirror the existing referenceToggle enable at line 517: the
    // practice toggle starts disabled in index.html and is enabled here once
    // the AudioContext exists. The first startPractice click can then fire.
    els.practiceToggle.disabled = false;

    // Register UI-side release hooks so a later releaseMic (from Stop click,
    // visibilitychange, pagehide, or beforeunload) cancels the rAF loop AND
    // resets the level bar via the single idempotent entrypoint.
    pipeline.setReleaseHooks({
      cancelRaf: cancelRafLoop,
      resetBar: () => levelBar.reset(),
    });

    setStatus(els.status, StatusText.CAPTURING);
    els.toggle.textContent = TOGGLE_STOP_LABEL;
    els.toggle.setAttribute('aria-pressed', 'true');

    // Enable the reference-tone toggle now that the AudioContext exists.
    els.referenceToggle.disabled = false;

    // Mark capturing for the visibility `visible` return-path UI flip (D-04).
    wasCapturing = true;

    state.rafId = startRafLoop(
      handle,
      levelBar,
      engine,
      probe,
      buffer,
      pitchCurve,
      snapBuf,
      exerciseMode,
      scoreDisplay,
      els,
    );
  } catch (error) {
    // getUserMedia rejection or addModule failure — surface a basic Chinese
    // status message and leave the app idle. Deep recovery is Phase 6.
    pipeline.stop();
    // Defensive: if Phase 3 / Phase 4 components were constructed before the
    // throw, reset them now so no live state leaks into the next capture
    // attempt. All optional-chain no-ops if construction did not reach them.
    state.pitchCurve?.reset();
    state.referenceTone?.reset();
    state.exerciseMode?.reset();
    state.scoreDisplay?.reset();
    state.suppressor?.reset();
    state.buffer?.clear();
    state = createIdleState();
    wasCapturing = false;
    practiceActive = false; // D-07 — abort any half-started practice
    setStatus(els.status, errorToStatusText(error));
    resetToggleToStart(els);
    resetReferenceToggleToIdle(els);
    resetPracticeToggleToIdle(els);
    levelBar.reset();
    readout.reset();
  }
}

/**
 * Release the mic + reset local audio state, leaving `wasCapturing` untouched.
 *
 * Why split this from fullReset: the visibility `visible` return path needs to
 * know whether the app WAS capturing before the hide (so it can flip the UI to
 * 已停止 + 开始 on return). The hide branch calls releaseMicKeepCaptureFlag()
 * (releases the mic, drops the handle, but leaves wasCapturing=true); the
 * subsequent visible branch reads wasCapturing, flips the UI, then drops the
 * flag. Stop-click / pagehide / beforeunload call fullReset() which also drops
 * the flag (no return path to read it).
 *
 * Idempotent via pipeline.releaseMic's guard (RESEARCH Pattern 3 / Pitfall 6).
 *
 * Phase 3 Plan 02 (T-02-07 ordering, extended): EVERY Phase 3 component's
 * reset() runs BEFORE the createIdleState reassignment. The reassignment nulls
 * the state fields — a reset() placed AFTER it would short-circuit via the
 * optional chain and leak stale state into the next capture. referenceTone.reset
 * is FIRST because it publishes onTargetChange(null) → pitchCurve.setTarget(null);
 * pitchCurve.reset is SECOND so the target-line null lands on the still-live
 * curve before the canvas state is cleared. Then engine/suppressor/buffer reset
 * in their existing Phase 2 order. referenceTone reset is FIRST so its
 * onTargetChange callback fires against the still-live pitchCurve (not the
 * createIdleState'd null one) — see T-02-07.
 */
function releaseMicKeepCaptureFlag(): void {
  // Phase 3 reference tone first — its reset() publishes onTargetChange(null)
  // which routes back into pitchCurve.setTarget(null). MUST run while
  // pitchCurve is still on `state`.
  state.referenceTone?.reset();
  // Phase 3 visualizer + octave suppressor + buffer.
  state.pitchCurve?.reset();
  // Phase 4 reset ordering (T-02-07 — MUST run before state = createIdleState
  // below; the reassignment nulls state.exerciseMode and a later
  // state.exerciseMode?.reset() would silent-no-op, leaking a stale
  // voicedFrames tally into the next practice — Pitfall 6 / D-07). Placed
  // AFTER pitchCurve.reset (whose setTarget(null) needs the still-live curve)
  // and BEFORE suppressor.reset (independent). D-07 abort-on-interrupt: the
  // exerciseMode.reset flips running=false + zeroes the scorer's counters;
  // scoreDisplay.reset clears the DOM to the placeholder.
  state.exerciseMode?.reset();
  state.scoreDisplay?.reset();
  state.suppressor?.reset();
  state.buffer?.clear();
  // Phase 2 (T-02-07): reset the pitch engine BEFORE the createIdleState
  // reassignment below. The reassignment replaces `state` with an idle object
  // whose `engine` field is null — so a `state.engine?.reset()` placed AFTER it
  // would be a SILENT NO-OP (the optional chain short-circuits on null) and the
  // stale 2048 window would bleed into the next capture. Resetting here clears
  // the ring buffer so the next startCapture begins detection from scratch.
  state.engine?.reset();
  state.pipeline?.releaseMic();
  // releaseMic already called cancelRaf (via hooks) + resetBar (via hooks).
  // Null local state so a later Start builds fresh; preserve wasCapturing for
  // the visibility visible branch to read. (createIdleState already nulls
  // every Phase 3 field — no separate `state.x = null` lines needed.)
  state = createIdleState();
  // Phase 4 EXER-02 (D-07 — abort-on-interrupt): releasing the mic ALWAYS
  // invalidates the practice. practiceActive MUST be false on exit so the
  // next rAF tick (after a fresh startCapture) skips the rolling-score block
  // until the user clicks 开始练习 again — otherwise the rolling block would
  // write a stale '采样不足' to the score display before the next practice
  // starts. Mirror the existing wasCapturing semantics (this fn preserves
  // wasCapturing for the visibility return path; practiceActive has no such
  // return-path need, so reset unconditionally).
  practiceActive = false;
}

/**
 * Full release + reset: release the mic, null local state, AND drop
 * wasCapturing. The entrypoint for Stop click, pagehide, and beforeunload
 * (none of these have a follow-up `visible` branch that needs the flag).
 */
function fullReset(): void {
  releaseMicKeepCaptureFlag();
  wasCapturing = false;
}

/**
 * Reset the reference-toggle UI to the idle appearance: disabled (the mic is
 * off, so no AudioContext to host the OscillatorNode), label reverted to
 * 播放参考音, aria-pressed false. Used by Stop click, the catch path, and the
 * visibility `visible` return path.
 *
 * Per the planner decision, the reference tone is only available while the mic
 * is ON (the AudioContext exists). When the mic stops, the toggle MUST disable
 * so a later click cannot construct an OscillatorNode on a closed/null ctx.
 */
function resetReferenceToggleToIdle(els: ReturnType<typeof getElements>): void {
  els.referenceToggle.disabled = true;
  els.referenceToggle.setAttribute('aria-pressed', 'false');
  els.referenceToggle.textContent = REFERENCE_TOGGLE_PLAY_LABEL;
}

/** Toggle into the STOP path (button click). */
function stopCapture(
  els: ReturnType<typeof getElements>,
  _levelBar: LevelBar,
): void {
  // releaseMic is the single idempotent entrypoint; its resetBar action owns
  // the level-bar reset (no duplicate levelBar.reset() here — single source of
  // truth per the plan). _levelBar kept in the signature for symmetry with
  // startCapture; prefixed to satisfy noUnusedParameters.
  fullReset();

  setStatus(els.status, StatusText.STOPPED);
  resetToggleToStart(els);
  resetReferenceToggleToIdle(els);
  // Phase 4 EXER-02 — mirror the resetReferenceToggleToIdle call: the practice
  // toggle reverts to disabled + 开始练习 + aria-pressed false. D-07 abort on
  // Stop-click (practiceActive was already reset inside fullReset →
  // releaseMicKeepCaptureFlag above).
  resetPracticeToggleToIdle(els);
}

/**
 * Build the visibilitychange handler. Only the `hidden` branch fires release;
 * the `visible` branch flips the UI back to 已停止 + 开始 IF the app was
 * capturing before the hide (D-04: NO auto-resume — never calls start()).
 */
function makeVisibilityHandler(
  els: ReturnType<typeof getElements>,
): () => void {
  return () => {
    if (document.visibilityState === 'hidden') {
      // Tab hidden / backgrounded — release the mic immediately (D-04 / AUDIO-06).
      // Idempotent: safe even if pagehide/beforeunload also fire for the same
      // hide event (RESEARCH Pitfall 6). Keep wasCapturing so the visible branch
      // can flip the UI on return.
      releaseMicKeepCaptureFlag();
      return;
    }
    // document.visibilityState === 'visible' — user came back to a backgrounded tab.
    // D-04: NO auto-resume — never call start() here. If the app was capturing
    // before the hide, flip the UI to 已停止 + 开始 so the user knows they must
    // click 开始 again to resume.
    if (wasCapturing) {
      setStatus(els.status, StatusText.STOPPED);
      resetToggleToStart(els);
      resetReferenceToggleToIdle(els);
      // Phase 4 EXER-02 (D-07 — practice was aborted by the hide-branch's
      // releaseMicKeepCaptureFlag; mirror the reference-toggle UI cleanup so
      // the practice toggle reverts to disabled + 开始练习).
      resetPracticeToggleToIdle(els);
      wasCapturing = false;
    }
  };
}

/**
 * Phase 3 Plan 02 — VIS-05 / D-11 reference-tone UI wiring.
 *
 * Builds the note-selector button group (one button per note in
 * {@link NOTE_SELECTOR_NOTES}) and wires the play/stop toggle. The toggle is
 * initially DISABLED (the AudioContext does not exist until the mic starts);
 * startCapture flips it enabled. Clicking the toggle with no note selected
 * surfaces a status prompt (请先选择一个参考音) instead of throwing.
 *
 * All note-name writes use textContent (T-03-XSS defense-in-depth — the names
 * come from a fixed constant array so there is no injection vector, but the
 * rule is enforced defensively).
 */
function wireReferenceToneControls(els: ReturnType<typeof getElements>): void {
  let selectedNote: string | null = null;
  let isPlaying = false;

  // Build the note buttons once. textContent only — the HTML-parsing assignment
  // path is forbidden (T-03-XSS defense-in-depth; the names come from a fixed
  // constant array so there is no injection vector, but the rule is enforced).
  for (const noteName of NOTE_SELECTOR_NOTES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'note-selector__note';
    btn.textContent = noteName;
    btn.setAttribute('aria-pressed', 'false');
    btn.addEventListener('click', () => {
      // Toggle selection: clicking the selected note again deselects it.
      if (selectedNote === noteName) {
        selectedNote = null;
        btn.classList.remove('note-selector__note--selected');
        btn.setAttribute('aria-pressed', 'false');
        return;
      }
      // Deselect the previous selection.
      const prevSelected = els.noteSelector.querySelector(
        '.note-selector__note--selected',
      );
      if (prevSelected) {
        prevSelected.classList.remove('note-selector__note--selected');
        prevSelected.setAttribute('aria-pressed', 'false');
      }
      selectedNote = noteName;
      btn.classList.add('note-selector__note--selected');
      btn.setAttribute('aria-pressed', 'true');
    });
    els.noteSelector.appendChild(btn);
  }

  // Wire the play/stop toggle. Disabled initially; startCapture enables it.
  els.referenceToggle.addEventListener('click', () => {
    const ref = state.referenceTone;
    if (!ref) {
      // Mic is off — no AudioContext. The button should already be disabled,
      // but guard against a stale handler anyway.
      return;
    }
    if (isPlaying) {
      ref.stop();
      isPlaying = false;
      els.referenceToggle.setAttribute('aria-pressed', 'false');
      els.referenceToggle.textContent = REFERENCE_TOGGLE_PLAY_LABEL;
      return;
    }
    if (!selectedNote) {
      setStatus(els.status, STATUS_PICK_NOTE_FIRST);
      return;
    }
    ref.play(selectedNote);
    isPlaying = true;
    els.referenceToggle.setAttribute('aria-pressed', 'true');
    els.referenceToggle.textContent = REFERENCE_TOGGLE_STOP_LABEL;
  });
}

/**
 * Phase 4 EXER-02 — D-03 silent-matching helpers. While a practice is running,
 * the reference-tone toggle + ALL note-selector buttons are DISABLED (no
 * oscillator access mid-practice — the user must rely on the dashed target
 * line + the per-segment curve color for pitch feedback). The enable helper
 * reverses both when the practice ends or is interrupted.
 *
 * Mirrors the wireReferenceToneControls disabled/enabled pattern at the
 * referenceToggle level, extended to cover the per-note button group too.
 */
function disableReferenceControls(els: ReturnType<typeof getElements>): void {
  els.referenceToggle.disabled = true;
  els.noteSelector
    .querySelectorAll<HTMLButtonElement>('.note-selector__note')
    .forEach((b) => {
      b.disabled = true;
    });
}

/**
 * Phase 4 EXER-02 — D-03 / D-08 — re-enable the reference-tone toggle + all
 * note-selector buttons after a practice ends (isFinished) or is interrupted
 * (release). Reverses {@link disableReferenceControls}.
 */
function enableReferenceControls(els: ReturnType<typeof getElements>): void {
  els.referenceToggle.disabled = false;
  els.noteSelector
    .querySelectorAll<HTMLButtonElement>('.note-selector__note')
    .forEach((b) => {
      b.disabled = false;
    });
}

/**
 * Phase 4 EXER-02 — reset the practice-toggle UI to the idle appearance:
 * disabled (the mic is off, so no AudioContext — no practice can start), label
 * reverted to 开始练习, aria-pressed false. Mirror
 * {@link resetReferenceToggleToIdle} (D-05 — practice is an overlay layer on
 * top of mic capture; when the mic stops, the toggle MUST disable).
 *
 * Called from the SAME three sites as resetReferenceToggleToIdle: the
 * startCapture catch path, stopCapture, and the visibility `visible` return
 * path. Together with releaseMicKeepCaptureFlag's state-object resets
 * (exerciseMode.reset + scoreDisplay.reset) this completes the D-07
 * abort-on-interrupt UI cleanup.
 */
function resetPracticeToggleToIdle(els: ReturnType<typeof getElements>): void {
  els.practiceToggle.disabled = true;
  els.practiceToggle.setAttribute('aria-pressed', 'false');
  els.practiceToggle.textContent = PRACTICE_TOGGLE_START_LABEL;
}

/**
 * Phase 4 EXER-02 — begin a 10-second A4 pitch-matching practice. Mirrors the
 * shape of the wireReferenceToneControls click handler but composes the EXER-01
 * framework: mode.start() owns the per-practice state (D-14 — scorer reset
 * inside start); pitchCurve.setTarget(A4_HZ) reuses the Phase 3 dashed target
 * line (D-04 — visual reuse); disableReferenceControls silences the
 * reference-tone UI for the practice duration (D-03 — silent matching).
 *
 * The toggle is disabled + label-swapped to 结束练习 on entry — this prevents
 * double-start (T-04-10 race) AND gives the user a manual early-exit path
 * (clicking 结束练习 mid-practice routes through fullReset via
 * wireExerciseControls' click handler, mirroring D-07 abort semantics — no
 * score is displayed for an aborted practice).
 */
function startPractice(els: ReturnType<typeof getElements>): void {
  // Defensive — caller (wireExerciseControls) already checks state.handle,
  // but guard anyway so a stale handler cannot fire on a null state.
  if (!state.handle || !state.exerciseMode || !state.scoreDisplay || !state.pitchCurve) {
    return;
  }
  // CF-04 — same time axis as PitchResult.time and as exerciseMode.isFinished.
  const startTime = state.handle.ctx.currentTime;
  // D-14 — scorer reset inside start(): each practice counts from its own
  // first voiced frame; no visualization-clear dependency.
  state.exerciseMode.start(startTime);
  // D-04 — reuse Phase 3 dashed target line; A4_HZ imported from
  // reference-tone (single source of truth, planner open-decision 5 option A).
  state.pitchCurve.setTarget(A4_HZ);
  // D-03 — silent matching: disable the reference toggle + note-selector.
  disableReferenceControls(els);
  // Disable + label-swap on entry — prevents double-start (T-04-10) and gives
  // the user the 结束练习 early-exit affordance.
  els.practiceToggle.disabled = true;
  els.practiceToggle.setAttribute('aria-pressed', 'true');
  els.practiceToggle.textContent = PRACTICE_TOGGLE_STOP_LABEL;
  // Module-level mutable state — mirror the wasCapturing pattern.
  practiceActive = true;
  practiceStartTime = startTime;
  exerciseModeDuration = DEFAULT_DURATION_SEC;
}

/**
 * Phase 4 EXER-02 — wire the 开始练习 / 结束练习 toggle. Mirror the structure of
 * {@link wireReferenceToneControls} (D-11): the toggle starts DISABLED in
 * index.html; startCapture flips it enabled once the AudioContext exists.
 *
 * Click routing:
 *   - Mic off (state.handle === null): surface STATUS_PRACTICE_NEEDS_MIC
 *     (mirror STATUS_PICK_NOTE_FIRST pattern).
 *   - Practice active (practiceActive === true): the user clicked 结束练习
 *     mid-practice — treat as an early abort. fullReset routes through
 *     releaseMicKeepCaptureFlag → exerciseMode.reset (D-07 — no score
 *     displayed for an aborted practice); the cleanup resets every UI surface.
 *   - Otherwise: start a fresh practice via {@link startPractice}.
 */
function wireExerciseControls(els: ReturnType<typeof getElements>): void {
  els.practiceToggle.addEventListener('click', () => {
    // D-05 — practice is an overlay layer on top of mic capture.
    if (state.handle === null) {
      setStatus(els.status, STATUS_PRACTICE_NEEDS_MIC);
      return;
    }
    if (practiceActive) {
      // 结束练习 mid-practice — early abort, D-07 semantics (no score).
      // fullReset → releaseMicKeepCaptureFlag → state.exerciseMode?.reset()
      // + state.scoreDisplay?.reset() + practiceActive = false. The UI cleanup
      // (resetPracticeToggleToIdle) lands here in the caller, mirroring how
      // resetReferenceToggleToIdle is wired.
      fullReset();
      setStatus(els.status, StatusText.STOPPED);
      resetToggleToStart(els);
      resetReferenceToggleToIdle(els);
      resetPracticeToggleToIdle(els);
      return;
    }
    startPractice(els);
  });
}

function wireUi(): void {
  // D-03 / AUDIO-05: install the load-time secure-context gate BEFORE any
  // mic-related handler is attached. If the app is on an insecure non-localhost
  // origin, the full-screen block overlay is shown and the →HTTPS button is
  // wired; the toggle handler below is still attached (the overlay sits on top
  // of it via z-index, so the user cannot reach it while insecure). localhost
  // and HTTPS origins take the no-op early return inside the gate.
  installSecureContextGate();

  const els = getElements();
  const levelBar = new LevelBar(els.fill);

  // Single Start/Stop toggle button (CONTEXT.md Claude's Discretion).
  els.toggle.addEventListener('click', () => {
    const isCapturing = state.handle !== null;
    if (isCapturing) {
      stopCapture(els, levelBar);
    } else {
      void startCapture(els, levelBar);
    }
  });

  // Phase 3 Plan 02 — wire the D-11 note-selector + play/stop toggle.
  wireReferenceToneControls(els);

  // Phase 4 Plan 02 — wire the D-05/D-06 开始练习 / 结束练习 toggle + the
  // EXER-02 ScoreDisplay. Toggle starts disabled in index.html; startCapture
  // flips it enabled once the AudioContext exists.
  wireExerciseControls(els);

  // D-04 / AUDIO-06: route the three DOM lifecycle events to the SAME idempotent
  // release entrypoint. Pitfall 6 (double track.stop / closed-ctx close) is
  // mitigated by pipeline.releaseMic's guard; multiple events firing for the
  // same hide are safe. pagehide/beforeunload use fullReset (no return path);
  // visibilitychange uses onVisibility which keeps wasCapturing for the
  // visible-branch UI flip.
  const onVisibility = makeVisibilityHandler(els);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', fullReset);
  window.addEventListener('beforeunload', fullReset);

  setStatus(els.status, StatusText.IDLE);
  levelBar.reset();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', wireUi);
} else {
  wireUi();
}
