import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { planDeterministicFixes } from '@repo-necromancer/core/resurrect';
import type { Fix, SandboxRunner, TestRunResult } from '@repo-necromancer/core/types';
import { diffSinceStage, stageAll } from '../git/git-snapshots.js';
import { applyDeterministicFix } from './apply-deterministic-fix.js';
import { safeGit } from './safe-git.js';
import { isGreen, runInstallAndTest } from './run-in-sandbox.js';
import type { EmitFn, JobContext } from './types.js';

export interface UpgradeOutcome {
  fixes: Fix[];
  /** Most recent test run (the baseline when no fix produced a re-run). */
  lastRun: TestRunResult;
  green: boolean;
  /** Set when the sandbox itself failed; the job must stop. */
  aborted?: string;
}

async function readPackageJson(repoDir: string): Promise<Record<string, unknown>> {
  try {
    const parsed: unknown = JSON.parse(await readFile(path.join(repoDir, 'package.json'), 'utf8'));
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/** Applies planned deterministic fixes one at a time, re-running after each; stops at first green. */
export async function runUpgradeStage(
  ctx: JobContext,
  sandbox: SandboxRunner,
  baseline: TestRunResult,
  emit: EmitFn,
): Promise<UpgradeOutcome> {
  const plan = planDeterministicFixes(ctx.report, await readPackageJson(ctx.repoDir));
  emit('upgrade', `Applying up to ${plan.length} deterministic fix(es)...`, {
    state: 'start',
    planned: plan.length,
  });

  const applied: Fix[] = [];
  let lastRun = baseline;

  for (const planned of plan) {
    await safeGit(() => stageAll(ctx.repoDir), undefined);

    let changed: boolean;
    try {
      changed = await applyDeterministicFix(ctx.repoDir, planned);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      emit('upgrade', `Could not apply "${planned.description}": ${reason}`, { state: 'progress' });
      continue;
    }
    if (!changed) {
      emit('upgrade', `Skipped (no change needed): ${planned.description}`, { state: 'progress' });
      continue;
    }

    const diff = await safeGit(() => diffSinceStage(ctx.repoDir), '');
    const fix: Fix = { ...planned, diff };
    applied.push(fix);
    emit('upgrade', `Applied: ${fix.description}`, { state: 'progress', fix });

    // Absorb the fix into the snapshot so re-run churn is not attributed to the next fix.
    await safeGit(() => stageAll(ctx.repoDir), undefined);

    try {
      lastRun = await runInstallAndTest(sandbox, ctx.repoDir);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      emit('upgrade', `Re-run failed: ${reason}`, { state: 'failed', error: reason });
      return { fixes: applied, lastRun, green: false, aborted: reason };
    }
    const green = isGreen(lastRun);
    emit('upgrade', green ? 'Green after this fix.' : 'Still red after this fix.', {
      state: 'progress',
      run: lastRun,
      green,
    });
    if (green) {
      emit('upgrade', 'Deterministic fixes brought the build back.', {
        state: 'done',
        green: true,
        fixesApplied: applied.length,
      });
      return { fixes: applied, lastRun, green: true };
    }
  }

  emit('upgrade', `Deterministic fixes exhausted (${applied.length} applied).`, {
    state: 'done',
    green: false,
    fixesApplied: applied.length,
  });
  return { fixes: applied, lastRun, green: false };
}
