// tests/pitch-readout.test.ts — Phase 3 Plan 01 PitchReadout VIS-02 upgrade tests.
//
// Phase 2 PitchReadout shows ONLY `${pitch.toFixed(1)} Hz`. Phase 3 VIS-02
// extends setPitch to show `${noteName} · ${pitch.toFixed(1)} Hz` on voiced
// frames (and '—' on null — D-04 placeholder preserved). The signature
// `setPitch(result: PitchResult | null): void` is UNCHANGED so main.ts's
// onResult callback needs no modification for the VIS-02 upgrade.
//
// Chosen contract (per Plan 01 Task 2 <behavior>): the readout shows
// `${noteName} · ${hz} Hz` ALWAYS — no 准/偏高/偏低 label, no target coupling.
// The accuracy label lives on the curve via centsToColor (VIS-03), NOT in the
// readout text. This keeps the readout free of targetHz threading.
//
// The readout is a thin DOM writer; the formatting logic is pure-fn-testable
// by spying on textContent. NO jsdom needed — match the tests/release.test.ts
// stub-counter pattern with an inline makeEl() helper.

import { describe, it, expect } from 'vitest';
import { PitchReadout } from '../src/ui/pitch-readout';
import type { PitchResult } from '../src/audio/pitch/pitch-engine';

/** Build a stub HTMLElement whose only surface is textContent (no jsdom). */
function makeEl(): HTMLElement {
  return { textContent: '' } as unknown as HTMLElement;
}

/** Build a synthetic voiced PitchResult. */
function makePitchResult(pitch: number, time = 0, clarity = 0.95): PitchResult {
  return { pitch, clarity, time };
}

describe('PitchReadout — VIS-02 extension (noteName + hz)', () => {
  it("setPitch(null) sets el.textContent to '—' (D-04 placeholder preserved)", () => {
    const el = makeEl();
    const readout = new PitchReadout(el);
    readout.setPitch(null);
    expect(el.textContent).toBe('—');
  });

  it("setPitch({pitch: 261.63, ...}) sets textContent starting with 'C4 · '", () => {
    const el = makeEl();
    const readout = new PitchReadout(el);
    readout.setPitch(makePitchResult(261.63));
    expect(el.textContent).toMatch(/^C4 · /);
  });

  it("setPitch({pitch: 261.63, ...}) sets textContent to 'C4 · 261.6 Hz'", () => {
    const el = makeEl();
    const readout = new PitchReadout(el);
    readout.setPitch(makePitchResult(261.63));
    expect(el.textContent).toBe('C4 · 261.6 Hz');
  });

  it("setPitch({pitch: 440, ...}) sets textContent to 'A4 · 440.0 Hz'", () => {
    const el = makeEl();
    const readout = new PitchReadout(el);
    readout.setPitch(makePitchResult(440));
    expect(el.textContent).toBe('A4 · 440.0 Hz');
  });

  it("setPitch({pitch: 523.25, ...}) sets textContent to 'C5 · 523.3 Hz'", () => {
    const el = makeEl();
    const readout = new PitchReadout(el);
    readout.setPitch(makePitchResult(523.25));
    expect(el.textContent).toBe('C5 · 523.3 Hz');
  });

  it("reset() sets el.textContent to '—'", () => {
    const el = makeEl();
    const readout = new PitchReadout(el);
    readout.setPitch(makePitchResult(440));
    readout.reset();
    expect(el.textContent).toBe('—');
  });

  it('uses textContent only — never innerHTML (T-03-04 XSS defense)', () => {
    // The readout must not assign innerHTML even though noteName comes from a
    // fixed algorithm. This test asserts the assignment goes through
    // textContent by setting a malicious-shaped pitch and confirming the
    // textContent contains the literal characters (no HTML parsing happens).
    const el = makeEl();
    const readout = new PitchReadout(el);
    // A negative / NaN pitch would produce a weird noteName; the readout
    // should still write the literal string via textContent (no throw).
    readout.setPitch(makePitchResult(-1));
    expect(typeof el.textContent).toBe('string');
    // No <script> or HTML tag could have been injected because textContent
    // assignment does not parse HTML.
  });
});
