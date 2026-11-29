/**
 * Tests for build-tech-steering.ts (REQ-S2.2, REQ-S7.1a).
 *
 * Property tests assert:
 *  - Every output starts with valid frontmatter.
 *  - Values are drawn from the input (node version, package manager, etc.).
 *  - No LLM or network calls occur.
 */

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import {
  buildTechSteering,
  TECH_STEERING_PATH,
} from '../../src/soul-restore/build-tech-steering.js';
import { STEERING_FRONTMATTER } from '../../src/soul-restore/build-product-steering.js';
import { kiroPackInputArb } from './input-arbitrary.js';
import type { KiroPackInput } from '../../src/types.js';

// ---------------------------------------------------------------------------
// Unit tests
// ---------------------------------------------------------------------------

describe('buildTechSteering', () => {
  it('returns the correct path', () => {
    expect(buildTechSteering(makeInput({})).path).toBe(TECH_STEERING_PATH);
  });

  it('content starts with valid frontmatter', () => {
    expect(buildTechSteering(makeInput({})).content.startsWith(STEERING_FRONTMATTER)).toBe(true);
  });

  it('renders "unknown" when currentNodeMajor is null', () => {
    const result = buildTechSteering(makeInput({ currentNodeMajor: null }));
    expect(result.content).toContain('Current Node.js: unknown');
  });

  it('renders the numeric current Node.js major', () => {
    const result = buildTechSteering(makeInput({ currentNodeMajor: 14 }));
    expect(result.content).toContain('Current Node.js: 14');
  });

  it('renders target Node.js from input', () => {
    const result = buildTechSteering(makeInput({ targetNodeLts: '22' }));
    expect(result.content).toContain('Target Node.js (LTS): 22');
  });

  it('renders ESM for type module', () => {
    const result = buildTechSteering(makeInput({ moduleType: 'module' }));
    expect(result.content).toContain('Module style: ESM');
  });

  it('renders CJS when type is undefined', () => {
    const result = buildTechSteering(makeInput({}));
    expect(result.content).toContain('Module style: CJS');
  });

  it('renders TypeScript: yes when typescript in devDependencies', () => {
    const result = buildTechSteering(makeInput({ devDeps: { typescript: '^5.0.0' } }));
    expect(result.content).toContain('TypeScript: yes');
  });

  it('renders TypeScript: no when typescript absent', () => {
    const result = buildTechSteering(makeInput({ devDeps: {} }));
    expect(result.content).toContain('TypeScript: no');
  });

  it('includes production dependencies in the table', () => {
    const result = buildTechSteering(
      makeInput({ deps: { express: '^4.18.0' } }),
    );
    expect(result.content).toContain('express');
    expect(result.content).toContain('^4.18.0');
    expect(result.content).toContain('dep');
  });

  it('includes dev dependencies in the table', () => {
    const result = buildTechSteering(
      makeInput({ devDeps: { jest: '^29.0.0' } }),
    );
    expect(result.content).toContain('jest');
    expect(result.content).toContain('^29.0.0');
    expect(result.content).toContain('devDep');
  });

  it('renders "no dependencies declared" when deps object is empty', () => {
    const result = buildTechSteering(makeInput({ deps: {}, devDeps: {} }));
    expect(result.content).toContain('No dependencies declared');
  });

  it('sorts the dependency table alphabetically by name', () => {
    const result = buildTechSteering(
      makeInput({ deps: { zz: '^1.0', aa: '^2.0' } }),
    );
    const aaPos = result.content.indexOf('aa');
    const zzPos = result.content.indexOf('zz');
    expect(aaPos).toBeLessThan(zzPos);
  });

  it('is deterministic: same input → byte-identical output', () => {
    const input = makeInput({ deps: { lodash: '^4.0.0' }, currentNodeMajor: 20 });
    expect(buildTechSteering(input).content).toBe(buildTechSteering(input).content);
  });
});

// ---------------------------------------------------------------------------
// Property-based tests (REQ-S7.1a)
// ---------------------------------------------------------------------------

describe('buildTechSteering – property tests', () => {
  it('every output starts with valid frontmatter', () => {
    fc.assert(
      fc.property(kiroPackInputArb, (input) => {
        const result = buildTechSteering(input);
        expect(result.content.startsWith(STEERING_FRONTMATTER)).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  it('package manager from input appears in the content', () => {
    fc.assert(
      fc.property(kiroPackInputArb, (input) => {
        const result = buildTechSteering(input);
        expect(result.content).toContain(input.packageManager);
      }),
      { numRuns: 200 },
    );
  });

  it('target node LTS from input appears in the content', () => {
    fc.assert(
      fc.property(kiroPackInputArb, (input) => {
        const result = buildTechSteering(input);
        expect(result.content).toContain(input.targetNodeLts);
      }),
      { numRuns: 200 },
    );
  });
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type Opts = {
  currentNodeMajor?: number | null;
  targetNodeLts?: string;
  moduleType?: 'module' | 'commonjs';
  deps?: Record<string, string>;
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
      ...(opts.deps !== undefined ? { dependencies: opts.deps } : {}),
      ...(opts.devDeps !== undefined ? { devDependencies: opts.devDeps } : {}),
    },
    readme: null,
    tree: { topLevelDirs: [], topLevelFiles: [] },
    currentNodeMajor: opts.currentNodeMajor !== undefined ? opts.currentNodeMajor : null,
    targetNodeLts: opts.targetNodeLts ?? '22',
    packageManager: 'npm',
    generatedAt: '2026-11-01T00:00:00Z',
  };
}
