/** Regression: git helpers must not choke on ignored node_modules and must diff real changes. */

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { diffAgainstTree, diffSinceStage, stageAll, writeTree } from '../src/git/git-snapshots.js';
import { runGitOrThrow } from '../src/git/run-git.js';

let dir: string;

async function setup(gitignore: string | null): Promise<void> {
  await runGitOrThrow(['init', '-q'], { cwd: dir });
  await runGitOrThrow(['config', 'user.email', 't@t'], { cwd: dir });
  await runGitOrThrow(['config', 'user.name', 't'], { cwd: dir });
  await writeFile(path.join(dir, 'package.json'), '{"name":"x"}\n');
  if (gitignore !== null) await writeFile(path.join(dir, '.gitignore'), gitignore);
  await runGitOrThrow(['add', '-A'], { cwd: dir });
  await runGitOrThrow(['commit', '-qm', 'init'], { cwd: dir });
  await mkdir(path.join(dir, 'node_modules', 'pkg'), { recursive: true });
  await writeFile(path.join(dir, 'node_modules', 'pkg', 'index.js'), 'x');
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'snap-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe.each([
  ['node_modules in .gitignore', 'node_modules\n'],
  ['no .gitignore at all', null],
])('git snapshots (%s)', (_name, gitignore) => {
  it('stageAll does not throw and the final diff has the real changes only', async () => {
    await setup(gitignore);
    await stageAll(dir);
    const tree = await writeTree(dir);

    await writeFile(path.join(dir, 'package.json'), '{"name":"x","engines":{"node":">=22"}}\n');
    await writeFile(path.join(dir, '.nvmrc'), '22\n');
    await writeFile(path.join(dir, 'node_modules', 'pkg', 'more.js'), 'y');

    const step = await diffSinceStage(dir);
    expect(step).toContain('package.json');
    expect(step).toContain('.nvmrc');

    const diff = await diffAgainstTree(dir, tree);
    expect(diff).toContain('package.json');
    expect(diff).toContain('.nvmrc');
    expect(diff).not.toContain('node_modules');
    const staged = await runGitOrThrow(['ls-files'], { cwd: dir });
    expect(staged).not.toContain('node_modules');
  });
});
