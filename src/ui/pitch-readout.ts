// src/ui/pitch-readout.ts — DOM pitch readout (Phase 2 SC1 proof-of-life +
// Phase 3 VIS-02 note-name + octave upgrade).
//
// Phase 2 showed the bare Hz text `${pitch.toFixed(1)} Hz`. Phase 3 VIS-02
// extends setPitch to show `${noteName} · ${pitch.toFixed(1)} Hz` so the user
// sees the musical note name (e.g. 'A4') alongside the Hz value. The note
// name comes from Phase 2's `frequencyToNoteName` (REUSE — D-08 / Don't
// Hand-Roll — the algorithm already exists in pitch-utils.ts).
//
// Chosen contract (Plan 01 Task 2 <behavior>): the readout shows
// `${noteName} · ${hz} Hz` ALWAYS — no 准/偏高/偏低 label and no target
// coupling. The accuracy label is rendered ON THE CURVE via the per-segment
// stroke color (VIS-03 centsToColor), NOT in the readout text. This keeps
// the readout free of targetHz threading and keeps the writer method's
// signature UNCHANGED — main.ts's onResult callback needs no modification
// for the VIS-02 upgrade.
//
// Drive model (CF-05): the readout is written ONLY from onResult, which fires
// synchronously inside engine.push(frame), which is called from inside the
// existing startRafLoop tick's while-drain — the SAME tick that writes the RMS
// level bar. So setPitch touches the DOM inside the rAF tick, NEVER from a
// second rAF loop, NEVER from setInterval, NEVER from the worklet's onmessage.
//
// Privacy (T-01-08 / T-02-05): Do NOT log raw audio samples — only derived
// (Hz, clarity) values and timing deltas. setPitch receives only PitchResult
// (Hz/clarity/time scalars) or null — NEVER the 2048-sample window. This is
// the release.ts/audio-pipeline.ts/pitch-engine.ts privacy rule.
//
// T-03-04 (XSS defense-in-depth): setPitch writes via textContent ONLY — the
// HTML-parsing assignment path is forbidden. Even though `frequencyToNoteName`
// returns a name from a fixed 12-tone algorithm (no user input, no injection
// vector), the rule is enforced defensively. noteName is interpolated into the
// readout string AFTER the textContent assignment is decided, so no HTML
// parsing occurs.
//
// D-04 (emit null below 0.9): when the engine fires onResult(null), setPitch
// shows the placeholder '—' (language-neutral, minimal footprint) so the user
// sees the readout go blank when they stop singing — NOT a held ghost value.

import type { PitchResult } from '../audio/pitch/pitch-engine';
import { frequencyToNoteName } from '../audio/pitch/pitch-utils';

/** Placeholder shown when no voiced pitch is detected (D-04 — never hold last). */
const PLACEHOLDER = '—';

/**
 * Minimal DOM pitch readout. Structural analog of LevelBar: a class wrapping a
 * single HTMLElement, a writer method driven from the rAF tick, and a reset()
 * method called on the release path alongside levelBar.reset().
 *
 * Phase 3 VIS-02 shows `${noteName} · ${pitch.toFixed(1)} Hz` (e.g. 'A4 ·
 * 440.0 Hz') on voiced frames; the '—' placeholder on null. The 准/偏高/偏低
 * accuracy label lives on the curve via VIS-03 centsToColor, NOT here.
 */
export class PitchReadout {
  readonly #el: HTMLElement;

  constructor(el: HTMLElement) {
    this.#el = el;
  }

  /**
   * Write the readout. Called from the engine's onResult callback (which fires
   * synchronously inside the rAF tick — CF-05-compliant).
   *
   * @param result the PitchResult (Hz/clarity/time) on voiced windows, or null
   *   when the 0.9 clarity gate is not met (D-04 — show the placeholder).
   */
  setPitch(result: PitchResult | null): void {
    if (result === null) {
      this.#el.textContent = PLACEHOLDER;
      return;
    }
    const noteName = frequencyToNoteName(result.pitch);
    this.#el.textContent = `${noteName} · ${result.pitch.toFixed(1)} Hz`;
  }

  /** Reset the readout to the placeholder (called on release alongside levelBar.reset). */
  reset(): void {
    this.#el.textContent = PLACEHOLDER;
  }
}
