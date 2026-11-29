/**
 * TAP (Test Anything Protocol) output parser (Resurrect task 2).
 *
 * Recognises either of the two TAP summary styles:
 *
 *   # tests 12
 *   # fail 3
 *
 * or a plan line `1..N` combined with counting `not ok` lines:
 *
 *   1..12
 *   ok 1 first
 *   not ok 2 second
 *
 * Returns null when the output is not recognisable as TAP.
 */

import type { TestCounts } from '../types.js';

const TESTS_SUMMARY_RE = /^# tests (\d+)\s*$/m;
const FAIL_SUMMARY_RE = /^# fail (\d+)\s*$/m;
const PLAN_RE = /^1\.\.(\d+)\s*$/m;
const NOT_OK_RE = /^not ok\b/gm;

/**
 * Parses pass/fail counts from TAP output.
 * Returns null when neither summary lines nor a plan line are present.
 */
export function parseTap(output: string): TestCounts | null {
  if (typeof output !== 'string' || output.length === 0) {
    return null;
  }

  const testsSummary = TESTS_SUMMARY_RE.exec(output);
  if (testsSummary !== null) {
    const total = Number(testsSummary[1]);
    const failSummary = FAIL_SUMMARY_RE.exec(output);
    const fail = failSummary === null ? 0 : Number(failSummary[1]);
    return { pass: total - fail, fail };
  }

  const plan = PLAN_RE.exec(output);
  if (plan !== null) {
    const total = Number(plan[1]);
    const fail = (output.match(NOT_OK_RE) ?? []).length;
    return { pass: total - fail, fail };
  }

  return null;
}
