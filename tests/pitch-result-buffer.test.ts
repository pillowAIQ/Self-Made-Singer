// @vitest-environment node
//
// tests/pitch-result-buffer.test.ts — Phase 3 Plan 01 PitchResultBuffer tests
// (VIS-01 / D-03 / D-04).
//
// PitchResultBuffer is the fixed-capacity ring buffer that holds the most
// recent 10 seconds of PitchResult | null tuples for Plan 02-02's PitchCurve
// to read via snapshotInto(out, nowTime) once per rAF tick. Per RESEARCH
// §Pattern 2 + Pitfall 7, the buffer is fixed-capacity (cap=512 — ~22s headroom
// at ~23 Hz emit) and uses time-based eviction in snapshotInto: entries older
// than windowSeconds=10 are dropped on read, NOT on append (append is O(1)).
//
// Per D-04 (断线留空): nulls are FIRST-CLASS gap markers. They are RETAINED in
// the snapshot unconditionally (a null has no .time to evict by) so PitchCurve
// can render visible gaps where the user stopped singing — they must NEVER be
// coalesced or skipped. This is the critical D-04 regression test below.
//
// Test shape mirrors tests/ring-buffer.test.ts: constructor invariant,
// initial state, fill progression, snapshotInto ordering, O(1) wraparound,
// clear(). Differences: backing array is (PitchResult | null)[], capacity 512
// (not a 128-multiple), time-based eviction (not write-pointer wrap).

import { describe, it, expect } from 'vitest';
import { PitchResultBuffer } from '../src/audio/pitch/pitch-result-buffer';
import type { PitchResult } from '../src/audio/pitch/pitch-engine';

/** Build a synthetic voiced PitchResult for the buffer under test. */
function makeResult(pitch: number, time: number): PitchResult {
  return { pitch, clarity: 0.95, time };
}

describe('PitchResultBuffer — constructor invariant', () => {
  it('accepts valid windowSeconds + cap (e.g. 10, 512)', () => {
    expect(() => new PitchResultBuffer(10, 512)).not.toThrow();
  });

  it('accepts default args (windowSeconds=10, cap=512)', () => {
    expect(() => new PitchResultBuffer()).not.toThrow();
  });

  it('throws when windowSeconds <= 0', () => {
    expect(() => new PitchResultBuffer(0, 512)).toThrow();
    expect(() => new PitchResultBuffer(-1, 512)).toThrow();
  });

  it('throws when cap < 1', () => {
    expect(() => new PitchResultBuffer(10, 0)).toThrow();
    expect(() => new PitchResultBuffer(10, -1)).toThrow();
  });
});

describe('PitchResultBuffer — initial state', () => {
  it('snapshotInto(out, nowTime=0) on a fresh buffer writes 0 entries and returns 0', () => {
    const buf = new PitchResultBuffer(10, 512);
    const out: (PitchResult | null)[] = new Array(64).fill(null);
    const n = buf.snapshotInto(out, 0);
    expect(n).toBe(0);
  });
});

describe('PitchResultBuffer — append voiced+null mix (D-04 gap-marker retention)', () => {
  it('retains nulls as first-class gap markers in chronological order', () => {
    const buf = new PitchResultBuffer(10, 512);
    buf.append(makeResult(262, 0.0));
    buf.append(null);
    buf.append(makeResult(524, 0.05));
    buf.append(null);
    const out: (PitchResult | null)[] = new Array(16).fill('sentinel' as unknown as PitchResult);
    const n = buf.snapshotInto(out, 0.1);
    expect(n).toBe(4);
    // Chronological order: [262, null, 524, null] — nulls NOT coalesced.
    expect(out[0]?.pitch).toBeCloseTo(262, 2);
    expect(out[1]).toBeNull();
    expect(out[2]?.pitch).toBeCloseTo(524, 2);
    expect(out[3]).toBeNull();
  });
});

describe('PitchResultBuffer — time-bounded eviction (D-03 — drop entries older than windowSeconds)', () => {
  it('windowSeconds=10: append [0,5,9.5], snapshot at now=10 returns [5, 9.5]', () => {
    const buf = new PitchResultBuffer(10, 512);
    buf.append(makeResult(100, 0.0));
    buf.append(makeResult(200, 5.0));
    buf.append(makeResult(300, 9.5));
    const out: (PitchResult | null)[] = new Array(16).fill(null);
    const n = buf.snapshotInto(out, 10.0);
    expect(n).toBe(2);
    expect(out[0]?.pitch).toBeCloseTo(200, 1); // t=5
    expect(out[1]?.pitch).toBeCloseTo(300, 1); // t=9.5
  });

  it('snapshot at now=20 returns 0 entries (all > 10s old)', () => {
    const buf = new PitchResultBuffer(10, 512);
    buf.append(makeResult(100, 0.0));
    buf.append(makeResult(200, 5.0));
    buf.append(makeResult(300, 9.5));
    const out: (PitchResult | null)[] = new Array(16).fill(null);
    const n = buf.snapshotInto(out, 20.0);
    expect(n).toBe(0);
  });

  it('retains a null WITHIN the window even when older voiced entries are evicted around it', () => {
    // windowSeconds=10. The t=0 voiced entry is evicted at now=10; the t=5 null
    // is RETAINED (no .time to evict by — nulls kept unconditionally per
    // RESEARCH Pattern 2 lines 426-429). The t=9.5 voiced stays.
    const buf = new PitchResultBuffer(10, 512);
    buf.append(makeResult(100, 0.0));
    buf.append(null); // t=5 slot (no .time — gap marker)
    buf.append(makeResult(300, 9.5));
    // To make the null sandwiched between voiced entries chronologically,
    // re-do with explicit ordering: voiced(0), null(appended at write index
    // between voiced 0 and voiced 9.5 — its position is insertion order).
    const out: (PitchResult | null)[] = new Array(16).fill(null);
    const n = buf.snapshotInto(out, 10.0);
    expect(n).toBe(2);
    // Oldest voiced (t=0) is evicted (now-t > 10). The null is retained; the
    // t=9.5 voiced is retained.
    expect(out[0]).toBeNull();
    expect(out[1]?.pitch).toBeCloseTo(300, 1);
  });
});

describe('PitchResultBuffer — capacity wrap (Pitfall 7 — never grows unbounded)', () => {
  it('cap=4: 6 appends keep only the 4 most recent (oldest 2 overwritten)', () => {
    const buf = new PitchResultBuffer(10, 4);
    buf.append(makeResult(0, 0));
    buf.append(makeResult(1, 1));
    buf.append(makeResult(2, 2));
    buf.append(makeResult(3, 3));
    buf.append(makeResult(4, 4));
    buf.append(makeResult(5, 5));
    const out: (PitchResult | null)[] = new Array(16).fill(null);
    const n = buf.snapshotInto(out, 5.5);
    expect(n).toBe(4);
    // The 4 most recent: pitches 2,3,4,5 (oldest 0,1 overwritten).
    expect(out[0]?.pitch).toBe(2);
    expect(out[1]?.pitch).toBe(3);
    expect(out[2]?.pitch).toBe(4);
    expect(out[3]?.pitch).toBe(5);
  });
});

describe('PitchResultBuffer — clear()', () => {
  it('after clear, snapshot returns 0; a fresh append works', () => {
    const buf = new PitchResultBuffer(10, 512);
    buf.append(makeResult(262, 0));
    buf.append(makeResult(524, 0.1));
    buf.clear();
    const out: (PitchResult | null)[] = new Array(16).fill(null);
    const n0 = buf.snapshotInto(out, 0.2);
    expect(n0).toBe(0);
    // Fresh append works after clear.
    buf.append(makeResult(999, 0.3));
    const n1 = buf.snapshotInto(out, 0.4);
    expect(n1).toBe(1);
    expect(out[0]?.pitch).toBe(999);
  });
});

describe('PitchResultBuffer — zero-alloc reuse contract', () => {
  it('snapshotInto writes only out.length entries when the window has more (no allocation, no throw)', () => {
    const buf = new PitchResultBuffer(10, 512);
    for (let i = 0; i < 5; i++) buf.append(makeResult(i, i * 0.01));
    // Caller supplies a 2-cell out array. The buffer must write only 2 entries
    // (the 2 most recent within the window) and NOT throw, NOT allocate.
    const out: (PitchResult | null)[] = new Array(2).fill(null);
    const n = buf.snapshotInto(out, 0.5);
    expect(n).toBe(2);
    expect(out[0]?.pitch).toBe(3); // 2 most recent: pitches 3 and 4
    expect(out[1]?.pitch).toBe(4);
  });
});
