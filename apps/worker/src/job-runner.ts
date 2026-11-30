/**
 * Orchestrates one resurrection job: clone -> baseline -> upgrade -> fix-loop
 * -> result. Events are streamed to the caller and appended to
 * `<workDir>/<jobId>/events.jsonl`.
 */

import { rm } from 'node:fs/promises';
import path from 'node:path';
import { generateFixDiff as defaultGenerateFixDiff } from '@repo-necromancer/core/llm';
import type {
  Fix,
  ResurrectionEvent,
  ResurrectionStage,
  TestRunResult,
} from '@repo-necromancer/core/types';
import { appendEvent } from './event-log.js';
import { resolveReplayDir } from './replay.js';
import { writeRecording } from './replay-recording.js';
import { diffAgainstTree, stageAll, writeTree } from './git/git-snapshots.js';
import { runBaselineStage } from './stages/baseline-stage.js';
import { runCloneStage } from './stages/clone-stage.js';
import { runFixLoopStage } from './stages/fix-loop-stage.js';
import { buildResult, emitResult } from './stages/result-stage.js';
import { failedRun } from './stages/run-in-sandbox.js';
import { safeGit } from './stages/safe-git.js';
import type { JobContext, JobDeps, JobOpts } from './stages/types.js';
import { runUpgradeStage } from './stages/upgrade-stage.js';
import { assertValidJobId, assertValidRepo } from './validate-repo.js';
import { assertOutsideCheckout, isInside } from './work-dir.js';

export type { JobDeps, JobOpts } from './stages/types.js';

/** Minimal single-consumer async queue. */
class EventQueue implements AsyncIterable<ResurrectionEvent> {
  private items: ResurrectionEvent[] = [];
  private waiter: (() => void) | null = null;
  private closed = false;

  push(event: ResurrectionEvent): void {
    this.items.push(event);
    this.wake();
  }

  close(): void {
    this.closed = true;
    this.wake();
  }

  private wake(): void {
    const w = this.waiter;
    this.waiter = null;
    w?.();
  }

  async *[Symbol.asyncIterator](): AsyncIterator<ResurrectionEvent> {
    for (;;) {
      const next = this.items.shift();
      if (next) {
        yield next;
        continue;
      }
      if (this.closed) return;
      await new Promise<void>((resolve) => {
        this.waiter = resolve;
      });
    }
  }
}

/**
 * Validates input synchronously (throws `JobValidationError` before any work),
 * then runs the job in the background and returns its event stream.
 * The stream always ends with a `result`-stage event.
 */
export function runJob(opts: JobOpts, deps: JobDeps): AsyncIterable<ResurrectionEvent> {
  assertValidRepo(opts.repo);
  assertValidJobId(opts.jobId);
  const workDir = assertOutsideCheckout(opts.workDir);

  const jobDir = path.join(workDir, opts.jobId);
  const ctx: JobContext = {
    jobId: opts.jobId,
    repo: opts.repo,
    report: opts.autopsyReport,
    jobDir,
    repoDir: path.join(jobDir, 'repo'),
  };
  const now = deps.now ?? (() => new Date());
  const queue = new EventQueue();
  const recorded: ResurrectionEvent[] = [];
  let logChain: Promise<void> = Promise.resolve();

  const emit = (
    stage: ResurrectionStage,
    message: string,
    data?: Record<string, unknown>,
  ): void => {
    const event: ResurrectionEvent = {
      jobId: ctx.jobId,
      repo: ctx.repo,
      stage,
      message,
      timestamp: now().toISOString(),
    };
    if (data !== undefined) event.data = data;
    recorded.push(event);
    queue.push(event);
    logChain = logChain
      .then(() => appendEvent(jobDir, event))
      .catch((err: unknown) => {
        console.error('[worker] event log append failed:', err instanceof Error ? err.message : err);
      });
  };

  void (async () => {
    try {
      await pipeline(ctx, deps, now, emit);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      console.error('[worker] job crashed:', reason);
      const failed = failedRun(reason);
      const result = await buildResult({
        ctx,
        baseline: failed,
        final: failed,
        fixes: [],
        stopReason: `job error: ${reason}`,
        diff: '',
        sandboxUsable: false,
        repoAvailable: false,
        sandbox: deps.sandbox,
        now,
      });
      emitResult(result, emit);
    } finally {
      await cleanup(ctx, workDir);
      await persistRecording(ctx.repo, recorded, opts.replayDir, now);
      await logChain;
      queue.close();
    }
  })();

  return queue;
}

/** REQ-D2.1: only a `resurrected` job is recorded; failures are logged, never thrown. */
async function persistRecording(
  repo: string,
  events: ResurrectionEvent[],
  replayDir: string | undefined,
  now: () => Date,
): Promise<void> {
  try {
    const last = events[events.length - 1];
    const result = last?.stage === 'result' ? last.data?.['result'] : undefined;
    if (typeof result !== 'object' || result === null) return;
    const record = result as Record<string, unknown>;
    if (record['status'] !== 'resurrected') return;
    await writeRecording(replayDir ?? resolveReplayDir(), {
      repo,
      recordedAt: now().toISOString(),
      events,
      result: record,
    });
  } catch (err) {
    console.error('[worker] writing recording failed:', err instanceof Error ? err.message : err);
  }
}

async function pipeline(
  ctx: JobContext,
  deps: JobDeps,
  now: () => Date,
  emit: (stage: ResurrectionStage, message: string, data?: Record<string, unknown>) => void,
): Promise<void> {
  const finishEarly = async (
    stopReason: string,
    repoAvailable: boolean,
    baseline: TestRunResult,
  ): Promise<void> => {
    const result = await buildResult({
      ctx,
      baseline,
      final: baseline,
      fixes: [],
      stopReason,
      diff: '',
      sandboxUsable: false,
      repoAvailable,
      sandbox: deps.sandbox,
      now,
    });
    emitResult(result, emit);
  };

  // 1. clone
  if (!(await runCloneStage(ctx, deps.cloner, emit))) {
    await finishEarly('clone failed', false, failedRun('clone failed'));
    return;
  }

  // 2. baseline
  const baselineOutcome = await runBaselineStage(ctx, deps.sandbox, emit);
  if (!baselineOutcome.ok) {
    await finishEarly(`sandbox unavailable: ${baselineOutcome.reason}`, true, failedRun(baselineOutcome.reason));
    return;
  }
  const baseline = baselineOutcome.run;

  if (baselineOutcome.green) {
    // REQ-R2.3: nothing to fix.
    const result = await buildResult({
      ctx,
      baseline,
      final: baseline,
      fixes: [],
      stopReason: 'baseline already green',
      diff: '',
      sandboxUsable: true,
      repoAvailable: true,
      sandbox: deps.sandbox,
      now,
    });
    emitResult(result, emit);
    return;
  }

  // Snapshot the post-baseline tree so install churn is not part of the diff.
  await safeGit(() => stageAll(ctx.repoDir), undefined);
  const baselineTree = await safeGit(() => writeTree(ctx.repoDir), null);
  const cumulativeDiff = (): Promise<string> =>
    baselineTree === null
      ? Promise.resolve('')
      : safeGit(() => diffAgainstTree(ctx.repoDir, baselineTree), '');

  // 3. upgrade
  const upgrade = await runUpgradeStage(ctx, deps.sandbox, baseline, emit);
  const fixes: Fix[] = [...upgrade.fixes];
  let finalRun = upgrade.lastRun;
  let stopReason = upgrade.green ? 'green after deterministic fixes' : '';
  let sandboxUsable = true;

  if (upgrade.aborted !== undefined) {
    stopReason = `sandbox error: ${upgrade.aborted}`;
    sandboxUsable = false;
  } else if (!upgrade.green) {
    // 4. fix loop
    const loop = await runFixLoopStage({
      ctx,
      sandbox: deps.sandbox,
      patcher: deps.patcher,
      generateFixDiff: deps.generateFixDiff,
      startRun: upgrade.lastRun,
      emit,
    });
    fixes.push(...loop.fixes);
    finalRun = loop.lastRun;
    stopReason = loop.stopReason;
    if (loop.aborted !== undefined) sandboxUsable = false;
  }

  // 5. result
  emit('result', 'Assembling the autopsy of the resurrection...', { state: 'start' });
  const result = await buildResult({
    ctx,
    baseline,
    final: finalRun,
    fixes,
    stopReason,
    diff: await cumulativeDiff(),
    sandboxUsable,
    repoAvailable: true,
    sandbox: deps.sandbox,
    now,
  });
  emitResult(result, emit);
}

/** Removes the checkout; keeps `events.jsonl` for reconnects and replay. */
async function cleanup(ctx: JobContext, workDir: string): Promise<void> {
  if (!isInside(ctx.repoDir, workDir) || ctx.repoDir === workDir) return;
  try {
    await rm(ctx.repoDir, { recursive: true, force: true });
  } catch (err) {
    console.error('[worker] cleanup failed:', err instanceof Error ? err.message : err);
  }
}

/** Default LLM fix-diff function (provider chosen by `LLM_PROVIDER`). */
export const defaultGenerateFixDiffFn = defaultGenerateFixDiff;
