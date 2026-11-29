/**
 * Tests for build-test-hook.ts (REQ-S4.1, REQ-S7.1).
 *
 * Unit tests cover:
 *  - Real test command from scripts.test is used as action.command
 *  - npm-placeholder fallback when scripts.test is absent or the npm default
 *  - TS matcher (includes .ts/.tsx) when typescript is in devDependencies
 *  - JS-only matcher when typescript is absent
 *
 * Property test asserts:
 *  - Output always parses as JSON with the required schema fields
 *    (version, hooks[], name, trigger, matcher, action.command, action.timeout)
 */

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import {
  buildTestHook,
  resolveTestCommand,
  resolveMatcherPattern,
  TEST_HOOK_PATH,
} from '../../src/soul-restore/build-test-hook.js';
import { kiroPackInputArb } from './input-arbitrary.js';
import type { KiroPackInput } from '../../src/types.js';

// ---------------------------------------------------------------------------
// Unit tests – resolveTestCommand
// ---------------------------------------------------------------------------

describe('resolveTestCommand', () => {
  it('uses the scripts.test value when it is a real command', () => {
    const result = resolveTestCommand({ test: 'jest --coverage' });
    expect(result.command).toBe('jest --coverage');
    expect(result.isPlaceholder).toBe(false);
  });

  it('falls back to npm test when scripts is undefined', () => {
    const result = resolveTestCommand(undefined);
    expect(result.command).toBe('npm test');
    expect(result.isPlaceholder).toBe(true);
  });

  it('falls back to npm test when scripts.test is absent', () => {
    const result = resolveTestCommand({ build: 'tsc' });
    expect(result.command).toBe('npm test');
    expect(result.isPlaceholder).toBe(true);
  });

  it('falls back to npm test for the npm placeholder string', () => {
    const result = resolveTestCommand({
      test: 'echo "Error: no test specified" && exit 1',
    });
    expect(result.command).toBe('npm test');
    expect(result.isPlaceholder).toBe(true);
  });

  it('falls back to npm test for a whitespace-only test script', () => {
    const result = resolveTestCommand({ test: '   ' });
    expect(result.command).toBe('npm test');
    expect(result.isPlaceholder).toBe(true);
  });

  it('uses vitest when that is the test script', () => {
    const result = resolveTestCommand({ test: 'vitest run' });
    expect(result.command).toBe('vitest run');
    expect(result.isPlaceholder).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Unit tests – resolveMatcherPattern
// ---------------------------------------------------------------------------

describe('resolveMatcherPattern', () => {
  it('includes .ts and .tsx extensions when typescript is in devDependencies', () => {
    const pattern = resolveMatcherPattern({ typescript: '^5.0.0' });
    expect(pattern).toContain('ts');
    expect(pattern).toContain('tsx');
  });

  it('does not include .ts extension when typescript is absent', () => {
    const pattern = resolveMatcherPattern({ jest: '^29.0.0' });
    expect(pattern).not.toContain('ts');
  });

  it('returns JS-only pattern when devDependencies is undefined', () => {
    const pattern = resolveMatcherPattern(undefined);
    expect(pattern).toContain('js');
    expect(pattern).not.toContain('ts');
  });

  it('returns JS-only pattern when devDependencies is empty', () => {
    const pattern = resolveMatcherPattern({});
    expect(pattern).not.toContain('ts');
  });
});

// ---------------------------------------------------------------------------
// Unit tests – buildTestHook
// ---------------------------------------------------------------------------

describe('buildTestHook', () => {
  it('returns the correct path', () => {
    expect(buildTestHook(makeInput({})).path).toBe(TEST_HOOK_PATH);
  });

  it('content is valid JSON', () => {
    const result = buildTestHook(makeInput({}));
    expect(() => JSON.parse(result.content)).not.toThrow();
  });

  it('uses the real test command when scripts.test is set', () => {
    const result = buildTestHook(makeInput({ testScript: 'mocha --exit' }));
    const config = JSON.parse(result.content) as { hooks: Array<{ action: { command: string } }> };
    expect(config.hooks[0]!.action.command).toBe('mocha --exit');
  });

  it('falls back to npm test when no test script is provided', () => {
    const result = buildTestHook(makeInput({}));
    const config = JSON.parse(result.content) as { hooks: Array<{ action: { command: string } }> };
    expect(config.hooks[0]!.action.command).toBe('npm test');
  });

  it('uses TS matcher when typescript is in devDependencies', () => {
    const result = buildTestHook(makeInput({ devDeps: { typescript: '^5.0.0' } }));
    const config = JSON.parse(result.content) as { hooks: Array<{ matcher: string }> };
    expect(config.hooks[0]!.matcher).toContain('ts');
  });

  it('uses JS-only matcher when typescript is absent', () => {
    const result = buildTestHook(makeInput({ devDeps: { jest: '^29.0.0' } }));
    const config = JSON.parse(result.content) as { hooks: Array<{ matcher: string }> };
    expect(config.hooks[0]!.matcher).not.toContain('ts');
  });

  it('is deterministic: same input → byte-identical output', () => {
    const input = makeInput({ testScript: 'jest', devDeps: { typescript: '^5.0.0' } });
    expect(buildTestHook(input).content).toBe(buildTestHook(input).content);
  });
});

// ---------------------------------------------------------------------------
// Property-based tests (REQ-S7.1)
// ---------------------------------------------------------------------------

interface ParsedHookConfig {
  version: string;
  hooks: Array<{
    name: string;
    trigger: string;
    description: string;
    matcher: string;
    action: {
      type: string;
      command: string;
      timeout: number;
    };
  }>;
}

describe('buildTestHook – property tests', () => {
  it('output always parses as JSON with required schema fields', () => {
    fc.assert(
      fc.property(kiroPackInputArb, (input) => {
        const result = buildTestHook(input);

        // Must be valid JSON
        let config: unknown;
        expect(() => {
          config = JSON.parse(result.content);
        }).not.toThrow();
        expect(config).toBeDefined();

        const typed = config as ParsedHookConfig;

        // Top-level version
        expect(typed.version).toBe('v1');

        // hooks array with at least one entry
        expect(Array.isArray(typed.hooks)).toBe(true);
        expect(typed.hooks.length).toBeGreaterThan(0);

        const hook = typed.hooks[0]!;

        // Required fields on the hook
        expect(typeof hook.name).toBe('string');
        expect(hook.name.length).toBeGreaterThan(0);
        expect(typeof hook.trigger).toBe('string');
        expect(hook.trigger.length).toBeGreaterThan(0);
        expect(typeof hook.description).toBe('string');
        expect(typeof hook.matcher).toBe('string');
        expect(hook.matcher.length).toBeGreaterThan(0);

        // Action fields
        expect(typeof hook.action).toBe('object');
        expect(typeof hook.action.command).toBe('string');
        expect(hook.action.command.length).toBeGreaterThan(0);
        expect(typeof hook.action.timeout).toBe('number');
        expect(hook.action.timeout).toBeGreaterThan(0);
      }),
      { numRuns: 200 },
    );
  });

  it('output path is always TEST_HOOK_PATH', () => {
    fc.assert(
      fc.property(kiroPackInputArb, (input) => {
        expect(buildTestHook(input).path).toBe(TEST_HOOK_PATH);
      }),
      { numRuns: 100 },
    );
  });

  it('command is always a non-empty string', () => {
    fc.assert(
      fc.property(kiroPackInputArb, (input) => {
        const config = JSON.parse(buildTestHook(input).content) as ParsedHookConfig;
        expect(config.hooks[0]!.action.command.trim().length).toBeGreaterThan(0);
      }),
      { numRuns: 200 },
    );
  });

  it('typescript devDep → matcher contains ts; absence → no ts', () => {
    fc.assert(
      fc.property(kiroPackInputArb, (input) => {
        const hasTs = Object.hasOwn(input.packageJson.devDependencies ?? {}, 'typescript');
        const config = JSON.parse(buildTestHook(input).content) as ParsedHookConfig;
        const matcher = config.hooks[0]!.matcher;
        if (hasTs) {
          expect(matcher).toContain('ts');
        } else {
          // The matcher must still match .js files
          expect(matcher).toContain('js');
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
  testScript?: string;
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
      ...(opts.testScript !== undefined ? { scripts: { test: opts.testScript } } : {}),
      ...(opts.devDeps !== undefined ? { devDependencies: opts.devDeps } : {}),
    },
    readme: null,
    tree: { topLevelDirs: [], topLevelFiles: [] },
    currentNodeMajor: null,
    targetNodeLts: '22',
    packageManager: 'npm',
    generatedAt: '2026-11-01T00:00:00Z',
  };
}
