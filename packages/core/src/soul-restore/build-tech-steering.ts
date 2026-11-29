/**
 * Builds the `.kiro/steering/tech.md` steering file (REQ-S2.2).
 *
 * No LLM. No network calls. Every value comes from `KiroPackInput` fields
 * that the caller is responsible for populating (REQ-S2.4, REQ-S6.1).
 */

import type { KiroFile, KiroPackInput } from '../types.js';
import { inlineText } from './md-escape.js';
import { STEERING_FRONTMATTER } from './build-product-steering.js';

export const TECH_STEERING_PATH = '.kiro/steering/tech.md';

interface DepRow {
  name: string;
  range: string;
  depType: 'dep' | 'devDep';
}

/** Builds a sorted dependency table from production + dev deps. */
function buildDepTable(input: KiroPackInput): DepRow[] {
  const rows: DepRow[] = [];
  for (const [name, range] of Object.entries(input.packageJson.dependencies ?? {})) {
    rows.push({ name: inlineText(name), range: inlineText(range), depType: 'dep' });
  }
  for (const [name, range] of Object.entries(input.packageJson.devDependencies ?? {})) {
    rows.push({ name: inlineText(name), range: inlineText(range), depType: 'devDep' });
  }
  rows.sort((a, b) => a.name.localeCompare(b.name));
  return rows;
}

function renderDepTable(rows: DepRow[]): string {
  if (rows.length === 0) {
    return '*No dependencies declared in package.json.*';
  }
  const header = '| Package | Declared range | Type |';
  const separator = '|---------|----------------|------|';
  const dataRows = rows.map(
    (r) => `| ${r.name} | ${r.range} | ${r.depType} |`,
  );
  return [header, separator, ...dataRows].join('\n');
}

/**
 * Builds the tech steering file. Pure: same input → byte-identical output.
 */
export function buildTechSteering(input: KiroPackInput): KiroFile {
  const repoName = inlineText(input.packageJson.name ?? input.name);
  const currentNode =
    input.currentNodeMajor !== null ? String(input.currentNodeMajor) : 'unknown';
  const targetNode = inlineText(input.targetNodeLts);
  const packageManager = input.packageManager;
  const moduleStyle = input.packageJson.type === 'module' ? 'ESM' : 'CJS';
  const hasTypeScript = 'typescript' in (input.packageJson.devDependencies ?? {});
  const depRows = buildDepTable(input);

  const content = `${STEERING_FRONTMATTER}

# Tech: ${repoName}

## Runtime

- Current Node.js: ${currentNode}
- Target Node.js (LTS): ${targetNode}
- Package manager: ${packageManager}
- Module style: ${moduleStyle}
- TypeScript: ${hasTypeScript ? 'yes' : 'no'}

## Dependencies

${renderDepTable(depRows)}
`;

  return { path: TECH_STEERING_PATH, content };
}
