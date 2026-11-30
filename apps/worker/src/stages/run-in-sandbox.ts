import type { SandboxRunner, TestRunResult } from '@repo-necromancer/core/types';
import {
  INSTALL_AND_TEST_COMMAND,
  SANDBOX_CPUS,
  SANDBOX_MEMORY_MB,
  SANDBOX_TIMEOUT_MS,
} from '../docker/docker-runner-opts.js';

/** Runs `npm install && npm test` with the standard sandbox limits. */
export function runInstallAndTest(sandbox: SandboxRunner, repoDir: string): Promise<TestRunResult> {
  return sandbox.run({
    repoDir,
    command: INSTALL_AND_TEST_COMMAND,
    memoryMb: SANDBOX_MEMORY_MB,
    cpus: SANDBOX_CPUS,
    timeoutMs: SANDBOX_TIMEOUT_MS,
  });
}

/** True when the run is green: exit 0 and no parsed failing tests. */
export function isGreen(run: TestRunResult): boolean {
  return run.exitCode === 0 && (run.counts === null || run.counts.fail === 0);
}

/** Placeholder run for jobs that failed before any sandbox result existed. */
export function failedRun(reason: string): TestRunResult {
  return { exitCode: -1, durationMs: 0, counts: null, outputTail: reason };
}
