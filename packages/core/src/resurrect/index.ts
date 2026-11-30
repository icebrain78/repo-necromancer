/**
 * Barrel for Resurrect utilities (packages/core/src/resurrect/).
 *
 * Utilities are re-exported here as they are created in subsequent
 * resurrect-spec tasks (parsers, fix planner, replay timing, secret filter).
 * Task 1 adds only the barrel and the shared types in ../types.ts.
 */

export type {
  TestCounts,
  TestRunResult,
  FixKind,
  Fix,
  ResurrectionStatus,
  ResurrectionResult,
  ResurrectionStage,
  ResurrectionEvent,
  RepoCloner,
  SandboxRunner,
  PatchApplier,
  SandboxOpts,
} from '../types.js';

export { parseMocha } from './parse-mocha.js';
export { parseTap } from './parse-tap.js';
export { parseAva } from './parse-ava.js';
export { parseTestOutput } from './parse-test-output.js';
export { DEPRECATED_PKG_MAP } from './curated-map.js';
export { planDeterministicFixes } from './deterministic-fixes.js';
export { filterSecrets } from './secret-filter.js';
export { computeStatus } from './status-from-runs.js';
export { replayWithTiming, DEFAULT_REPLAY_MAX_MS } from './replay-timing.js';
export { parseRecording, serializeRecording } from './recording.js';
export type { Recording, RecordedResult } from './recording.js';
