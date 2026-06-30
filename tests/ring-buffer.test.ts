// @vitest-environment node
//
// tests/ring-buffer.test.ts — Phase 2 Plan 01 RingBuffer tests.
//
// The RingBuffer is the backing store that feeds pitchy a fixed-length window.
// Per RESEARCH §Pitfall 2, `PitchDetector.findPitch` THROWS if the input
// Float32Array is not exactly `bufferSize` long. The buffer is constructed so
// that `snapshotInto(target)` ALWAYS yields exactly `windowSize` samples in
// chronological order — making the throw impossible by construction.
//
// Per RESEARCH §"Don't Hand-Roll" (ring-buffer row): `shift()` is O(n) per
// append and would burn the rAF hot path; the modular-write-index design here
// is O(1) per append. The wraparound test below proves the O(1) overwrite
// behavior (the OLDEST frame is dropped, frames stay in order).
//
// Test shape mirrors tests/release.test.ts: drive a sequence of appends, then
// assert on the collected snapshot ordering.

import { describe, it, expect } from 'vitest';
import { RingBuffer } from '../src/audio/pitch/ring-buffer';

/** Build a 128-sample frame whose every sample is `value` (easy to identify). */
function frame(value: number): Float32Array {
  const f = new Float32Array(128);
  f.fill(value);
  return f;
}

describe('RingBuffer — constructor invariant (Pitfall 2 prevention)', () => {
  it('accepts a windowSize that is a multiple of 128 (e.g. 2048)', () => {
    expect(() => new RingBuffer(2048)).not.toThrow();
  });

  it('throws on a non-multiple-of-128 windowSize (e.g. 1000)', () => {
    expect(() => new RingBuffer(1000)).toThrow();
  });

  it('throws on a non-multiple-of-128 windowSize (e.g. 2050)', () => {
    expect(() => new RingBuffer(2050)).toThrow();
  });
});

describe('RingBuffer — initial state', () => {
  it('isFull() returns false initially', () => {
    const rb = new RingBuffer(2048);
    expect(rb.isFull()).toBe(false);
  });

  it('length() returns 0 initially', () => {
    const rb = new RingBuffer(2048);
    expect(rb.length()).toBe(0);
  });
});

describe('RingBuffer — fill progression', () => {
  it('append(128) once leaves isFull() false and length()===128', () => {
    const rb = new RingBuffer(2048);
    rb.append(frame(0.1));
    expect(rb.isFull()).toBe(false);
    expect(rb.length()).toBe(128);
  });

  it('flips isFull() to true EXACTLY on the 16th 128-sample frame (16*128=2048)', () => {
    const rb = new RingBuffer(2048);
    for (let i = 0; i < 15; i++) {
      rb.append(frame(i));
      expect(rb.isFull()).toBe(false);
    }
    rb.append(frame(15));
    expect(rb.isFull()).toBe(true);
    expect(rb.length()).toBe(2048);
  });
});

describe('RingBuffer — snapshotInto (Pitfall 2: exact-length, chronological)', () => {
  it('produces a target of EXACTLY windowSize length when full', () => {
    const rb = new RingBuffer(2048);
    for (let i = 0; i < 16; i++) rb.append(frame(i));
    const target = new Float32Array(2048);
    const wrote = rb.snapshotInto(target);
    expect(wrote).toBe(true);
    expect(target.length).toBe(2048);
  });

  it('writes samples in INSERTION (chronological) order, not rotated', () => {
    // 16 frames each filled with their index value. Snapshot must read
    // frame0 (value 0) first, then frame1 (value 1), ... frame15 (value 15).
    const rb = new RingBuffer(2048);
    for (let i = 0; i < 16; i++) rb.append(frame(i));
    const target = new Float32Array(2048);
    rb.snapshotInto(target);
    // Frame k occupies samples [k*128, (k+1)*128). Assert first sample of each
    // frame equals the frame's fill value, in order.
    for (let k = 0; k < 16; k++) {
      expect(target[k * 128]).toBe(k);
    }
    // And the very last sample is frame 15's last cell (value 15).
    expect(target[2047]).toBe(15);
  });

  it('returns false and does NOT write a partial window when not full (no-op)', () => {
    const rb = new RingBuffer(2048);
    rb.append(frame(0.5)); // only 128 of 2048
    const target = new Float32Array(2048).fill(99); // sentinel
    const wrote = rb.snapshotInto(target);
    expect(wrote).toBe(false);
    // Target untouched.
    expect(target[0]).toBe(99);
    expect(target[2047]).toBe(99);
  });
});

describe('RingBuffer — O(1) wraparound (RESEARCH "Don\'t Hand-Roll")', () => {
  it('on the 17th append, the OLDEST frame is overwritten; snapshot reads frames 1..16 in order', () => {
    // Fill 16 frames (0..15), then append frame 16. The buffer is now full so
    // the oldest (frame 0) is dropped; the live window is frames 1..16.
    const rb = new RingBuffer(2048);
    for (let i = 0; i < 16; i++) rb.append(frame(i));
    rb.append(frame(16)); // overflow by one frame

    const target = new Float32Array(2048);
    rb.snapshotInto(target);

    // Frame 0 (value 0) must be GONE. The window should be frames 1..16.
    // Frame j (1-indexed in the live window) occupies samples [j*128, (j+1)*128)
    // and should carry value (j) for j in 1..16.
    for (let j = 0; j < 16; j++) {
      const expectedValue = j + 1; // live window is frames 1,2,...,16
      expect(target[j * 128]).toBe(expectedValue);
    }
    expect(target[2047]).toBe(16); // last sample of frame 16
  });

  it('after multiple overwrites, snapshot still reads the last 16 frames in order', () => {
    const rb = new RingBuffer(2048);
    // Append 20 frames total. Live window = frames 4..19.
    for (let i = 0; i < 20; i++) rb.append(frame(i));
    const target = new Float32Array(2048);
    rb.snapshotInto(target);
    for (let j = 0; j < 16; j++) {
      const expectedValue = j + 4; // frames 4,5,...,19
      expect(target[j * 128]).toBe(expectedValue);
    }
  });
});

describe('RingBuffer — edge cases', () => {
  it('append(empty Float32Array) is a no-op (no throw, length unchanged)', () => {
    const rb = new RingBuffer(2048);
    rb.append(frame(0.1));
    const before = rb.length();
    expect(() => rb.append(new Float32Array(0))).not.toThrow();
    expect(rb.length()).toBe(before);
  });

  it('append handles a frame that wraps across the buffer boundary correctly', () => {
    // Use a 256-sample window (2 frames of 128) for an explicit wrap test.
    // After 3 appends of 128, the oldest is dropped and the two latest are live.
    const rb = new RingBuffer(256);
    rb.append(frame(1));
    rb.append(frame(2));
    rb.append(frame(3)); // frame 1 dropped, live = [2, 3]
    const target = new Float32Array(256);
    rb.snapshotInto(target);
    expect(target[0]).toBe(2);
    expect(target[127]).toBe(2);
    expect(target[128]).toBe(3);
    expect(target[255]).toBe(3);
  });
});

describe('RingBuffer — clear()', () => {
  it('resets length()===0 and isFull()===false', () => {
    const rb = new RingBuffer(2048);
    for (let i = 0; i < 16; i++) rb.append(frame(i));
    expect(rb.isFull()).toBe(true);
    rb.clear();
    expect(rb.length()).toBe(0);
    expect(rb.isFull()).toBe(false);
  });

  it('after clear(), a fresh fill works again and snapshots correctly', () => {
    const rb = new RingBuffer(2048);
    for (let i = 0; i < 16; i++) rb.append(frame(99));
    rb.clear();
    // Refill with new values.
    for (let i = 0; i < 16; i++) rb.append(frame(i));
    expect(rb.isFull()).toBe(true);
    const target = new Float32Array(2048);
    rb.snapshotInto(target);
    // No stale 99 values remain.
    expect(target[0]).toBe(0);
    expect(target[2047]).toBe(15);
  });
});
