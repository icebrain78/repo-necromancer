/**
 * Tests for build-resurrection-spec.ts (REQ-S3.1 – REQ-S3.4, REQ-S7.1b).
 *
 * Property tests assert:
 *  - Every fatal/serious finding maps to exactly one task.
 *  - Every finding (any severity) appears in requirements.md.
 *  - Unknown finding ids still generate a task from title/evidence/fixHint.
 *  - Tasks are ordered fatal first.
 *  - tasks.md uses the checkbox format `- [ ] N.`.
 */

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import {
  buildResurrectionSpec,
  RESURRECTION_REQUIREMENTS_PATH,
  RESURRECTION_DESIGN_PATH,
  RESURRECTION_TASKS_PATH,
} from '../../src/soul-restore/build-resurrection-spec.js';
import type { AutopsyFinding, KiroPackInput } from '../../src/types.js';
import { inlineText } from '../../src/soul-restore/md-escape.js';
import { kiroPackInputArb, findingArb } from './input-arbitrary.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type PartialOptions = {
  findings?: AutopsyFinding[];
};

function makeInput(opts: PartialOptions = {}): KiroPackInput {
  return {
    owner: 'owner',
    name: 'my-repo',
    report: {
      owner: 'owner',
      name: 'my-repo',
      generatedAt: '2026-11-01T00:00:00Z',
      findings: opts.findings ?? [],
      causeOfDeath: opts.findings?.[0] ?? null,
      narrative: 'Test narrative.',
      truncatedDepCount: 0,
    },
    packageJson: {},
    readme: null,
    tree: { topLevelDirs: [], topLevelFiles: [] },
    currentNodeMajor: null,
    targetNodeLts: '22',
    packageManager: 'npm',
    generatedAt: '2026-11-01T00:00:00Z',
  };
}

const FINDING_FATAL: AutopsyFinding = {
  id: 'node-eol',
  category: 'runtime',
  severity: 'fatal',
  title: 'Node.js is EOL',
  evidence: 'Node 14 reached end-of-life on 2023-04-30.',
  fixHint: 'Upgrade to Node.js 22.',
};

const FINDING_SERIOUS: AutopsyFinding = {
  id: 'known-vulns',
  category: 'vulnerabilities',
  severity: 'serious',
  title: 'Known vulnerabilities',
  evidence: '3 high-severity vulnerabilities found.',
  fixHint: 'Run npm audit fix.',
};

const FINDING_MINOR: AutopsyFinding = {
  id: 'missing-test-script',
  category: 'hygiene',
  severity: 'minor',
  title: 'No test script',
  evidence: 'package.json has no test script.',
  fixHint: 'Add a test script to package.json.',
};

const FINDING_UNKNOWN: AutopsyFinding = {
  id: 'mystery-finding',
  category: 'hygiene',
  severity: 'minor',
  title: 'Some unknown issue',
  evidence: 'Unknown evidence.',
  fixHint: 'Apply the mystery fix.',
};

// ---------------------------------------------------------------------------
// Unit tests: output paths
// ---------------------------------------------------------------------------

describe('buildResurrectionSpec – paths', () => {
  it('requirements returns the correct path', () => {
    const { requirements } = buildResurrectionSpec(makeInput());
    expect(requirements.path).toBe(RESURRECTION_REQUIREMENTS_PATH);
  });

  it('design returns the correct path', () => {
    const { design } = buildResurrectionSpec(makeInput());
    expect(design.path).toBe(RESURRECTION_DESIGN_PATH);
  });

  it('tasks returns the correct path', () => {
    const { tasks } = buildResurrectionSpec(makeInput());
    expect(tasks.path).toBe(RESURRECTION_TASKS_PATH);
  });
});

// ---------------------------------------------------------------------------
// Unit tests: empty findings
// ---------------------------------------------------------------------------

describe('buildResurrectionSpec – empty findings', () => {
  it('tasks.md contains overview for no findings', () => {
    const { tasks } = buildResurrectionSpec(makeInput({ findings: [] }));
    expect(tasks.content).toContain('No findings were identified');
  });

  it('requirements.md mentions 0 findings', () => {
    const { requirements } = buildResurrectionSpec(makeInput({ findings: [] }));
    expect(requirements.content).toContain('0 finding(s)');
  });
});

// ---------------------------------------------------------------------------
// Unit tests: single-finding cases
// ---------------------------------------------------------------------------

describe('buildResurrectionSpec – single fatal finding', () => {
  it('tasks.md has one checkbox task', () => {
    const { tasks } = buildResurrectionSpec(makeInput({ findings: [FINDING_FATAL] }));
    const matches = tasks.content.match(/^- \[ \] \d+\./gm) ?? [];
    expect(matches.length).toBe(1);
  });

  it('requirements.md has REQ-R1 block', () => {
    const { requirements } = buildResurrectionSpec(makeInput({ findings: [FINDING_FATAL] }));
    expect(requirements.content).toContain('### REQ-R1');
  });

  it('design.md has REQ-R1 section', () => {
    const { design } = buildResurrectionSpec(makeInput({ findings: [FINDING_FATAL] }));
    expect(design.content).toContain('## REQ-R1:');
  });

  it('tasks.md uses checkbox format "- [ ] N."', () => {
    const { tasks } = buildResurrectionSpec(makeInput({ findings: [FINDING_FATAL] }));
    expect(tasks.content).toMatch(/^- \[ \] 1\./m);
  });

  it('tasks.md contains the acceptance criterion for node-eol', () => {
    const { tasks } = buildResurrectionSpec(makeInput({ findings: [FINDING_FATAL] }));
    expect(tasks.content).toContain('npm install && npm test pass on Node 22');
  });

  it('tasks.md contains the evidence', () => {
    const { tasks } = buildResurrectionSpec(makeInput({ findings: [FINDING_FATAL] }));
    expect(tasks.content).toContain(FINDING_FATAL.evidence);
  });

  it('tasks.md contains the fixHint', () => {
    const { tasks } = buildResurrectionSpec(makeInput({ findings: [FINDING_FATAL] }));
    expect(tasks.content).toContain(FINDING_FATAL.fixHint);
  });
});

// ---------------------------------------------------------------------------
// Unit tests: acceptance criterion mapping
// ---------------------------------------------------------------------------

describe('buildResurrectionSpec – acceptance criterion mapping', () => {
  const criterionCases: [string, string][] = [
    ['node-eol', 'npm install && npm test pass on Node 22'],
    ['deprecated-deps', 'zero deprecated dependency warnings'],
    ['outdated-majors', 'within one major of their latest published version'],
    ['known-vulns', 'zero critical or high severity vulnerabilities'],
    ['missing-lockfile', 'lockfile (package-lock.json'],
    ['missing-test-script', 'test script that exits 0'],
    ['dead-ci', '.github/workflows/'],
    ['archived-repo', 'unarchived on GitHub'],
    ['node-version-unknown', '.nvmrc or package.json engines field'],
  ];

  it.each(criterionCases)('finding id "%s" maps to correct criterion', (id, expectedSubstr) => {
    const finding: AutopsyFinding = {
      id,
      category: 'hygiene',
      severity: 'minor',
      title: `Test: ${id}`,
      evidence: 'Some evidence.',
      fixHint: 'Some fix hint.',
    };
    const { tasks } = buildResurrectionSpec(makeInput({ findings: [finding] }));
    expect(tasks.content).toContain(expectedSubstr);
  });

  it('unknown finding id falls back to fixHint as criterion', () => {
    const { tasks } = buildResurrectionSpec(makeInput({ findings: [FINDING_UNKNOWN] }));
    expect(tasks.content).toContain(FINDING_UNKNOWN.fixHint);
  });

  it('unknown finding id produces a task with title in tasks.md', () => {
    const { tasks } = buildResurrectionSpec(makeInput({ findings: [FINDING_UNKNOWN] }));
    expect(tasks.content).toContain(FINDING_UNKNOWN.title);
  });

  it('unknown finding id appears in requirements.md', () => {
    const { requirements } = buildResurrectionSpec(makeInput({ findings: [FINDING_UNKNOWN] }));
    expect(requirements.content).toContain(FINDING_UNKNOWN.title);
    expect(requirements.content).toContain(FINDING_UNKNOWN.evidence);
  });
});

// ---------------------------------------------------------------------------
// Unit tests: severity ordering
// ---------------------------------------------------------------------------

describe('buildResurrectionSpec – ordering', () => {
  it('fatal findings come before serious and minor in tasks.md', () => {
    const findings = [FINDING_MINOR, FINDING_SERIOUS, FINDING_FATAL];
    const { tasks } = buildResurrectionSpec(makeInput({ findings }));
    const fatalIdx = tasks.content.indexOf(FINDING_FATAL.title);
    const seriousIdx = tasks.content.indexOf(FINDING_SERIOUS.title);
    const minorIdx = tasks.content.indexOf(FINDING_MINOR.title);
    expect(fatalIdx).toBeLessThan(seriousIdx);
    expect(seriousIdx).toBeLessThan(minorIdx);
  });

  it('alphabetical by id within the same severity', () => {
    const findingA: AutopsyFinding = {
      id: 'deprecated-deps',
      category: 'deprecated-deps',
      severity: 'serious',
      title: 'Deprecated deps',
      evidence: 'Some deps are deprecated.',
      fixHint: 'Upgrade them.',
    };
    const findingB: AutopsyFinding = {
      id: 'known-vulns',
      category: 'vulnerabilities',
      severity: 'serious',
      title: 'Known vulnerabilities',
      evidence: 'Vulns found.',
      fixHint: 'Run audit fix.',
    };
    // Pass in reverse alphabetical order; expect alphabetical in output.
    const { tasks } = buildResurrectionSpec(makeInput({ findings: [findingB, findingA] }));
    const idxA = tasks.content.indexOf('Deprecated deps');
    const idxB = tasks.content.indexOf('Known vulnerabilities');
    expect(idxA).toBeLessThan(idxB);
  });

  it('fatal findings come before serious in requirements.md', () => {
    const findings = [FINDING_SERIOUS, FINDING_FATAL];
    const { requirements } = buildResurrectionSpec(makeInput({ findings }));
    const fatalIdx = requirements.content.indexOf(FINDING_FATAL.title);
    const seriousIdx = requirements.content.indexOf(FINDING_SERIOUS.title);
    expect(fatalIdx).toBeLessThan(seriousIdx);
  });
});

// ---------------------------------------------------------------------------
// Unit tests: determinism
// ---------------------------------------------------------------------------

describe('buildResurrectionSpec – determinism', () => {
  it('same input produces byte-identical output', () => {
    const findings = [FINDING_FATAL, FINDING_SERIOUS, FINDING_MINOR];
    const input = makeInput({ findings });
    const a = buildResurrectionSpec(input);
    const b = buildResurrectionSpec(input);
    expect(a.requirements.content).toBe(b.requirements.content);
    expect(a.design.content).toBe(b.design.content);
    expect(a.tasks.content).toBe(b.tasks.content);
  });
});

// ---------------------------------------------------------------------------
// Unit tests: design.md structure
// ---------------------------------------------------------------------------

describe('buildResurrectionSpec – design.md', () => {
  it('contains the sandbox and verification section', () => {
    const { design } = buildResurrectionSpec(makeInput({ findings: [FINDING_FATAL] }));
    expect(design.content).toContain('## Sandbox and verification');
    expect(design.content).toContain('npm install');
    expect(design.content).toContain('npm test');
  });

  it('contains the fix hint for each finding', () => {
    const { design } = buildResurrectionSpec(
      makeInput({ findings: [FINDING_FATAL, FINDING_SERIOUS] }),
    );
    expect(design.content).toContain(FINDING_FATAL.fixHint);
    expect(design.content).toContain(FINDING_SERIOUS.fixHint);
  });

  it('contains the owner/name in the overview', () => {
    const { design } = buildResurrectionSpec(makeInput({ findings: [FINDING_FATAL] }));
    expect(design.content).toContain('owner/my-repo');
  });
});

// ---------------------------------------------------------------------------
// Property-based tests (REQ-S7.1b)
// ---------------------------------------------------------------------------

describe('buildResurrectionSpec – property tests', () => {
  it('every finding (any severity) appears in requirements.md', () => {
    fc.assert(
      fc.property(kiroPackInputArb, (input) => {
        const { requirements } = buildResurrectionSpec(input);
        for (const finding of input.report.findings) {
          // The finding's title must be present in requirements.md
          // (in its inline-escaped form, per REQ-S6.2).
          expect(requirements.content).toContain(inlineText(finding.title));
        }
      }),
      { numRuns: 200 },
    );
  });

  it('every fatal/serious finding maps to exactly one task in tasks.md', () => {
    fc.assert(
      fc.property(kiroPackInputArb, (input) => {
        const { tasks } = buildResurrectionSpec(input);
        const fatalSeriousCount = input.report.findings.filter(
          (f) => f.severity === 'fatal' || f.severity === 'serious',
        ).length;
        // Count checkbox tasks
        const checkboxes = tasks.content.match(/^- \[ \] \d+\./gm) ?? [];
        // Total tasks == total findings (all severities per REQ-S3.4)
        const totalFindings = input.report.findings.length;
        expect(checkboxes.length).toBe(totalFindings);
        // All fatal/serious must be covered (subset of total tasks)
        expect(checkboxes.length).toBeGreaterThanOrEqual(fatalSeriousCount);
      }),
      { numRuns: 200 },
    );
  });

  it('unknown finding ids still generate a task from title/evidence/fixHint', () => {
    const unknownFindingArb = findingArb.map((f) => ({
      ...f,
      id: 'zzz-completely-unknown-id',
    }));
    fc.assert(
      fc.property(unknownFindingArb, (finding) => {
        const input = makeInput({ findings: [finding] });
        const { tasks } = buildResurrectionSpec(input);
        // Task must exist
        const checkboxes = tasks.content.match(/^- \[ \] \d+\./gm) ?? [];
        expect(checkboxes.length).toBe(1);
        // Title must appear (in inline-escaped form, per REQ-S6.2)
        if (finding.title.trim() !== '') {
          expect(tasks.content).toContain(inlineText(finding.title));
        }
      }),
      { numRuns: 200 },
    );
  });

  it('tasks are ordered fatal first, then serious, then minor', () => {
    // Give each severity a distinctive prefix so title positions are unambiguous.
    const tagArb = fc
      .string({ minLength: 3, maxLength: 12 })
      .filter((s) => /^[a-z]+$/.test(s));
    const mixedInputArb = fc
      .tuple(
        tagArb,
        tagArb,
        tagArb,
      )
      .map(([fatalTag, seriousTag, minorTag]) =>
        makeInput({
          findings: [
            {
              id: 'a-minor',
              category: 'hygiene',
              severity: 'minor',
              title: `MINORMARK-${minorTag}`,
              evidence: 'e',
              fixHint: 'h',
            },
            {
              id: 'b-serious',
              category: 'hygiene',
              severity: 'serious',
              title: `SERIOUSMARK-${seriousTag}`,
              evidence: 'e',
              fixHint: 'h',
            },
            {
              id: 'c-fatal',
              category: 'runtime',
              severity: 'fatal',
              title: `FATALMARK-${fatalTag}`,
              evidence: 'e',
              fixHint: 'h',
            },
          ],
        }),
      );

    fc.assert(
      fc.property(mixedInputArb, (input) => {
        const { tasks } = buildResurrectionSpec(input);
        const fatalPos = tasks.content.indexOf('FATALMARK-');
        const seriousPos = tasks.content.indexOf('SERIOUSMARK-');
        const minorPos = tasks.content.indexOf('MINORMARK-');
        expect(fatalPos).toBeGreaterThanOrEqual(0);
        expect(seriousPos).toBeGreaterThanOrEqual(0);
        expect(minorPos).toBeGreaterThanOrEqual(0);
        expect(fatalPos).toBeLessThan(seriousPos);
        expect(seriousPos).toBeLessThan(minorPos);
      }),
      { numRuns: 200 },
    );
  });

  it('tasks.md uses the checkbox format "- [ ] N."', () => {
    fc.assert(
      fc.property(
        kiroPackInputArb.filter((input) => input.report.findings.length > 0),
        (input) => {
          const { tasks } = buildResurrectionSpec(input);
          const checkboxes = tasks.content.match(/^- \[ \] \d+\./gm) ?? [];
          expect(checkboxes.length).toBe(input.report.findings.length);
          // All must follow the exact format
          for (const checkbox of checkboxes) {
            expect(checkbox).toMatch(/^- \[ \] \d+\.$/);
          }
        },
      ),
      { numRuns: 200 },
    );
  });

  it('every finding appears in requirements.md with its evidence', () => {
    fc.assert(
      fc.property(kiroPackInputArb, (input) => {
        const { requirements } = buildResurrectionSpec(input);
        for (const finding of input.report.findings) {
          if (finding.evidence.trim() !== '') {
            expect(requirements.content).toContain(inlineText(finding.evidence));
          }
        }
      }),
      { numRuns: 150 },
    );
  });
});
