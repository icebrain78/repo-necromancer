import type { PatchApplier } from '@repo-necromancer/core/types';
import { runGit } from './run-git.js';

/** Paths touched by a unified diff (from `+++ b/...` and `--- a/...` headers). */
export function diffPaths(diff: string): string[] {
  const paths = new Set<string>();
  for (const line of diff.split('\n')) {
    const m = /^(?:\+\+\+|---) (?:[ab]\/)?(\S+)/.exec(line);
    if (m?.[1] && m[1] !== '/dev/null') paths.add(m[1]);
  }
  return [...paths];
}

/** Rejects diffs that touch `.git` or escape the repo. */
function touchesForbiddenPath(diff: string): boolean {
  return diffPaths(diff).some((p) => {
    const segs = p.split('/');
    return segs.includes('.git') || segs.includes('..') || p.startsWith('/');
  });
}

const APPLY_FLAGS = ['--whitespace=nowarn'];

/** `git apply --check`, then `git apply`; all-or-nothing (git's default). */
export class GitPatchApplier implements PatchApplier {
  async check(repoDir: string, diff: string): Promise<boolean> {
    if (diff.trim() === '' || touchesForbiddenPath(diff)) return false;
    const res = await runGit(['apply', '--check', ...APPLY_FLAGS, '-'], {
      cwd: repoDir,
      input: diff.endsWith('\n') ? diff : `${diff}\n`,
      timeoutMs: 30_000,
    });
    return res.code === 0;
  }

  async apply(repoDir: string, diff: string): Promise<void> {
    if (!(await this.check(repoDir, diff))) {
      throw new Error('Patch does not apply cleanly.');
    }
    const res = await runGit(['apply', ...APPLY_FLAGS, '-'], {
      cwd: repoDir,
      input: diff.endsWith('\n') ? diff : `${diff}\n`,
      timeoutMs: 30_000,
    });
    if (res.code !== 0) {
      throw new Error(`git apply failed: ${res.stderr.trim().slice(0, 500)}`);
    }
  }
}
