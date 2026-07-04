// src/ui/reference-tone.ts — Phase 3 Plan 02 click-free sine reference tone
// (VIS-05 / D-09 / D-10 / D-11).
//
// Per RESEARCH §Pattern 4 + Anti-Patterns + Pitfall 2/4, the reference tone is
// a ONE-SHOT OscillatorNode + GainNode pair connected ONLY to ctx.destination.
// The mic capture subgraph and the reference output subgraph are DISJOINT
// branches of the same AudioContext — connecting the reference anywhere into
// the mic path would (a) feedback-howl and (b) lock Phase 2's MPM detector
// onto the reference pitch (T-03-feedback / Pitfall 2 graph isolation).
//
// Click-free envelope (Pitfall 4 — alemangui blog canonical):
//   - Fade-in:  gain.gain.setTargetAtTime(volume, now, 0.015)
//   - Fade-out: gain.gain.setTargetAtTime(0, now, 0.015) + osc.stop(now + 0.05)
// The exponential ramp-to-zero API is a SPEC ERROR on value 0 (throws) — it is
// never used in this module; setTargetAtTime is the click-free path. `start()`
// is one-shot per OscillatorNode instance — calling it twice on the same
// instance throws InvalidStateError. play() therefore tears down any existing
// pair via stopInternal(false) BEFORE constructing a fresh one.
//
// Privacy (T-01-08 / T-02-05 / T-03-05): the reference subgraph is OUTPUT-ONLY.
// It logs nothing. The onTargetChange callback publishes ONLY the reference
// frequency (Hz) — a derived scalar, never user audio. There is no path from
// the mic into this module.
//
// Structural shape mirrors src/audio/release.ts: closure-over-mutable-state
// (#osc / #gain cells), idempotency guard inside stopInternal (the release.ts
// `if (released) return;` analog), defensive clamp on user input.

/**
 * Reference tuning: A4 = 440Hz (ISO 16 standard).
 *
 * Also imported by src/exercise/target-provider.ts as the single source of
 * truth for A4 since Phase 4 (D-13) — the exercise target and the free-mode
 * reference tone share this constant so they cannot drift.
 */
export const A4_HZ = 440;
/** MIDI note number of A4 (the anchor for the MIDI ↔ frequency map). */
const MIDI_A4 = 69;
/** Default amplitude (D-10 — sine wave at 0.3 amplitude). */
const DEFAULT_VOLUME = 0.3;
/** Fade-in/out time constant (Pitfall 4 — 15ms click-free, alemangui blog). */
const FADE_TAU = 0.015;
/** Tail between fade-out start and osc.stop — lets gain decay before source stops. */
const STOP_TAIL = 0.05;
/**
 * Letter → semitone-offset within an octave (C=0, D=2, …, B=11). Mirrors the
 * inverse of NOTE_NAMES in pitch-utils.ts so noteNameToHz is the exact inverse
 * of frequencyToNoteName (round-trip tested across C3..C6).
 */
const LETTER_OFFSETS: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

/**
 * Convert a note name (e.g. 'A4', 'F#5', 'Bb4') to its equal-temperament
 * frequency (the inverse of Phase 2's `frequencyToNoteName`).
 *
 * Accepts letters A-G, an optional accidental (`#` sharp or `b` flat), and a
 * single-digit octave (-9..9 — covers the audible range). Throws on any other
 * shape so the UI's note-name button group cannot feed garbage into the
 * OscillatorNode's frequency.
 *
 * @param noteName the note name with octave, e.g. 'A4' (440 Hz), 'C4' (261.63 Hz).
 * @returns frequency in Hz.
 * @throws Error if `noteName` does not match `/^([A-G])(#|b)?(-?\d)$/`.
 */
export function noteNameToHz(noteName: string): number {
  const match = /^([A-G])(#|b)?(-?\d)$/.exec(noteName);
  if (!match) {
    throw new Error(`noteNameToHz: bad note name "${noteName}" (expected /^([A-G])(#|b)?(-?\\d)$/)`);
  }
  const [, letter, accidental, octaveStr] = match;
  const octave = parseInt(octaveStr, 10);
  const semis =
    LETTER_OFFSETS[letter] +
    (accidental === '#' ? 1 : accidental === 'b' ? -1 : 0) +
    (octave + 1) * 12;
  return A4_HZ * Math.pow(2, (semis - MIDI_A4) / 12);
}

/**
 * Click-free sine reference tone (VIS-05 / D-09 / D-10 / D-11).
 *
 * Lifecycle (mirror release.ts's closure-over-state pattern):
 *   - Construct once per capture session with the AudioContext (handle.ctx —
 *     the planner decision to extend AudioPipelineHandle with `ctx`) and an
 *     onTargetChange callback that publishes the reference frequency to
 *     PitchCurve.setTarget (D-05 — the reference IS the target line).
 *   - Call {@link play} on the 播放参考音 click with a note name from the
 *     D-11 selector. Constructs a FRESH osc+gain pair, fades in over ~15ms,
 *     publishes the target.
 *   - Call {@link stop} on the 停止参考音 click. Fades out over ~15ms and
 *     schedules osc.stop(now + 0.05) so the source stops AFTER the gain is
 *     inaudible (click-free).
 *   - Call {@link setVolume} for the D-10 volume control. Pre-play: stored for
 *     the next play; while-playing: live setTargetAtTime update.
 *   - Call {@link reset} on every release path (Stop click, tab-hide, pagehide,
 *     beforeunload) BEFORE `state = createIdleState()` (T-02-07). reset()
 *     publishes onTargetChange(null) — PitchCurve.setTarget(null) — so the
 *     target line disappears when the mic stops.
 */
export class ReferenceToneControl {
  readonly #ctx: AudioContext;
  /** Active oscillator, or null when not playing. One-shot — replaced on each play(). */
  #osc: OscillatorNode | null = null;
  /** Active gain, paired with #osc. Replaced alongside it on each play(). */
  #gain: GainNode | null = null;
  /** Current volume (D-10). Clamped to [0, 1]. Default 0.3. */
  #volume = DEFAULT_VOLUME;
  /** Publishes the reference frequency (or null) to PitchCurve.setTarget (D-05). */
  readonly #onTargetChange: (hz: number | null) => void;

  /**
   * @param ctx the gesture-created AudioContext (handle.ctx — Phase 1 lifecycle
   *   preserved; the reference tone is only available while the mic is ON).
   * @param onTargetChange called with the reference Hz on play() and null on
   *   stop()/reset(). main.ts wires this to PitchCurve.setTarget.
   */
  constructor(ctx: AudioContext, onTargetChange: (hz: number | null) => void) {
    this.#ctx = ctx;
    this.#onTargetChange = onTargetChange;
  }

  /**
   * Play `noteName` as a click-free sine tone. Constructs a FRESH
   * OscillatorNode+GainNode pair (start() is one-shot per instance — reusing a
   * stopped osc throws InvalidStateError, RESEARCH §Anti-Patterns). Any
   * previously-playing pair is torn down via stopInternal(false) (no
   * onTargetChange(null) publish — play() will publish the new target
   * immediately after).
   *
   * Topology (Pitfall 2 / T-03-feedback): osc → gain → ctx.destination ONLY.
   * The mic graph is NEVER touched.
   */
  play(noteName: string): void {
    // Tear down the previous pair WITHOUT notifying (we publish the NEW target
    // below). This makes play()→play() seamless (no flicker to null between).
    this.stopInternal(false);

    const freq = noteNameToHz(noteName);
    const osc = this.#ctx.createOscillator();
    const gain = this.#ctx.createGain();
    osc.type = 'sine'; // D-09
    osc.frequency.value = freq;
    gain.gain.value = 0; // start silent — fade in below (Pitfall 4)
    // Pitfall 2 graph isolation: osc → gain → destination ONLY.
    osc.connect(gain);
    gain.connect(this.#ctx.destination);
    osc.start();
    // Click-free fade-in (Pitfall 4 — setTargetAtTime, NOT exponentialRamp).
    gain.gain.setTargetAtTime(this.#volume, this.#ctx.currentTime, FADE_TAU);

    this.#osc = osc;
    this.#gain = gain;
    this.#onTargetChange(freq); // D-05 — publish the target.
  }

  /**
   * Stop the active tone. Click-free fade-out + scheduled osc.stop with a tail.
   * Publishes onTargetChange(null) so PitchCurve clears the target line (D-05).
   * Idempotent: a second stop() (or stop() with nothing playing) is a no-op.
   */
  stop(): void {
    this.stopInternal(true);
  }

  /**
   * Set the volume. Pre-play: stored for next play(); while-playing: live
   * setTargetAtTime update so the user hears the change immediately.
   *
   * @param v target amplitude, clamped to [0, 1] (defensive — UI sliders can
   *   hand in values outside this range).
   */
  setVolume(v: number): void {
    this.#volume = Math.max(0, Math.min(1, v));
    if (this.#gain) {
      this.#gain.gain.setTargetAtTime(this.#volume, this.#ctx.currentTime, FADE_TAU);
    }
  }

  /**
   * Full teardown for the release path. Equivalent to stop() — schedules
   * fade-out + a scheduled source-stop with tail, and publishes onTargetChange(null).
   *
   * Wired into releaseMicKeepCaptureFlag BEFORE `state = createIdleState()`
   * (T-02-07). The onTargetChange(null) callback routes to PitchCurve.setTarget
   * (null), so this MUST run before PitchCurve is nulled.
   */
  reset(): void {
    this.stopInternal(true);
  }

  /**
   * Internal teardown — the single point that touches #osc/#gain.
   *
   * @param notify when true, publish onTargetChange(null) (the public stop()
   *   + reset() path). When false, stay silent (the internal re-play() path
   *   immediately publishes the NEW target after constructing the fresh pair).
   *
   * Idempotency guard (release.ts `if (released) return;` analog): if there is
   * no active osc/gain pair, return immediately. Safe to call any number of
   * times; safe to call before any play().
   */
  private stopInternal(notify: boolean): void {
    const osc = this.#osc;
    const gain = this.#gain;
    if (!osc || !gain) return; // idempotency — no-op when not playing.

    const now = this.#ctx.currentTime;
    // Pitfall 4 click-free fade-out (setTargetAtTime, NOT exponentialRamp).
    gain.gain.setTargetAtTime(0, now, FADE_TAU);
    // Stop the source AFTER the fade makes the gain inaudible.
    osc.stop(now + STOP_TAIL);

    // Graph cleanup on the audio thread — once the source has stopped, the
    // nodes can be safely disconnected. The onended handler runs on the audio
    // rendering thread, not the DOM thread.
    osc.onended = () => {
      try {
        osc.disconnect();
        gain.disconnect();
      } catch {
        // Already disconnected — idempotent (mirrors release.ts partial-failure policy).
      }
    };

    // Null the cells — this is what makes the next stopInternal() call a no-op
    // AND what tells play() there's nothing to tear down.
    this.#osc = null;
    this.#gain = null;

    if (notify) {
      this.#onTargetChange(null); // D-05 — clear the target.
    }
  }
}
