import type { RepoCloner } from '@repo-necromancer/core/types';
import { assertValidRepo } from '../validate-repo.js';
import { runGit } from './run-git.js';

const CLONE_TIMEOUT_MS = 120_000;

/** `git clone --depth 1 https://github.com/<repo> <destDir>`. */
export class GitRepoCloner implements RepoCloner {
  async clone(repo: string, destDir: string): Promise<void> {
    assertValidRepo(repo);
    const res = await runGit(
      [
        '-c',
        'protocol.ext.allow=never',
        'clone',
        '--depth',
        '1',
        '--no-tags',
        '--',
        `https://github.com/${repo}`,
        destDir,
      ],
      { timeoutMs: CLONE_TIMEOUT_MS },
    );
    if (res.code !== 0) {
      throw new Error(`git clone failed (${res.code}): ${res.stderr.trim().slice(0, 500)}`);
    }
  }
}
