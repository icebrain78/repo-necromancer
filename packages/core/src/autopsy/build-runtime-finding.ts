import type { AutopsyFinding } from '../types.js';

/**
 * Produces runtime findings based on Node.js version and EOL information.
 *
 * - majorVersion === 0: fatal node-eol (every 0.x release is long past EOL;
 *   endoflife.date has no entry for Node 0.x so we hardcode the evidence date)
 * - majorVersion is null: one "node-version-unknown" minor finding
 * - majorVersion is positive, eolDate is null: cannot check EOL → `[]`
 * - majorVersion is positive, eolDate is in the past: fatal "node-eol" finding
 * - majorVersion is positive, eolDate is in the future: healthy runtime → `[]`
 */
export function buildRuntimeFinding(
  majorVersion: number | null,
  eolDate: string | null,
): AutopsyFinding[] {
  // Special case: Node 0.x is always EOL; endoflife.date has no entry for it
  if (majorVersion === 0) {
    return [
      {
        id: 'node-eol',
        category: 'runtime',
        severity: 'fatal',
        title: 'Node.js 0.x is end-of-life',
        evidence:
          'Node.js 0.x reached end-of-life on 2016-04-30 (end of 0.12 maintenance).',
        fixHint:
          'Upgrade to an LTS release of Node.js (Node.js 20 or 22 as of 2025).',
      },
    ];
  }

  // Version could not be extracted from engines, .nvmrc, or .node-version
  if (majorVersion === null) {
    return [
      {
        id: 'node-version-unknown',
        category: 'runtime',
        severity: 'minor',
        title: 'Node.js version could not be determined',
        evidence:
          'No engines field, .nvmrc, or .node-version file was found in this repository.',
        fixHint:
          'Add an "engines" field to package.json (e.g. "node": ">=20") or add a .nvmrc file.',
      },
    ];
  }

  // Version known but EOL data unavailable → no finding (API was down)
  if (eolDate === null) {
    return [];
  }

  const eol = new Date(eolDate);
  const now = new Date();

  if (eol <= now) {
    return [
      {
        id: 'node-eol',
        category: 'runtime',
        severity: 'fatal',
        title: `Node.js ${majorVersion} is end-of-life`,
        evidence: `Node.js ${majorVersion} reached end-of-life on ${eolDate}.`,
        fixHint: `Upgrade to an LTS release of Node.js (Node.js 20 or 22 as of 2025).`,
      },
    ];
  }

  // EOL is in the future — healthy runtime, nothing to flag
  return [];
}
