import type { AutopsyReport } from '../src/types.js';
import type { FixDiffContext, LlmConfig, LlmProvider } from './types.js';
import { filterSecrets } from '../src/resurrect/secret-filter.js';
import { NoneProvider } from './none-provider.js';
import { AnthropicProvider } from './anthropic-provider.js';
import { LocalProvider } from './local-provider.js';

export type { LlmProvider, LlmConfig, FixDiffContext } from './types.js';
export { setLlmUsageListener, reportLlmUsage } from './usage.js';
export type { LlmUsage } from './usage.js';
export { NoneProvider, buildNarrative } from './none-provider.js';

/**
 * Instantiates the LLM provider described by `config`.
 *
 * Throws if a required config value is missing for the selected provider.
 * Use `generateNarrative` for the full call with automatic fallback.
 */
export function createLlmProvider(config: LlmConfig): LlmProvider {
  switch (config.provider) {
    case 'anthropic':
      return new AnthropicProvider(config);
    case 'local':
      return new LocalProvider(config);
    case 'none':
      return new NoneProvider();
  }
}

/**
 * Builds the LLM config from environment variables and generates a narrative
 * for the given `AutopsyReport`.
 *
 * Falls back to the none-provider on any error so the report always renders.
 * Never logs API keys; never forwards secrets to the LLM.
 */
export async function generateNarrative(report: AutopsyReport): Promise<string> {
  const rawProvider = process.env['LLM_PROVIDER'] ?? 'none';
  const providerName = rawProvider === 'anthropic' || rawProvider === 'local' ? rawProvider : 'none';

  const config: LlmConfig = { provider: providerName };
  const anthropicApiKey = process.env['ANTHROPIC_API_KEY'];
  if (anthropicApiKey !== undefined) config.anthropicApiKey = anthropicApiKey;
  const anthropicModel = process.env['ANTHROPIC_MODEL'];
  if (anthropicModel !== undefined) config.anthropicModel = anthropicModel;
  const localBaseUrl = process.env['LOCAL_LLM_BASE_URL'];
  if (localBaseUrl !== undefined) config.localBaseUrl = localBaseUrl;
  const localModel = process.env['LOCAL_LLM_MODEL'];
  if (localModel !== undefined) config.localModel = localModel;

  let provider: LlmProvider;
  try {
    provider = createLlmProvider(config);
  } catch {
    // Config construction failed (e.g. missing API key); fall back silently.
    provider = new NoneProvider();
  }

  try {
    return await provider.generateNarrative(report);
  } catch (err) {
    console.error('[llm] generateNarrative failed, falling back to none-provider:', err);
    const fallback = new NoneProvider();
    return fallback.generateNarrative(report);
  }
}

/**
 * Rewrites the product `summary` paragraph in `.kiro/steering/product.md`
 * via the active LLM provider (REQ-S5.1).
 *
 * - `none` provider: returns `rawSummary` unchanged, no network call.
 * - `anthropic` / `local`: sends the summary + repo context to the LLM.
 * - On any failure, the original `rawSummary` is returned so the pack
 *   always builds (REQ-S5.2).
 * - Never sends secrets or file contents beyond the README excerpt (REQ-S6.3).
 */
export async function polishProductSummary(
  rawSummary: string,
  repoName: string,
  description: string,
): Promise<string> {
  const rawProvider = process.env['LLM_PROVIDER'] ?? 'none';
  const providerName =
    rawProvider === 'anthropic' || rawProvider === 'local' ? rawProvider : 'none';

  const config: LlmConfig = { provider: providerName };
  const anthropicApiKey = process.env['ANTHROPIC_API_KEY'];
  if (anthropicApiKey !== undefined) config.anthropicApiKey = anthropicApiKey;
  const anthropicModel = process.env['ANTHROPIC_MODEL'];
  if (anthropicModel !== undefined) config.anthropicModel = anthropicModel;
  const localBaseUrl = process.env['LOCAL_LLM_BASE_URL'];
  if (localBaseUrl !== undefined) config.localBaseUrl = localBaseUrl;
  const localModel = process.env['LOCAL_LLM_MODEL'];
  if (localModel !== undefined) config.localModel = localModel;

  let provider: LlmProvider;
  try {
    provider = createLlmProvider(config);
  } catch {
    return rawSummary;
  }

  try {
    return await provider.polishProductSummary(rawSummary, repoName, description);
  } catch (err) {
    console.error('[llm] polishProductSummary failed, using rawSummary:', err);
    return rawSummary;
  }
}

/**
 * Asks the active LLM provider for a unified diff that fixes
 * `context.failingOutput`.
 *
 * - `none` provider: returns `""` without any network call.
 * - Files are passed through `filterSecrets` before leaving the process.
 * - On any error (including missing config) returns `""` so the fix loop
 *   can stop with "no progress".
 */
export async function generateFixDiff(context: FixDiffContext): Promise<string> {
  const rawProvider = process.env['LLM_PROVIDER'] ?? 'none';
  const providerName =
    rawProvider === 'anthropic' || rawProvider === 'local' ? rawProvider : 'none';

  const config: LlmConfig = { provider: providerName };
  const anthropicApiKey = process.env['ANTHROPIC_API_KEY'];
  if (anthropicApiKey !== undefined) config.anthropicApiKey = anthropicApiKey;
  const anthropicModel = process.env['ANTHROPIC_MODEL'];
  if (anthropicModel !== undefined) config.anthropicModel = anthropicModel;
  const localBaseUrl = process.env['LOCAL_LLM_BASE_URL'];
  if (localBaseUrl !== undefined) config.localBaseUrl = localBaseUrl;
  const localModel = process.env['LOCAL_LLM_MODEL'];
  if (localModel !== undefined) config.localModel = localModel;

  try {
    const provider = createLlmProvider(config);
    return await provider.generateFixDiff({
      ...context,
      relevantFiles: filterSecrets(context.relevantFiles),
    });
  } catch (err) {
    console.error('[llm] generateFixDiff failed, returning empty diff:', err);
    return '';
  }
}
