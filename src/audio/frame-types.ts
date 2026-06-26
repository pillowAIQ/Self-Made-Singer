// src/audio/frame-types.ts
// The load-bearing Phase 1 → Phase 2 handoff contract.
//
// Phase 1 worklet emits one `frame` message per 128-sample quantum. Phase 2's
// MPM detector consumes these frames by accumulating `samples` into 2048-sample
// windows — WITHOUT any change to the wire format. That is the whole point of
// forwarding raw samples (not pre-computed RMS): the contract is forward-
// compatible with the detector that arrives in Phase 2.
//
// See RESEARCH §Frame Data Contract for the full rationale.

export interface FrameMessage {
  type: 'frame';
  /** mono PCM samples for one render quantum (128 at 44.1/48kHz) */
  samples: Float32Array;
  /** AudioWorkletGlobalScope.currentTime at the quantum this frame came from */
  time: number;
  /** ctx.sampleRate read at AudioContext construction (never hardcoded — CF-04) */
  sampleRate: number;
}

/**
 * Defensive guard for port.onmessage: the AudioWorklet port is the trust
 * boundary between the audio render thread and the main thread. Phase 2 will
 * attach the pitchy detector and may add new message variants; for Phase 1 we
 * accept only well-formed `frame` messages and ignore anything else.
 */
export function isFrameMessage(data: unknown): data is FrameMessage {
  if (typeof data !== 'object' || data === null) return false;
  const d = data as Record<string, unknown>;
  return (
    d.type === 'frame' &&
    d.samples instanceof Float32Array &&
    typeof d.time === 'number' &&
    typeof d.sampleRate === 'number'
  );
}
