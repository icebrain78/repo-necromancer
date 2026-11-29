/**
 * Mocha test-output parser (Resurrect task 2).
 *
 * Recognises mocha's epilogue summary lines, e.g.
 *
 *   19 passing (2s)
 *   2 failing
 *
 * `passing` is required; a missing `failing` line means zero failures.
 * Returns null when no mocha summary is present.
 */

import type { TestCounts } from '../types.js';

const PASSING_RE = /(\d+) passing/;
const FAILING_RE = /(\d+) failing/;

/**
 * Parses pass/fail counts from mocha-style output.
 * Returns null when the output contains no `N passing` line.
 */
export function parseMocha(output: string): TestCounts | null {
  if (typeof output !== 'string' || output.length === 0) {
    return null;
  }

  const passing = PASSING_RE.exec(output);
  if (passing === null) {
    return null;
  }

  const failing = FAILING_RE.exec(output);
  const pass = Number(passing[1]);
  const fail = failing === null ? 0 : Number(failing[1]);

  return { pass, fail };
}
