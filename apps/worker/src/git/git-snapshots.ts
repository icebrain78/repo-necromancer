/**
 * Snapshot/diff helpers used to build per-fix and cumulative diffs.
 * `node_modules` is always excluded so install output never pollutes diffs.
 */

import { runGitOrThrow } from './run-git.js';

const EXCLUDE = ':(exclude)node_modules';
const DIFF_FLAGS = ['--no-ext-diff', '--no-textconv', '--no-color'];

/** Stages the whole working tree into the index (the "snapshot"). */
export async function stageAll(repoDir: string): Promise<void> {
  await runGitOrThrow(['add', '-A', '--', '.', EXCLUDE], { cwd: repoDir, timeoutMs: 60_000 });
}

/** Tree id of the current index. Call right after `stageAll`. */
export async function writeTree(repoDir: string): Promise<string> {
  return (await runGitOrThrow(['write-tree'], { cwd: repoDir, timeoutMs: 60_000 })).trim();
}

/** Diff of the working tree against the index (new files included). */
export async function diffSinceStage(repoDir: string): Promise<string> {
  await runGitOrThrow(['add', '-N', '--', '.', EXCLUDE], { cwd: repoDir, timeoutMs: 60_000 });
  return runGitOrThrow(['diff', ...DIFF_FLAGS, '--', '.', EXCLUDE], {
    cwd: repoDir,
    timeoutMs: 60_000,
  });
}

/** Diff of the current working tree against a tree recorded with `writeTree`. */
export async function diffAgainstTree(repoDir: string, tree: string): Promise<string> {
  await stageAll(repoDir);
  return runGitOrThrow(['diff', '--cached', ...DIFF_FLAGS, tree, '--', '.', EXCLUDE], {
    cwd: repoDir,
    timeoutMs: 60_000,
  });
}
