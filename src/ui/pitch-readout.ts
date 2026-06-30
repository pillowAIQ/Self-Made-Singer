// src/ui/pitch-readout.ts — minimal DOM Hz proof-of-life readout (D-02 / SC1).
//
// The Phase 2 proof-of-life: a user sings and SEES their pitch in Hz. This is
// the bare Hz text only — per RESEARCH Open Question 2 + CONTEXT.md "Specifics",
// note-name + octave + ✓/✗ is Phase 3 VIS-02 and is deliberately NOT built here.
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
// D-04 (emit null below 0.9): when the engine fires onResult(null), setPitch
// shows the placeholder '—' (language-neutral, minimal footprint) so the user
// sees the readout go blank when they stop singing — NOT a held ghost value.

import type { PitchResult } from '../audio/pitch/pitch-engine';

/** Placeholder shown when no voiced pitch is detected (D-04 — never hold last). */
const PLACEHOLDER = '—';

/**
 * Minimal DOM Hz proof-of-life readout. Structural analog of LevelBar: a class
 * wrapping a single HTMLElement, a writer method driven from the rAF tick, and
 * a reset() method called on the release path alongside levelBar.reset().
 *
 * Phase 3 VIS-02 will extend this to show note-name + octave + accuracy mark;
 * for Phase 2 it shows ONLY `${pitch.toFixed(1)} Hz` (one decimal — the
 * level-bar.ts toFixed precedent) or the '—' placeholder.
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
    this.#el.textContent = `${result.pitch.toFixed(1)} Hz`;
  }

  /** Reset the readout to the placeholder (called on release alongside levelBar.reset). */
  reset(): void {
    this.#el.textContent = PLACEHOLDER;
  }
}
