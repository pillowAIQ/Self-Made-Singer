// tests/score-display.test.ts — Phase 4 Plan 02 ScoreDisplay DOM driver tests.
//
// ScoreDisplay is the EXER-02 DOM writer for the practice score display. The
// class wraps three HTMLElements (accuracy / grade / countdown) and exposes
// four writers: setScore (rolling), setCountdown, setFinal (frozen at finish),
// reset. The format contract is CF-08 (Chinese prefixes '准确率：' and '完成'
// suffix; language-neutral digits and %), D-10 (real-time rolling accuracy +
// grade), D-06 (countdown integer seconds), D-08 (setFinal signals the frozen
// end-of-practice state), Pitfall 10 (the display may briefly show — for one
// frame at the 0/finish boundary — this is expected, not a bug).
//
// The display is a thin DOM writer; the formatting logic is pure-fn-testable
// by spying on each element's textContent. NO jsdom needed — match the
// tests/pitch-readout.test.ts:22-58 stub-counter pattern with an inline
// makeEl() helper.
//
// T-03-04 (XSS defense-in-depth) is asserted by the third describe block: the
// makeEl stub deliberately omits innerHTML (and any other HTML-parsing
// property), so any innerHTML/insertAdjacentHTML/outerHTML assignment from
// ScoreDisplay would surface as a property-existence assertion failure.

import { describe, it, expect } from 'vitest';
import { ScoreDisplay } from '../src/ui/score-display';
import type { Score } from '../src/exercise/types';

/**
 * Build a stub HTMLElement whose only surface is textContent (no jsdom).
 * Mirrors tests/pitch-readout.test.ts:28-30 verbatim. The stub deliberately
 * omits innerHTML/insertAdjacentHTML/outerHTML so any HTML-parsing assignment
 * from ScoreDisplay would surface as a property-existence assertion failure
 * in the T-03-04 describe block below.
 */
function makeEl(): HTMLElement {
  return { textContent: '' } as unknown as HTMLElement;
}

/** Build a synthetic Score for the writer tests. */
function makeScore(
  accuracy: number,
  grade: Score['grade'],
  voicedFrames = 100,
  inTuneFrames = 0,
): Score {
  return { accuracy, grade, voicedFrames, inTuneFrames };
}

describe('ScoreDisplay — setScore writes 准确率：N% + grade label (D-10 / CF-08)', () => {
  it("setScore({accuracy: 0.825, grade: '良好', ...}) sets accuracy='准确率：83%' + grade='良好'", () => {
    const acc = makeEl();
    const grade = makeEl();
    const countdown = makeEl();
    const display = new ScoreDisplay(acc, grade, countdown);
    display.setScore(makeScore(0.825, '良好', 50, 41));
    expect(acc.textContent).toBe('准确率：83%');
    expect(grade.textContent).toBe('良好');
  });

  it("setScore({accuracy: 0, grade: '采样不足', ...}) sets accuracy='准确率：0%' + grade='采样不足'", () => {
    const acc = makeEl();
    const grade = makeEl();
    const countdown = makeEl();
    const display = new ScoreDisplay(acc, grade, countdown);
    display.setScore(makeScore(0, '采样不足', 0, 0));
    expect(acc.textContent).toBe('准确率：0%');
    expect(grade.textContent).toBe('采样不足');
  });

  it('setScore rounds accuracy to the nearest integer percent (Math.round)', () => {
    const acc = makeEl();
    const grade = makeEl();
    const countdown = makeEl();
    const display = new ScoreDisplay(acc, grade, countdown);
    // 0.905 -> 91 (Math.round, not floor)
    display.setScore(makeScore(0.905, '优秀', 200, 181));
    expect(acc.textContent).toBe('准确率：91%');
  });
});

describe('ScoreDisplay — setCountdown + setFinal + reset (D-06 / D-08 / Pitfall 10)', () => {
  it('setCountdown(10) sets countdown text to "10"', () => {
    const countdown = makeEl();
    const display = new ScoreDisplay(makeEl(), makeEl(), countdown);
    display.setCountdown(10);
    expect(countdown.textContent).toBe('10');
  });

  it('setCountdown(0) sets countdown text to "—" (placeholder, Pitfall 10 boundary)', () => {
    const countdown = makeEl();
    const display = new ScoreDisplay(makeEl(), makeEl(), countdown);
    display.setCountdown(0);
    expect(countdown.textContent).toBe('—');
  });

  it('setCountdown(3) sets countdown text to "3"', () => {
    const countdown = makeEl();
    const display = new ScoreDisplay(makeEl(), makeEl(), countdown);
    display.setCountdown(3);
    expect(countdown.textContent).toBe('3');
  });

  it("setFinal(score) writes 准确率 + grade AND flips countdown to '完成' (D-08)", () => {
    const acc = makeEl();
    const grade = makeEl();
    const countdown = makeEl();
    const display = new ScoreDisplay(acc, grade, countdown);
    display.setFinal(makeScore(0.76, '良好', 80, 61));
    expect(acc.textContent).toBe('准确率：76%');
    expect(grade.textContent).toBe('良好');
    expect(countdown.textContent).toBe('完成');
  });

  it('reset() sets all three elements to "—" (T-02-07 wired into releaseMicKeepCaptureFlag)', () => {
    const acc = makeEl();
    const grade = makeEl();
    const countdown = makeEl();
    const display = new ScoreDisplay(acc, grade, countdown);
    display.setScore(makeScore(0.825, '良好', 50, 41));
    display.setCountdown(5);
    display.reset();
    expect(acc.textContent).toBe('—');
    expect(grade.textContent).toBe('—');
    expect(countdown.textContent).toBe('—');
  });
});

describe('ScoreDisplay — XSS defense (T-03-04 textContent-only)', () => {
  it('never assigns innerHTML / insertAdjacentHTML / outerHTML (any such assignment would surface as a property-existence failure on the makeEl stub)', () => {
    // The makeEl stub object starts with only { textContent: '' }. If
    // ScoreDisplay ever assigned innerHTML / insertAdjacentHTML /
    // outerHTML, the assignment would create a new property on the stub
    // object. This test exercises every writer and then asserts none of
    // those HTML-parsing properties exist on any of the three stubs.
    const acc = makeEl();
    const grade = makeEl();
    const countdown = makeEl();
    const display = new ScoreDisplay(acc, grade, countdown);
    display.setScore(makeScore(0.825, '良好', 50, 41));
    display.setCountdown(7);
    display.setFinal(makeScore(0.91, '优秀', 100, 91));
    display.reset();

    for (const el of [acc, grade, countdown]) {
      const stub = el as unknown as Record<string, unknown>;
      expect(stub).not.toHaveProperty('innerHTML');
      expect(stub).not.toHaveProperty('insertAdjacentHTML');
      expect(stub).not.toHaveProperty('outerHTML');
    }
  });
});
