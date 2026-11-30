import type { AutopsyReport } from '../src/types.js';
import type { LlmProvider, LlmConfig, FixDiffContext } from './types.js';
import {
  FIX_DIFF_SYSTEM_PROMPT,
  buildFindingsBlock,
  buildFixDiffUserContent,
  stripDiffFences,
} from './fix-diff-prompt.js';
import { NARRATIVE_SYSTEM_PROMPT, NARRATIVE_MAX_TOKENS } from './narrative-prompt.js';
import { POLISH_SYSTEM_PROMPT } from './polish-prompt.js';
import { reportLlmUsage } from './usage.js';

const FIX_DIFF_MAX_TOKENS = 16000;
const DIFF_ONLY_INSTRUCTION =
  'Reply with a minimal unified diff only. No prose, no explanation, no code fences.';
const RETRY_INSTRUCTION =
  'Your previous reply was cut off. Touch at most 3 files and keep every hunk as small as possible.';

/**
 * LLM provider that calls the Anthropic Claude Messages API.
 *
 * The stable system prompt is sent with `cache_control: { type: "ephemeral" }`
 * so repeated calls with the same system prompt benefit from prompt caching.
 * Cache token counts are logged to stdout on every call.
 *
 * Throws on any non-200 response; `generateNarrative` / `polishProductSummary`
 * in `index.ts` catch the error and fall back to the none-provider.
 */
export class AnthropicProvider implements LlmProvider {
  private readonly apiKey: string;
  private readonly model: string;

  constructor(config: Pick<LlmConfig, 'anthropicApiKey' | 'anthropicModel'>) {
    if (!config.anthropicApiKey) {
      throw new Error('AnthropicProvider: anthropicApiKey is required');
    }
    this.apiKey = config.anthropicApiKey;
    this.model = config.anthropicModel ?? 'claude-3-5-haiku-20241022';
  }

  async generateNarrative(report: AutopsyReport): Promise<string> {
    const userContent = JSON.stringify({
      causeOfDeath: report.causeOfDeath,
      findings: report.findings,
    });

    return this.#callMessages(NARRATIVE_SYSTEM_PROMPT, userContent, {
      maxTokens: NARRATIVE_MAX_TOKENS,
    });
  }

  /**
   * Rewrites the product summary paragraph using Claude (REQ-S5.1 / REQ-S5.3).
   * The stable system prompt is cached. Logs cache token counts per call.
   */
  async polishProductSummary(
    rawSummary: string,
    repoName: string,
    description: string,
  ): Promise<string> {
    const userContent =
      `${rawSummary}\nRepository: ${repoName}\nDescription: ${description}`;

    return this.#callMessages(POLISH_SYSTEM_PROMPT, userContent);
  }

  /**
   * Requests a unified diff. The system prompt and the autopsy findings are
   * each sent as a cached block; cache token counts are logged.
   */
  async generateFixDiff(context: FixDiffContext): Promise<string> {
    const userContent = buildFixDiffUserContent(context);
    const extraSystem = [buildFindingsBlock(context)];

    let result = await this.#request(
      FIX_DIFF_SYSTEM_PROMPT,
      `${userContent}\n\n${DIFF_ONLY_INSTRUCTION}`,
      { maxTokens: FIX_DIFF_MAX_TOKENS, extraSystem },
    );

    if (result.stopReason === 'max_tokens') {
      console.warn(
        '[anthropic] fix diff hit max_tokens; retrying once with at most 3 files',
      );
      result = await this.#request(
        FIX_DIFF_SYSTEM_PROMPT,
        `${userContent}\n\n${DIFF_ONLY_INSTRUCTION}\n${RETRY_INSTRUCTION}`,
        { maxTokens: FIX_DIFF_MAX_TOKENS, extraSystem },
      );
      if (result.stopReason === 'max_tokens') {
        throw new Error(
          'Anthropic API output truncated at max_tokens after retry; diff is incomplete',
        );
      }
    }
    return stripDiffFences(result.text);
  }

  async #callMessages(
    systemPrompt: string,
    userContent: string,
    opts: { maxTokens?: number; extraSystem?: string[] } = {},
  ): Promise<string> {
    return (await this.#request(systemPrompt, userContent, opts)).text;
  }

  /**
   * Shared internal caller: sends a single-turn chat message with a cached
   * system prompt and returns the concatenated text blocks plus stop_reason.
   * Non-text blocks (thinking etc.) are ignored but their types are logged.
   */
  async #request(
    systemPrompt: string,
    userContent: string,
    opts: { maxTokens?: number; extraSystem?: string[] } = {},
  ): Promise<{ text: string; stopReason: string | undefined }> {
    const body = {
      model: this.model,
      max_tokens: opts.maxTokens ?? 512,
      system: [
        {
          type: 'text',
          text: systemPrompt,
          cache_control: { type: 'ephemeral' },
        },
        ...(opts.extraSystem ?? []).map((text) => ({
          type: 'text',
          text,
          cache_control: { type: 'ephemeral' },
        })),
      ],
      messages: [
        {
          role: 'user',
          content: userContent,
        },
      ],
    };

    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-beta': 'prompt-caching-2024-07-31',
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const text = await response.text().catch(() => '(no body)');
      throw new Error(
        `Anthropic API error: ${response.status} ${response.statusText} — ${text}`,
      );
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data = (await response.json()) as Record<string, any>;

    const stopReason = data['stop_reason'] as string | undefined;
    const content = (data['content'] ?? []) as Array<Record<string, unknown>>;
    const blockTypes = content.map((b) => String(b?.['type'])).join(',');
    // One log line per call with all token counts (tech steering)
    const usage = (data['usage'] ?? {}) as Record<string, number | undefined>;
    console.log(
      `[anthropic] model=${this.model}` +
      ` input_tokens=${usage['input_tokens'] ?? 0}` +
      ` output_tokens=${usage['output_tokens'] ?? 0}` +
      ` cache_creation_input_tokens=${usage['cache_creation_input_tokens'] ?? 0}` +
      ` cache_read_input_tokens=${usage['cache_read_input_tokens'] ?? 0}` +
      ` stop_reason=${stopReason ?? 'unknown'} content_blocks=[${blockTypes}]`,
    );

    reportLlmUsage({
      inputTokens: usage['input_tokens'] ?? 0,
      outputTokens: usage['output_tokens'] ?? 0,
      cacheCreationInputTokens: usage['cache_creation_input_tokens'] ?? 0,
      cacheReadInputTokens: usage['cache_read_input_tokens'] ?? 0,
    });

    if (stopReason === 'max_tokens') {
      console.warn(
        `[anthropic] model=${this.model} stopped at max_tokens=${body.max_tokens}; output may be truncated`,
      );
    }

    const text = content
      .filter((b) => b?.['type'] === 'text' && typeof b['text'] === 'string')
      .map((b) => b['text'] as string)
      .join('');

    if (!text) {
      throw new Error(
        `Anthropic API returned no text content (stop_reason=${stopReason ?? 'unknown'}, blocks=[${blockTypes}])`,
      );
    }

    return { text, stopReason };
  }
}
