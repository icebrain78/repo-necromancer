/**
 * Shared types for Repo Necromancer.
 * These are consumed by both packages/core logic and apps/web UI.
 */

// ---------------------------------------------------------------------------
// Soul Restore types
// ---------------------------------------------------------------------------

/**
 * A single file to be written inside the generated `.kiro/` pack.
 * `path` is relative to the target repo root (e.g. `.kiro/steering/product.md`).
 */
export interface KiroFile {
  path: string;
  content: string;
}

/**
 * The full set of files produced by `buildKiroPack`.
 * Keys are the relative paths (e.g. `.kiro/steering/product.md`);
 * values are the UTF-8 file contents.
 */
export type KiroPack = Map<string, string>;

/**
 * Top-level directory and file listing of a repository,
 * obtained via the GitHub contents API.
 */
export interface RepoTree {
  /** e.g. ["src", "test", "lib", "scripts"] */
  topLevelDirs: string[];
  /** e.g. ["package.json", "README.md", ".nvmrc"] */
  topLevelFiles: string[];
}

/**
 * All inputs required to generate a Kiro context pack for a dead repository.
 * `generatedAt` is an ISO 8601 timestamp injected by the caller; the builders
 * never read the clock themselves (REQ-S6.1).
 */
export interface KiroPackInput {
  owner: string;
  name: string;
  report: AutopsyReport;
  packageJson: {
    name?: string;
    description?: string;
    keywords?: string[];
    type?: 'module' | 'commonjs';
    scripts?: Record<string, string>;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    engines?: Record<string, string>;
  };
  /** Raw README text; null when the file is absent or could not be fetched. */
  readme: string | null;
  tree: RepoTree;
  /** Detected current Node.js major version; null when it cannot be determined. */
  currentNodeMajor: number | null;
  /** Target Node.js LTS major version string, e.g. "22" — resolved by the caller. */
  targetNodeLts: string;
  packageManager: 'npm' | 'yarn' | 'pnpm' | 'unknown';
  /** ISO 8601 UTC timestamp injected by the route handler; never generated inside builders. */
  generatedAt: string;
}

// ---------------------------------------------------------------------------
// Autopsy types
// ---------------------------------------------------------------------------

/** How serious an autopsy finding is. */
export type FindingSeverity = 'fatal' | 'serious' | 'minor';

/** Which dimension of health a finding addresses. */
export type FindingCategory =
  | 'runtime'
  | 'deprecated-deps'
  | 'outdated-majors'
  | 'vulnerabilities'
  | 'hygiene';

/**
 * A single diagnostic finding produced during autopsy analysis.
 * All fields are factual; `narrative` prose lives on `AutopsyReport`.
 */
export interface AutopsyFinding {
  /** Stable kebab-case identifier, e.g. "node-eol". */
  id: string;
  category: FindingCategory;
  severity: FindingSeverity;
  title: string;
  /** Factual one-liner — no LLM content. */
  evidence: string;
  /** Actionable suggestion. */
  fixHint: string;
}

/**
 * Full static-analysis result for one repository autopsy.
 * Produced by `assembleReport` in packages/core and consumed by both
 * the web UI and the worker's Soul Restore / Resurrect stages.
 */
export interface AutopsyReport {
  owner: string;
  name: string;
  /** ISO 8601 UTC timestamp of when the report was assembled. */
  generatedAt: string;
  findings: AutopsyFinding[];
  /** The single most critical finding; null only when findings is empty. */
  causeOfDeath: AutopsyFinding | null;
  /** 3–5 sentence narrative from the LLM (or deterministic fallback). */
  narrative: string;
  /**
   * Number of dependencies that were not analysed because the total exceeded
   * the 60-dep cap. 0 means all dependencies were analysed.
   */
  truncatedDepCount: number;
}

// ---------------------------------------------------------------------------
// Resurrect types
// ---------------------------------------------------------------------------

/** Parsed pass/fail counts from a test run. */
export interface TestCounts {
  pass: number;
  fail: number;
}

/** Result of one `npm install && npm test` run inside the sandbox. */
export interface TestRunResult {
  exitCode: number;
  durationMs: number;
  /** null when no known test-output pattern was recognised. */
  counts: TestCounts | null;
  /** Last 200 lines of stdout+stderr; fed to the LLM fix loop. */
  outputTail: string;
}

/** Whether a fix was produced deterministically or by the LLM. */
export type FixKind = 'deterministic' | 'llm';

/** A single change applied to the working directory during resurrection. */
export interface Fix {
  kind: FixKind;
  description: string;
  filesTouched: string[];
  /** Unified diff of this fix alone. */
  diff: string;
}

/** Outcome of a resurrection attempt. */
export type ResurrectionStatus = 'resurrected' | 'partially' | 'reburied';

/**
 * Full result of a resurrection job.
 * Emitted in the `result`-stage event's `data.result` field and also
 * returned by `GET /result/:jobId`.
 */
export interface ResurrectionResult {
  repo: string;
  status: ResurrectionStatus;
  stopReason: string;
  baseline: TestRunResult;
  final: TestRunResult;
  fixes: Fix[];
  /** Cumulative unified diff from baseline to final state. */
  diff: string;
  /** Generated by buildKiroPack on the post-fix repo. */
  kiroPack: KiroPack;
  nodeVersion: string;
  npmVersion: string;
}

/** The five ordered stages of a resurrection job. */
export type ResurrectionStage =
  | 'clone'
  | 'baseline'
  | 'upgrade'
  | 'fix-loop'
  | 'result';

/** A progress event emitted by the worker and streamed to the web UI via SSE. */
export interface ResurrectionEvent {
  jobId: string;
  repo: string;
  stage: ResurrectionStage;
  message: string;
  /** ISO 8601 UTC timestamp. */
  timestamp: string;
  /** Optional structured payload, e.g. TestRunResult, Fix, token counts. */
  data?: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Resurrect DI interfaces (real implementations live in apps/worker)
// ---------------------------------------------------------------------------

/** Clones a GitHub repository onto the local filesystem. */
export interface RepoCloner {
  clone(repo: string, destDir: string): Promise<void>;
}

/** Runs a command inside a resource-limited Docker container. */
export interface SandboxRunner {
  run(opts: SandboxOpts): Promise<TestRunResult>;
}

/** Applies a unified diff to a repository working directory. */
export interface PatchApplier {
  /** Returns true when `git apply --check` succeeds. */
  check(repoDir: string, diff: string): Promise<boolean>;
  apply(repoDir: string, diff: string): Promise<void>;
}

/** Options for `SandboxRunner.run`. */
export interface SandboxOpts {
  repoDir: string;
  command: string;
  memoryMb: number;
  cpus: number;
  timeoutMs: number;
}

/** Classification verdict for a repository. */
export type RepoStatus = 'Dead' | 'Undead' | 'Unknown' | 'UnknownSpecies';

/**
 * Raw signals collected about a repository before classification.
 * Nullable fields indicate that the signal could not be determined.
 */
export interface RepoSignals {
  /** ISO 8601 timestamp of the most recent push (from GitHub `pushed_at`). */
  pushedAt: string;
  /** Whether the repo is archived on GitHub. */
  archived: boolean;
  /** Whether the repo is a Node.js project. */
  isNodeRepo: boolean;
  /** Number of deprecated packages found in dependencies + devDependencies. null = unknown. */
  deprecatedDepCount: number | null;
  /** Whether the detected Node.js runtime version is past its end-of-life date. null = unknown. */
  nodeVersionEol: boolean | null;
}

/**
 * All data needed to render a tombstone card.
 */
export interface TombstoneData {
  owner: string;
  name: string;
  url: string;
  language: string | null;
  /** ISO 8601 timestamp of the most recent push (from GitHub `pushed_at`). */
  pushedAt: string;
  archived: boolean;
  /** Number of deprecated deps, or null when the package.json could not be fetched/parsed. */
  deprecatedDepCount: number | null;
  /** Resolved Node.js major version string, e.g. "18". null = not detected. */
  nodeVersion: string | null;
  /** Whether the detected Node.js runtime is EOL. null = unknown. */
  nodeVersionEol: boolean | null;
  status: RepoStatus;
}
