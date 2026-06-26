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

    setStatus(els.status, StatusText.CAPTURING);
    els.toggle.textContent = TOGGLE_STOP_LABEL;
    els.toggle.setAttribute('aria-pressed', 'true');

    state.rafId = startRafLoop(handle, levelBar);
  } catch (error) {
    // getUserMedia rejection or addModule failure — surface a basic Chinese
    // status message and leave the app idle. Deep recovery is Phase 6.
    pipeline.stop();
    state = createIdleState();
    setStatus(els.status, errorToStatusText(error));
    els.toggle.textContent = TOGGLE_START_LABEL;
    els.toggle.setAttribute('aria-pressed', 'false');
    levelBar.reset();
  }
}

/** Toggle into the STOP path. */
function stopCapture(els: ReturnType<typeof getElements>, levelBar: LevelBar): void {
  state.pipeline?.stop();
  cancelRafLoop();
  levelBar.reset();
  state = createIdleState();

  setStatus(els.status, StatusText.STOPPED);
  els.toggle.textContent = TOGGLE_START_LABEL;
  els.toggle.setAttribute('aria-pressed', 'false');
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

  setStatus(els.status, StatusText.IDLE);
  levelBar.reset();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', wireUi);
} else {
  wireUi();
}
