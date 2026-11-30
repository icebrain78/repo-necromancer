/** Collects files likely involved in a failure for the LLM (REQ-R4.1). */

import { open, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { filterSecrets } from '@repo-necromancer/core/resurrect';
import { isInside } from '../work-dir.js';

export const MAX_RELEVANT_FILES = 8;
export const MAX_FILE_BYTES = 20_000;

const PATH_RE = /(?:^|[\s("'`])((?:\.{1,2}\/|\/)?[\w@.-]+(?:\/[\w@.-]+)*\.(?:[cm]?[jt]sx?|json))(?=[:)\s"'`,]|$)/gm;

/** Candidate repo-relative paths named in `output`, in order of first appearance. */
export function extractPathsFromOutput(output: string, mountPath = '/work'): string[] {
  const seen = new Set<string>();
  for (const m of output.matchAll(PATH_RE)) {
    let p = m[1] ?? '';
    if (p.startsWith(`${mountPath}/`)) p = p.slice(mountPath.length + 1);
    else if (p.startsWith('/')) continue;
    p = p.replace(/^\.\//, '');
    if (p === '' || p.split('/').includes('..') || p.split('/').includes('node_modules')) continue;
    seen.add(p);
  }
  return [...seen];
}

async function readCapped(file: string): Promise<string> {
  const fh = await open(file, 'r');
  try {
    const buf = Buffer.alloc(MAX_FILE_BYTES);
    const { bytesRead } = await fh.read(buf, 0, MAX_FILE_BYTES, 0);
    return buf.subarray(0, bytesRead).toString('utf8');
  } finally {
    await fh.close();
  }
}

/**
 * Reads `package.json` plus files named in `failingOutput` (capped), skipping
 * anything that resolves outside `repoDir` (symlinks included), then applies
 * the secret filter.
 */
export async function gatherRelevantFiles(
  repoDir: string,
  failingOutput: string,
): Promise<Record<string, string>> {
  let root: string;
  try {
    root = await realpath(repoDir);
  } catch {
    return {};
  }
  const wanted = ['package.json', ...extractPathsFromOutput(failingOutput)];
  const files: Record<string, string> = {};
  for (const rel of wanted) {
    if (Object.keys(files).length >= MAX_RELEVANT_FILES) break;
    if (rel in files) continue;
    try {
      const real = await realpath(path.join(root, rel));
      if (!isInside(real, root)) continue;
      const st = await stat(real);
      if (!st.isFile()) continue;
      files[rel] = await readCapped(real);
    } catch {
      // missing or unreadable; skip
    }
  }
  return filterSecrets(files);
}
