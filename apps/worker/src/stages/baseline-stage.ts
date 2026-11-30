import type { SandboxRunner, TestRunResult } from '@repo-necromancer/core/types';
import { isGreen, runInstallAndTest } from './run-in-sandbox.js';
import type { EmitFn, JobContext } from './types.js';

export type BaselineOutcome =
  | { ok: true; run: TestRunResult; green: boolean }
  | { ok: false; reason: string };

function describe(run: TestRunResult): string {
  return run.counts
    ? `${run.counts.pass} passing, ${run.counts.fail} failing (exit ${run.exitCode})`
    : `test counts unknown (exit ${run.exitCode})`;
}

/** Baseline `npm install && npm test`. `ok: false` means the sandbox itself failed (e.g. no Docker). */
export async function runBaselineStage(
  ctx: JobContext,
  sandbox: SandboxRunner,
  emit: EmitFn,
): Promise<BaselineOutcome> {
  emit('baseline', 'Checking for a pulse: npm install && npm test...', { state: 'start' });
  let run: TestRunResult;
  try {
    run = await runInstallAndTest(sandbox, ctx.repoDir);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    emit('baseline', `Baseline could not run: ${reason}`, { state: 'failed', error: reason });
    return { ok: false, reason };
  }
  const green = isGreen(run);
  emit('baseline', `Baseline: ${describe(run)}.`, { state: 'done', run, green });
  return { ok: true, run, green };
}
