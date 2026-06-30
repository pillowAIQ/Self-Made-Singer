// src/audio/pitch/pitch-utils.ts
// Pure frequency-domain pitch math: cents deviation, octave-error scoring,
// and note-name derivation. Used by the Phase 2 MPM detector and the SC2
// validation corpus.
//
// Per RESEARCH §"Don't Hand-Roll" (frequency↔note-name/cents row): these are a
// tiny set of pure-fn helpers (trivially tested). Each takes Hz in and returns
// cents or a note name out — NO sample rate is involved. CF-03 ("never hardcode
// a sample rate") does not apply because there is no sample rate here at all;
// the math is purely in the frequency domain.
//
// This module is intentionally dependency-free: zero npm imports, zero relative
// imports. It mirrors the rms.ts pure-fn module template (header + JSDoc'd
// exports + bounded-return contracts).

/** Reference tuning: A4 = 440Hz (ISO 16 standard, equal temperament). */
const A4 = 440;

/** MIDI note number of A4 (used as the anchor for the MIDI<->frequency map). */
const MIDI_A4 = 69;

/** The 12-tone chromatic note names, indexed by (midi % 12). */
const NOTE_NAMES = [
  'C',
  'C#',
  'D',
  'D#',
  'E',
  'F',
  'F#',
  'G',
  'G#',
  'A',
  'A#',
  'B',
] as const;

/**
 * Cents deviation of `f0` from the nearest equal-temperament semitone
 * (anchored to A4 = 440Hz).
 *
 * @param f0 frequency in Hz; must be > 0
 * @returns cents deviation of f0 from the nearest equal-temperament semitone,
 *   ∈ (-50, +50]. Returns NaN for f0 <= 0.
 */
export function centsOffNearest(f0: number): number {
  if (f0 <= 0) return NaN;
  const semitones = 12 * Math.log2(f0 / A4);
  const fractional = semitones - Math.round(semitones);
  return fractional * 100;
}

/**
 * Cents deviation of `f0` from an EXPLICIT target frequency.
 *
 * Unlike {@link centsOffNearest}, this is not clamped to a semitone band —
 * it can exceed ±50 (e.g. an octave off returns ±1200). Used to score against
 * a known reference note in a practice exercise.
 *
 * @param f0 detected frequency in Hz
 * @param target reference frequency in Hz
 * @returns cents deviation of f0 from target (1200 * log2(f0/target)).
 *   Returns NaN if f0 <= 0 or target <= 0.
 */
export function centsOffTarget(f0: number, target: number): number {
  if (f0 <= 0 || target <= 0) return NaN;
  return 1200 * Math.log2(f0 / target);
}

/**
 * Octave-error scorer for SC2 (the Phase 2 octave-error-rate gate).
 *
 * Returns true iff `detected` is a 2x OR 0.5x misread of `truth` within
 * relative tolerance `tol`:
 *   - A CORRECT detection (within tol of truth) returns false.
 *   - A GROSS error (neither 1x/2x/0.5x within tol) also returns false.
 *
 * The Plan 02 corpus test calls this per sample to compute the detector's raw
 * octave-error RATE — the metric SC2 asserts against its ceiling.
 *
 * @param detected the detector's reported frequency in Hz
 * @param truth the ground-truth frequency in Hz
 * @param tol relative tolerance (default 0.02 = ±2%)
 * @returns true if `detected` ≈ 2*truth or 0.5*truth within `tol`; else false
 */
export function isOctaveError(detected: number, truth: number, tol = 0.02): boolean {
  if (truth <= 0) return false;
  const near = (a: number, b: number): boolean => Math.abs(a - b) / b <= tol;
  return near(detected, 2 * truth) || near(detected, 0.5 * truth);
}

/**
 * Convert a frequency in Hz to a human-readable equal-temperament note name
 * with octave (e.g. 'A4', 'C4', 'F#5'). Anchored to A4 = 440Hz.
 *
 * @param f0 frequency in Hz; must be > 0 for a meaningful result.
 * @returns note name + octave. For f0 <= 0 the call does not throw; it returns
 *   a name derived from the (NaN/non-finite) MIDI computation, which callers
 *   should treat as undefined — validated detectors never feed f0 <= 0 here.
 */
export function frequencyToNoteName(f0: number): string {
  // Do not throw on f0 <= 0: a guarded caller may pass a placeholder. The
  // result is meaningless for non-positive input but the call is safe.
  const midiFloat = 12 * Math.log2(f0 / A4) + MIDI_A4;
  const midi = Math.round(midiFloat);
  const name = NOTE_NAMES[((midi % 12) + 12) % 12];
  const octave = Math.floor(midi / 12) - 1;
  return `${name}${octave}`;
}
