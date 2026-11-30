/**
 * Process-wide hook for LLM token usage. Providers call `reportLlmUsage` once
 * per billed request; the worker registers a listener to enforce daily budgets.
 */

export interface LlmUsage {
  inputTokens: number;
  outputTokens: number;
  cacheCreationInputTokens: number;
  cacheReadInputTokens: number;
}

type UsageListener = (usage: LlmUsage) => void;

let listener: UsageListener | null = null;

/** Registers the single usage listener (pass `null` to remove it). */
export function setLlmUsageListener(next: UsageListener | null): void {
  listener = next;
}

/** Notifies the listener; a throwing listener never breaks an LLM call. */
export function reportLlmUsage(usage: LlmUsage): void {
  if (listener === null) return;
  try {
    listener(usage);
  } catch (err) {
    console.error('[llm] usage listener failed:', err instanceof Error ? err.message : err);
  }
}
