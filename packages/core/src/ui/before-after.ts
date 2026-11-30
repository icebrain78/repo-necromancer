/**
 * Pure formatter for the before/after test summary shown after a resurrection.
 * Numbers come only from parsed TestCounts; null counts render as "unknown".
 */

import type { TestCounts } from '../types.js';

/**
 * "N passing / M failing -> K passing" (REQ-D3.5). When the final run still has
 * failures the after side reads "K passing / F failing". Null counts give "unknown".
 */
export function formatBeforeAfter(before: TestCounts | null, after: TestCounts | null): string {
  const b = before === null ? 'unknown' : `${before.pass} passing / ${before.fail} failing`;
  const a =
    after === null
      ? 'unknown'
      : after.fail === 0
        ? `${after.pass} passing`
        : `${after.pass} passing / ${after.fail} failing`;
  return `${b} -> ${a}`;
}
