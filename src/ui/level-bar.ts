// src/ui/level-bar.ts — DOM RMS level bar driver (D-01).
//
// Per D-01 the Phase 1 proof-of-life bar is a plain DOM element — no 2D
// drawing surface is used this phase (that belongs to Phase 3 visualization).
// setLevel(level) clamps 0..1 and writes the fill element's style.width once.
// Callers MUST drive this from a requestAnimationFrame tick that drains the
// pipeline frameQueue (RESEARCH §Pitfall 5 — never write to the DOM inside
// port.onmessage; never use setInterval — CF-05).

const MAX_PERCENT = 100;
const MIN_PERCENT = 0;

export class LevelBar {
  readonly #fill: HTMLElement;

  constructor(fill: HTMLElement) {
    this.#fill = fill;
  }

  /**
   * Set the bar fill level.
   * @param level RMS amplitude mapped to 0..1 (see rmsToLevel)
   */
  setLevel(level: number): void {
    const clamped = Math.max(0, Math.min(1, level));
    const percent = clamped * MAX_PERCENT;
    this.#fill.style.width = `${percent.toFixed(1)}%`;
  }

  /** Reset the bar to empty (used on stop). */
  reset(): void {
    this.#fill.style.width = `${MIN_PERCENT}%`;
  }
}
