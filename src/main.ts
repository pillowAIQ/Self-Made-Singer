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
import { ReferenceToneControl } from './ui/reference-tone';
import { StatusText, errorToStatusText, setStatus } from './ui/status';

const TOGGLE_START_LABEL = '开始';
const TOGGLE_STOP_LABEL = '停止';
/** Phase 3 reference-toggle label while a reference tone is playing. */
const REFERENCE_TOGGLE_PLAY_LABEL = '播放参考音';
/** Phase 3 reference-toggle label while no reference tone is playing. */
const REFERENCE_TOGGLE_STOP_LABEL = '停止参考音';
/** Status prompt when the user clicks the toggle without selecting a note. */
const STATUS_PICK_NOTE_FIRST = '请先选择一个参考音';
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

function getElements(): {
  toggle: HTMLButtonElement;
  status: HTMLParagraphElement;
  fill: HTMLDivElement;
  pitchReadout: HTMLSpanElement;
  pitchCanvas: HTMLCanvasElement;
  referenceToggle: HTMLButtonElement;
  noteSelector: HTMLDivElement;
} {
  const toggle = document.getElementById('toggle');
  const status = document.getElementById('status');
  const fill = document.getElementById('level-bar-fill');
  const pitchReadout = document.getElementById('pitch-readout');
  const pitchCanvas = document.getElementById('pitch-curve');
  const referenceToggle = document.getElementById('reference-toggle');
  const noteSelector = document.getElementById('note-selector');
  if (
    !toggle ||
    !status ||
    !fill ||
    !pitchReadout ||
    !pitchCanvas ||
    !referenceToggle ||
    !noteSelector
  ) {
    throw new Error(
      'Required DOM elements (#toggle, #status, #level-bar-fill, #pitch-readout, #pitch-curve, #reference-toggle, #note-selector) missing',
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
        if (probe) probe.t0 = performance.now();
        engine.push(frame);
      }
    }
    if (sawFrame) {
      levelBar.setLevel(rmsToLevel(latestRms));
    }
    // Phase 3 Plan 02 (CF-06): Canvas redraw runs ONCE per tick AFTER the
    // while-drain, on the SAME rAF loop — never a second rAF, never a
    // fixed-interval timer. handle.ctx.currentTime is the wall-clock axis the
    // buffer's time-based eviction uses.
    const nowTime = handle.ctx.currentTime;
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

    state.rafId = startRafLoop(handle, levelBar, engine, probe, buffer, pitchCurve, snapBuf);
  } catch (error) {
    // getUserMedia rejection or addModule failure — surface a basic Chinese
    // status message and leave the app idle. Deep recovery is Phase 6.
    pipeline.stop();
    // Defensive: if Phase 3 components were constructed before the throw, reset
    // them now so no live state leaks into the next capture attempt. All
    // optional-chain no-ops if construction did not reach them.
    state.pitchCurve?.reset();
    state.referenceTone?.reset();
    state.suppressor?.reset();
    state.buffer?.clear();
    state = createIdleState();
    wasCapturing = false;
    setStatus(els.status, errorToStatusText(error));
    resetToggleToStart(els);
    resetReferenceToggleToIdle(els);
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
