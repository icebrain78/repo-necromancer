import { createHash } from 'node:crypto';
import { filterSecrets } from '@repo-necromancer/core/resurrect';
import type {
  Fix,
  PatchApplier,
  SandboxRunner,
  TestRunResult,
} from '@repo-necromancer/core/types';
import type { FixDiffContext } from '@repo-necromancer/core/llm';
import { diffPaths } from '../git/patch-applier.js';
import { gatherRelevantFiles } from './gather-files.js';
import { isGreen, runInstallAndTest } from './run-in-sandbox.js';
import type { EmitFn, JobContext } from './types.js';

export const DEFAULT_MAX_FIX_ITERATIONS = 3;

/** `MAX_FIX_ITERATIONS` env (positive integer), default 3. */
export function resolveMaxFixIterations(env: NodeJS.ProcessEnv = process.env): number {
  const raw = env['MAX_FIX_ITERATIONS'];
  const n = raw === undefined || raw.trim() === '' ? NaN : Number(raw);
  return Number.isInteger(n) && n > 0 ? n : DEFAULT_MAX_FIX_ITERATIONS;
}
/** Consecutive iterations with an unchanged failure signature before stopping. */
export const NO_PROGRESS_LIMIT = 2;

export interface FixLoopOutcome {
  fixes: Fix[];
  lastRun: TestRunResult;
  green: boolean;
  stopReason: string;
  aborted?: string;
}

/** Stable fingerprint of a failing run: exit code, fail count and normalised output. */
export function failureSignature(run: TestRunResult): string {
  const normalised = run.outputTail
    .replace(/\d+(\.\d+)?\s*(ms|s|sec|seconds)\b/gi, '#')
    .replace(/\d{4}-\d{2}-\d{2}[T ][\d:.]+Z?/g, '#')
    .replace(/\s+/g, ' ')
    .trim();
  const hash = createHash('sha1').update(normalised).digest('hex').slice(0, 12);
  return `${run.exitCode}:${run.counts?.fail ?? 'n'}:${hash}`;
}

export interface FixLoopArgs {
  ctx: JobContext;
  sandbox: SandboxRunner;
  patcher: PatchApplier;
  generateFixDiff: (context: FixDiffContext) => Promise<string>;
  startRun: TestRunResult;
  emit: EmitFn;
  /** Overrides the `MAX_FIX_ITERATIONS` env value. */
  maxIterations?: number;
}

/** LLM-driven diff loop (REQ-R4); at most `maxIterations` iterations. */
export async function runFixLoopStage(args: FixLoopArgs): Promise<FixLoopOutcome> {
  const { ctx, sandbox, patcher, generateFixDiff, emit } = args;
  const maxIterations = args.maxIterations ?? resolveMaxFixIterations();
  const fixes: Fix[] = [];
  const history: string[] = [];
  let lastRun = args.startRun;
  let prevSig = failureSignature(lastRun);
  let stagnant = 0;

  emit('fix-loop', `Raising the dead: up to ${maxIterations} patch attempts...`, {
    state: 'start',
  });

  const finish = (stopReason: string, green: boolean, aborted?: string): FixLoopOutcome => {
    emit('fix-loop', `Fix loop stopped: ${stopReason}.`, {
      state: green ? 'done' : 'failed',
      stopReason,
      green,
    });
    const outcome: FixLoopOutcome = { fixes, lastRun, green, stopReason };
    if (aborted !== undefined) outcome.aborted = aborted;
    return outcome;
  };

  for (let iteration = 1; iteration <= maxIterations; iteration++) {
    const relevantFiles = await gatherRelevantFiles(ctx.repoDir, lastRun.outputTail);
    const context: FixDiffContext = {
      failingOutput: lastRun.outputTail,
      relevantFiles: filterSecrets(relevantFiles),
      findings: ctx.report.findings,
      history: [...history],
    };

    let diff = '';
    try {
      diff = await generateFixDiff(context);
    } catch (err) {
      emit('fix-loop', `Iteration ${iteration}: LLM error, treating as no diff.`, {
        state: 'progress',
        iteration,
        error: err instanceof Error ? err.message : String(err),
      });
    }

    if (diff.trim() === '') {
      emit('fix-loop', `Iteration ${iteration}: the LLM proposed no diff.`, {
        state: 'progress',
        iteration,
      });
      return finish('LLM returned no diff', false);
    }

    const applies = await patcher.check(ctx.repoDir, diff);
    if (!applies) {
      history.push(
        `# Iteration ${iteration}: this diff FAILED \`git apply --check\` and was not applied:\n${diff}`,
      );
      emit('fix-loop', `Iteration ${iteration}: diff did not apply (git apply --check failed).`, {
        state: 'progress',
        iteration,
        applied: false,
      });
      stagnant += 1;
      if (stagnant >= NO_PROGRESS_LIMIT) return finish('no progress', false);
      continue;
    }

    try {
      await patcher.apply(ctx.repoDir, diff);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      history.push(`# Iteration ${iteration}: applying this diff failed (${reason}):\n${diff}`);
      emit('fix-loop', `Iteration ${iteration}: apply failed: ${reason}`, {
        state: 'progress',
        iteration,
        applied: false,
      });
      stagnant += 1;
      if (stagnant >= NO_PROGRESS_LIMIT) return finish('no progress', false);
      continue;
    }

    const fix: Fix = {
      kind: 'llm',
      description: `LLM patch (iteration ${iteration})`,
      filesTouched: diffPaths(diff),
      diff,
    };
    fixes.push(fix);
    history.push(diff);
    emit('fix-loop', `Iteration ${iteration}: applied patch to ${fix.filesTouched.join(', ') || 'files'}.`, {
      state: 'progress',
      iteration,
      applied: true,
      fix,
    });

    try {
      lastRun = await runInstallAndTest(sandbox, ctx.repoDir);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      emit('fix-loop', `Iteration ${iteration}: re-run failed: ${reason}`, {
        state: 'failed',
        iteration,
        error: reason,
      });
      return finish(`sandbox error: ${reason}`, false, reason);
    }

    const green = isGreen(lastRun);
    emit('fix-loop', green ? `Iteration ${iteration}: green!` : `Iteration ${iteration}: still red.`, {
      state: 'progress',
      iteration,
      run: lastRun,
      green,
    });
    if (green) return finish(`green after ${iteration} LLM iteration(s)`, true);

    const sig = failureSignature(lastRun);
    stagnant = sig === prevSig ? stagnant + 1 : 0;
    prevSig = sig;
    if (stagnant >= NO_PROGRESS_LIMIT) return finish('no progress', false);
  }

  return finish(`iteration limit reached (${maxIterations})`, false);
}
