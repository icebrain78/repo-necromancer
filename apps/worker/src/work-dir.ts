/**
 * Work directory resolution (REQ-R1.2): `WORK_DIR` env, never inside the
 * repo-necromancer checkout itself.
 */

import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Root of this repository checkout (apps/worker/src -> repo root). */
const CHECKOUT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

function isInside(child: string, parent: string): boolean {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** Throws when `dir` is inside the repo-necromancer checkout. */
export function assertOutsideCheckout(dir: string): string {
  const resolved = path.resolve(dir);
  if (isInside(resolved, CHECKOUT_ROOT)) {
    throw new Error(`Work dir ${resolved} must not be inside the repository checkout.`);
  }
  return resolved;
}

export function resolveWorkDir(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env['WORK_DIR'];
  const dir =
    configured !== undefined && configured !== ''
      ? configured
      : path.join(os.tmpdir(), 'repo-necromancer-work');
  return assertOutsideCheckout(dir);
}

export { isInside };
