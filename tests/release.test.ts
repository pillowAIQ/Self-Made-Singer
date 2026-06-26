// @vitest-environment node
//
// tests/release.test.ts — Wave 0 unit tests for the idempotent releaseMic factory.
//
// Per VALIDATION.md §Wave 0 Requirements and 01-02-PLAN.md Task 2, this file
// covers AUDIO-06 / D-04: the idempotent release helper that the DOM lifecycle
// events (visibilitychange/pagehide/beforeunload) route to.
//
// RESEARCH §Pitfall 6 is the load-bearing regression: calling track.stop()
// twice throws; ctx.close() on a closed context rejects. The idempotent guard
// MUST make a second/third/Nth call a no-op (zero invocations of the underlying
// actions, zero throws).
//
// The factory (createReleaseMic) is pure w.r.t. AudioPipeline — it owns only
// the `released` guard + the action list — so we test it with stub counters,
// no real AudioContext needed.

import { describe, it, expect, vi } from 'vitest';
import { createReleaseMic } from '../src/audio/release';

/** Build a stub actions object whose methods increment per-method counters. */
function makeCounters() {
  return {
    stop: vi.fn(),
    disconnect: vi.fn(),
    close: vi.fn(),
    cancelRaf: vi.fn(),
    resetBar: vi.fn(),
  };
}

describe('createReleaseMic — single call', () => {
  it('invokes every provided action exactly once on the first call', () => {
    const counters = makeCounters();
    const releaseMic = createReleaseMic(counters);
    releaseMic();
    expect(counters.stop).toHaveBeenCalledTimes(1);
    expect(counters.disconnect).toHaveBeenCalledTimes(1);
    expect(counters.close).toHaveBeenCalledTimes(1);
    expect(counters.cancelRaf).toHaveBeenCalledTimes(1);
    expect(counters.resetBar).toHaveBeenCalledTimes(1);
  });

  it('invokes actions in declaration order: stop -> disconnect -> close -> cancelRaf -> resetBar', () => {
    const order: string[] = [];
    const releaseMic = createReleaseMic({
      stop: () => {
        order.push('stop');
      },
      disconnect: () => {
        order.push('disconnect');
      },
      close: () => {
        order.push('close');
      },
      cancelRaf: () => {
        order.push('cancelRaf');
      },
      resetBar: () => {
        order.push('resetBar');
      },
    });
    releaseMic();
    expect(order).toEqual([
      'stop',
      'disconnect',
      'close',
      'cancelRaf',
      'resetBar',
    ]);
  });
});

describe('createReleaseMic — idempotency (Pitfall 6 regression)', () => {
  it('calling releaseMic a second time is a no-op (zero new invocations)', () => {
    const counters = makeCounters();
    const releaseMic = createReleaseMic(counters);
    releaseMic();
    releaseMic();
    expect(counters.stop).toHaveBeenCalledTimes(1);
    expect(counters.disconnect).toHaveBeenCalledTimes(1);
    expect(counters.close).toHaveBeenCalledTimes(1);
    expect(counters.cancelRaf).toHaveBeenCalledTimes(1);
    expect(counters.resetBar).toHaveBeenCalledTimes(1);
  });

  it('calling releaseMic N=4 times total has identical effect to calling once', () => {
    const counters = makeCounters();
    const releaseMic = createReleaseMic(counters);
    releaseMic();
    releaseMic();
    releaseMic();
    releaseMic();
    expect(counters.stop).toHaveBeenCalledTimes(1);
    expect(counters.disconnect).toHaveBeenCalledTimes(1);
    expect(counters.close).toHaveBeenCalledTimes(1);
    expect(counters.cancelRaf).toHaveBeenCalledTimes(1);
    expect(counters.resetBar).toHaveBeenCalledTimes(1);
  });

  it('never throws on a second call (Pitfall 6: double track.stop throws)', () => {
    const counters = makeCounters();
    const releaseMic = createReleaseMic(counters);
    releaseMic();
    expect(() => {
      releaseMic();
    }).not.toThrow();
  });
});

describe('createReleaseMic — partial-failure policy', () => {
  it('if close() throws, the remaining actions (cancelRaf, resetBar) still run', () => {
    const order: string[] = [];
    const releaseMic = createReleaseMic({
      stop: () => order.push('stop'),
      disconnect: () => order.push('disconnect'),
      close: () => {
        order.push('close-throws');
        throw new Error('Cannot close a closed AudioContext');
      },
      cancelRaf: () => order.push('cancelRaf'),
      resetBar: () => order.push('resetBar'),
    });
    expect(() => releaseMic()).not.toThrow();
    // All five actions attempted; close threw but cancelRaf + resetBar still ran.
    expect(order).toEqual([
      'stop',
      'disconnect',
      'close-throws',
      'cancelRaf',
      'resetBar',
    ]);
  });

  it('if the FIRST action (stop) throws, the rest still run', () => {
    const order: string[] = [];
    const releaseMic = createReleaseMic({
      stop: () => {
        order.push('stop-throws');
        throw new Error('Cannot stop a stopped track');
      },
      disconnect: () => {
        order.push('disconnect');
      },
      close: () => {
        order.push('close');
      },
      cancelRaf: () => {
        order.push('cancelRaf');
      },
      resetBar: () => {
        order.push('resetBar');
      },
    });
    expect(() => releaseMic()).not.toThrow();
    expect(order).toEqual([
      'stop-throws',
      'disconnect',
      'close',
      'cancelRaf',
      'resetBar',
    ]);
  });

  it('the guard STILL flips on partial failure — a retry does not double-invoke', () => {
    // This is the load-bearing Pitfall 6 property: even if an action threw on
    // the first call, the second call must be a no-op (the actions that already
    // ran must not run again).
    const counters = makeCounters();
    let closeCallCount = 0;
    const releaseMic = createReleaseMic({
      stop: counters.stop,
      disconnect: counters.disconnect,
      close: () => {
        closeCallCount++;
        if (closeCallCount === 1) {
          throw new Error('first close throws');
        }
        // second close would be a real bug if it ran
      },
      cancelRaf: counters.cancelRaf,
      resetBar: counters.resetBar,
    });
    releaseMic(); // close throws, but guard flips
    releaseMic(); // no-op — close NOT called a second time
    expect(closeCallCount).toBe(1);
    expect(counters.stop).toHaveBeenCalledTimes(1);
    expect(counters.cancelRaf).toHaveBeenCalledTimes(1);
    expect(counters.resetBar).toHaveBeenCalledTimes(1);
  });
});

describe('createReleaseMic — optional actions', () => {
  it('works when only some actions are provided (undefined skipped, no throw)', () => {
    const stop = vi.fn();
    const close = vi.fn();
    const releaseMic = createReleaseMic({ stop, close });
    expect(() => releaseMic()).not.toThrow();
    expect(stop).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('works with an empty actions object (no-op that still flips the guard)', () => {
    const releaseMic = createReleaseMic({});
    expect(() => releaseMic()).not.toThrow();
    // Second call must still be a no-op (guard flipped on first call).
    expect(() => releaseMic()).not.toThrow();
  });
});
