/**
 * Applies one deterministic `Fix` descriptor (from `planDeterministicFixes`)
 * to the cloned repo. The descriptors carry no machine-readable discriminator,
 * so the action is recognised from the description text the planner produces.
 */

import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import semver from 'semver';
import type { Fix } from '@repo-necromancer/core/types';

type Json = Record<string, unknown>;

const TEST_TARGETS = ['test', 'tests', '__tests__', 'spec', 'test.js', 'test.mjs', 'test.cjs'];

async function exists(p: string): Promise<boolean> {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

async function readPkg(repoDir: string): Promise<{ pkg: Json; trailingNewline: boolean } | null> {
  try {
    const raw = await readFile(path.join(repoDir, 'package.json'), 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
    return { pkg: parsed as Json, trailingNewline: raw.endsWith('\n') };
  } catch {
    return null;
  }
}

async function writePkg(repoDir: string, pkg: Json, trailingNewline: boolean): Promise<void> {
  await writeFile(
    path.join(repoDir, 'package.json'),
    `${JSON.stringify(pkg, null, 2)}${trailingNewline ? '\n' : ''}`,
    'utf8',
  );
}

function section(pkg: Json, key: 'dependencies' | 'devDependencies'): Record<string, string> | null {
  const v = pkg[key];
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, string>) : null;
}

/** Rewrites `deps` in place, keeping key order, replacing `from` by `to`. */
function renameKey(deps: Record<string, string>, from: string, to: string, version: string): void {
  const hadTo = to in deps;
  const entries = Object.entries(deps);
  for (const k of Object.keys(deps)) delete deps[k];
  for (const [k, v] of entries) {
    if (k === from) {
      if (!hadTo) deps[to] = version;
    } else {
      deps[k] = v;
    }
  }
}

/** Sets the version of `name` in whichever dependency section holds it. */
function setVersion(pkg: Json, name: string, version: string): boolean {
  let changed = false;
  for (const key of ['dependencies', 'devDependencies'] as const) {
    const deps = section(pkg, key);
    if (deps && name in deps && deps[name] !== version) {
      deps[name] = version;
      changed = true;
    }
  }
  return changed;
}

async function applyEngines(repoDir: string): Promise<boolean> {
  let changed = false;
  const loaded = await readPkg(repoDir);
  if (loaded) {
    const engines =
      typeof loaded.pkg['engines'] === 'object' && loaded.pkg['engines'] !== null
        ? (loaded.pkg['engines'] as Record<string, unknown>)
        : {};
    if (engines['node'] !== '>=22') {
      engines['node'] = '>=22';
      loaded.pkg['engines'] = engines;
      await writePkg(repoDir, loaded.pkg, loaded.trailingNewline);
      changed = true;
    }
  }
  const nvmrcPath = path.join(repoDir, '.nvmrc');
  let current: string | null = null;
  try {
    current = await readFile(nvmrcPath, 'utf8');
  } catch {
    current = null;
  }
  if (current === null || current.trim() !== '22') {
    await writeFile(nvmrcPath, '22\n', 'utf8');
    changed = true;
  }
  return changed;
}

/** Splits a script into whitespace tokens; quoting is not interpreted. */
function looksLikePath(token: string): boolean {
  if (token.startsWith('-') || token.includes('=') || token.includes('$')) return false;
  if (token === '&&' || token === '||' || token === ';' || token === '|') return false;
  return token.includes('/') || /\.[cm]?[jt]sx?$/.test(token) || TEST_TARGETS.includes(token);
}

async function applyTestScript(repoDir: string): Promise<boolean> {
  const loaded = await readPkg(repoDir);
  if (!loaded) return false;
  const scripts =
    typeof loaded.pkg['scripts'] === 'object' && loaded.pkg['scripts'] !== null
      ? (loaded.pkg['scripts'] as Record<string, unknown>)
      : null;
  const script = scripts?.['test'];
  if (scripts === null || typeof script !== 'string') return false;

  const candidates: string[] = [];
  for (const t of TEST_TARGETS) {
    if (await exists(path.join(repoDir, t))) candidates.push(t);
  }
  // Only act when the target is unambiguous.
  if (candidates.length !== 1) return false;
  const target = candidates[0]!;

  const tokens = script.split(/(\s+)/);
  let replaced = false;
  for (let i = 0; i < tokens.length && !replaced; i++) {
    const tok = tokens[i]!;
    if (tok.trim() === '' || !looksLikePath(tok)) continue;
    const rel = tok.replace(/^\.\//, '').replace(/\*.*$/, '').replace(/\/+$/, '');
    if (rel === '' || rel.includes('..') || path.isAbsolute(rel)) continue;
    if (await exists(path.join(repoDir, rel))) continue;
    tokens[i] = target;
    replaced = true;
  }
  if (!replaced) return false;
  scripts['test'] = tokens.join('');
  await writePkg(repoDir, loaded.pkg, loaded.trailingNewline);
  return true;
}

async function mutatePkg(repoDir: string, fn: (pkg: Json) => boolean): Promise<boolean> {
  const loaded = await readPkg(repoDir);
  if (!loaded) return false;
  if (!fn(loaded.pkg)) return false;
  await writePkg(repoDir, loaded.pkg, loaded.trailingNewline);
  return true;
}

/** `^<version>` for a valid semver version; null otherwise. */
function caretRange(latest: string): string | null {
  const v = semver.valid(latest);
  return v === null ? null : `^${v}`;
}

/**
 * Applies `fix` to `repoDir`. Returns true when files changed, false when the
 * fix was a no-op or not recognised (the caller then skips the re-run).
 */
export async function applyDeterministicFix(repoDir: string, fix: Fix): Promise<boolean> {
  const d = fix.description;

  if (/^Add engines\.node/.test(d)) return applyEngines(repoDir);
  if (/^Repair broken scripts\.test/.test(d)) return applyTestScript(repoDir);

  const swap = /^Replace deprecated package '([^']+)' with '([^']+)'/.exec(d);
  if (swap?.[1] && swap[2]) {
    const [, from, to] = swap as unknown as [string, string, string];
    return mutatePkg(repoDir, (pkg) => {
      let changed = false;
      for (const key of ['dependencies', 'devDependencies'] as const) {
        const deps = section(pkg, key);
        if (deps && from in deps) {
          renameKey(deps, from, to, 'latest');
          changed = true;
        }
      }
      return changed;
    });
  }

  const upgrade = /^Upgrade '([^']+)' from /.exec(d);
  if (upgrade?.[1]) {
    const name = upgrade[1];
    return mutatePkg(repoDir, (pkg) => setVersion(pkg, name, '^9.0.1'));
  }

  const bump = /^Bump '([^']+)' to latest (?:major )?version (.+)$/.exec(d);
  if (bump?.[1] && bump[2]) {
    const name = bump[1];
    const range = caretRange(bump[2]);
    if (range === null) return false;
    return mutatePkg(repoDir, (pkg) => setVersion(pkg, name, range));
  }

  return false;
}
