// src/audio/release.ts — idempotent releaseMic factory (RESEARCH §Pattern 3, AUDIO-06).
//
// Phase 1 release may fire from up to THREE sources — Stop click,
// visibilitychange (hidden), pagehide, beforeunload — and on a single tab-switch
// multiple of these can fire (RESEARCH §Pitfall 6). The cleanup actions
// (track.stop, ctx.close) are NOT safe to invoke twice: a second track.stop()
// throws, ctx.close() on a closed context rejects. The guard MUST make a
// second/third/Nth call a no-op.
//
// The factory is pure w.r.t. the AudioPipeline: it owns only the `released`
// guard + the action list handed to it. This makes it unit-testable with stub
// counters (tests/release.test.ts), no real AudioContext needed.
//
// Partial-failure policy (01-02-PLAN.md Task 2 <behavior> bullet 3):
//   - Flip the guard FIRST (before invoking any action) so a re-entrant call
//     during cleanup is safe.
//   - Wrap EACH action in try/catch so one throwing does not skip the rest.
//   - Log caught errors via console.warn (NOT console.error — these are
//     expected on duplicate lifecycle events, not real errors).
//   - The guard still flips even if an action threw, so a retry does NOT
//     double-invoke the actions that already ran (Pitfall 6 regression test).

/** Cleanup actions handed to createReleaseMic. All optional. */
export interface ReleaseActions {
  /** Stop every audio track on the captured stream (releases mic hardware). */
  stop?: () => void;
  /** Disconnect the MediaStreamSource + AudioWorkletNode from the graph. */
  disconnect?: () => void;
  /** Close the AudioContext (releases its resources). May be async. */
  close?: () => Promise<void> | void;
  /** Cancel the requestAnimationFrame loop draining the frame queue. */
  cancelRaf?: () => void;
  /** Reset the RMS level bar to 0 (single source of truth for the bar reset). */
  resetBar?: () => void;
}

/** The fixed order actions are invoked — matches the System Architecture Diagram RELEASE PATH. */
const ACTION_ORDER: ReadonlyArray<keyof ReleaseActions> = [
  'stop',
  'disconnect',
  'close',
  'cancelRaf',
  'resetBar',
] as const;

/**
 * Build an idempotent release function from the given cleanup actions.
 *
 * The returned function:
 *   - On FIRST call: flips the internal guard, then invokes each provided
 *     action in declaration order (stop → disconnect → close → cancelRaf →
 *     resetBar). Each action is wrapped in try/catch — a throw is logged via
 *     console.warn but does NOT skip the remaining actions and does NOT un-flip
 *     the guard.
 *   - On SECOND and subsequent calls: returns immediately (no-op). The
 *     underlying actions are NEVER invoked again, and no throw escapes.
 *
 * `close()` may return a Promise; we intentionally do NOT await it inside the
 * factory (release is fire-and-forget from the DOM event handlers — awaiting
 * would block the visibilitychange handler). The pipeline's close() is the
 * underlying ctx.close() which is itself fire-and-forget-safe.
 */
export function createReleaseMic(actions: ReleaseActions): () => void {
  // The single idempotency guard. Closed over by the returned closure.
  // `let` (not const) — this is the one mutable cell the factory owns.
  let released = false;

  return function releaseMic(): void {
    // Idempotency: a second call is a no-op (Pitfall 6 mitigation).
    if (released) return;

    // Flip the guard FIRST so a re-entrant call (e.g. an action synchronously
    // triggering another lifecycle event) is safe.
    released = true;

    for (const key of ACTION_ORDER) {
      const action = actions[key];
      if (typeof action !== 'function') continue;
      try {
        // We intentionally do not await `close()` — see jsdoc on the factory.
        void action();
      } catch (err) {
        // Expected on duplicate lifecycle events (e.g. ctx.close() on an
        // already-closed context). Log and continue; the remaining actions
        // still run. Do NOT log raw audio samples (T-01-08 — privacy: only
        // string error messages, never sample buffers).
        console.warn(
          `[release] cleanup action "${key}" threw (likely duplicate lifecycle event):`,
          err,
        );
      }
    }
  };
}
