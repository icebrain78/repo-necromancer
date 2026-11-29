/**
 * Integration test for the Soul Restore pipeline using the `dead-node-repo`
 * fixture (task 10, REQ-S7.1, REQ-S7.2, REQ-S7.3).
 *
 * All network calls are mocked; LLM_PROVIDER is forced to "none" so the
 * deterministic `rawSummary` path is exercised exclusively.
 *
 * The `dead-node-repo` fixture has:
 *   - Node.js 10 declared in engines.node (EOL since 2021-04-30)
 *   - Two deprecated dependencies: `request` and `node-uuid`
 *   - No lockfile at the repo root
 *   - No test script in package.json
 *   - No archived flag
 *
 * Expected autopsy findings: node-eol (fatal), deprecated-deps (fatal),
 * missing-lockfile (serious), missing-test-script (minor).
 * No outdated-majors finding is expected (grunt latest == declared major).
 * No known-vulns finding (OSV returns zeroes).
 */

import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { unzip, strFromU8 } from 'fflate';

// Core pipeline imports
import { extractNodeVersion } from '../../src/extract-node-version.js';
import { resolveLtsAlias, latestActiveLtsMajor } from '../../src/resolve-lts-alias.js';
import { capDependencies } from '../../src/autopsy/cap-dependencies.js';
import { resolveMinVersion } from '../../src/autopsy/resolve-min-version.js';
import { buildRuntimeFinding } from '../../src/autopsy/build-runtime-finding.js';
import { buildDepFindings, type DepResult } from '../../src/autopsy/build-dep-findings.js';
import { buildVulnFinding, type OsvVulnSummary } from '../../src/autopsy/build-vuln-finding.js';
import { buildHygieneFindings, type HygieneSignals } from '../../src/autopsy/build-hygiene-findings.js';
import { pickCauseOfDeath } from '../../src/autopsy/pick-cause-of-death.js';
import { assembleReport } from '../../src/autopsy/assemble-report.js';
import { buildNarrative } from '../../llm/none-provider.js';
import { buildKiroPack, REQUIRED_PACK_PATHS } from '../../src/soul-restore/build-kiro-pack.js';
import { STEERING_FRONTMATTER } from '../../src/soul-restore/build-product-steering.js';
import { zipPack } from '../../src/soul-restore/zip-pack.js';
import type { AutopsyFinding, AutopsyReport, KiroPackInput, KiroPack } from '../../src/types.js';

// ── Fixture paths ─────────────────────────────────────────────────────────────

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const FIXTURE_DIR = resolve(__dirname, '../../../../fixtures/graves/dead-node-repo');

interface FixtureMeta {
  owner: string;
  name: string;
  archived: boolean;
  nvmrc: string | null;
  description: string;
}

interface FixturePackageJson {
  name?: string;
  description?: string;
  version?: string;
  engines?: { node?: string };
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  scripts?: Record<string, string>;
}

function loadFixture(): { meta: FixtureMeta; pkg: FixturePackageJson } {
  const meta = JSON.parse(
    readFileSync(join(FIXTURE_DIR, 'meta.json'), 'utf8'),
  ) as FixtureMeta;
  const pkg = JSON.parse(
    readFileSync(join(FIXTURE_DIR, 'package.json'), 'utf8'),
  ) as FixturePackageJson;
  return { meta, pkg };
}

// ── Mocked network responses ──────────────────────────────────────────────────

const MOCK_EOL_DATES: Record<number, string> = {
  10: '2021-04-30',
};

function mockFetchEolDate(major: number): string | null {
  return MOCK_EOL_DATES[major] ?? null;
}

function mockFetchDeprecatedAndLatest(
  capped: Record<string, string>,
): DepResult[] {
  const MOCK_NPM: Record<string, { deprecated: string | null; latest: string }> = {
    request: {
      deprecated:
        'request has been deprecated, see https://github.com/request/request/issues/3142',
      latest: '2.88.2',
    },
    'node-uuid': {
      deprecated: 'Use uuid module instead.',
      latest: '1.4.8',
    },
    grunt: {
      deprecated: null,
      latest: '1.6.1',
    },
  };

  return Object.entries(capped).map(([name, declared]) => {
    const info = MOCK_NPM[name] ?? { deprecated: null, latest: null };
    return {
      name,
      declared,
      deprecated: info.deprecated,
      latest: info.latest,
      minVersion: resolveMinVersion(declared),
    };
  });
}

function mockFetchVulnBatch(): OsvVulnSummary {
  return { critical: 0, high: 0, moderate: 0, low: 0, affectedPackages: 0 };
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function unzipToMap(data: Uint8Array): Promise<Map<string, string>> {
  return new Promise((resolve, reject) => {
    unzip(data, (err, files) => {
      if (err !== null) {
        reject(err);
        return;
      }
      const result = new Map<string, string>();
      for (const [path, bytes] of Object.entries(files)) {
        result.set(path, strFromU8(bytes));
      }
      resolve(result);
    });
  });
}

/** Counts `- [ ] n.` checkbox task items in a tasks.md body. */
function countTasks(content: string): number {
  return (content.match(/^- \[ \] \d+\./gm) ?? []).length;
}

// ── Pipeline runner ───────────────────────────────────────────────────────────

function buildAutopsyReport(): AutopsyReport {
  const { meta, pkg } = loadFixture();

  const enginesNode = pkg.engines?.['node'];
  const rawVersion = extractNodeVersion(enginesNode, meta.nvmrc ?? undefined);
  let majorVersion: number | null = null;
  if (rawVersion !== null) {
    if (/^lts\//i.test(rawVersion)) {
      majorVersion = resolveLtsAlias(rawVersion);
    } else {
      const parsed = parseInt(rawVersion, 10);
      majorVersion = isNaN(parsed) ? null : parsed;
    }
  }

  const allDeps: Record<string, string> = {
    ...(pkg.dependencies ?? {}),
    ...(pkg.devDependencies ?? {}),
  };
  const { capped, truncatedDepCount } = capDependencies(allDeps, 60);

  const eolDate = majorVersion !== null ? mockFetchEolDate(majorVersion) : null;
  const depResults = mockFetchDeprecatedAndLatest(capped);
  const vulnSummary = mockFetchVulnBatch();

  const hygieneSignals: HygieneSignals = {
    hasLockfile: false,
    hasTestScript:
      pkg.scripts?.['test'] !== undefined &&
      pkg.scripts['test'] !== 'echo "Error: no test specified" && exit 1',
    hasTravisCi: false,
    hasGithubWorkflows: false,
    archived: meta.archived,
  };

  const runtimeFindings = buildRuntimeFinding(majorVersion, eolDate);
  const depFindings = buildDepFindings(depResults);
  const vulnFinding = buildVulnFinding(vulnSummary);
  const hygieneFindings = buildHygieneFindings(hygieneSignals);

  const allFindings: AutopsyFinding[] = [
    ...runtimeFindings,
    ...depFindings,
    ...(vulnFinding !== null ? [vulnFinding] : []),
    ...hygieneFindings,
  ];

  const causeOfDeath = pickCauseOfDeath(allFindings);
  const narrative = buildNarrative({
    owner: meta.owner,
    name: meta.name,
    generatedAt: '2026-11-01T00:00:00Z',
    findings: allFindings,
    causeOfDeath,
    narrative: '',
    truncatedDepCount,
  });

  return assembleReport(
    meta.owner,
    meta.name,
    allFindings,
    causeOfDeath,
    narrative,
    truncatedDepCount,
    new Date('2026-11-01T00:00:00.000Z'),
  );
}

function buildInput(report: AutopsyReport): KiroPackInput {
  const { meta, pkg } = loadFixture();

  return {
    owner: meta.owner,
    name: meta.name,
    report,
    packageJson: {
      name: pkg.name,
      description: pkg.description,
      dependencies: pkg.dependencies,
      devDependencies: pkg.devDependencies,
      engines: pkg.engines as Record<string, string> | undefined,
    },
    readme: '# ancient-widget\n\nA widget that time forgot.',
    tree: {
      topLevelDirs: ['lib', 'test'],
      topLevelFiles: ['package.json', 'README.md', 'Gruntfile.js'],
    },
    currentNodeMajor: 10,
    targetNodeLts: String(latestActiveLtsMajor()),
    packageManager: 'npm',
    generatedAt: '2026-11-01T00:00:00Z',
  };
}

// ── LLM_PROVIDER guard ────────────────────────────────────────────────────────

const savedLlmProvider = process.env['LLM_PROVIDER'];

beforeAll(() => {
  process.env['LLM_PROVIDER'] = 'none';
});

afterAll(() => {
  if (savedLlmProvider === undefined) {
    delete process.env['LLM_PROVIDER'];
  } else {
    process.env['LLM_PROVIDER'] = savedLlmProvider;
  }
});

// ── Integration tests ─────────────────────────────────────────────────────────

describe('Soul Restore integration – dead-node-repo fixture', () => {
  let report: AutopsyReport;
  let input: KiroPackInput;
  let pack: KiroPack;

  beforeAll(() => {
    report = buildAutopsyReport();
    input = buildInput(report);
    pack = buildKiroPack(input);
  });

  // ── Pack shape ──────────────────────────────────────────────────────────────

  it('pack contains exactly the seven required files', () => {
    const actual = [...pack.keys()].sort();
    const expected = [...REQUIRED_PACK_PATHS].sort();
    expect(actual).toEqual(expected);
  });

  it('every steering file starts with the required frontmatter', () => {
    const steeringPaths = [
      '.kiro/steering/product.md',
      '.kiro/steering/tech.md',
      '.kiro/steering/structure.md',
    ];
    for (const p of steeringPaths) {
      const content = pack.get(p);
      expect(content, `${p} should be in pack`).toBeDefined();
      expect(content!.startsWith(STEERING_FRONTMATTER)).toBe(true);
    }
  });

  it('every output path starts with .kiro/ and has no ".." segment', () => {
    for (const p of pack.keys()) {
      expect(p.startsWith('.kiro/')).toBe(true);
      expect(p.split('/').includes('..')).toBe(false);
    }
  });

  // ── Findings → tasks mapping ────────────────────────────────────────────────

  it('autopsy report contains the expected findings for the fixture', () => {
    const ids = report.findings.map((f) => f.id);
    expect(ids).toContain('node-eol');
    expect(ids).toContain('deprecated-deps');
    expect(ids).toContain('missing-lockfile');
    expect(ids).toContain('missing-test-script');
  });

  it('tasks.md has one task per finding', () => {
    const tasks = pack.get('.kiro/specs/resurrection/tasks.md') ?? '';
    expect(countTasks(tasks)).toBe(report.findings.length);
  });

  it('tasks.md includes one task per fatal/serious finding', () => {
    const tasks = pack.get('.kiro/specs/resurrection/tasks.md') ?? '';
    const fatalSerious = report.findings.filter(
      (f) => f.severity === 'fatal' || f.severity === 'serious',
    );
    for (const finding of fatalSerious) {
      expect(tasks).toContain(finding.title);
    }
  });

  it('tasks.md node-eol task has Node LTS acceptance criterion wording', () => {
    const tasks = pack.get('.kiro/specs/resurrection/tasks.md') ?? '';
    const targetLts = String(latestActiveLtsMajor());
    // The acceptance criterion template for node-eol:
    //   "npm install && npm test pass on Node {targetNodeLts}"
    expect(tasks).toContain(`npm install && npm test pass on Node ${targetLts}`);
  });

  it('tasks.md uses checkbox format', () => {
    const tasks = pack.get('.kiro/specs/resurrection/tasks.md') ?? '';
    expect(tasks).toMatch(/^- \[ \] \d+\./m);
  });

  it('tasks.md is ordered fatal first', () => {
    const tasks = pack.get('.kiro/specs/resurrection/tasks.md') ?? '';
    // "node-eol" (fatal) and "deprecated-deps" (fatal) should appear
    // before "missing-lockfile" (serious) and "missing-test-script" (minor).
    const nodeEolIdx = tasks.indexOf('Node.js');
    const missingLockfileIdx = tasks.indexOf('No lockfile found');
    expect(nodeEolIdx).toBeGreaterThanOrEqual(0);
    expect(missingLockfileIdx).toBeGreaterThanOrEqual(0);
    expect(nodeEolIdx).toBeLessThan(missingLockfileIdx);
  });

  it('requirements.md has one REQ-R{n} block per finding', () => {
    const req = pack.get('.kiro/specs/resurrection/requirements.md') ?? '';
    const reqCount = (req.match(/^### REQ-R\d+/gm) ?? []).length;
    expect(reqCount).toBe(report.findings.length);
  });

  it('requirements.md contains the node-eol acceptance criterion', () => {
    const req = pack.get('.kiro/specs/resurrection/requirements.md') ?? '';
    const targetLts = String(latestActiveLtsMajor());
    expect(req).toContain(`npm install && npm test pass on Node ${targetLts}`);
  });

  it('design.md has a section per finding', () => {
    const design = pack.get('.kiro/specs/resurrection/design.md') ?? '';
    const sectionCount = (design.match(/^## REQ-R\d+:/gm) ?? []).length;
    expect(sectionCount).toBe(report.findings.length);
  });

  // ── Hook ───────────────────────────────────────────────────────────────────

  it('test-on-save.json is valid JSON with the required schema', () => {
    const hookRaw = pack.get('.kiro/hooks/test-on-save.json') ?? '';
    const hook = JSON.parse(hookRaw) as {
      version: string;
      hooks: Array<{ name: string; trigger: string; action: { command: string } }>;
    };
    expect(hook.version).toBe('v1');
    expect(Array.isArray(hook.hooks)).toBe(true);
    expect(hook.hooks[0]?.name).toBe('test-on-save');
    expect(hook.hooks[0]?.trigger).toBe('PostFileSave');
    // No scripts.test in fixture → falls back to npm test
    expect(hook.hooks[0]?.action.command).toBe('npm test');
  });

  // ── Steering content ───────────────────────────────────────────────────────

  it('product.md references the fixture repo name', () => {
    const product = pack.get('.kiro/steering/product.md') ?? '';
    expect(product).toContain('ancient-widget');
  });

  it('tech.md mentions current Node major', () => {
    const tech = pack.get('.kiro/steering/tech.md') ?? '';
    // currentNodeMajor is 10 for the fixture
    expect(tech).toContain('10');
  });

  it('tech.md mentions the target LTS Node major', () => {
    const tech = pack.get('.kiro/steering/tech.md') ?? '';
    expect(tech).toContain(String(latestActiveLtsMajor()));
  });

  it('structure.md lists top-level directories from the tree', () => {
    const structure = pack.get('.kiro/steering/structure.md') ?? '';
    expect(structure).toContain('lib');
    expect(structure).toContain('test');
  });

  // ── Zip round-trip ─────────────────────────────────────────────────────────

  it('zip round-trip: unzipped entries equal pack paths and contents', async () => {
    const zipBytes = await zipPack(pack);
    expect(zipBytes).toBeInstanceOf(Uint8Array);
    expect(zipBytes.length).toBeGreaterThan(0);

    const unzipped = await unzipToMap(zipBytes);
    expect(unzipped.size).toBe(pack.size);

    for (const [path, content] of pack) {
      expect(unzipped.has(path), `zip should contain ${path}`).toBe(true);
      expect(unzipped.get(path)).toBe(content);
    }
  });

  it('zip entries have no absolute paths or ".." segments', async () => {
    const zipBytes = await zipPack(pack);
    const unzipped = await unzipToMap(zipBytes);

    for (const entryPath of unzipped.keys()) {
      expect(entryPath.startsWith('/')).toBe(false);
      expect(entryPath.split('/').includes('..')).toBe(false);
    }
  });

  // ── Determinism ────────────────────────────────────────────────────────────

  it('identical inputs produce byte-identical packs', () => {
    const pack1 = buildKiroPack(input);
    const pack2 = buildKiroPack(input);

    expect(pack1.size).toBe(pack2.size);
    for (const [path, content] of pack1) {
      expect(pack2.get(path)).toBe(content);
    }
  });
});

// ── TODO-placeholder degraded path ────────────────────────────────────────────

describe('Soul Restore integration – degraded inputs (no README / tree)', () => {
  it('pack still builds with TODO placeholders when readme is null', () => {
    const report = buildAutopsyReport();
    const input = buildInput(report);
    const degradedInput: KiroPackInput = {
      ...input,
      readme: null,
      tree: { topLevelDirs: [], topLevelFiles: [] },
    };

    // Should not throw
    const pack = buildKiroPack(degradedInput);
    expect(pack.size).toBe(7);

    const product = pack.get('.kiro/steering/product.md') ?? '';
    // With no README and no description, the TODO placeholder must appear
    // (or at least the product summary section exists)
    // The fixture has a description so it won't be a full TODO, but the
    // README excerpt section should say "no README found".
    expect(product).toContain('no README found');
  });

  it('pack has valid frontmatter even with empty tree', () => {
    const report = buildAutopsyReport();
    const input = buildInput(report);
    const degradedInput: KiroPackInput = {
      ...input,
      readme: null,
      tree: { topLevelDirs: [], topLevelFiles: [] },
    };

    const pack = buildKiroPack(degradedInput);
    for (const p of [
      '.kiro/steering/product.md',
      '.kiro/steering/tech.md',
      '.kiro/steering/structure.md',
    ]) {
      expect(pack.get(p)!.startsWith(STEERING_FRONTMATTER)).toBe(true);
    }
  });
});
