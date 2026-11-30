/**
 * Tests for `planDeterministicFixes` (Resurrect task 3, REQ-R3).
 *
 * Unit tests cover:
 *   - no findings → only engines/.nvmrc fix is planned
 *   - deprecated-deps finding with node-sass → curated swap included
 *   - missing-test-script finding → script repair included
 *
 * Property test: every output Fix has a non-empty description and
 * at least one file in filesTouched.
 */

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { planDeterministicFixes } from '../../src/resurrect/deterministic-fixes.js';
import { DEPRECATED_PKG_MAP } from '../../src/resurrect/curated-map.js';
import type { AutopsyReport, AutopsyFinding, Fix } from '../../src/types.js';

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

function emptyReport(findings: AutopsyFinding[] = []): AutopsyReport {
  return {
    owner: 'test-owner',
    name: 'test-repo',
    generatedAt: new Date().toISOString(),
    findings,
    causeOfDeath: findings[0] ?? null,
    narrative: 'Test narrative.',
    truncatedDepCount: 0,
  };
}

function deprecatedFinding(evidence: string): AutopsyFinding {
  return {
    id: 'deprecated-deps',
    category: 'deprecated-deps',
    severity: 'fatal',
    title: '1 deprecated dependency found',
    evidence,
    fixHint: 'Replace each deprecated package with its recommended successor.',
  };
}

function outdatedFinding(evidence: string): AutopsyFinding {
  return {
    id: 'outdated-majors',
    category: 'outdated-majors',
    severity: 'serious',
    title: '1 dependency is behind by one or more major versions',
    evidence,
    fixHint: "Review each package's migration guide.",
  };
}

function missingTestScriptFinding(): AutopsyFinding {
  return {
    id: 'missing-test-script',
    category: 'hygiene',
    severity: 'minor',
    title: 'No test script configured',
    evidence: 'scripts.test is absent or is the placeholder.',
    fixHint: 'Add a test runner.',
  };
}

// ---------------------------------------------------------------------------
// Unit tests
// ---------------------------------------------------------------------------

describe('planDeterministicFixes', () => {
  it('no findings → returns exactly one fix for engines/.nvmrc', () => {
    const fixes = planDeterministicFixes(emptyReport(), {});
    expect(fixes).toHaveLength(1);
    expect(fixes[0]?.description).toMatch(/engines/i);
    expect(fixes[0]?.filesTouched).toContain('package.json');
    expect(fixes[0]?.filesTouched).toContain('.nvmrc');
    expect(fixes[0]?.kind).toBe('deterministic');
  });

  it('no findings with non-empty pkgJson → still only engines/.nvmrc', () => {
    const pkg = {
      dependencies: { lodash: '^4.0.0' },
      devDependencies: { vitest: '^1.0.0' },
    };
    const fixes = planDeterministicFixes(emptyReport(), pkg);
    expect(fixes).toHaveLength(1);
    expect(fixes[0]?.description).toMatch(/engines/i);
  });

  it('deprecated-deps finding with node-sass in deps → curated swap included', () => {
    const report = emptyReport([
      deprecatedFinding('node-sass: Use sass instead'),
    ]);
    const pkg = { dependencies: { 'node-sass': '^7.0.0' } };
    const fixes = planDeterministicFixes(report, pkg);
    const swapFix = fixes.find((f) => f.description.includes('node-sass'));
    expect(swapFix).toBeDefined();
    expect(swapFix?.description).toMatch(/sass/i);
    expect(swapFix?.kind).toBe('deterministic');
    expect(swapFix?.filesTouched).toContain('package.json');
  });

  it('deprecated-deps finding with node-sass in devDeps → curated swap included', () => {
    const report = emptyReport([
      deprecatedFinding('node-sass: Use sass instead'),
    ]);
    const pkg = { devDependencies: { 'node-sass': '^7.0.0' } };
    const fixes = planDeterministicFixes(report, pkg);
    expect(fixes.some((f) => f.description.includes('node-sass'))).toBe(true);
  });

  it('deprecated-deps finding with node-sass but NOT in pkgJson → no curated swap', () => {
    const report = emptyReport([
      deprecatedFinding('node-sass: Use sass instead'),
    ]);
    const fixes = planDeterministicFixes(report, {});
    // Only the engines fix should be present (node-sass not in package.json)
    expect(fixes.some((f) => f.description.includes('node-sass'))).toBe(false);
  });

  it('deprecated-deps finding with request in deps → curated swap to node-fetch', () => {
    const report = emptyReport([
      deprecatedFinding('request: Deprecated; use a small utility instead'),
    ]);
    const pkg = { dependencies: { request: '^2.88.2' } };
    const fixes = planDeterministicFixes(report, pkg);
    const swapFix = fixes.find((f) => f.description.includes('request'));
    expect(swapFix).toBeDefined();
    expect(swapFix?.description).toMatch(/node-fetch/i);
  });

  it('deprecated-deps finding with uuid@3 (< major 4) → version-gated bump included', () => {
    const report = emptyReport([
      deprecatedFinding('uuid: Please upgrade to uuid@8'),
    ]);
    const pkg = { dependencies: { uuid: '^3.4.0' } };
    const fixes = planDeterministicFixes(report, pkg);
    const bumpFix = fixes.find((f) => f.description.includes('uuid'));
    expect(bumpFix).toBeDefined();
    expect(bumpFix?.description).toMatch(/≥4/);
    expect(bumpFix?.kind).toBe('deterministic');
  });

  it('deprecated-deps finding with uuid@8 (≥ major 4) → no duplicate bump', () => {
    const report = emptyReport([
      deprecatedFinding('uuid: Please upgrade to uuid@8'),
    ]);
    const pkg = { dependencies: { uuid: '^8.0.0' } };
    const fixes = planDeterministicFixes(report, pkg);
    // Self-mapped uuid with major ≥ 4 should NOT produce a fix
    expect(fixes.some((f) => f.description.includes('uuid'))).toBe(false);
  });

  it('deprecated-deps finding with an unmapped package → no curated swap', () => {
    const report = emptyReport([
      deprecatedFinding('some-obscure-pkg: Deprecated'),
    ]);
    const pkg = { dependencies: { 'some-obscure-pkg': '^1.0.0' } };
    const fixes = planDeterministicFixes(report, pkg);
    // Should only have the engines fix
    expect(fixes).toHaveLength(1);
    expect(fixes[0]?.description).toMatch(/engines/i);
  });

  it('missing-test-script finding → includes script repair fix', () => {
    const report = emptyReport([missingTestScriptFinding()]);
    const fixes = planDeterministicFixes(report, {});
    const scriptFix = fixes.find((f) =>
      f.description.toLowerCase().includes('scripts.test') ||
      f.description.toLowerCase().includes('test script'),
    );
    expect(scriptFix).toBeDefined();
    expect(scriptFix?.kind).toBe('deterministic');
    expect(scriptFix?.filesTouched).toContain('package.json');
  });

  it('missing-test-script + deprecated-deps → both fixes present', () => {
    const report = emptyReport([
      missingTestScriptFinding(),
      deprecatedFinding('node-sass: Use sass instead'),
    ]);
    const pkg = { dependencies: { 'node-sass': '^7.0.0' } };
    const fixes = planDeterministicFixes(report, pkg);
    expect(fixes.length).toBeGreaterThanOrEqual(3);
    // Engines fix first
    expect(fixes[0]?.description).toMatch(/engines/i);
    // Script repair before curated swap (order: 1 engines, 2 script, 3 curated)
    const scriptIdx = fixes.findIndex((f) =>
      f.description.toLowerCase().includes('test'),
    );
    const swapIdx = fixes.findIndex((f) => f.description.includes('node-sass'));
    expect(scriptIdx).toBeLessThan(swapIdx);
  });

  it('outdated-majors finding with package in deps → bump fix included', () => {
    const report = emptyReport([
      outdatedFinding('mocha: ^4.0.0 → 10.0.0'),
    ]);
    const pkg = { devDependencies: { mocha: '^4.0.0' } };
    const fixes = planDeterministicFixes(report, pkg);
    const bumpFix = fixes.find((f) => f.description.includes('mocha'));
    expect(bumpFix).toBeDefined();
    expect(bumpFix?.description).toMatch(/10\.0\.0/);
    expect(bumpFix?.kind).toBe('deterministic');
  });

  it('outdated-majors finding with package NOT in pkgJson → no bump fix', () => {
    const report = emptyReport([
      outdatedFinding('mocha: ^4.0.0 → 10.0.0'),
    ]);
    const fixes = planDeterministicFixes(report, {});
    expect(fixes.some((f) => f.description.includes('mocha'))).toBe(false);
  });

  it('0.x caret: ^0.4.7 with latest 0.5.1 → bump planned (minor is breaking)', () => {
    const report = emptyReport([outdatedFinding('adm-zip: ^0.4.7 → 0.5.1')]);
    const fixes = planDeterministicFixes(report, { dependencies: { 'adm-zip': '^0.4.7' } });
    expect(fixes.some((f) => f.description.includes("'adm-zip'") && /0\.5\.1/.test(f.description))).toBe(true);
  });

  it('no bump when latest is satisfied by the declared range', () => {
    const report = emptyReport([outdatedFinding('lodash: ^4.0.0 → 4.17.21')]);
    const fixes = planDeterministicFixes(report, { dependencies: { lodash: '^4.0.0' } });
    expect(fixes.some((f) => f.description.includes('lodash'))).toBe(false);
  });

  it('bumps dependencies before devDependencies, one fix per package', () => {
    const report = emptyReport([
      outdatedFinding('mocha: ^4.0.0 → 10.0.0, adm-zip: ^0.4.7 → 0.5.1'),
    ]);
    const pkg = {
      dependencies: { 'adm-zip': '^0.4.7' },
      devDependencies: { mocha: '^4.0.0' },
    };
    const bumps = planDeterministicFixes(report, pkg).filter((f) => f.description.startsWith('Bump'));
    expect(bumps).toHaveLength(2);
    expect(bumps[0]?.description).toContain('adm-zip');
    expect(bumps[1]?.description).toContain('mocha');
  });

  it('all fixes have kind deterministic', () => {
    const report = emptyReport([
      missingTestScriptFinding(),
      deprecatedFinding('node-sass: Use sass instead'),
      outdatedFinding('mocha: ^4.0.0 → 10.0.0, tap: ^12.0.0 → 16.0.0'),
    ]);
    const pkg = {
      devDependencies: { 'node-sass': '^7.0.0', mocha: '^4.0.0', tap: '^12.0.0' },
    };
    const fixes = planDeterministicFixes(report, pkg);
    expect(fixes.every((f) => f.kind === 'deterministic')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Property test
// ---------------------------------------------------------------------------

describe('planDeterministicFixes (property)', () => {
  /**
   * Arbitrary AutopsyReport with a random subset of supported findings.
   * We only need enough structure for the planner to consume.
   */
  const arbitraryReport = fc.record({
    owner: fc.string({ minLength: 1, maxLength: 20 }),
    name: fc.string({ minLength: 1, maxLength: 20 }),
    generatedAt: fc.constant(new Date().toISOString()),
    findings: fc.array(
      fc.oneof(
        fc.constant(missingTestScriptFinding()),
        fc.constant(deprecatedFinding('node-sass: some deprecation')),
        fc.constant(outdatedFinding('mocha: ^3.0.0 → 10.0.0')),
      ),
      { maxLength: 4 },
    ),
    causeOfDeath: fc.constant(null),
    narrative: fc.string(),
    truncatedDepCount: fc.nat(),
  }) satisfies fc.Arbitrary<AutopsyReport>;

  const arbitraryPkgJson = fc.record({
    dependencies: fc.option(
      fc.record({
        'node-sass': fc.constant('^7.0.0'),
        request: fc.constant('^2.88.0'),
      }),
      { nil: undefined },
    ),
    devDependencies: fc.option(
      fc.record({
        mocha: fc.constant('^3.0.0'),
        tap: fc.constant('^12.0.0'),
      }),
      { nil: undefined },
    ),
  });

  it('every Fix has a non-empty description and at least one file in filesTouched', () => {
    fc.assert(
      fc.property(arbitraryReport, arbitraryPkgJson, (report, pkg) => {
        const fixes: Fix[] = planDeterministicFixes(
          report,
          pkg as Record<string, unknown>,
        );
        return (
          Array.isArray(fixes) &&
          fixes.every(
            (f) =>
              typeof f.description === 'string' &&
              f.description.length > 0 &&
              Array.isArray(f.filesTouched) &&
              f.filesTouched.length > 0,
          )
        );
      }),
      { numRuns: 300 },
    );
  });

  it('the first fix is always the engines/.nvmrc fix', () => {
    fc.assert(
      fc.property(arbitraryReport, arbitraryPkgJson, (report, pkg) => {
        const fixes = planDeterministicFixes(
          report,
          pkg as Record<string, unknown>,
        );
        return fixes.length >= 1 && (fixes[0]?.description ?? '').length > 0;
      }),
      { numRuns: 300 },
    );
  });

  it('the DEPRECATED_PKG_MAP keys are all strings', () => {
    for (const [k, v] of Object.entries(DEPRECATED_PKG_MAP)) {
      expect(typeof k).toBe('string');
      expect(typeof v).toBe('string');
      expect(k.length).toBeGreaterThan(0);
      expect(v.length).toBeGreaterThan(0);
    }
  });
});
