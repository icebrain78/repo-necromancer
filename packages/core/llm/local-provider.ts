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

/**
 * LLM provider that calls a locally-hosted OpenAI-compatible chat completions
 * endpoint (e.g. Ollama). The base URL is read from `LOCAL_LLM_BASE_URL` and
 * the model name from `LOCAL_LLM_MODEL`.
 *
 * Throws on any network or response error; `generateNarrative` /
 * `polishProductSummary` in `index.ts` catches the error and falls back to
 * the none-provider.
 */
export class LocalProvider implements LlmProvider {
  private readonly baseUrl: string;
  private readonly model: string;

  constructor(config: Pick<LlmConfig, 'localBaseUrl' | 'localModel'>) {
    if (!config.localBaseUrl) {
      throw new Error('LocalProvider: localBaseUrl is required');
    }
    this.baseUrl = config.localBaseUrl.replace(/\/$/, '');
    this.model = config.localModel ?? 'llama3';
  }

  async generateNarrative(report: AutopsyReport): Promise<string> {
    const userContent = JSON.stringify({
      causeOfDeath: report.causeOfDeath,
      findings: report.findings,
    });

    return this.#callChat(NARRATIVE_SYSTEM_PROMPT, userContent, NARRATIVE_MAX_TOKENS);
  }

  /**
   * Rewrites the product summary paragraph on the local OpenAI-compatible
   * endpoint (REQ-S5.1). Receives only the raw summary, repo name and
   * description — never secrets (REQ-S6.3).
   */
  async polishProductSummary(
    rawSummary: string,
    repoName: string,
    description: string,
  ): Promise<string> {
    const userContent =
      `${rawSummary}\nRepository: ${repoName}\nDescription: ${description}`;

    return this.#callChat(POLISH_SYSTEM_PROMPT, userContent);
  }

  /** Requests a unified diff from the OpenAI-compatible endpoint. */
  async generateFixDiff(context: FixDiffContext): Promise<string> {
    const text = await this.#callChat(
      `${FIX_DIFF_SYSTEM_PROMPT}\n\n${buildFindingsBlock(context)}`,
      buildFixDiffUserContent(context),
      4096,
    );
    return stripDiffFences(text);
  }

  /**
   * Shared internal caller: single-turn chat completion against the
   * OpenAI-compatible endpoint.
   */
  async #callChat(
    systemPrompt: string,
    userContent: string,
    maxTokens = 512,
  ): Promise<string> {
    const body = {
      model: this.model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userContent },
      ],
      max_tokens: maxTokens,
      stream: false,
    };

    const response = await fetch(`${this.baseUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      const text = await response.text().catch(() => '(no body)');
      throw new Error(
        `Local LLM error: ${response.status} ${response.statusText} — ${text}`,
      );
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data = (await response.json()) as Record<string, any>;

    const choices = data['choices'] as Array<Record<string, unknown>> | undefined;
    const message = choices?.[0]?.['message'] as Record<string, unknown> | undefined;
    const text = message?.['content'] as string | undefined;

    if (choices?.[0]?.['finish_reason'] === 'length') {
      console.warn(
        `[local-llm] model=${this.model} stopped at max_tokens=${maxTokens}; output may be truncated`,
      );
    }

    if (!text) {
      throw new Error('Local LLM returned no content');
    }

    return text;
  }
}
