// src/ui/piano-roll.ts
//
// Phase 3 Plan 01 — Pure-fn Hz -> Y log-frequency mapping for the visualizer's
// piano-roll grid (VIS-01 / D-02 钢琴卷帘网格: C3 bottom to C6 top, each
// semitone an EQUAL vertical lane via log2 mapping).
//
// Per RESEARCH §Code Examples "Piano-roll log-frequency Y mapping (D-02)":
// the mapping is `t = log2(hz / minHz) / log2(maxHz / minHz)`, then
// `y = height * (1 - t)` so that the TOP of the canvas (small Y) corresponds
// to HIGH pitch and the BOTTOM (large Y) to LOW pitch. log2 (not linear)
// guarantees each semitone occupies an equal vertical lane — a singer reading
// the curve can map any Y position to a musical interval by eye.
//
// This module is intentionally dependency-free: zero npm imports, zero
// relative imports. It mirrors the pitch-utils.ts pure-fn module template
// (header + JSDoc'd exports + bounded-return contracts). NO sample rate is
// involved (CF-04 does not apply — the math is purely in the frequency domain).

/** Reference tuning anchor: A4 = 440Hz (ISO 16 standard, equal temperament). */
const A4_HZ = 440;

/** MIDI note number of A4 (the anchor for the MIDI <-> frequency map). */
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
 * Per-semitone accidental flag (sharps vs naturals), indexed by (midi % 12).
 * Used by PitchCurve in Plan 02-02 for visual prominence (accidentals rendered
 * fainter than naturals — D-02 Claude's Discretion on visual hierarchy).
 */
const IS_ACCIDENTAL = [
  false, // C
  true, // C#
  false, // D
  true, // D#
  false, // E
  false, // F
  true, // F#
  false, // G
  true, // G#
  false, // A
  true, // A#
  false, // B
] as const;

/**
 * Piano-roll viewport (D-02 — the visible MIDI range and canvas height).
 * Plan 02-02 constructs this from index.html's canvas dimensions and the
 * chosen practice range (default C3..C6 = MIDI 48..84).
 */
export interface PianoRollViewport {
  /** Lowest MIDI note visible at the BOTTOM of the viewport (e.g. 48 = C3). */
  minMidi: number;
  /** Highest MIDI note visible at the TOP of the viewport (e.g. 84 = C6). */
  maxMidi: number;
  /** Canvas pixel height — Y values are returned in [0, height]. */
  height: number;
}

/** A single piano-roll grid label (one per semitone in the viewport). */
export interface NoteLabel {
  /** MIDI note number (integer). */
  midi: number;
  /** Human-readable name with octave, e.g. 'C4', 'C#4', 'A4'. */
  name: string;
  /** Y coordinate of this semitone's lane center (for the grid line). */
  y: number;
  /** True for sharps (C#, D#, F#, G#, A#); false for naturals. */
  isAccidental: boolean;
}

/**
 * Convert a MIDI note number to frequency in Hz (equal temperament, A4 = 440).
 *
 * @param midi MIDI note number (integer or fractional — vibrato/glissandi land
 *   between integers).
 * @returns frequency in Hz = 440 * 2^((midi - 69) / 12).
 */
export function midiToHz(midi: number): number {
  return A4_HZ * Math.pow(2, (midi - MIDI_A4) / 12);
}

/**
 * Convert a frequency in Hz to a (possibly fractional) MIDI note number.
 *
 * Inverse of {@link midiToHz}. Used by the visualizer to locate a pitch on the
 * piano-roll axis and by the label generator to compute grid-line Y positions.
 *
 * @param hz frequency in Hz. MUST be > 0 for a meaningful result.
 * @returns MIDI note number = 12 * log2(hz / 440) + 69. Returns NaN for hz <= 0
 *   (caller must guard — a voiced PitchResult always has pitch > 0).
 */
export function hzToMidi(hz: number): number {
  if (hz <= 0) return NaN;
  return 12 * Math.log2(hz / A4_HZ) + MIDI_A4;
}

/**
 * Map a frequency in Hz to a Y coordinate on the piano-roll canvas.
 *
 * Uses log2 mapping so each semitone occupies an EQUAL vertical lane. The Y
 * axis is INVERTED: high pitch -> small Y (top of canvas), low pitch -> large
 * Y (bottom). This matches the musical convention of a piano roll (low notes
 * at the bottom).
 *
 * @param hz frequency in Hz. MUST be > 0.
 * @param vp the viewport (defines the visible MIDI range + canvas height).
 * @returns Y in [0, vp.height] (clamped by the caller in Plan 02-02 if the
 *   pitch falls outside the viewport range). Returns NaN for hz <= 0 — the
 *   caller MUST guard (a NaN Y cannot be drawn).
 */
export function freqToY(hz: number, vp: PianoRollViewport): number {
  if (hz <= 0) return NaN;
  const minHz = midiToHz(vp.minMidi);
  const maxHz = midiToHz(vp.maxMidi);
  const t = Math.log2(hz / minHz) / Math.log2(maxHz / minHz);
  return vp.height * (1 - t);
}

/**
 * Map a MIDI note number to a Y coordinate on the piano-roll canvas.
 *
 * Convenience wrapper: {@link freqToY} applied to {@link midiToHz}(midi).
 *
 * @param midi MIDI note number (integer or fractional).
 * @param vp the viewport.
 * @returns Y in [0, vp.height]. Returns NaN if midiToHz(midi) <= 0 (only
 *   possible for extremely negative midi values — not a practical concern).
 */
export function midiToY(midi: number, vp: PianoRollViewport): number {
  return freqToY(midiToHz(midi), vp);
}

/**
 * Build the piano-roll grid labels for a viewport (one {@link NoteLabel} per
 * semitone, ascending midi order).
 *
 * Used by Plan 02-02's PitchCurve to draw the static reference grid behind the
 * live pitch curve. Each label's `y` is the canvas position of its semitone
 * lane center; `name` is the human-readable note name with octave (e.g. 'C4');
 * `isAccidental` flags the sharps for fainter rendering.
 *
 * @param vp the viewport.
 * @returns array of (maxMidi - minMidi + 1) labels in ascending midi order.
 */
export function pianoRollLabels(vp: PianoRollViewport): NoteLabel[] {
  const labels: NoteLabel[] = [];
  for (let midi = vp.minMidi; midi <= vp.maxMidi; midi++) {
    const nameIndex = ((midi % 12) + 12) % 12;
    const octave = Math.floor(midi / 12) - 1; // MIDI 60 = C4 (octave 4)
    labels.push({
      midi,
      name: `${NOTE_NAMES[nameIndex]}${octave}`,
      y: midiToY(midi, vp),
      isAccidental: IS_ACCIDENTAL[nameIndex],
    });
  }
  return labels;
}
