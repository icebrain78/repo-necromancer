/**
 * Builds the `.kiro/steering/structure.md` steering file (REQ-S2.3).
 *
 * Conventions are inferred only from real signals in `package.json`
 * devDependencies and the `type` field; directory labels come from a fixed
 * lookup map, with a neutral marker for unknown names. No LLM, no I/O.
 */

import type { KiroFile, KiroPackInput } from '../types.js';
import { inlineText } from './md-escape.js';
import { STEERING_FRONTMATTER } from './build-product-steering.js';

export const STRUCTURE_STEERING_PATH = '.kiro/steering/structure.md';

/** Short descriptions for well-known top-level directories. */
const DIR_LABELS: Readonly<Record<string, string>> = {
  src: 'source code',
  test: 'tests',
  tests: 'tests',
  __tests__: 'tests',
  spec: 'tests',
  lib: 'compiled output or library code',
  dist: 'compiled output',
  build: 'compiled output',
  scripts: 'build/utility scripts',
  tools: 'build/utility scripts',
  docs: 'documentation',
  examples: 'examples',
  bin: 'executable entry points',
  public: 'static public assets',
  static: 'static assets',
  config: 'configuration',
  coverage: 'test coverage reports',
};

/** Test frameworks detectable from devDependencies, in priority order. */
const TEST_FRAMEWORKS = ['jest', 'mocha', 'vitest', 'tap', 'ava'] as const;

/** Extracts the directory label, or the neutral marker for unknown dirs. */
function dirLabel(dir: string): string {
  const key = inlineText(dir).replace(/^\/+|\/+$/g, '').toLowerCase();
  const label = Object.hasOwn(DIR_LABELS, key) ? DIR_LABELS[key] : undefined;
  return label !== undefined ? label : '—';
}

/** Detects the test framework from devDependencies (first known match). */
export function detectTestFramework(
  devDependencies: Record<string, string>,
): 'jest' | 'mocha' | 'vitest' | 'tap' | 'ava' | 'unknown' {
  for (const framework of TEST_FRAMEWORKS) {
    if (Object.hasOwn(devDependencies, framework)) return framework;
  }
  return 'unknown';
}

/** Detects the linter from devDependencies. */
export function detectLinter(
  devDependencies: Record<string, string>,
): 'eslint' | 'tslint' | 'none' {
  if (Object.hasOwn(devDependencies, 'eslint')) return 'eslint';
  if (Object.hasOwn(devDependencies, 'tslint')) return 'tslint';
  return 'none';
}

/**
 * Builds the structure steering file. Pure: same input → byte-identical
 * output (REQ-S6.1).
 */
export function buildStructureSteering(input: KiroPackInput): KiroFile {
  const repoName = inlineText(input.packageJson.name ?? input.name);
  const devDeps = input.packageJson.devDependencies ?? {};

  const dirs = input.tree.topLevelDirs
    .map((d) => inlineText(d).replace(/^\/+|\/+$/g, ''))
    .filter((d) => d !== '')
    .sort((a, b) => a.localeCompare(b));
  const files = input.tree.topLevelFiles
    .map((f) => inlineText(f))
    .filter((f) => f !== '')
    .sort((a, b) => a.localeCompare(b));

  const layoutTable =
    dirs.length > 0
      ? [
          '| Path | Description |',
          '|------|-------------|',
          ...dirs.map((d) => `| ${d}/ | ${dirLabel(d)} |`),
        ].join('\n')
      : '*TODO: no top-level directories found — the file tree could not be read.*';

  const filesLine =
    files.length > 0
      ? files.join(', ')
      : 'TODO: no top-level files found — the file tree could not be read.';

  const testFramework = detectTestFramework(devDeps);
  const linter = detectLinter(devDeps);
  const moduleStyle = input.packageJson.type === 'module' ? 'ESM' : 'CJS';
  const language = Object.hasOwn(devDeps, 'typescript') ? 'TypeScript' : 'JavaScript';

  const content = `${STEERING_FRONTMATTER}

# Structure: ${repoName}

## Layout

${layoutTable}

## Top-level files

${filesLine}

## Conventions

- Module style: ${moduleStyle}
- Language: ${language}
- Test framework: ${testFramework}
- Linter: ${linter}
`;

  return { path: STRUCTURE_STEERING_PATH, content };
}
