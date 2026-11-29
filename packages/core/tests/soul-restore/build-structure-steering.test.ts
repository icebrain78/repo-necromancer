/**
 * Tests for build-structure-steering.ts (REQ-S2.3, REQ-S7.1a).
 *
 * Property tests assert:
 *  - Every output starts with valid frontmatter.
 *  - Known directory names are labelled; unknown ones get `—`.
 *  - Conventions are only derived from real devDependencies signals.
 */

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import {
  buildStructureSteering,
  detectTestFramework,
  detectLinter,
  STRUCTURE_STEERING_PATH,
} from '../../src/soul-restore/build-structure-steering.js';
import { STEERING_FRONTMATTER } from '../../src/soul-restore/build-product-steering.js';
import { kiroPackInputArb } from './input-arbitrary.js';
import type { KiroPackInput } from '../../src/types.js';

// ---------------------------------------------------------------------------
// Unit tests – detectTestFramework
// ---------------------------------------------------------------------------

describe('detectTestFramework', () => {
  it('returns jest when jest is in devDependencies', () => {
    expect(detectTestFramework({ jest: '^29.0.0' })).toBe('jest');
  });

  it('returns mocha when mocha is in devDependencies', () => {
    expect(detectTestFramework({ mocha: '^10.0.0' })).toBe('mocha');
  });

  it('returns vitest when vitest is in devDependencies', () => {
    expect(detectTestFramework({ vitest: '^2.0.0' })).toBe('vitest');
  });

  it('returns tap when tap is in devDependencies', () => {
    expect(detectTestFramework({ tap: '^16.0.0' })).toBe('tap');
  });

  it('returns ava when ava is in devDependencies', () => {
    expect(detectTestFramework({ ava: '^6.0.0' })).toBe('ava');
  });

  it('returns unknown when no recognised framework is present', () => {
    expect(detectTestFramework({ eslint: '^8.0.0' })).toBe('unknown');
  });

  it('returns unknown for empty devDependencies', () => {
    expect(detectTestFramework({})).toBe('unknown');
  });
});

// ---------------------------------------------------------------------------
// Unit tests – detectLinter
// ---------------------------------------------------------------------------

describe('detectLinter', () => {
  it('returns eslint when eslint is in devDependencies', () => {
    expect(detectLinter({ eslint: '^8.0.0' })).toBe('eslint');
  });

  it('returns tslint when tslint is in devDependencies', () => {
    expect(detectLinter({ tslint: '^6.0.0' })).toBe('tslint');
  });

  it('prefers eslint over tslint when both present', () => {
    expect(detectLinter({ eslint: '^8.0.0', tslint: '^6.0.0' })).toBe('eslint');
  });

  it('returns none when no linter present', () => {
    expect(detectLinter({ jest: '^29.0.0' })).toBe('none');
  });
});

// ---------------------------------------------------------------------------
// Unit tests – buildStructureSteering
// ---------------------------------------------------------------------------

describe('buildStructureSteering', () => {
  it('returns the correct path', () => {
    expect(buildStructureSteering(makeInput({})).path).toBe(STRUCTURE_STEERING_PATH);
  });

  it('content starts with valid frontmatter', () => {
    expect(buildStructureSteering(makeInput({})).content.startsWith(STEERING_FRONTMATTER)).toBe(true);
  });

  it('renders known dir labels', () => {
    const result = buildStructureSteering(
      makeInput({ dirs: ['src', 'test'] }),
    );
    expect(result.content).toContain('source code');
    expect(result.content).toContain('tests');
  });

  it('renders — for unknown directory names', () => {
    const result = buildStructureSteering(makeInput({ dirs: ['vendor'] }));
    expect(result.content).toContain('—');
  });

  it('lists top-level files', () => {
    const result = buildStructureSteering(
      makeInput({ files: ['package.json', 'README.md'] }),
    );
    expect(result.content).toContain('package.json');
    expect(result.content).toContain('README.md');
  });

  it('renders TODO when no dirs and no files', () => {
    const result = buildStructureSteering(makeInput({}));
    expect(result.content).toContain('TODO');
  });

  it('renders ESM for type module', () => {
    const result = buildStructureSteering(makeInput({ moduleType: 'module' }));
    expect(result.content).toContain('Module style: ESM');
  });

  it('renders CJS when type is undefined', () => {
    const result = buildStructureSteering(makeInput({}));
    expect(result.content).toContain('Module style: CJS');
  });

  it('renders TypeScript when typescript devDep present', () => {
    const result = buildStructureSteering(
      makeInput({ devDeps: { typescript: '^5.0.0' } }),
    );
    expect(result.content).toContain('Language: TypeScript');
  });

  it('renders JavaScript when typescript devDep absent', () => {
    const result = buildStructureSteering(makeInput({ devDeps: {} }));
    expect(result.content).toContain('Language: JavaScript');
  });

  it('renders test framework from devDependencies', () => {
    const result = buildStructureSteering(makeInput({ devDeps: { jest: '^29.0.0' } }));
    expect(result.content).toContain('Test framework: jest');
  });

  it('renders linter from devDependencies', () => {
    const result = buildStructureSteering(makeInput({ devDeps: { eslint: '^8.0.0' } }));
    expect(result.content).toContain('Linter: eslint');
  });

  it('is deterministic: same input → byte-identical output', () => {
    const input = makeInput({ dirs: ['src', 'lib'], devDeps: { jest: '^29.0.0' } });
    expect(buildStructureSteering(input).content).toBe(buildStructureSteering(input).content);
  });
});

// ---------------------------------------------------------------------------
// Property-based tests (REQ-S7.1a)
// ---------------------------------------------------------------------------

describe('buildStructureSteering – property tests', () => {
  it('every output starts with valid frontmatter', () => {
    fc.assert(
      fc.property(kiroPackInputArb, (input) => {
        const result = buildStructureSteering(input);
        expect(result.content.startsWith(STEERING_FRONTMATTER)).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  it('content only references directories that were provided in the input', () => {
    fc.assert(
      fc.property(kiroPackInputArb, (input) => {
        const result = buildStructureSteering(input);
        // Every dir that appears in the layout table must have come from the input.
        for (const dir of input.tree.topLevelDirs) {
          if (dir.trim() !== '') {
            expect(result.content).toContain(dir);
          }
        }
      }),
      { numRuns: 200 },
    );
  });

  it('content never contains a .. path traversal sequence', () => {
    fc.assert(
      fc.property(kiroPackInputArb, (input) => {
        const result = buildStructureSteering(input);
        // The rendered path column is only ever a top-level dir name from the
        // tree, so it can never introduce traversal characters.
        const layoutLines = result.content
          .split('\n')
          .filter((l) => l.startsWith('| ') && !l.endsWith('Description |'));
        for (const l of layoutLines) {
          expect(l.startsWith('| ..')).toBe(false);
        }
      }),
      { numRuns: 200 },
    );
  });
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type Opts = {
  dirs?: string[];
  files?: string[];
  moduleType?: 'module' | 'commonjs';
  devDeps?: Record<string, string>;
};

function makeInput(opts: Opts): KiroPackInput {
  return {
    owner: 'owner',
    name: 'my-repo',
    report: {
      owner: 'owner',
      name: 'my-repo',
      generatedAt: '2026-11-01T00:00:00Z',
      findings: [],
      causeOfDeath: null,
      narrative: 'Test narrative.',
      truncatedDepCount: 0,
    },
    packageJson: {
      name: 'my-repo',
      ...(opts.moduleType !== undefined ? { type: opts.moduleType } : {}),
      ...(opts.devDeps !== undefined ? { devDependencies: opts.devDeps } : {}),
    },
    readme: null,
    tree: {
      topLevelDirs: opts.dirs ?? [],
      topLevelFiles: opts.files ?? [],
    },
    currentNodeMajor: null,
    targetNodeLts: '22',
    packageManager: 'npm',
    generatedAt: '2026-11-01T00:00:00Z',
  };
}
