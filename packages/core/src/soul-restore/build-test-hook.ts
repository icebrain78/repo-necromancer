/**
 * Builds the `.kiro/hooks/test-on-save.json` hook file (REQ-S4.1).
 *
 * Derives the test command from `packageJson.scripts.test` when it is a real
 * command (not the npm placeholder). Falls back to `npm test` otherwise.
 *
 * The matcher glob is derived from language signals:
 *   - TypeScript present in devDependencies → include .ts/.tsx extensions
 *   - Otherwise → JS extensions only
 *
 * The JSON schema matches the existing `.kiro/hooks/*.json` files:
 *   { version, hooks[{ name, trigger, description, matcher, action: { type, command, timeout } }] }
 */

import type { KiroFile, KiroPackInput } from '../types.js';

export const TEST_HOOK_PATH = '.kiro/hooks/test-on-save.json';

/** The npm default placeholder for a missing test script. */
const NPM_TEST_PLACEHOLDER = 'echo "Error: no test specified" && exit 1';

/** Hook JSON structure matching .kiro/hooks/*.json schema (version v1). */
interface HookAction {
  type: 'command';
  command: string;
  timeout: number;
}

interface Hook {
  name: string;
  trigger: 'PostFileSave';
  description: string;
  matcher: string;
  action: HookAction;
}

interface HookConfig {
  version: 'v1';
  hooks: Hook[];
}

/**
 * Returns the test command to use, applying the placeholder fallback.
 * Exported for use in tests.
 */
export function resolveTestCommand(
  scripts: Record<string, string> | undefined,
): { command: string; isPlaceholder: boolean } {
  const test = scripts?.['test'];
  if (test !== undefined && test !== NPM_TEST_PLACEHOLDER && test.trim() !== '') {
    return { command: test, isPlaceholder: false };
  }
  return { command: 'npm test', isPlaceholder: true };
}

/**
 * Returns the file-save matcher regex string based on language signals.
 * TypeScript present → TS+JS extensions; otherwise JS-only.
 * Exported for use in tests.
 */
export function resolveMatcherPattern(
  devDependencies: Record<string, string> | undefined,
): string {
  const hasTypeScript = Object.hasOwn(devDependencies ?? {}, 'typescript');
  if (hasTypeScript) {
    return '.*\\.(js|ts|jsx|tsx|mjs|cjs)$';
  }
  return '.*\\.(js|jsx|mjs|cjs)$';
}

/**
 * Builds the test-on-save hook file. Pure: same input → byte-identical output.
 */
export function buildTestHook(input: KiroPackInput): KiroFile {
  const { command } = resolveTestCommand(input.packageJson.scripts);
  const matcher = resolveMatcherPattern(input.packageJson.devDependencies);

  const hookConfig: HookConfig = {
    version: 'v1',
    hooks: [
      {
        name: 'test-on-save',
        trigger: 'PostFileSave',
        description: 'Run the repo test suite after saving a source file',
        matcher,
        action: {
          type: 'command',
          command,
          timeout: 120,
        },
      },
    ],
  };

  return {
    path: TEST_HOOK_PATH,
    content: JSON.stringify(hookConfig, null, 2),
  };
}
