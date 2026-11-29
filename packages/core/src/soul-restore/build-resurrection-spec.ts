/**
 * Builds the three `.kiro/specs/resurrection/` files from an `AutopsyReport`
 * (REQ-S3.1 – REQ-S3.4).
 *
 * Pure and deterministic: same input → byte-identical output (REQ-S6.1).
 * No LLM. No network calls.
 *
 * Finding ordering (REQ-S3.1): fatal first, then serious, then minor;
 * alphabetical by `id` within each severity group.
 */

import type { AutopsyFinding, KiroFile, KiroPackInput } from '../types.js';
import { inlineText } from './md-escape.js';

// ---------------------------------------------------------------------------
// Output paths
// ---------------------------------------------------------------------------

export const RESURRECTION_REQUIREMENTS_PATH =
  '.kiro/specs/resurrection/requirements.md';
export const RESURRECTION_DESIGN_PATH = '.kiro/specs/resurrection/design.md';
export const RESURRECTION_TASKS_PATH = '.kiro/specs/resurrection/tasks.md';

// ---------------------------------------------------------------------------
// Severity ordering
// ---------------------------------------------------------------------------

const SEVERITY_ORDER: Record<string, number> = {
  fatal: 0,
  serious: 1,
  minor: 2,
};

/** Sorts findings: fatal → serious → minor, then alphabetical by id. */
function sortFindings(findings: AutopsyFinding[]): AutopsyFinding[] {
  return [...findings].sort((a, b) => {
    const severityDiff =
      (SEVERITY_ORDER[a.severity] ?? 99) - (SEVERITY_ORDER[b.severity] ?? 99);
    if (severityDiff !== 0) return severityDiff;
    return a.id.localeCompare(b.id);
  });
}

// ---------------------------------------------------------------------------
// Acceptance criterion mapping (REQ-S3.1)
// ---------------------------------------------------------------------------

function acceptanceCriterion(finding: AutopsyFinding, targetNodeLts: string): string {
  switch (finding.id) {
    case 'node-eol':
      return `npm install && npm test pass on Node ${inlineText(targetNodeLts)}`;
    case 'deprecated-deps':
      return 'npm install completes with zero deprecated dependency warnings';
    case 'outdated-majors':
      return 'all production dependencies are within one major of their latest published version';
    case 'known-vulns':
      return 'npm audit reports zero critical or high severity vulnerabilities';
    case 'missing-lockfile':
      return 'a lockfile (package-lock.json, yarn.lock, or pnpm-lock.yaml) exists at the repo root';
    case 'missing-test-script':
      return 'package.json contains a test script that exits 0';
    case 'dead-ci':
      return 'a CI workflow file exists under .github/workflows/';
    case 'archived-repo':
      return 'repository has been unarchived on GitHub';
    case 'node-version-unknown':
      return 'Node.js version is declared in .nvmrc or package.json engines field';
    default:
      // Unknown id: fall back to the finding's fixHint (REQ-S3.4)
      return inlineText(finding.fixHint) || 'finding is resolved';
  }
}

// ---------------------------------------------------------------------------
// Deterministic remediation plan (design.md body per finding)
// ---------------------------------------------------------------------------

function remediationPlan(finding: AutopsyFinding): string {
  const hint = inlineText(finding.fixHint);
  const category = inlineText(finding.category);
  if (hint) {
    return `Apply the following fix: ${hint}. Verify the resolution by running the full test suite inside the worker sandbox under the target Node.js LTS version (see Sandbox and verification below).`;
  }
  return `Investigate the ${category} issue and apply the appropriate fix. Verify the resolution by running the full test suite inside the worker sandbox under the target Node.js LTS version (see Sandbox and verification below).`;
}

// ---------------------------------------------------------------------------
// Builder: requirements.md
// ---------------------------------------------------------------------------

function buildRequirements(
  sorted: AutopsyFinding[],
  input: KiroPackInput,
): KiroFile {
  const owner = inlineText(input.owner);
  const name = inlineText(input.name);
  const n = sorted.length;
  const targetNodeLts = input.targetNodeLts;

  const reqBlocks = sorted.map((finding, i) => {
    const reqId = `REQ-R${i + 1}`;
    const title = inlineText(finding.title);
    const severity = inlineText(finding.severity);
    const evidence = inlineText(finding.evidence);
    const criterion = acceptanceCriterion(finding, targetNodeLts);
    return `### ${reqId} ${title}

**Severity**: ${severity}
**Evidence**: ${evidence}
**Acceptance criterion**: ${criterion}`;
  });

  const content = `# Resurrection – Requirements

## Overview

Address the ${n} finding(s) identified in the autopsy report for ${owner}/${name}.
Findings are ordered by severity (fatal first).

## Requirements

${reqBlocks.join('\n\n')}
`;

  return { path: RESURRECTION_REQUIREMENTS_PATH, content };
}

// ---------------------------------------------------------------------------
// Builder: design.md
// ---------------------------------------------------------------------------

function buildDesign(sorted: AutopsyFinding[], input: KiroPackInput): KiroFile {
  const owner = inlineText(input.owner);
  const name = inlineText(input.name);

  const sections = sorted.map((finding, i) => {
    const reqId = `REQ-R${i + 1}`;
    const title = inlineText(finding.title);
    const category = inlineText(finding.category);
    const hint = inlineText(finding.fixHint);
    const plan = remediationPlan(finding);
    return `## ${reqId}: ${title}

**Category**: ${category}
**Fix hint**: ${hint || '(none)'}

${plan}`;
  });

  const content = `# Resurrection – Design

## Overview

Each section below gives a remediation plan for one autopsy finding identified in ${owner}/${name}.

${sections.join('\n\n')}

## Sandbox and verification

All fixes are applied and verified inside the worker sandbox (Docker, no host mounts):
1. \`npm install\` (or the detected package manager)
2. \`npm run build\` if a build script exists
3. \`npm test\`

Failure exits the sandbox loop and feeds the log to the Resurrect step.
`;

  return { path: RESURRECTION_DESIGN_PATH, content };
}

// ---------------------------------------------------------------------------
// Builder: tasks.md
// ---------------------------------------------------------------------------

function buildTasks(sorted: AutopsyFinding[], input: KiroPackInput): KiroFile {
  const n = sorted.length;
  const targetNodeLts = input.targetNodeLts;

  const taskItems = sorted.map((finding, i) => {
    const num = i + 1;
    const title = inlineText(finding.title);
    const criterion = acceptanceCriterion(finding, targetNodeLts);
    const evidence = inlineText(finding.evidence);
    const hint = inlineText(finding.fixHint);
    return `- [ ] ${num}. ${title}
  - Acceptance criterion: ${criterion}
  - Evidence: ${evidence}
  - Hint: ${hint || '(none)'}`;
  });

  const overview =
    n === 0
      ? 'No findings were identified in the autopsy report.'
      : 'One task per autopsy finding. Tasks are ordered fatal first.';

  const content = `# Resurrection – Tasks

## Overview

${overview}

## Tasks

${taskItems.join('\n\n')}
`;

  return { path: RESURRECTION_TASKS_PATH, content };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export interface ResurrectionSpec {
  requirements: KiroFile;
  design: KiroFile;
  tasks: KiroFile;
}

/**
 * Builds all three resurrection spec files from the autopsy report embedded
 * in `input`. Pure: same input → byte-identical output (REQ-S6.1).
 */
export function buildResurrectionSpec(input: KiroPackInput): ResurrectionSpec {
  const sorted = sortFindings(input.report.findings);
  return {
    requirements: buildRequirements(sorted, input),
    design: buildDesign(sorted, input),
    tasks: buildTasks(sorted, input),
  };
}
