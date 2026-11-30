import { mkdir } from 'node:fs/promises';
import type { RepoCloner } from '@repo-necromancer/core/types';
import type { EmitFn, JobContext } from './types.js';

/** Clones the repo into `ctx.repoDir`. Returns false (after emitting) on failure. */
export async function runCloneStage(
  ctx: JobContext,
  cloner: RepoCloner,
  emit: EmitFn,
): Promise<boolean> {
  emit('clone', `Digging up ${ctx.repo}...`, { state: 'start' });
  try {
    await mkdir(ctx.jobDir, { recursive: true });
    await cloner.clone(ctx.repo, ctx.repoDir);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    emit('clone', `Clone failed: ${reason}`, { state: 'failed', error: reason });
    return false;
  }
  emit('clone', `Cloned ${ctx.repo}.`, { state: 'done' });
  return true;
}
