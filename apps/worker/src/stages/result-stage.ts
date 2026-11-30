import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { computeStatus } from '@repo-necromancer/core/resurrect';
import { buildKiroPack } from '@repo-necromancer/core/soul-restore/build-kiro-pack';
import { extractNodeVersion } from '@repo-necromancer/core/extract-node-version';
import { latestActiveLtsMajor, resolveLtsAlias } from '@repo-necromancer/core/resolve-lts-alias';
import type {
  Fix,
  KiroPack,
  KiroPackInput,
  ResurrectionResult,
  SandboxRunner,
  TestRunResult,
} from '@repo-necromancer/core/types';
import type { EmitFn, JobContext } from './types.js';

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function stringRecord(value: unknown): Record<string, string> | undefined {
  const r = record(value);
  if (!r) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(r)) if (typeof v === 'string') out[k] = v;
  return out;
}

async function readText(file: string): Promise<string | null> {
  try {
    return await readFile(file, 'utf8');
  } catch {
    return null;
  }
}

async function fileExists(file: string): Promise<boolean> {
  try {
    return (await stat(file)).isFile();
  } catch {
    return false;
  }
}

/** Builds the Soul Restore input from the post-fix working tree. */
export async function buildPackInput(ctx: JobContext, generatedAt: string): Promise<KiroPackInput> {
  const [owner = '', name = ''] = ctx.repo.split('/');
  const raw = await readText(path.join(ctx.repoDir, 'package.json'));
  let pkg: Record<string, unknown> = {};
  if (raw !== null) {
    try {
      pkg = record(JSON.parse(raw)) ?? {};
    } catch {
      pkg = {};
    }
  }
  const packageJson: KiroPackInput['packageJson'] = {};
  if (typeof pkg['name'] === 'string') packageJson.name = pkg['name'];
  if (typeof pkg['description'] === 'string') packageJson.description = pkg['description'];
  if (Array.isArray(pkg['keywords'])) {
    packageJson.keywords = pkg['keywords'].filter((k): k is string => typeof k === 'string');
  }
  if (pkg['type'] === 'module' || pkg['type'] === 'commonjs') packageJson.type = pkg['type'];
  const scripts = stringRecord(pkg['scripts']);
  if (scripts) packageJson.scripts = scripts;
  const deps = stringRecord(pkg['dependencies']);
  if (deps) packageJson.dependencies = deps;
  const devDeps = stringRecord(pkg['devDependencies']);
  if (devDeps) packageJson.devDependencies = devDeps;
  const engines = stringRecord(pkg['engines']);
  if (engines) packageJson.engines = engines;

  const readme =
    (await readText(path.join(ctx.repoDir, 'README.md'))) ??
    (await readText(path.join(ctx.repoDir, 'README')));
  const nvmrc = await readText(path.join(ctx.repoDir, '.nvmrc'));

  const topLevelDirs: string[] = [];
  const topLevelFiles: string[] = [];
  try {
    for (const entry of await readdir(ctx.repoDir, { withFileTypes: true })) {
      if (entry.name === '.git' || entry.name === 'node_modules') continue;
      if (entry.isDirectory()) topLevelDirs.push(entry.name);
      else if (entry.isFile()) topLevelFiles.push(entry.name);
    }
  } catch {
    // leave empty
  }
  topLevelDirs.sort();
  topLevelFiles.sort();

  let packageManager: KiroPackInput['packageManager'] = 'unknown';
  if (await fileExists(path.join(ctx.repoDir, 'pnpm-lock.yaml'))) packageManager = 'pnpm';
  else if (await fileExists(path.join(ctx.repoDir, 'yarn.lock'))) packageManager = 'yarn';
  else if (await fileExists(path.join(ctx.repoDir, 'package-lock.json'))) packageManager = 'npm';

  const rawVersion = extractNodeVersion(packageJson.engines?.['node'], nvmrc ?? undefined);
  let currentNodeMajor: number | null = null;
  if (rawVersion !== null) {
    const major = /^lts\//i.test(rawVersion) ? resolveLtsAlias(rawVersion) : parseInt(rawVersion, 10);
    currentNodeMajor = major !== null && Number.isFinite(major) ? major : null;
  }

  return {
    owner,
    name,
    report: ctx.report,
    packageJson,
    readme,
    tree: { topLevelDirs, topLevelFiles },
    currentNodeMajor,
    targetNodeLts: String(latestActiveLtsMajor()),
    packageManager,
    generatedAt,
  };
}

/** Reads `node -v` / `npm -v` from the sandbox image; "unknown" when unavailable. */
export async function detectToolVersions(
  sandbox: SandboxRunner,
  repoDir: string,
): Promise<{ nodeVersion: string; npmVersion: string }> {
  try {
    const run = await sandbox.run({
      repoDir,
      command: 'node -v && npm -v',
      memoryMb: 256,
      cpus: 1,
      timeoutMs: 60_000,
    });
    const node = /^v?(\d+\.\d+\.\d+)\s*$/m.exec(run.outputTail);
    const npm = /^(\d+\.\d+\.\d+)\s*$/m.exec(run.outputTail.replace(/^v\d+\.\d+\.\d+\s*$/m, ''));
    return { nodeVersion: node?.[1] ?? 'unknown', npmVersion: npm?.[1] ?? 'unknown' };
  } catch {
    return { nodeVersion: 'unknown', npmVersion: 'unknown' };
  }
}

export interface ResultInput {
  ctx: JobContext;
  baseline: TestRunResult;
  final: TestRunResult;
  fixes: Fix[];
  stopReason: string;
  /** Cumulative diff, baseline snapshot -> final working tree. */
  diff: string;
  /** False when the sandbox never worked; skips the version probe. */
  sandboxUsable: boolean;
  /** False when the clone failed; skips pack generation. */
  repoAvailable: boolean;
  sandbox: SandboxRunner;
  now: () => Date;
}

export async function buildResult(input: ResultInput): Promise<ResurrectionResult> {
  const { ctx } = input;
  let kiroPack: KiroPack = new Map();
  if (input.repoAvailable) {
    try {
      kiroPack = buildKiroPack(await buildPackInput(ctx, input.now().toISOString()));
    } catch (err) {
      console.error('[worker] buildKiroPack failed:', err instanceof Error ? err.message : err);
    }
  }
  const versions = input.sandboxUsable
    ? await detectToolVersions(input.sandbox, ctx.repoDir)
    : { nodeVersion: 'unknown', npmVersion: 'unknown' };

  return {
    repo: ctx.repo,
    status: computeStatus(input.baseline, input.final),
    stopReason: input.stopReason,
    baseline: input.baseline,
    final: input.final,
    fixes: input.fixes,
    diff: input.diff,
    kiroPack,
    nodeVersion: versions.nodeVersion,
    npmVersion: versions.npmVersion,
  };
}

/** JSON-safe form of a result: `kiroPack` (a Map) becomes a path -> content object. */
export function serializeResult(result: ResurrectionResult): Record<string, unknown> {
  return { ...result, kiroPack: Object.fromEntries(result.kiroPack) };
}

/** Emits the final `result` event carrying the serialised `ResurrectionResult`. */
export function emitResult(result: ResurrectionResult, emit: EmitFn): void {
  const label =
    result.status === 'resurrected'
      ? 'It lives!'
      : result.status === 'partially'
        ? 'Partially resurrected.'
        : 'Reburied.';
  emit('result', `${label} ${result.stopReason}`, {
    state: result.status === 'reburied' ? 'failed' : 'done',
    result: serializeResult(result),
  });
}
