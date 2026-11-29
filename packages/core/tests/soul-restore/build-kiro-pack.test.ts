/**
 * Tests for build-kiro-pack.ts (REQ-S1.1, REQ-S6.1, REQ-S6.2, REQ-S7.1).
 *
 * Property tests assert for arbitrary `KiroPackInput` values:
 *   (a) every steering file starts with valid frontmatter
 *   (b) every fatal/serious finding maps to exactly one task in tasks.md
 *   (c) every output path starts with `.kiro/` and contains no `..`
 *   (d) the set of output paths is exactly the seven required paths
 *   (e) identical inputs produce byte-identical outputs (purity / REQ-S6.1)
 */

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { buildKiroPack, REQUIRED_PACK_PATHS } from '../../src/soul-restore/build-kiro-pack.js';
import { STEERING_FRONTMATTER } from '../../src/soul-restore/build-product-steering.js';
import { inlineText } from '../../src/soul-restore/md-escape.js';
import { kiroPackInputArb } from './input-arbitrary.js';
import type { KiroPackInput } from '../../src/types.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Counts `- [ ] n.` checkbox task items in a tasks.md body. */
function countTasks(tasks: string): number {
  return (tasks.match(/^- \[ \] \d+\./gm) ?? []).length;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeMinimalInput(overrides: Partial<KiroPackInput> = {}): KiroPackInput {
  const base: KiroPackInput = {
    owner: 'alice',
    name: 'my-repo',
    report: {
      owner: 'alice',
      name: 'my-repo',
      generatedAt: '2026-11-01T00:00:00Z',
      findings: [
        {
          id: 'node-eol',
          category: 'runtime',
          severity: 'fatal',
          title: 'Node.js runtime is EOL',
          evidence: 'Node 14 reached EOL on 2023-04-30.',
          fixHint: 'Upgrade to Node 22 LTS.',
        },
      ],
      causeOfDeath: null,
      narrative: 'The repo is dead.',
      truncatedDepCount: 0,
    },
    packageJson: {
      name: 'my-repo',
      description: 'A sample project',
      dependencies: { express: '^4.18.0' },
      devDependencies: { typescript: '^5.0.0' },
    },
    readme: '# My Repo\n\nA sample project.',
    tree: {
      topLevelDirs: ['src', 'test'],
      topLevelFiles: ['package.json', 'README.md'],
    },
    currentNodeMajor: 14,
    targetNodeLts: '22',
    packageManager: 'npm',
    generatedAt: '2026-11-01T00:00:00Z',
  };
  return { ...base, ...overrides };
}

// ---------------------------------------------------------------------------
// Unit tests – basic contract
// ---------------------------------------------------------------------------

describe('buildKiroPack', () => {
  it('returns a Map with exactly 7 entries', () => {
    const pack = buildKiroPack(makeMinimalInput());
    expect(pack.size).toBe(7);
  });

  it('contains exactly the required seven paths', () => {
    const pack = buildKiroPack(makeMinimalInput());
    const paths = [...pack.keys()].sort();
    expect(paths).toEqual([...REQUIRED_PACK_PATHS].sort());
  });

  it('every path starts with .kiro/', () => {
    const pack = buildKiroPack(makeMinimalInput());
    for (const p of pack.keys()) {
      expect(p).toMatch(/^\.kiro\//);
    }
  });

  it('every path contains no ".." segment', () => {
    const pack = buildKiroPack(makeMinimalInput());
    for (const p of pack.keys()) {
      expect(p.split('/').includes('..')).toBe(false);
    }
  });

  it('steering files start with the required frontmatter', () => {
    const pack = buildKiroPack(makeMinimalInput());
    const steeringPaths = [
      '.kiro/steering/product.md',
      '.kiro/steering/tech.md',
      '.kiro/steering/structure.md',
    ];
    for (const p of steeringPaths) {
      const content = pack.get(p);
      expect(content).toBeDefined();
      expect(content).toMatch(new RegExp(`^${STEERING_FRONTMATTER.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}`));
    }
  });

  it('tasks.md uses checkbox format', () => {
    const pack = buildKiroPack(makeMinimalInput());
    const tasks = pack.get('.kiro/specs/resurrection/tasks.md') ?? '';
    expect(tasks).toContain('- [ ]');
  });

  it('fatal finding appears as a task in tasks.md', () => {
    const input = makeMinimalInput();
    const pack = buildKiroPack(input);
    const tasks = pack.get('.kiro/specs/resurrection/tasks.md') ?? '';
    expect(tasks).toContain('Node.js runtime is EOL');
  });

  it('is deterministic: same input produces byte-identical output', () => {
    const input = makeMinimalInput();
    const pack1 = buildKiroPack(input);
    const pack2 = buildKiroPack(input);
    for (const [path, content] of pack1) {
      expect(pack2.get(path)).toBe(content);
    }
  });

  it('test-on-save.json is valid JSON with correct schema', () => {
    const pack = buildKiroPack(makeMinimalInput());
    const hookRaw = pack.get('.kiro/hooks/test-on-save.json') ?? '';
    const hook = JSON.parse(hookRaw) as { version: string; hooks: unknown[] };
    expect(hook.version).toBe('v1');
    expect(Array.isArray(hook.hooks)).toBe(true);
    expect(hook.hooks.length).toBeGreaterThan(0);
  });

  it('works with zero findings', () => {
    const input = makeMinimalInput({
      report: {
        owner: 'alice',
        name: 'my-repo',
        generatedAt: '2026-11-01T00:00:00Z',
        findings: [],
        causeOfDeath: null,
        narrative: 'No findings.',
        truncatedDepCount: 0,
      },
    });
    const pack = buildKiroPack(input);
    expect(pack.size).toBe(7);
  });
});

// ---------------------------------------------------------------------------
// Property-based tests (REQ-S7.1)
// ---------------------------------------------------------------------------

describe('buildKiroPack – property tests', () => {
  it('(a) every steering file starts with valid frontmatter', () => {
    fc.assert(
      fc.property(kiroPackInputArb, (input) => {
        const pack = buildKiroPack(input);
        const steeringPaths = [
          '.kiro/steering/product.md',
          '.kiro/steering/tech.md',
          '.kiro/steering/structure.md',
        ];
        for (const p of steeringPaths) {
          const content = pack.get(p);
          expect(content).toBeDefined();
          // Must start with the exact frontmatter block
          expect(content!.startsWith(STEERING_FRONTMATTER)).toBe(true);
        }
      }),
      { numRuns: 200 },
    );
  });

  it('(b) every fatal/serious finding maps to exactly one task in tasks.md', () => {
    fc.assert(
      fc.property(kiroPackInputArb, (input) => {
        const pack = buildKiroPack(input);
        const tasks = pack.get('.kiro/specs/resurrection/tasks.md') ?? '';

        // The total number of tasks must equal the total number of findings
        // (all severities produce a task per REQ-S3.4).
        const totalFindings = input.report.findings.length;
        const taskCount = countTasks(tasks);
        expect(taskCount).toBe(totalFindings);

        // Fatal + serious findings all appear, by ensuring at minimum
        // one checkbox item exists per fatal/serious finding via the
        // sanitized title (the builder uses inlineText on every title).
        const fatalSerious = input.report.findings.filter(
          (f) => f.severity === 'fatal' || f.severity === 'serious',
        );
        for (const finding of fatalSerious) {
          const sanitized = inlineText(finding.title);
          if (sanitized !== '') {
            // If the title is non-empty after sanitisation, it must appear
            // in the task body.
            expect(tasks).toContain(sanitized);
          }
        }
      }),
      { numRuns: 200 },
    );
  });

  it('(c) every output path starts with .kiro/ and has no ".." segment', () => {
    fc.assert(
      fc.property(kiroPackInputArb, (input) => {
        const pack = buildKiroPack(input);
        for (const p of pack.keys()) {
          expect(p.startsWith('.kiro/')).toBe(true);
          expect(p.split('/').includes('..')).toBe(false);
        }
      }),
      { numRuns: 200 },
    );
  });

  it('(d) set of output paths is exactly the seven required paths', () => {
    fc.assert(
      fc.property(kiroPackInputArb, (input) => {
        const pack = buildKiroPack(input);
        const actual = [...pack.keys()].sort();
        const expected = [...REQUIRED_PACK_PATHS].sort();
        expect(actual).toEqual(expected);
      }),
      { numRuns: 200 },
    );
  });

  it('(e) identical inputs produce byte-identical outputs', () => {
    fc.assert(
      fc.property(kiroPackInputArb, (input) => {
        const pack1 = buildKiroPack(input);
        const pack2 = buildKiroPack(input);
        expect(pack1.size).toBe(pack2.size);
        for (const [path, content] of pack1) {
          expect(pack2.get(path)).toBe(content);
        }
      }),
      { numRuns: 100 },
    );
  });

  it('every minor finding also appears in tasks.md', () => {
    fc.assert(
      fc.property(kiroPackInputArb, (input) => {
        const pack = buildKiroPack(input);
        const tasks = pack.get('.kiro/specs/resurrection/tasks.md') ?? '';

        // Total task count equals total finding count (all severities).
        const taskCount = countTasks(tasks);
        expect(taskCount).toBe(input.report.findings.length);

        // Minor findings with non-empty sanitized titles appear in task body.
        const minorFindings = input.report.findings.filter(
          (f) => f.severity === 'minor',
        );
        for (const finding of minorFindings) {
          const sanitized = inlineText(finding.title);
          if (sanitized !== '') {
            expect(tasks).toContain(sanitized);
          }
        }
      }),
      { numRuns: 200 },
    );
  });
});
