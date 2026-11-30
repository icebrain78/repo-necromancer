import type { FixDiffContext } from './types.js';

/** Stable system prompt for fix-diff generation (cached on Anthropic). */
export const FIX_DIFF_SYSTEM_PROMPT =
  'You repair broken Node.js repositories. ' +
  'Given failing build/test output, relevant files, autopsy findings and previously tried diffs, ' +
  'reply with a single unified diff that can be applied with `git apply`. ' +
  'Output only the diff, with no commentary or code fences. ' +
  'Do not repeat a diff from the history. ' +
  'If you cannot propose a fix, reply with an empty message.';

/** Stable-per-repo findings block (second cached block on Anthropic). */
export function buildFindingsBlock(context: FixDiffContext): string {
  return `autopsyFindings:\n${JSON.stringify(context.findings)}`;
}

/** Variable part of the prompt: failing output, files and history. */
export function buildFixDiffUserContent(context: FixDiffContext): string {
  return JSON.stringify({
    failingOutput: context.failingOutput,
    relevantFiles: context.relevantFiles,
    history: context.history,
  });
}

/** Strips a surrounding markdown code fence if the model added one. */
export function stripDiffFences(text: string): string {
  const m = /^\s*```[a-z]*\n([\s\S]*?)\n?```\s*$/.exec(text);
  return m ? m[1]! : text;
}
