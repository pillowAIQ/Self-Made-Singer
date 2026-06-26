// src/main.ts — app entry.
//
// Wires the Phase 1 walking skeleton end-to-end:
//   toggle button (click) → AudioPipeline.start() (INSIDE the gesture, AUDIO-04)
//   → AudioWorklet posts 128-sample frames → frameQueue
//   → requestAnimationFrame drains queue → computeRMS → rmsToLevel → LevelBar
//
// Per CF-05 the render path uses requestAnimationFrame, NEVER setInterval.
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

import './style.css';
import { AudioPipeline, type AudioPipelineHandle } from './audio/audio-pipeline';
import { computeRMS, rmsToLevel } from './audio/rms';
import { installSecureContextGate } from './ui/secure-context-gate';
import { LevelBar } from './ui/level-bar';
import { StatusText, errorToStatusText, setStatus } from './ui/status';

const TOGGLE_START_LABEL = '开始';
const TOGGLE_STOP_LABEL = '停止';

interface AppState {
  pipeline: AudioPipeline | null;
  handle: AudioPipelineHandle | null;
  rafId: number | null;
}

function createIdleState(): AppState {
  return { pipeline: null, handle: null, rafId: null };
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
} {
  const toggle = document.getElementById('toggle');
  const status = document.getElementById('status');
  const fill = document.getElementById('level-bar-fill');
  if (!toggle || !status || !fill) {
    throw new Error('Required DOM elements (#toggle, #status, #level-bar-fill) missing');
  }
  return {
    toggle: toggle as HTMLButtonElement,
    status: status as HTMLParagraphElement,
    fill: fill as HTMLDivElement,
  };
}

/**
 * The rAF tick: drain every queued frame, compute RMS for each, keep the latest,
 * and write the level bar ONCE. This is the ONLY place DOM level-bar writes
 * happen (RESEARCH §Pitfall 5).
 */
function startRafLoop(handle: AudioPipelineHandle, levelBar: LevelBar): number {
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
      }
    }
    if (sawFrame) {
      levelBar.setLevel(rmsToLevel(latestRms));
    }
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
  // Build the pipeline INSIDE the gesture (AUDIO-04 gesture anchoring).
  const pipeline = new AudioPipeline();
  try {
    const handle = await pipeline.start();
    state.pipeline = pipeline;
    state.handle = handle;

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

    // Mark capturing for the visibility `visible` return-path UI flip (D-04).
    wasCapturing = true;

    state.rafId = startRafLoop(handle, levelBar);
  } catch (error) {
    // getUserMedia rejection or addModule failure — surface a basic Chinese
    // status message and leave the app idle. Deep recovery is Phase 6.
    pipeline.stop();
    state = createIdleState();
    wasCapturing = false;
    setStatus(els.status, errorToStatusText(error));
    resetToggleToStart(els);
    levelBar.reset();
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
 */
function releaseMicKeepCaptureFlag(): void {
  state.pipeline?.releaseMic();
  // releaseMic already called cancelRaf (via hooks) + resetBar (via hooks).
  // Null local state so a later Start builds fresh; preserve wasCapturing for
  // the visibility visible branch to read.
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
      wasCapturing = false;
    }
  };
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
