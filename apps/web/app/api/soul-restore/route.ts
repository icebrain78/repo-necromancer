/**
 * POST /api/soul-restore — Soul Restore route handler (REQ-S8.3).
 *
 * Receives the serialised `AutopsyReport` plus owner/name, fetches the
 * repo's live inputs from GitHub (all cached with `revalidate: 3600`),
 * builds a deterministic Kiro context pack via `buildKiroPack`, optionally
 * polishes the product summary via the LLM, and returns the pack plus a
 * base64-encoded zip.
 *
 * Error behaviour (design error table):
 *   - Malformed body                          → 400
 *   - GitHub README/tree fetch failure        → degraded inputs (readme: null,
 *     empty tree); the pack still builds with TODO placeholders
 *   - package.json fetch/parse failure        → empty packageJson fields;
 *     builders render TODO placeholders
 *   - buildKiroPack / zipPack throws          → 500
 *   - LLM polish failure                      → rawSummary used unchanged
 *     (handled inside `polishProductSummary`)
 */

import { NextResponse } from 'next/server';
import {
  buildKiroPack,
  PRODUCT_STEERING_PATH,
} from '@repo-necromancer/core/soul-restore/build-kiro-pack';
import { buildRawSummary } from '@repo-necromancer/core/soul-restore/build-product-steering';
import { zipPack } from '@repo-necromancer/core/soul-restore/zip-pack';
import { polishProductSummary } from '@repo-necromancer/core/llm';
import {
  resolveLtsAlias,
  latestActiveLtsMajor,
} from '@repo-necromancer/core/resolve-lts-alias';
import { extractNodeVersion } from '@repo-necromancer/core/extract-node-version';
import type {
  AutopsyFinding,
  AutopsyReport,
  KiroPack,
  KiroPackInput,
  RepoTree,
} from '@repo-necromancer/core/types';
import {
  fetchFileContent,
  fetchRootTree,
} from '../../../lib/github';

export const runtime = 'nodejs';

// ---------------------------------------------------------------------------
// Request body validation
// ---------------------------------------------------------------------------

const NAME_RE = /^[a-zA-Z0-9_.-]+$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFinding(value: unknown): value is AutopsyFinding {
  if (!isRecord(value)) return false;
  const v = value as Record<string, unknown>;
  const severityOk =
    v['severity'] === 'fatal' || v['severity'] === 'serious' || v['severity'] === 'minor';
  const categoryOk =
    v['category'] === 'runtime' ||
    v['category'] === 'deprecated-deps' ||
    v['category'] === 'outdated-majors' ||
    v['category'] === 'vulnerabilities' ||
    v['category'] === 'hygiene';
  return (
    typeof v['id'] === 'string' &&
    categoryOk &&
    severityOk &&
    typeof v['title'] === 'string' &&
    typeof v['evidence'] === 'string' &&
    typeof v['fixHint'] === 'string'
  );
}

function isAutopsyReport(value: unknown): value is AutopsyReport {
  if (!isRecord(value)) return false;
  const v = value as Record<string, unknown>;
  if (typeof v['owner'] !== 'string' || typeof v['name'] !== 'string') return false;
  if (typeof v['generatedAt'] !== 'string') return false;
  if (typeof v['narrative'] !== 'string') return false;
  if (typeof v['truncatedDepCount'] !== 'number' || !Number.isFinite(v['truncatedDepCount']))
    return false;
  if (!Array.isArray(v['findings'])) return false;
  for (const finding of v['findings']) {
    if (!isFinding(finding)) return false;
  }
  const cause = v['causeOfDeath'];
  if (cause !== null && !isFinding(cause)) return false;
  return true;
}

interface SoulRestoreRequestBody {
  autopsyReport: AutopsyReport;
  owner: string;
  name: string;
}

function parseRequestBody(body: unknown): SoulRestoreRequestBody | null {
  if (!isRecord(body)) return null;

  const autopsyReport = body['autopsyReport'];
  const owner = body['owner'];
  const name = body['name'];

  if (!isAutopsyReport(autopsyReport)) return null;
  if (typeof owner !== 'string' || typeof name !== 'string') return null;
  if (!NAME_RE.test(owner) || !NAME_RE.test(name)) return null;

  return {
    autopsyReport,
    owner,
    name,
  };
}

// ---------------------------------------------------------------------------
// package.json parsing
// ---------------------------------------------------------------------------

interface SafePackageJson {
  name?: string;
  description?: string;
  keywords?: string[];
  type?: 'module' | 'commonjs';
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  engines?: Record<string, string>;
}

function asStringRecord(value: unknown): Record<string, string> | undefined {
  if (!isRecord(value)) return undefined;
  const out: Record<string, string> = {};
  for (const [key, val] of Object.entries(value)) {
    if (typeof val === 'string') out[key] = val;
  }
  return out;
}

function sanitizePackageJson(rawPkg: unknown): SafePackageJson {
  if (!isRecord(rawPkg)) return {};

  const raw = rawPkg;
  const out: SafePackageJson = {};

  if (typeof raw['name'] === 'string') out.name = raw['name'];
  if (typeof raw['description'] === 'string') out.description = raw['description'];
  if (Array.isArray(raw['keywords'])) {
    out.keywords = raw['keywords'].filter((k): k is string => typeof k === 'string');
  }
  if (raw['type'] === 'module' || raw['type'] === 'commonjs') out.type = raw['type'];
  const scripts = asStringRecord(raw['scripts']);
  if (scripts !== undefined) out.scripts = scripts;
  const deps = asStringRecord(raw['dependencies']);
  if (deps !== undefined) out.dependencies = deps;
  const devDeps = asStringRecord(raw['devDependencies']);
  if (devDeps !== undefined) out.devDependencies = devDeps;
  const engines = asStringRecord(raw['engines']);
  if (engines !== undefined) out.engines = engines;

  return out;
}

// ---------------------------------------------------------------------------
// Settled-result helper
// ---------------------------------------------------------------------------

function settledValue<T>(result: PromiseSettledResult<T>, fallback: T): T {
  return result.status === 'fulfilled' ? result.value : fallback;
}

// ---------------------------------------------------------------------------
// Node major resolution (mirrors the autopsy page's resolveNodeMajor)
// ---------------------------------------------------------------------------

function resolveNodeMajor(
  enginesNode: string | undefined,
  nvmrcContent: string | null,
): number | null {
  const raw = extractNodeVersion(enginesNode, nvmrcContent ?? undefined);
  if (raw === null) return null;

  if (/^lts\//i.test(raw)) {
    return resolveLtsAlias(raw);
  }

  const major = parseInt(raw, 10);
  return isNaN(major) ? null : major;
}

// ---------------------------------------------------------------------------
// POST handler
// ---------------------------------------------------------------------------

export async function POST(request: Request): Promise<NextResponse> {
  // 1. Validate the request body (400 on malformed input)
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Malformed request body.' }, { status: 400 });
  }

  const parsed = parseRequestBody(body);
  if (parsed === null) {
    return NextResponse.json(
      { error: 'Malformed request body: expected { autopsyReport, owner, name }.' },
      { status: 400 },
    );
  }

  const { autopsyReport, owner, name } = parsed;

  // 2. Fetch live repo inputs (all cached, revalidate: 3600)
  const [
    pkgJsonResult,
    readmeResult,
    nvmrcResult,
    treeResult,
    npmLockResult,
    yarnLockResult,
    pnpmLockResult,
  ] = await Promise.allSettled([
    fetchFileContent(owner, name, 'package.json'),
    // Some repos name their readme "README" without an extension
    fetchFileContent(owner, name, 'README.md').then((c) =>
      c === null ? fetchFileContent(owner, name, 'README') : c,
    ),
    fetchFileContent(owner, name, '.nvmrc'),
    fetchRootTree(owner, name),
    fetchFileContent(owner, name, 'package-lock.json'),
    fetchFileContent(owner, name, 'yarn.lock'),
    fetchFileContent(owner, name, 'pnpm-lock.yaml'),
  ]);

  // Degraded mode: any GitHub failure yields placeholder inputs (REQ error table)
  const pkgJsonRaw = settledValue(pkgJsonResult, null);
  const readme = settledValue(readmeResult, null);
  const nvmrcRaw = settledValue(nvmrcResult, null);
  const emptyTree: RepoTree = { topLevelDirs: [], topLevelFiles: [] };
  const tree = settledValue(treeResult, emptyTree);
  const hasNpmLock = settledValue(npmLockResult, null) !== null;
  const hasYarnLock = settledValue(yarnLockResult, null) !== null;
  const hasPnpmLock = settledValue(pnpmLockResult, null) !== null;

  // 3. Parse package.json
  let parsedPkg: SafePackageJson = {};
  if (pkgJsonRaw !== null) {
    try {
      parsedPkg = sanitizePackageJson(JSON.parse(pkgJsonRaw));
    } catch {
      parsedPkg = {};
    }
  }

  // 4. Determine package manager from lockfile signals (REQ-S2.2)
  let packageManager: KiroPackInput['packageManager'];
  if (hasPnpmLock) {
    packageManager = 'pnpm';
  } else if (hasYarnLock) {
    packageManager = 'yarn';
  } else if (hasNpmLock) {
    packageManager = 'npm';
  } else {
    // No lockfile found — either the repo is missing one (a known autopsy
    // finding) or the GitHub fetches failed; either way the pack builds.
    packageManager = 'unknown';
  }

  // 5. Resolve the target Node LTS (newest active LTS)
  const targetNodeLts = String(latestActiveLtsMajor());

  const currentNodeMajor = resolveNodeMajor(parsedPkg.engines?.['node'], nvmrcRaw);

  // 6. Build the KiroPackInput and generate the pack
  const input: KiroPackInput = {
    owner,
    name,
    report: autopsyReport,
    packageJson: {
      name: parsedPkg.name,
      description: parsedPkg.description,
      keywords: parsedPkg.keywords,
      type: parsedPkg.type,
      scripts: parsedPkg.scripts,
      dependencies: parsedPkg.dependencies,
      devDependencies: parsedPkg.devDependencies,
      engines: parsedPkg.engines,
    },
    readme,
    tree,
    currentNodeMajor,
    targetNodeLts,
    packageManager,
    generatedAt: new Date().toISOString(),
  };

  let pack: KiroPack;
  try {
    pack = buildKiroPack(input);
  } catch (err) {
    console.error('[soul-restore] buildKiroPack failed:', err);
    return NextResponse.json({ error: 'Soul restore failed.' }, { status: 500 });
  }

  // 7. LLM polish pass — never blocks the pack (REQ-S5.2)
  const repoName = parsedPkg.name ?? name;
  const rawSummary = buildRawSummary(input);
  let polished = rawSummary;
  try {
    polished = await polishProductSummary(
      rawSummary,
      repoName,
      parsedPkg.description ?? '',
    );
  } catch {
    polished = rawSummary;
  }

  // Patch the polished summary into product.md (replace the raw summary
  // paragraph under "## Summary"). Use a function replacement so any `$`
  // sequences in the polished text are not interpreted as patterns.
  const productPath = PRODUCT_STEERING_PATH;
  const productContent = pack.get(productPath);
  if (productContent !== undefined && polished !== rawSummary) {
    const summaryBlock = `\n## Summary\n\n${rawSummary}\n`;
    if (productContent.includes(summaryBlock)) {
      pack.set(
        productPath,
        productContent.replace(summaryBlock, () => `\n## Summary\n\n${polished}\n`),
      );
    }
  }

  // 8. Zip the pack and base64-encode
  let zipBytes: Uint8Array;
  try {
    zipBytes = await zipPack(pack);
  } catch (err) {
    console.error('[soul-restore] zipPack failed:', err);
    return NextResponse.json({ error: 'Soul restore failed.' }, { status: 500 });
  }

  const zipBase64 = Buffer.from(zipBytes).toString('base64');

  // 9. Return the serialised pack
  return NextResponse.json({
    files: Object.fromEntries(pack),
    zip: zipBase64,
  });
}
