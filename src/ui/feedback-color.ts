// src/ui/feedback-color.ts
//
// Phase 3 Plan 01 — Pure-fn cents -> hex color + Chinese status label mapping
// for the visualizer's per-segment stroke color (VIS-03 / D-06 / D-07).
//
// Per D-06 (locked decision — 03-CONTEXT.md): the per-frame feedback color
// band is:
//   - 准 (in tune): |cents| <= 10          -> green  #22c55e
//   - 偏高 (sharp): cents > 10             -> blue   #3b82f6
//   - 偏低 (flat):  cents < -10            -> orange #f59e0b
// Beyond ±50 the direction's color is kept (a real octave error would have
// been folded by OctaveSuppressor upstream — by the time the curve sees a
// cents value, the direction is meaningful even at ±100).
//
// The three colors are pairwise distinct and color-blind-friendly (green /
// blue / orange — no red/green confusion axis). The neutral grey is exported
// for Plan 02-02's PitchCurve to use when no target reference is configured
// (e.g. pure free-singing mode without a target note).
//
// This module is intentionally dependency-free: zero npm imports, zero
// relative imports. It mirrors the pitch-utils.ts pure-fn module template.
// NO sample rate is involved (CF-04 does not apply).

/**
 * In-tune color (准): green. Used when |cents| <= 10 (D-06 boundary inclusive).
 * Tailwind green-500.
 */
export const COLOR_IN_TUNE = '#22c55e';

/**
 * Sharp color (偏高): blue. Used when cents > 10.
 * Tailwind blue-500. Color-blind-friendly vs COLOR_IN_TUNE (no red/green axis).
 */
export const COLOR_SHARP = '#3b82f6';

/**
 * Flat color (偏低): orange. Used when cents < -10.
 * Tailwind amber-500. Distinct from both green and blue.
 */
export const COLOR_FLAT = '#f59e0b';

/**
 * Neutral color: light grey. Used by Plan 02-02's PitchCurve when no target
 * reference is configured (targetHz is null — pure free-singing mode). The
 * curve is drawn without per-segment accuracy coloring.
 * Tailwind gray-200.
 */
export const COLOR_NEUTRAL = '#e5e7eb';

/**
 * Map a cents deviation to one of the three D-06-locked feedback colors.
 *
 * Boundary: ±10 INCLUSIVE returns green (a 10-cent deviation is still
 * considered in tune — the default singer can rarely do better). Beyond ±10
 * the direction's color is returned, kept constant even at large deviations
 * (the OctaveSuppressor upstream folds true octave errors before the cents
 * computation).
 *
 * @param cents cents deviation of the detected pitch from the target
 *   (= centsOffTarget(pitch, targetHz) — Phase 2 reuse).
 * @returns one of {@link COLOR_IN_TUNE}, {@link COLOR_SHARP}, {@link COLOR_FLAT}.
 */
export function centsToColor(cents: number): string {
  if (cents >= -10 && cents <= 10) return COLOR_IN_TUNE;
  return cents > 0 ? COLOR_SHARP : COLOR_FLAT;
}

/**
 * Map a cents deviation to a Chinese status label (CF-05 / status.ts
 * convention — mirrors Phase 1's status.ts label vocabulary).
 *
 * Boundary matches {@link centsToColor}: ±10 inclusive -> '准'; > +10 ->
 * '偏高'; < -10 -> '偏低'.
 *
 * @param cents cents deviation of the detected pitch from the target.
 * @returns '准' | '偏高' | '偏低'.
 */
export function centsToLabel(cents: number): string {
  if (cents >= -10 && cents <= 10) return '准';
  return cents > 0 ? '偏高' : '偏低';
}
