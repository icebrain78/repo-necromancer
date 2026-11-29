/**
 * Tests for `computeStatus` (Resurrect task 3, REQ-R5.2).
 *
 * Property tests:
 *   - final.exitCode === 0  → always `resurrected`
 *   - both counts null, exit non-zero → always `reburied`
 *   - final.counts.fail strictly < baseline.counts.fail → `partially` or `resurrected`
 */

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { computeStatus } from '../../src/resurrect/status-from-runs.js';
import type { TestRunResult } from '../../src/types.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function run(opts: {
  exitCode: number;
  pass?: number | null;
  fail?: number | null;
}): TestRunResult {
  const counts =
    opts.pass !== null && opts.pass !== undefined && opts.fail !== null && opts.fail !== undefined
      ? { pass: opts.pass, fail: opts.fail }
      : null;
  return {
    exitCode: opts.exitCode,
    durationMs: 1000,
    counts,
    outputTail: '',
  };
}

// ---------------------------------------------------------------------------
// Unit tests
// ---------------------------------------------------------------------------

describe('computeStatus', () => {
  it('green final → resurrected', () => {
    expect(computeStatus(run({ exitCode: 1, pass: 2, fail: 3 }), run({ exitCode: 0, pass: 5, fail: 0 }))).toBe('resurrected');
  });

  it('green final with no counts → resurrected', () => {
    expect(computeStatus(run({ exitCode: 1 }), run({ exitCode: 0 }))).toBe('resurrected');
  });

  it('red final, fail count decreased → partially', () => {
    expect(
      computeStatus(
        run({ exitCode: 1, pass: 2, fail: 3 }),
        run({ exitCode: 1, pass: 4, fail: 1 }),
      ),
    ).toBe('partially');
  });

  it('red final, fail count unchanged → reburied', () => {
    expect(
      computeStatus(
        run({ exitCode: 1, pass: 2, fail: 3 }),
        run({ exitCode: 1, pass: 2, fail: 3 }),
      ),
    ).toBe('reburied');
  });

  it('red final, fail count increased → reburied', () => {
    expect(
      computeStatus(
        run({ exitCode: 1, pass: 2, fail: 1 }),
        run({ exitCode: 1, pass: 1, fail: 2 }),
      ),
    ).toBe('reburied');
  });

  it('red final, both counts null → reburied', () => {
    expect(computeStatus(run({ exitCode: 1 }), run({ exitCode: 1 }))).toBe('reburied');
  });

  it('red final, only baseline counts null → reburied (not partially)', () => {
    // We can't confirm improvement without a baseline to compare
    expect(
      computeStatus(
        run({ exitCode: 1 }), // no counts
        run({ exitCode: 1, pass: 1, fail: 2 }),
      ),
    ).toBe('reburied');
  });

  it('red final, only final counts null → reburied', () => {
    expect(
      computeStatus(
        run({ exitCode: 1, pass: 2, fail: 3 }),
        run({ exitCode: 1 }), // no counts
      ),
    ).toBe('reburied');
  });

  it('fail count decreased to zero but exit non-zero → partially (not resurrected)', () => {
    // Edge: fail goes 3 → 0 but process still exits 1 (e.g. lint errors)
    expect(
      computeStatus(
        run({ exitCode: 1, pass: 0, fail: 3 }),
        run({ exitCode: 1, pass: 3, fail: 0 }),
      ),
    ).toBe('partially');
  });
});

// ---------------------------------------------------------------------------
// Property tests
// ---------------------------------------------------------------------------

const anyRun = fc.record({
  exitCode: fc.integer({ min: 0, max: 127 }),
  durationMs: fc.nat(),
  counts: fc.option(
    fc.record({
      pass: fc.nat({ max: 500 }),
      fail: fc.nat({ max: 500 }),
    }),
    { nil: null },
  ),
  outputTail: fc.string(),
}) satisfies fc.Arbitrary<TestRunResult>;

const failingRun = anyRun.filter((r) => r.exitCode !== 0);

describe('computeStatus (property)', () => {
  it('when final.exitCode === 0 → always resurrected', () => {
    const greenFinal = anyRun.map((r) => ({ ...r, exitCode: 0 }));
    fc.assert(
      fc.property(anyRun, greenFinal, (baseline, final) => {
        return computeStatus(baseline, final) === 'resurrected';
      }),
      { numRuns: 300 },
    );
  });

  it('when both counts are null and exit is non-zero → always reburied', () => {
    const noCountsRed: fc.Arbitrary<TestRunResult> = fc.record({
      exitCode: fc.integer({ min: 1, max: 127 }),
      durationMs: fc.nat(),
      counts: fc.constant(null),
      outputTail: fc.string(),
    });
    fc.assert(
      fc.property(noCountsRed, noCountsRed, (baseline, final) => {
        return computeStatus(baseline, final) === 'reburied';
      }),
      { numRuns: 300 },
    );
  });

  it('when final fail count is strictly lower than baseline fail count → partially or resurrected', () => {
    const improvingPair = fc.tuple(
      fc.nat({ max: 490 }),   // baseline fail count
      fc.nat({ max: 490 }),   // pass count (irrelevant to logic)
    ).chain(([baselineFail, baselinePass]) =>
      fc.tuple(
        fc.constant(baselineFail),
        fc.constant(baselinePass),
        fc.integer({ min: 0, max: Math.max(0, baselineFail - 1) }), // final fail — strictly less
        fc.nat({ max: 490 }),
      ),
    );

    fc.assert(
      fc.property(improvingPair, failingRun, ([baselineFail, baselinePass, finalFail, finalPass], baseRun) => {
        const baseline: TestRunResult = {
          ...baseRun,
          exitCode: 1,
          counts: { pass: baselinePass, fail: baselineFail },
        };
        const final: TestRunResult = {
          ...baseRun,
          exitCode: 1, // keep red so we're not hitting the green branch
          counts: { pass: finalPass, fail: finalFail },
        };
        // Skip degenerate case where baselineFail was 0 (can't go lower)
        if (baselineFail === 0) return true;

        const status = computeStatus(baseline, final);
        return status === 'partially' || status === 'resurrected';
      }),
      { numRuns: 300 },
    );
  });

  it('result is always one of the three valid statuses', () => {
    fc.assert(
      fc.property(anyRun, anyRun, (baseline, final) => {
        const status = computeStatus(baseline, final);
        return ['resurrected', 'partially', 'reburied'].includes(status);
      }),
      { numRuns: 400 },
    );
  });
});
