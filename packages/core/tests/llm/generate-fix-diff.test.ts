import { describe, it, expect, vi, afterEach } from 'vitest';
import { generateFixDiff } from '../../llm/index.js';
import { NoneProvider } from '../../llm/none-provider.js';
import type { FixDiffContext } from '../../llm/types.js';

const context: FixDiffContext = {
  failingOutput: '1 failing',
  relevantFiles: { 'package.json': '{}', '.env': 'TOKEN=abc' },
  findings: [],
  history: [],
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('generateFixDiff', () => {
  it('returns "" with LLM_PROVIDER=none and makes no network call', async () => {
    vi.stubEnv('LLM_PROVIDER', 'none');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await generateFixDiff(context)).toBe('');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('NoneProvider returns ""', async () => {
    expect(await new NoneProvider().generateFixDiff(context)).toBe('');
  });

  it('returns "" when the provider is unset', async () => {
    vi.stubEnv('LLM_PROVIDER', '');
    delete process.env['LLM_PROVIDER'];
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await generateFixDiff(context)).toBe('');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('falls back to "" when a real provider fails', async () => {
    vi.stubEnv('LLM_PROVIDER', 'local');
    vi.stubEnv('LOCAL_LLM_BASE_URL', 'http://llm.invalid');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('down')));
    expect(await generateFixDiff(context)).toBe('');
  });

  it('sends secret-filtered files to the local provider', async () => {
    vi.stubEnv('LLM_PROVIDER', 'local');
    vi.stubEnv('LOCAL_LLM_BASE_URL', 'http://llm.invalid');
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: '--- a\n+++ b\n' } }] }),
    });
    vi.stubGlobal('fetch', fetchMock);
    expect(await generateFixDiff(context)).toBe('--- a\n+++ b\n');
    const body = JSON.stringify(fetchMock.mock.calls[0]![1]);
    expect(body).not.toContain('TOKEN=abc');
    expect(body).toContain('package.json');
  });

  it('marks both system blocks cacheable and logs cache tokens on anthropic', async () => {
    vi.stubEnv('LLM_PROVIDER', 'anthropic');
    vi.stubEnv('ANTHROPIC_API_KEY', 'test-key');
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        content: [{ type: 'text', text: 'diff' }],
        usage: { cache_creation_input_tokens: 5, cache_read_input_tokens: 7 },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);
    expect(await generateFixDiff(context)).toBe('diff');
    const sent = JSON.parse(fetchMock.mock.calls[0]![1].body as string) as {
      system: Array<{ cache_control?: { type: string } }>;
    };
    expect(sent.system).toHaveLength(2);
    expect(sent.system.every((b) => b.cache_control?.type === 'ephemeral')).toBe(true);
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining('cache_creation_input_tokens=5 cache_read_input_tokens=7'),
    );
  });
});
