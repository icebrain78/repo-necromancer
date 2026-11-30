import type { AutopsyFinding, AutopsyReport } from '../src/types.js';

/** Input for `generateFixDiff`. Callers must not include secrets in `relevantFiles`. */
export interface FixDiffContext {
  /** Tail of the failing build/test output. */
  failingOutput: string;
  /** Repo-relative path -> file content for files likely involved. */
  relevantFiles: Record<string, string>;
  /** Autopsy findings for the repo. */
  findings: AutopsyFinding[];
  /** Prior diffs already tried, oldest first. */
  history: string[];
}

/**
 * Minimal interface every LLM provider must implement.
 * Implementations are responsible for their own error handling and fallback
 * behaviour is handled at the `generateNarrative` / `polishProductSummary`
 * level in `index.ts`.
 */
export interface LlmProvider {
  generateNarrative(report: AutopsyReport): Promise<string>;

  /**
   * Rewrites the product `summary` paragraph for `.kiro/steering/product.md`
   * (REQ-S5.1). Receives only `rawSummary`, `repoName` and `description` —
   * never secrets or further file contents (REQ-S6.3).
   */
  polishProductSummary(
    rawSummary: string,
    repoName: string,
    description: string,
  ): Promise<string>;

  /**
   * Returns a unified diff (suitable for `git apply`) that attempts to fix
   * `context.failingOutput`, or `""` when no fix is proposed.
   */
  generateFixDiff(context: FixDiffContext): Promise<string>;
}

/**
 * Configuration for the LLM module.
 * Values are read from environment variables by `createLlmProvider` in
 * `index.ts`; this type exists so callers can construct configs in tests
 * without touching `process.env`.
 */
export interface LlmConfig {
  provider: 'anthropic' | 'local' | 'none';
  anthropicApiKey?: string;
  anthropicModel?: string;
  localBaseUrl?: string;
  localModel?: string;
}
