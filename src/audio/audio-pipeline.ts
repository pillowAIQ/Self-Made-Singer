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
// Lifecycle (Phase 1 = thinnest slice):
//   - start() is structured to be called INSIDE the 开始 click gesture
//     (AUDIO-04). Plan 02 hardens it with ctx.resume() from suspended.
//   - stop() is a basic version: track.stop(), source.disconnect(),
//     node.disconnect(), ctx.close(), clear frameQueue. Plan 02 hardens it
//     into an idempotent releaseMic() wired to visibilitychange/pagehide.
//
// The frameQueue exposed on the returned handle is the ONLY thing the UI
// reads; onmessage NEVER writes to the DOM directly (RESEARCH §Pitfall 5).

import { buildAudioConstraints, verifyConstraints } from './constraints';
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
   * Frame queue. The UI drains this on a requestAnimationFrame tick and
   * computes RMS per frame. Never write to the DOM from inside onmessage.
   */
  readonly frameQueue: FrameMessage[];
  /** The underlying MediaStream, exposed for stop()/release. */
  readonly stream: MediaStream;
}

export class AudioPipeline {
  /**
   * Start mic capture. MUST be called from inside a user gesture (the 开始
   * click handler in src/main.ts). Throws on getUserMedia rejection or
   * AudioContext/addModule failure — the caller is responsible for surfacing
   * the error via setStatus().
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

    // 3. Load the worklet module via the Vite ?url import (RESEARCH Pattern 1).
    await ctx.audioWorklet.addModule(workletUrl);

    // 4. Wire the graph: source → worklet node. Do NOT connect to destination.
    const source = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, 'rms-source-processor');
    source.connect(node);
    // The node is intentionally NOT connected to the destination (feedback).

    // 5. Frame queue. onmessage ONLY pushes — no DOM writes (RESEARCH Pitfall 5).
    const frameQueue: FrameMessage[] = [];
    node.port.onmessage = (e: MessageEvent) => {
      const data: unknown = e.data;
      if (isFrameMessage(data)) {
        frameQueue.push(data);
      }
    };

    // Stash refs for stop(). The idempotent-release hardening lands in plan 02.
    this.#ctx = ctx;
    this.#source = source;
    this.#node = node;
    this.#stream = stream;

    return { sampleRate, frameQueue, stream };
  }

  /**
   * Stop capture and release resources. Basic version (plan 02 hardens into
   * an idempotent releaseMic() with visibilitychange wiring). Safe to call
   * once; the null-guard / idempotency lands in plan 02.
   */
  stop(): void {
    if (this.#stream) {
      for (const track of this.#stream.getAudioTracks()) {
        track.stop();
      }
    }
    try {
      this.#source?.disconnect();
    } catch {
      /* already disconnected — plan 02 adds idempotent guard */
    }
    try {
      this.#node?.disconnect();
    } catch {
      /* already disconnected */
    }
    if (this.#ctx) {
      void this.#ctx.close();
    }
    this.#ctx = null;
    this.#source = null;
    this.#node = null;
    this.#stream = null;
  }

  // Private refs (prefixed with # for true encapsulation).
  #ctx: AudioContext | null = null;
  #source: MediaStreamAudioSourceNode | null = null;
  #node: AudioWorkletNode | null = null;
  #stream: MediaStream | null = null;
}
