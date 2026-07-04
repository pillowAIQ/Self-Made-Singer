// @vitest-environment node
//
// tests/target-provider.test.ts — Phase 4 Plan 01 EXER-01 TargetProvider pull
// contract + D-13 (ConstantTargetProvider 恒定 A4) tests.
//
// Per RESEARCH §Architecture Patterns / Pattern 1 + 04-CONTEXT.md D-13, the
// pull TargetProvider.getTarget(time) is isomorphic to
// PitchResultBuffer.snapshotInto(out, nowTime). The constant implementation
// ignores time per D-01 (single constant target) + D-02 (system-fixed A4):
// any future SequenceTargetProvider reuses the interface unchanged (D-16
// YAGNI — Phase 4 ships ONLY the constant implementation).
//
// Test shape mirrors tests/feedback-color.test.ts:22-41 — one describe per
// behavior branch, decision numbers + boundary values in it() titles,
// toEqual deep equality on the immutable Target object. NO DOM needed
// (the @vitest-environment node pragma matches pitch-utils.test.ts +
// feedback-color.test.ts).

import { describe, it, expect } from 'vitest';
import { ConstantTargetProvider } from '../src/exercise/target-provider';

describe('ConstantTargetProvider — D-13 pull + D-01/D-02 constant A4', () => {
  it("getTarget(0) returns { hz: 440, label: 'A4' } (EXER-01 pull contract)", () => {
    const provider = new ConstantTargetProvider(440, 'A4');
    expect(provider.getTarget(0)).toEqual({ hz: 440, label: 'A4' });
  });

  it('returns the SAME deep-equal target for time 0 / 5 / 100 / -1 (D-01/D-02 ignores time)', () => {
    const provider = new ConstantTargetProvider(440, 'A4');
    // The constant implementation MUST ignore time — pull shape is the contract,
    // but D-01/D-02 mean the result is identical regardless of input.
    const expected = { hz: 440, label: 'A4' };
    expect(provider.getTarget(0)).toEqual(expected);
    expect(provider.getTarget(5)).toEqual(expected);
    expect(provider.getTarget(100)).toEqual(expected);
    expect(provider.getTarget(-1)).toEqual(expected);
  });

  it("no-arg constructor defaults to { hz: 440, label: 'A4' } (D-13 A4 default)", () => {
    const provider = new ConstantTargetProvider();
    expect(provider.getTarget(0)).toEqual({ hz: 440, label: 'A4' });
  });

  it('custom target (261.63 Hz / C4) is honored and also time-invariant', () => {
    const provider = new ConstantTargetProvider(261.63, 'C4');
    expect(provider.getTarget(0)).toEqual({ hz: 261.63, label: 'C4' });
    expect(provider.getTarget(999)).toEqual({ hz: 261.63, label: 'C4' });
  });
});

describe('ConstantTargetProvider — D-13 never-null for constant form', () => {
  it('getTarget returns a non-null Target for the default A4 instance (every call)', () => {
    const provider = new ConstantTargetProvider();
    // The constant form NEVER returns null. Null is reserved for the future
    // SequenceTargetProvider's gaps (documented in the TargetProvider interface
    // JSDoc but NOT exercised in Phase 4 per D-16 YAGNI).
    for (const t of [0, 1, 50, -100, 12345.678]) {
      const target = provider.getTarget(t);
      expect(target).not.toBeNull();
      expect(target).toBeDefined();
    }
  });

  it('getTarget returns a non-null Target for a custom-hz instance', () => {
    const provider = new ConstantTargetProvider(261.63, 'C4');
    const target = provider.getTarget(0);
    expect(target).not.toBeNull();
    expect(target!.hz).toBe(261.63);
  });
});

describe('TargetProvider interface — EXER-01 contract shape', () => {
  it('ConstantTargetProvider instance exposes a getTarget method (structural interface satisfaction)', () => {
    const provider = new ConstantTargetProvider();
    // EXER-01 structural contract: getTarget is the pull surface every mode
    // main.ts will call (D-13). The interface is satisfied structurally —
    // this is the contract test that proves the pull surface EXISTS on the
    // composed instance.
    expect(typeof provider.getTarget).toBe('function');
  });
});
