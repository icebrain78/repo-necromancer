import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { AnthropicProvider } from '../../llm/anthropic-provider.js';
import type { FixDiffContext } from '../../llm/types.js';

const usage = {
  input_tokens: 1,
  output_tokens: 2,
  cache_creation_input_tokens: 3,
  cache_read_input_tokens: 4,
};
const DIFF = '--- a/package.json\n+++ b/package.json\n@@ -1 +1 @@\n-a\n+b\n';

function reply(content: unknown[], stop_reason = 'end_turn') {
  return new Response(JSON.stringify({ content, stop_reason, usage }), { status: 200 });
}
function mock(...responses: Response[]) {
  const f = vi.fn();
  for (const r of responses) f.mockResolvedValueOnce(r);
  vi.stubGlobal('fetch', f);
  return f;
}
const body = (f: ReturnType<typeof vi.fn>, i: number) =>
  JSON.parse((f.mock.calls[i]![1] as RequestInit).body as string);

const ctx = {
  failingOutput: 'boom',
  relevantFiles: { 'package.json': '{}' },
  history: [],
  findings: [],
} as unknown as FixDiffContext;

const provider = new AnthropicProvider({ anthropicApiKey: 'k', anthropicModel: 'm' });
let log: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  log = vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('AnthropicProvider.generateFixDiff', () => {
  it('accepts thinking + text blocks and logs types and stop_reason', async () => {
    const f = mock(reply([{ type: 'thinking', thinking: 'hm' }, { type: 'text', text: DIFF }]));
    expect(await provider.generateFixDiff(ctx)).toBe(DIFF);
    const lines = log.mock.calls.map((c) => String(c[0]));
    expect(lines.some((l) => l.includes('stop_reason=end_turn') && l.includes('thinking,text'))).toBe(true);
    expect(lines.some((l) => l.includes('cache_read_input_tokens=4'))).toBe(true);
    const b = body(f, 0);
    expect(b.max_tokens).toBe(16000);
    expect(b.system[0].cache_control).toEqual({ type: 'ephemeral' });
    expect(b.messages[0].content).toMatch(/unified diff only/);
  });

  it('retries once with a 3-file limit after max_tokens', async () => {
    const f = mock(
      reply([{ type: 'text', text: '--- a/x\n+++ b/x\n@@' }], 'max_tokens'),
      reply([{ type: 'text', text: DIFF }]),
    );
    expect(await provider.generateFixDiff(ctx)).toBe(DIFF);
    expect(f).toHaveBeenCalledTimes(2);
    expect(body(f, 0).messages[0].content).not.toMatch(/at most 3 files/);
    expect(body(f, 1).messages[0].content).toMatch(/at most 3 files/);
  });

  it('throws when the retry is also truncated', async () => {
    const f = mock(
      reply([{ type: 'text', text: 'a' }], 'max_tokens'),
      reply([{ type: 'text', text: 'b' }], 'max_tokens'),
    );
    await expect(provider.generateFixDiff(ctx)).rejects.toThrow(/truncated/);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('errors with diagnostics when max_tokens was spent on thinking with no text', async () => {
    mock(reply([{ type: 'thinking', thinking: 'long' }], 'max_tokens'));
    await expect(provider.generateFixDiff(ctx)).rejects.toThrow(
      /no text content \(stop_reason=max_tokens, blocks=\[thinking\]\)/,
    );
  });

  it('throws when there is no text block', async () => {
    mock(reply([{ type: 'thinking', thinking: 'x' }]));
    await expect(provider.generateFixDiff(ctx)).rejects.toThrow(/no text content/);
  });
});
