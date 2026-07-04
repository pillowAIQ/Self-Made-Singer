// src/audio/audio-pipeline.ts
//
// Orchestrates the Phase 1 audio capture pipeline:
//   getUserMedia (AEC/AGC/NS off) → gesture-created AudioContext →
//   ctx.audioWorklet.addModule(workletUrl from ?url) → MediaStreamSource →
//   AudioWorkletNode('rms-source-processor') → frame queue
//
// Per D-02 there is NO main-thread fallback analyser path anywhere in this file
// (the AudioWorklet route is the only path).
// Per RESEARCH §Anti-Patterns the AudioWorkletNode is NEVER connected to the
// context destination (would create a mic-monitoring feedback loop).
//
// Lifecycle (Plan 02 hardened):
//   - start() is called INSIDE the 开始 click gesture (AUDIO-04). If the
//     gesture-created AudioContext arrives in state 'suspended' (autoplay
//     policy), start() calls ctx.resume() INSIDE the same gesture and BEFORE
//     addModule, and refuses to proceed on a still-suspended context
//     (RESEARCH Pitfall 4: capture "works" but no audio flows).
//   - stop() delegates to the idempotent releaseMic() built via createReleaseMic
//     (RESEARCH Pattern 3). releaseMic is exposed on the instance so main.ts
//     can wire visibilitychange/pagehide/beforeunload to the SAME entrypoint
//     (AUDIO-06). The releaseMic action list covers all five cleanup steps:
//       stop tracks → disconnect source/node → close ctx → cancel rAF → reset bar
//     The cancel-rAF and reset-bar actions come from main.ts via
//     setReleaseHooks(), so the pipeline does not reach into UI code.
//
// The frameQueue exposed on the returned handle is the ONLY thing the UI
// reads; onmessage NEVER writes to the DOM directly (RESEARCH §Pitfall 5).

import { buildAudioConstraints, verifyConstraints } from './constraints';
import { createReleaseMic } from './release';
import type { FrameMessage } from './frame-types';
import { isFrameMessage } from './frame-types';
// RESEARCH §Pattern 1: Vite `?url` import gives the built worklet module URL.
// There is NO `?worklet` suffix in Vite (correction to CLAUDE.md).
import workletUrl from './worklets/rms-source-processor.ts?url';

/** Handle returned by AudioPipeline.start(); consumed by the UI wiring. */
export interface AudioPipelineHandle {
  /** The AudioContext's sample rate — never hardcoded (CF-04). */
  readonly sampleRate: number;
  /**
   * The gesture-created AudioContext. Phase 3 Plan 02 exposes this so the
   * reference-tone OscillatorNode+GainNode can be hosted on the same context
   * as the mic capture graph (RESEARCH §Open Question A5 — reuse, don't spawn
   * a second context). The ctx lifecycle is still owned here: created in
   * start(), closed in releaseMic(). Phase 3 only READS it.
   */
  readonly ctx: AudioContext;
  /**
   * Frame queue. The UI drains this on a requestAnimationFrame tick and
   * computes RMS per frame. Never write to the DOM from inside onmessage.
   */
  readonly frameQueue: FrameMessage[];
  /** The underlying MediaStream, exposed for stop()/release. */
  readonly stream: MediaStream;
}

/**
 * UI-side hooks that main.ts registers so the pipeline's idempotent releaseMic
 * can cancel the rAF loop and reset the level bar — the pipeline does not own
 * the rAF handle or the LevelBar instance, so main.ts hands them in.
 */
export interface ReleaseHooks {
  /** Cancel the requestAnimationFrame loop draining the frame queue. */
  cancelRaf: () => void;
  /** Reset the RMS level bar to 0. */
  resetBar: () => void;
}

export class AudioPipeline {
  /**
   * Start mic capture. MUST be called from inside a user gesture (the 开始
   * click handler in src/main.ts). Throws on getUserMedia rejection,
   * AudioContext/addModule failure, or if the gesture-anchored resume() does
   * not flip a suspended context to 'running' (RESEARCH Pitfall 4).
   */
  async start(): Promise<AudioPipelineHandle> {
    // 1. getUserMedia FIRST — gesture-gated and most likely to throw.
    //    CF-03 / AUDIO-01: disable AEC/AGC/NS, verify via getSettings.
    const stream = await navigator.mediaDevices.getUserMedia(buildAudioConstraints());

    const flags = verifyConstraints(stream);
    if (flags) {
      // WebKit bug #179411: Safari may ignore echoCancellation:false.
      // Log a SINGLE warning, never block startup (CF-03 / RESEARCH Pitfall 2).
      // Do NOT log raw audio samples (T-01-02 — privacy).
      const mismatched: string[] = [];
      if (flags.echoCancellation) mismatched.push('echoCancellation');
      if (flags.autoGainControl) mismatched.push('autoGainControl');
      if (flags.noiseSuppression) mismatched.push('noiseSuppression');
      if (mismatched.length > 0) {
        console.warn(
          `[audio-pipeline] 浏览器忽略了以下音频约束: ${mismatched.join(', ')}。` +
            'Safari 可能忽略 echoCancellation:false (WebKit #179411)，' +
            '这可能在 Phase 2 影响音高检测精度。',
        );
      }
    }

    // 2. Create AudioContext LAZILY inside the gesture (RESEARCH Pitfall 4).
    //    CF-04: read ctx.sampleRate HERE and carry it in every frame message.
    const ctx = new AudioContext();
    const sampleRate = ctx.sampleRate; // never hardcode 44100

    // 3. AUDIO-04 / RESEARCH Pattern 2: if the gesture-created context arrives
    //    suspended (autoplay policy), resume() INSIDE the same gesture and
    //    BEFORE addModule. This is the path that makes capture work on
    //    production HTTPS iPhone, not just localhost. If resume() does not flip
    //    state to 'running', refuse to proceed — a suspended context would
    //    silently capture nothing (Pitfall 4).
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    if (ctx.state !== 'running') {
      // Pitfall 4 regression guard: never silently proceed on suspended.
      // Throwing here surfaces the failure to the caller (main.ts start path),
      // which sets a status message and leaves the app idle.
      throw new Error(
        'AudioContext could not be resumed inside the user gesture ' +
          `(state="${ctx.state}"); cannot start capture.`,
      );
    }

    // 4. Load the worklet module via the Vite ?url import (RESEARCH Pattern 1).
    await ctx.audioWorklet.addModule(workletUrl);

    // 5. Wire the graph: source → worklet node. Do NOT connect to destination.
    const source = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, 'rms-source-processor');
    source.connect(node);
    // The node is intentionally NOT connected to the destination (feedback).

    // 6. Frame queue. onmessage ONLY pushes — no DOM writes (RESEARCH Pitfall 5).
    const frameQueue: FrameMessage[] = [];
    node.port.onmessage = (e: MessageEvent) => {
      const data: unknown = e.data;
      if (isFrameMessage(data)) {
        frameQueue.push(data);
      }
    };

    // Stash refs. Build the idempotent releaseMic with the audio-side actions
    // (stop/disconnect/close); main.ts registers the cancelRaf/resetBar hooks
    // via setReleaseHooks() — those actions are read at release time so they
    // see whatever hooks were registered before release fires.
    this.#ctx = ctx;
    this.#source = source;
    this.#node = node;
    this.#stream = stream;
    this.#releaseHooks = null;
    this.buildReleaseMic();

    return { sampleRate, ctx, frameQueue, stream };
  }

  /**
   * Stop capture and release resources. Idempotent: delegates to the
   * pipeline's releaseMic (built via createReleaseMic), which is safe to call
   * any number of times. Exposed as `pipeline.releaseMic` for direct use by
   * main.ts's DOM lifecycle wiring.
   *
   * Kept as a thin wrapper so existing callers (e.g. the error path in
   * start()) can call stop() by name; pipeline.releaseMic is the canonical
   * entrypoint main.ts wires to visibilitychange/pagehide/beforeunload.
   */
  stop(): void {
    this.releaseMic();
  }

  /**
   * Register the UI-side release hooks (cancelRaf + resetBar). main.ts calls
   * this immediately after a successful start() so that a later releaseMic
   * (from Stop click, visibilitychange, pagehide, or beforeunload) cancels the
   * rAF loop and resets the level bar.
   */
  setReleaseHooks(hooks: ReleaseHooks): void {
    this.#releaseHooks = hooks;
  }

  // ---- Private state -----------------------------------------------------

  // Audio-side refs (set on start, nulled on release).
  #ctx: AudioContext | null = null;
  #source: MediaStreamAudioSourceNode | null = null;
  #node: AudioWorkletNode | null = null;
  #stream: MediaStream | null = null;
  // UI-side hooks (set via setReleaseHooks after a successful start).
  #releaseHooks: ReleaseHooks | null = null;
  // The idempotent release function. Built (and rebuilt on each start) from
  // createReleaseMic; the guard lives inside the factory closure.
  // Declared via a class field initializer so `releaseMic` is always callable
  // (a releaseMic call before any start() is a safe no-op).
  releaseMic: () => void = createReleaseMic({});

  /**
   * Build (or rebuild) the idempotent releaseMic from the current audio refs
   * + whatever release hooks have been / will be registered. The hooks are
   * read at RELEASE time (inside the action callbacks) so setReleaseHooks()
   * called any time before release takes effect.
   *
   * Called on each successful start(); the previous releaseMic (if any) is
   * replaced — its guard is irrelevant once we have a fresh capture.
   *
   * Ref lifecycle within the FIRST releaseMic call (action order is fixed by
   * createReleaseMic: stop → disconnect → close → cancelRaf → resetBar):
   *   - stop:       read+null #stream (stop every track).
   *   - disconnect: read+null #source/#node (disconnect from graph).
   *   - close:      read+null #ctx (close the AudioContext).
   *   - cancelRaf:  read #releaseHooks (still set — close does NOT touch it),
   *                 call hooks.cancelRaf().
   *   - resetBar:   read #releaseHooks, call hooks.resetBar(), then null it
   *                 (last action — safe to drop the UI ref now).
   * Each action reads+nulls only ITS OWN refs; no action reads a ref that an
   * earlier action nulled. createReleaseMic's guard guarantees this order on
   * the first call and a total no-op on every subsequent call.
   */
  private buildReleaseMic(): void {
    const self = this;
    this.releaseMic = createReleaseMic({
      stop: () => {
        if (self.#stream) {
          for (const track of self.#stream.getAudioTracks()) {
            track.stop();
          }
          self.#stream = null;
        }
      },
      disconnect: () => {
        try {
          self.#source?.disconnect();
        } catch {
          /* already disconnected — idempotent guard handles re-entry */
        }
        try {
          self.#node?.disconnect();
        } catch {
          /* already disconnected */
        }
        self.#source = null;
        self.#node = null;
      },
      close: () => {
        // #ctx is still set here (stop/disconnect only nulled stream/source/node).
        if (self.#ctx) {
          void self.#ctx.close();
          self.#ctx = null;
        }
      },
      cancelRaf: () => {
        // #releaseHooks is still set (close does NOT touch it; resetBar nulls it).
        self.#releaseHooks?.cancelRaf();
      },
      resetBar: () => {
        self.#releaseHooks?.resetBar();
        // Last action — safe to drop the UI ref so a stale rAF/bar is not held.
        self.#releaseHooks = null;
      },
    });
  }
}
