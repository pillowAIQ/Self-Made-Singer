// @vitest-environment node
//
// tests/reference-tone.test.ts — Phase 3 Plan 02 ReferenceToneControl tests
// (VIS-05 click-free sine reference tone, D-09/D-10/D-11).
//
// Per RESEARCH §Pattern 4 + Anti-Patterns + Pitfall 2/4, the reference tone is
// a one-shot OscillatorNode+GainNode pair connected ONLY to ctx.destination
// (NEVER to MediaStreamSource/frameQueue — would feedback-howl + lock the
// detector onto the reference pitch). Fade-in/out via setTargetAtTime(volume,
// now, 0.015) + osc.stop(now + 0.05) is the alemangui-blog-recommended
// click-free envelope (Pitfall 4 — exponentialRampToValueAtTime(0) is a spec
// error; start() is one-shot per OscillatorNode instance).
//
// Per the Plan 02 Task 2 <behavior> we use a MockAudioContext that records
// every Web Audio method call (mirrors tests/release.test.ts makeCounters +
// vi.fn pattern). No OfflineAudioContext — we assert graph topology + scheduling,
// not rendered audio.
//
// Coverage (Plan 02 Task 2 <behavior>):
//   - noteNameToHz: A4=440, C4/C5/C6 anchors, F#5 + Bb4 accidentals, regex
//     rejection (invalid / letter outside A-G).
//   - noteNameToHz ↔ frequencyToNoteName round-trip across C3..C6.
//   - play(): fresh osc+gain, sine type, gain starts at 0, fade-in via
//     setTargetAtTime(volume, now, 0.015), connects osc→gain→destination ONLY,
//     osc.start called, onTargetChange publishes hz.
//   - stop(): fade-out via setTargetAtTime(0, now, 0.015), osc.stop(now+0.05),
//     onTargetChange publishes null.
//   - One-shot oscillator lifecycle: play() twice without stop creates fresh
//     osc; play→stop→play works (no InvalidStateError).
//   - Idempotency: stop() with no osc playing is a no-op; double-stop is a no-op.
//   - setVolume(v): clamps to [0,1]; pre-play stored; live update while playing.
//   - reset(): equivalent to stop() (full teardown for release path).

import { describe, it, expect, vi } from 'vitest';
import { ReferenceToneControl, noteNameToHz } from '../src/ui/reference-tone';
import { frequencyToNoteName } from '../src/audio/pitch/pitch-utils';

/** Default volume (D-10) and Pitfall 4 constants — mirrored from source for assertions. */
const DEFAULT_VOLUME = 0.3;
const FADE_TAU = 0.015;
const STOP_TAIL = 0.05;

/**
 * Build a mock AudioContext + mock OscillatorNode + mock GainNode whose every
 * method is a vi.fn. The same osc/gain instances are returned on every
 * createOscillator/createGain call so the test can assert against them — call
 * `advanceMock()` between tests (or before play) to get a FRESH pair.
 */
function makeMockAudioContext(now = 0): {
  ctx: AudioContext;
  oscs: MockOscillator[];
  gains: MockGain[];
  advanceMock: () => void;
} {
  const oscs: MockOscillator[] = [];
  const gains: MockGain[] = [];
  const advanceMock = () => {
    oscs.push(makeMockOsc());
    gains.push(makeMockGain());
  };
  // Seed the first pair so the very first play() finds them.
  advanceMock();
  const ctx = {
    currentTime: now,
    destination: { _dest: true },
    createOscillator: vi.fn(() => oscs[oscs.length - 1]),
    createGain: vi.fn(() => gains[gains.length - 1]),
  };
  return { ctx: ctx as unknown as AudioContext, oscs, gains, advanceMock };
}

interface MockOscillator {
  type: string;
  frequency: { value: number };
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  onended: ((ev: unknown) => void) | null;
}

function makeMockOsc(): MockOscillator {
  return {
    type: '',
    frequency: { value: 0 },
    start: vi.fn(),
    stop: vi.fn(),
    connect: vi.fn(),
    disconnect: vi.fn(),
    onended: null,
  };
}

interface MockGain {
  gain: { value: number; setTargetAtTime: ReturnType<typeof vi.fn> };
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

function makeMockGain(): MockGain {
  return {
    gain: { value: 0, setTargetAtTime: vi.fn() },
    connect: vi.fn(),
    disconnect: vi.fn(),
  };
}

describe('noteNameToHz — Phase 2 frequencyToNoteName inverse', () => {
  it('A4 ≈ 440', () => {
    expect(noteNameToHz('A4')).toBeCloseTo(440, 1);
  });
  it('C4 ≈ 261.63; C5 ≈ 523.25; C6 ≈ 1046.50', () => {
    expect(noteNameToHz('C4')).toBeCloseTo(261.63, 1);
    expect(noteNameToHz('C5')).toBeCloseTo(523.25, 1);
    expect(noteNameToHz('C6')).toBeCloseTo(1046.5, 1);
  });
  it('F#5 ≈ 739.99 (sharp accidental — regex accepts #)', () => {
    expect(noteNameToHz('F#5')).toBeCloseTo(739.99, 1);
  });
  it('Bb4 ≈ 466.16 (flat accidental — regex accepts b)', () => {
    expect(noteNameToHz('Bb4')).toBeCloseTo(466.16, 1);
  });
  it('round-trips with Phase 2 frequencyToNoteName across C3..C6', () => {
    const anchors = [130.81, 261.63, 440, 523.25, 1046.5];
    for (const hz of anchors) {
      const roundTrip = noteNameToHz(frequencyToNoteName(hz));
      expect(Math.abs(roundTrip - hz)).toBeLessThan(0.5);
    }
  });
  it('throws on "invalid" (regex rejects)', () => {
    expect(() => noteNameToHz('invalid')).toThrow();
  });
  it('throws on "H4" (only A-G allowed)', () => {
    expect(() => noteNameToHz('H4')).toThrow();
  });
});

describe('ReferenceToneControl — play() fresh osc+gain, click-free fade-in, destination-only topology', () => {
  it('play("A4") creates one osc + one gain, sine type, freq=440, gain starts at 0', () => {
    const { ctx, oscs, gains } = makeMockAudioContext();
    const onTarget = vi.fn();
    const rtc = new ReferenceToneControl(ctx, onTarget);
    rtc.play('A4');
    expect((ctx as unknown as { createOscillator: { mock: { calls: unknown[][] } } }).createOscillator.mock.calls.length).toBe(1);
    expect((ctx as unknown as { createGain: { mock: { calls: unknown[][] } } }).createGain.mock.calls.length).toBe(1);
    expect(oscs[0].type).toBe('sine');
    expect(oscs[0].frequency.value).toBeCloseTo(440, 1);
    expect(gains[0].gain.value).toBe(0);
  });

  it('connects osc→gain→destination ONLY (Pitfall 2 graph isolation)', () => {
    const { ctx, oscs, gains } = makeMockAudioContext();
    const onTarget = vi.fn();
    const rtc = new ReferenceToneControl(ctx, onTarget);
    rtc.play('A4');
    expect(oscs[0].connect).toHaveBeenCalledTimes(1);
    expect(oscs[0].connect).toHaveBeenCalledWith(gains[0]);
    expect(gains[0].connect).toHaveBeenCalledTimes(1);
    expect(gains[0].connect).toHaveBeenCalledWith((ctx as unknown as { destination: unknown }).destination);
  });

  it('osc.start called once', () => {
    const { ctx, oscs } = makeMockAudioContext();
    const rtc = new ReferenceToneControl(ctx, vi.fn());
    rtc.play('A4');
    expect(oscs[0].start).toHaveBeenCalledTimes(1);
  });

  it('gain.gain.setTargetAtTime called with (0.3, now, 0.015) — D-10 volume + Pitfall 4 fade-in', () => {
    const { ctx, gains } = makeMockAudioContext(123);
    const rtc = new ReferenceToneControl(ctx, vi.fn());
    rtc.play('A4');
    expect(gains[0].gain.setTargetAtTime).toHaveBeenCalledWith(DEFAULT_VOLUME, 123, FADE_TAU);
  });

  it('onTargetChange called with 440 (D-05 publishes the target)', () => {
    const { ctx } = makeMockAudioContext();
    const onTarget = vi.fn();
    const rtc = new ReferenceToneControl(ctx, onTarget);
    rtc.play('A4');
    expect(onTarget).toHaveBeenCalledWith(440);
  });
});

describe('ReferenceToneControl — stop() click-free fade-out + osc.stop(now+STOP_TAIL)', () => {
  it('stop() schedules gain.gain.setTargetAtTime(0, now, 0.015) + osc.stop(now + 0.05)', () => {
    const { ctx, oscs, gains } = makeMockAudioContext(100);
    const rtc = new ReferenceToneControl(ctx, vi.fn());
    rtc.play('A4');
    rtc.stop();
    // Fade-out: setTargetAtTime(0, now, FADE_TAU). now is still 100 (mock does not advance).
    expect(gains[0].gain.setTargetAtTime).toHaveBeenCalledWith(0, 100, FADE_TAU);
    // osc.stop with tail.
    expect(oscs[0].stop).toHaveBeenCalledWith(100 + STOP_TAIL);
  });

  it('stop() publishes onTargetChange(null) (D-05 clears target)', () => {
    const { ctx } = makeMockAudioContext();
    const onTarget = vi.fn();
    const rtc = new ReferenceToneControl(ctx, onTarget);
    rtc.play('A4');
    onTarget.mockClear();
    rtc.stop();
    expect(onTarget).toHaveBeenCalledWith(null);
  });
});

describe('ReferenceToneControl — one-shot oscillator lifecycle', () => {
  it('play() twice without explicit stop creates a FRESH osc (stopInternal inside play tears down the previous)', () => {
    const { ctx, oscs, gains, advanceMock } = makeMockAudioContext();
    const rtc = new ReferenceToneControl(ctx, vi.fn());
    rtc.play('A4');
    // Second play needs a fresh mock pair (the factory hands out the next seeded pair).
    advanceMock();
    rtc.play('C5');
    expect((ctx as unknown as { createOscillator: { mock: { calls: unknown[][] } } }).createOscillator.mock.calls.length).toBe(2);
    // The FIRST osc was torn down by stopInternal(false) inside the second play.
    expect(oscs[0].stop).toHaveBeenCalledTimes(1);
  });

  it('play → stop → play works without throwing (fresh osc — no InvalidStateError)', () => {
    const { ctx, advanceMock } = makeMockAudioContext();
    const rtc = new ReferenceToneControl(ctx, vi.fn());
    rtc.play('A4');
    rtc.stop();
    advanceMock();
    expect(() => rtc.play('C5')).not.toThrow();
  });
});

describe('ReferenceToneControl — idempotency', () => {
  it('stop() with no osc playing is a no-op (does NOT throw, does NOT call createOscillator)', () => {
    const { ctx } = makeMockAudioContext();
    const onTarget = vi.fn();
    const rtc = new ReferenceToneControl(ctx, onTarget);
    expect(() => rtc.stop()).not.toThrow();
    expect((ctx as unknown as { createOscillator: { mock: { calls: unknown[][] } } }).createOscillator.mock.calls.length).toBe(0);
  });

  it('stop() twice in a row: second is a no-op', () => {
    const { ctx, oscs } = makeMockAudioContext();
    const rtc = new ReferenceToneControl(ctx, vi.fn());
    rtc.play('A4');
    rtc.stop();
    oscs[0].stop.mockClear();
    rtc.stop();
    expect(oscs[0].stop).not.toHaveBeenCalled();
  });
});

describe('ReferenceToneControl — setVolume(v)', () => {
  it('setVolume(0.5) before play: stored; next play uses volume=0.5', () => {
    const { ctx, gains } = makeMockAudioContext();
    const rtc = new ReferenceToneControl(ctx, vi.fn());
    rtc.setVolume(0.5);
    rtc.play('A4');
    expect(gains[0].gain.setTargetAtTime).toHaveBeenCalledWith(0.5, expect.any(Number), FADE_TAU);
  });

  it('setVolume(1.5) clamps to 1.0; setVolume(-0.5) clamps to 0.0', () => {
    const { ctx, gains } = makeMockAudioContext();
    const rtc = new ReferenceToneControl(ctx, vi.fn());
    rtc.setVolume(1.5);
    rtc.play('A4');
    expect(gains[0].gain.setTargetAtTime).toHaveBeenCalledWith(1.0, expect.any(Number), FADE_TAU);
  });

  it('setVolume(-0.5) clamps to 0.0', () => {
    const { ctx, gains } = makeMockAudioContext();
    const rtc = new ReferenceToneControl(ctx, vi.fn());
    rtc.setVolume(-0.5);
    rtc.play('A4');
    expect(gains[0].gain.setTargetAtTime).toHaveBeenCalledWith(0.0, expect.any(Number), FADE_TAU);
  });

  it('setVolume(0.5) WHILE playing: live update via setTargetAtTime', () => {
    const { ctx, gains } = makeMockAudioContext();
    const rtc = new ReferenceToneControl(ctx, vi.fn());
    rtc.play('A4');
    gains[0].gain.setTargetAtTime.mockClear();
    rtc.setVolume(0.5);
    expect(gains[0].gain.setTargetAtTime).toHaveBeenCalledWith(0.5, expect.any(Number), FADE_TAU);
  });
});

describe('ReferenceToneControl — reset()', () => {
  it('reset() while playing tears down + publishes onTargetChange(null)', () => {
    const { ctx, oscs } = makeMockAudioContext();
    const onTarget = vi.fn();
    const rtc = new ReferenceToneControl(ctx, onTarget);
    rtc.play('A4');
    onTarget.mockClear();
    rtc.reset();
    expect(oscs[0].stop).toHaveBeenCalled();
    expect(onTarget).toHaveBeenCalledWith(null);
  });
});
