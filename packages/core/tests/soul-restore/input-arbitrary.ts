/**
 * Shared fast-check arbitraries for generating valid `KiroPackInput`
 * values for the soul-restore builder property tests (REQ-S7).
 */

import * as fc from 'fast-check';
import type {
  AutopsyFinding,
  AutopsyReport,
  KiroPackInput,
} from '../../src/types.js';

const findingIds = [
  'node-eol',
  'deprecated-deps',
  'outdated-majors',
  'known-vulns',
  'missing-lockfile',
  'missing-test-script',
  'dead-ci',
  'archived-repo',
  'node-version-unknown',
  'mystery-finding',
] as const;

export const findingArb: fc.Arbitrary<AutopsyFinding> = fc.record({
  id: fc.constantFrom(...findingIds),
  category: fc.constantFrom(
    'runtime',
    'deprecated-deps',
    'outdated-majors',
    'vulnerabilities',
    'hygiene',
  ),
  severity: fc.constantFrom('fatal', 'serious', 'minor'),
  title: fc
    .string({ minLength: 1, maxLength: 60 })
    .filter((s) => s.trim() !== ''),
  evidence: fc.string({ minLength: 0, maxLength: 120 }),
  fixHint: fc.string({ minLength: 0, maxLength: 120 }),
});

export const autopsyReportArb: fc.Arbitrary<AutopsyReport> = fc.record({
  owner: fc
    .string({ minLength: 1, maxLength: 20 })
    .filter((s) => /^[a-zA-Z0-9-_]+$/.test(s)),
  name: fc
    .string({ minLength: 1, maxLength: 20 })
    .filter((s) => /^[a-zA-Z0-9-_]+$/.test(s)),
  generatedAt: fc.constant('2026-11-01T00:00:00Z'),
  findings: fc.array(findingArb, { maxLength: 5 }),
  truncatedDepCount: fc.nat(10),
}).chain((base) => {
  const report: AutopsyReport = {
    owner: base.owner,
    name: base.name,
    generatedAt: base.generatedAt,
    findings: base.findings,
    causeOfDeath: base.findings.length > 0 ? base.findings[0]! : null,
    narrative: 'Deterministic test narrative.',
    truncatedDepCount: base.truncatedDepCount,
  };
  return fc.constant(report);
});

const depNameArb = fc
  .string({ minLength: 1, maxLength: 24 })
  .filter((s) => /^[a-zA-Z0-9@/._-]+$/.test(s) && !s.includes('..'));

const rangeArb = fc.constantFrom('^1.0.0', '~2.3.0', '3.x', '*', '>=4 <5', 'latest');

const devDepKeysArb = fc.uniqueArray(
  fc.constantFrom(
    'typescript',
    'jest',
    'mocha',
    'vitest',
    'tap',
    'ava',
    'eslint',
    'tslint',
    '@types/node',
    'rimraf',
  ),
  { minLength: 0, maxLength: 6 },
);

export const kiroPackInputArb: fc.Arbitrary<KiroPackInput> = fc.record({
  owner: fc
    .string({ minLength: 1, maxLength: 20 })
    .filter((s) => /^[a-zA-Z0-9-_]+$/.test(s)),
  name: fc
    .string({ minLength: 1, maxLength: 20 })
    .filter((s) => /^[a-zA-Z0-9-_]+$/.test(s)),
  report: autopsyReportArb,
  hasPkgName: fc.boolean(),
  pkgName: fc
    .string({ minLength: 1, maxLength: 30 })
    .filter((s) => /^[a-zA-Z0-9@/._-]+$/.test(s)),
  description: fc.option(fc.string({ maxLength: 80 }), { nil: undefined }),
  keywords: fc.option(fc.array(fc.string({ maxLength: 20 }), { maxLength: 4 }), {
    nil: undefined,
  }),
  moduleType: fc.option(fc.constantFrom('module', 'commonjs'), { nil: undefined }),
  testScript: fc.option(fc.string({ maxLength: 40 }), { nil: undefined }),
  dependencies: fc.option(fc.uniqueArray(depNameArb, { maxLength: 6 }).chain((names) =>
    fc.tuple(fc.constant(names), fc.array(rangeArb, { minLength: names.length, maxLength: names.length }))
      .map(([ns, rs]) => Object.fromEntries(ns.map((n, i) => [n, rs[i]!]))),
  ), { nil: undefined }),
  devDependencies: devDepKeysArb.chain((keys) =>
    fc.array(rangeArb, { minLength: keys.length, maxLength: keys.length })
      .map((rs) => Object.fromEntries(keys.map((k, i) => [k, rs[i]!]))),
  ),
  engines: fc.option(fc.record({ node: fc.string({ maxLength: 12 }) }), { nil: undefined }),
  readme: fc.option(fc.string({ maxLength: 600 }), { nil: undefined }),
  dirs: fc.uniqueArray(
    fc.constantFrom('src', 'test', 'tests', '__tests__', 'lib', 'scripts', 'docs', 'vendor', 'zz-custom'),
    { maxLength: 6 },
  ),
  files: fc.uniqueArray(
    fc.constantFrom('package.json', 'README.md', '.nvmrc', 'index.js', 'tsconfig.json'),
    { maxLength: 4 },
  ),
  currentNodeMajor: fc.option(fc.nat(24), { nil: undefined }),
  targetNodeLts: fc.constantFrom('20', '22', '24'),
  packageManager: fc.constantFrom('npm', 'yarn', 'pnpm', 'unknown'),
}).map((v) => {
  const packageJson: KiroPackInput['packageJson'] = {
    ...(v.hasPkgName ? { name: v.pkgName } : {}),
    ...(v.description !== undefined ? { description: v.description } : {}),
    ...(v.keywords !== undefined ? { keywords: v.keywords } : {}),
    ...(v.moduleType !== undefined ? { type: v.moduleType } : {}),
    ...(v.testScript !== undefined ? { scripts: { test: v.testScript } } : {}),
    ...(v.dependencies !== undefined ? { dependencies: v.dependencies } : {}),
    ...(v.devDependencies !== undefined
      ? { devDependencies: v.devDependencies }
      : {}),
    ...(v.engines !== undefined ? { engines: v.engines } : {}),
  };
  return {
    owner: v.owner,
    name: v.name,
    report: v.report,
    packageJson,
    readme: v.readme ?? null,
    tree: { topLevelDirs: v.dirs, topLevelFiles: v.files },
    currentNodeMajor: v.currentNodeMajor ?? null,
    targetNodeLts: v.targetNodeLts,
    packageManager: v.packageManager,
    generatedAt: '2026-11-01T00:00:00Z',
  };
});
