/**
 * Tests for the test-output parsers (Resurrect task 2, REQ-R2.2).
 *
 * Unit tests use representative sample strings for the demo targets:
 *   - juampi92/auto-updater  → mocha summary
 *   - kevva/brightness-cli   → ava / tap summaries
 * plus a no-match case.
 *
 * A fast-check property test asserts that for any string,
 * `parseTestOutput` returns null or a `TestCounts` with
 * non-negative integer `pass` and `fail`.
 */

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { parseMocha } from '../../src/resurrect/parse-mocha.js';
import { parseTap } from '../../src/resurrect/parse-tap.js';
import { parseAva } from '../../src/resurrect/parse-ava.js';
import { parseTestOutput } from '../../src/resurrect/parse-test-output.js';

// ---------------------------------------------------------------------------
// Representative samples
// ---------------------------------------------------------------------------

const MOCHA_SAMPLE = `


  auto-updater
    check-for-update
      ✓ returns the latest version
      ✓ honors the timeout
      1) rejects on network error
    download
      ✓ streams the asset
      2) verifies checksum


  19 passing (3s)
  2 failing
`;

const TAP_SUMMARY_SAMPLE = `TAP version 13
ok 1 brightness-cli should print value
ok 2 brightness-cli should set value
not ok 3 brightness-cli should fail on bad input
# tests 3
# fail 1
# skipped 0
`;

const TAP_PLAN_SAMPLE = `TAP version 13
ok 1 brightness-cli should print value
ok 2 brightness-cli should set value
not ok 3 brightness-cli should fail on bad input
1..3
`;

const AVA_SAMPLE = `

  brightness-cli
    ✔ should print value (2ms)
    ✔ should set value (1ms)
    ✘ should fail on bad input (3ms)

  2 tests passed
  1 test failed
`;

const AVA_NO_FAIL_SAMPLE = `

  brightness-cli
    ✔ should print value (2ms)

  1 test passed
`;

const NO_MATCH_SAMPLE = `npm WARN deprecated uuid@3.4.0: Please upgrade to uuid@8
npm ERR! Test failed.  See above for more details.`;

const EMPTY_SAMPLE = '';

// ---------------------------------------------------------------------------
// parseMocha
// ---------------------------------------------------------------------------

describe('parseMocha', () => {
  it('parses the auto-updater mocha summary (19 passing, 2 failing)', () => {
    expect(parseMocha(MOCHA_SAMPLE)).toEqual({ pass: 19, fail: 2 });
  });

  it('treats a missing failing line as zero failures', () => {
    expect(parseMocha('  5 passing (1s)\n')).toEqual({ pass: 5, fail: 0 });
  });

  it('returns null when there is no passing line', () => {
    expect(parseMocha('  2 failing\n')).toBeNull();
  });

  it('returns null for empty output', () => {
    expect(parseMocha(EMPTY_SAMPLE)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// parseTap
// ---------------------------------------------------------------------------

describe('parseTap', () => {
  it('parses # tests / # fail summary lines', () => {
    expect(parseTap(TAP_SUMMARY_SAMPLE)).toEqual({ pass: 2, fail: 1 });
  });

  it('parses a plan line 1..N with not ok counting', () => {
    expect(parseTap(TAP_PLAN_SAMPLE)).toEqual({ pass: 2, fail: 1 });
  });

  it('returns null for non-TAP output', () => {
    expect(parseTap(NO_MATCH_SAMPLE)).toBeNull();
  });

  it('returns null for empty output', () => {
    expect(parseTap(EMPTY_SAMPLE)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// parseAva
// ---------------------------------------------------------------------------

describe('parseAva', () => {
  it('parses plural summary lines (2 passed, 1 failed)', () => {
    expect(parseAva(AVA_SAMPLE)).toEqual({ pass: 2, fail: 1 });
  });

  it('parses singular summary lines (1 passed, 0 failed)', () => {
    expect(parseAva(AVA_NO_FAIL_SAMPLE)).toEqual({ pass: 1, fail: 0 });
  });

  it('returns null when there is no passed line', () => {
    expect(parseAva('  1 test failed\n')).toBeNull();
  });

  it('returns null for empty output', () => {
    expect(parseAva(EMPTY_SAMPLE)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// parseTestOutput (dispatch order)
// ---------------------------------------------------------------------------

describe('parseTestOutput', () => {
  it('parses mocha output (mocha wins first)', () => {
    expect(parseTestOutput(MOCHA_SAMPLE)).toEqual({ pass: 19, fail: 2 });
  });

  it('parses tap output when mocha does not match', () => {
    expect(parseTestOutput(TAP_SUMMARY_SAMPLE)).toEqual({ pass: 2, fail: 1 });
    expect(parseTestOutput(TAP_PLAN_SAMPLE)).toEqual({ pass: 2, fail: 1 });
  });

  it('parses ava output when mocha and tap do not match', () => {
    expect(parseTestOutput(AVA_SAMPLE)).toEqual({ pass: 2, fail: 1 });
  });

  it('returns null when no parser matches', () => {
    expect(parseTestOutput(NO_MATCH_SAMPLE)).toBeNull();
  });

  it('returns null for empty output', () => {
    expect(parseTestOutput(EMPTY_SAMPLE)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Property test
// ---------------------------------------------------------------------------

describe('parseTestOutput (property)', () => {
  it('returns null or TestCounts with non-negative integer pass and fail', () => {
    const arbitraryOutput = fc.oneof(
      // fully arbitrary strings
      fc.string({ maxLength: 400 }),
      // strings containing plausible summary fragments
      fc.array(
        fc.oneof(
          fc.constantFrom(
            '1..10',
            'not ok 1',
            '# tests 12',
            '# fail 4',
            '3 passing',
            '0 failing',
            '7 tests passed',
            '2 tests failed',
            'ok 2',
            'random log line',
          ),
          fc.string({ maxLength: 40 }),
        ),
        { maxLength: 30 },
      ).map((parts) => parts.join('\n')),
    );

    fc.assert(
      fc.property(arbitraryOutput, (output) => {
        const result = parseTestOutput(output);
        if (result === null) {
          return true;
        }
        return (
          Number.isInteger(result.pass) &&
          Number.isInteger(result.fail) &&
          result.pass >= 0 &&
          result.fail >= 0
        );
      }),
      { numRuns: 500 },
    );
  });
});
