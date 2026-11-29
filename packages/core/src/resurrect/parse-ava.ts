/**
 * ava test-output parser (Resurrect task 2).
 *
 * Recognises ava's summary lines, e.g.
 *
 *   12 tests passed
 *   3 tests failed
 *
 * The singular forms `1 test passed` / `1 test failed` are also accepted.
 * Returns null when no ava summary is present.
 */

import type { TestCounts } from '../types.js';

const PASSED_RE = /(\d+) tests? passed/;
const FAILED_RE = /(\d+) tests? failed/;

/**
 * Parses pass/fail counts from ava-style output.
 * Returns null when the output contains no `N tests? passed` line.
 */
export function parseAva(output: string): TestCounts | null {
  if (typeof output !== 'string' || output.length === 0) {
    return null;
  }

  const passed = PASSED_RE.exec(output);
  if (passed === null) {
    return null;
  }

  const failed = FAILED_RE.exec(output);
  const pass = Number(passed[1]);
  const fail = failed === null ? 0 : Number(failed[1]);

  return { pass, fail };
}
