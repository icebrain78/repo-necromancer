/**
 * Status computation for the Resurrect pipeline (REQ-R5.2).
 *
 * Status rules (design.md § "Status computation"):
 *
 *   - `resurrected`: the final run is green (`exitCode === 0`).
 *   - `partially` : counts parseable and the final fail count is strictly
 *                   lower than the baseline fail count (but the final run is red).
 *   - `reburied`  : no improvement (or the job failed early).
 *
 * When counts are null on either side: `exitCode === 0` → `resurrected`;
 * `exitCode !== 0` → `reburied`.
 */

import type { ResurrectionStatus, TestRunResult } from '../types.js';

/** Computes the final resurrection status from baseline and final runs. */
export function computeStatus(
  baseline: TestRunResult,
  final: TestRunResult,
): ResurrectionStatus {
  // A green final run is always a full resurrection (REQ-R2.3).
  if (final.exitCode === 0) return 'resurrected';

  // Both runs must have parseable counts for a "partially" verdict.
  if (baseline.counts !== null && final.counts !== null) {
    if (final.counts.fail < baseline.counts.fail) return 'partially';
  }

  // Red final with no measured improvement, or unparsable counts.
  return 'reburied';
}
