/**
 * Snapshot/diff helpers used to build per-fix and cumulative diffs.
 * `node_modules` is always excluded so install output never pollutes diffs.
 */

import { appendFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { runGitOrThrow } from './run-git.js';

const EXCLUDE = ':(exclude)node_modules';
const DIFF_FLAGS = ['--no-ext-diff', '--no-textconv', '--no-color'];

/**
 * Makes git ignore `node_modules` via `.git/info/exclude` (never committed, so
 * it does not alter the repo's own .gitignore or the diff).
 */
async function ensureNodeModulesIgnored(repoDir: string): Promise<void> {
  const gitDir = path.join(repoDir, '.git');
  const file = path.join(gitDir, 'info', 'exclude');
  let current = '';
  try {
    current = await readFile(file, 'utf8');
  } catch {
    await mkdir(path.dirname(file), { recursive: true });
  }
  if (current.split('\n').some((l) => l.trim() === 'node_modules')) return;
  await appendFile(file, `${current === '' || current.endsWith('\n') ? '' : '\n'}node_modules\n`);
}

/**
 * Stages the whole working tree into the index (the "snapshot"). Ignored paths
 * (node_modules, anything in .gitignore) are skipped by `git add -A` itself; an
 * explicit exclude pathspec for an ignored path makes `git add` fail.
 */
export async function stageAll(repoDir: string): Promise<void> {
  await ensureNodeModulesIgnored(repoDir);
  await runGitOrThrow(['add', '-A'], { cwd: repoDir, timeoutMs: 60_000 });
}

/** Tree id of the current index. Call right after `stageAll`. */
export async function writeTree(repoDir: string): Promise<string> {
  return (await runGitOrThrow(['write-tree'], { cwd: repoDir, timeoutMs: 60_000 })).trim();
}

/** Diff of the working tree against the index (new files included). */
export async function diffSinceStage(repoDir: string): Promise<string> {
  await ensureNodeModulesIgnored(repoDir);
  await runGitOrThrow(['add', '-N', '--', '.'], { cwd: repoDir, timeoutMs: 60_000 });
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
