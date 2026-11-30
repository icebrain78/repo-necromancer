import { describe, it, expect, vi, afterEach } from 'vitest';
import { AnthropicProvider } from '../../llm/anthropic-provider.js';
import { NARRATIVE_SYSTEM_PROMPT } from '../../llm/narrative-prompt.js';
import { POLISH_SYSTEM_PROMPT } from '../../llm/polish-prompt.js';
import { FIX_DIFF_SYSTEM_PROMPT } from '../../llm/fix-diff-prompt.js';
import type { AutopsyReport } from '../../src/types.js';

const MIN_CHARS = 6000;
const prompts = {
  narrative: NARRATIVE_SYSTEM_PROMPT,
  polish: POLISH_SYSTEM_PROMPT,
  fixDiff: FIX_DIFF_SYSTEM_PROMPT,
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('cached system prompts', () => {
  for (const [name, prompt] of Object.entries(prompts)) {
    it(`${name} prompt is at least ${MIN_CHARS} characters`, () => {
      expect(prompt.length).toBeGreaterThanOrEqual(MIN_CHARS);
    });

    it(`${name} prompt has no per-repo placeholders`, () => {
      expect(prompt).not.toMatch(/\$\{|\{\{|\}\}|<%|%s|\bTODO\b|<repo|<owner/i);
    });
  }
});

function mockFetch() {
  const fetchMock = vi.fn(async () =>
    new Response(
      JSON.stringify({
        content: [{ type: 'text', text: 'ok' }],
        usage: {
          input_tokens: 11,
          output_tokens: 22,
          cache_creation_input_tokens: 33,
          cache_read_input_tokens: 44,
        },
      }),
      { status: 200 },
    ),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function sentBody(fetchMock: ReturnType<typeof mockFetch>) {
  const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1];
  return JSON.parse(init.body as string);
}

describe('AnthropicProvider request', () => {
  const provider = new AnthropicProvider({ anthropicApiKey: 'k', anthropicModel: 'm' });
  const report: AutopsyReport = {
    owner: 'o', name: 'secret-repo-name', generatedAt: '2020-01-01T00:00:00Z',
    findings: [], causeOfDeath: null, narrative: '', truncatedDepCount: 0,
  };

  it('narrative: cache_control on the system block, repo data only in the user message', async () => {
    const f = mockFetch();
    await provider.generateNarrative(report);
    const body = sentBody(f);
    expect(body.system[0].cache_control).toEqual({ type: 'ephemeral' });
    expect(body.system[0].text).toBe(NARRATIVE_SYSTEM_PROMPT);
    expect(JSON.stringify(body.system)).not.toContain('secret-repo-name');
    expect(body.messages[0].role).toBe('user');
  });

  it('polish: cache_control on the system block, repo data only in the user message', async () => {
    const f = mockFetch();
    await provider.polishProductSummary('raw text', 'repo-xyz', 'desc-xyz');
    const body = sentBody(f);
    expect(body.system[0].cache_control).toEqual({ type: 'ephemeral' });
    expect(body.system[0].text).toBe(POLISH_SYSTEM_PROMPT);
    expect(JSON.stringify(body.system)).not.toContain('repo-xyz');
    expect(body.messages[0].content).toContain('repo-xyz');
  });

  it('fix diff: cache_control on the system block, failing output only in the user message', async () => {
    const f = mockFetch();
    await provider.generateFixDiff({
      failingOutput: 'BOOM-unique-failure', relevantFiles: {}, findings: [], history: [],
    });
    const body = sentBody(f);
    expect(body.system[0].cache_control).toEqual({ type: 'ephemeral' });
    expect(body.system[0].text).toBe(FIX_DIFF_SYSTEM_PROMPT);
    expect(JSON.stringify(body.system)).not.toContain('BOOM-unique-failure');
    expect(body.messages[0].content).toContain('BOOM-unique-failure');
  });

  it('logs all four token counts on one line', async () => {
    mockFetch();
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await provider.generateNarrative(report);
    expect(log).toHaveBeenCalledTimes(1);
    const line = String(log.mock.calls[0]![0]);
    expect(line).toContain('input_tokens=11');
    expect(line).toContain('output_tokens=22');
    expect(line).toContain('cache_creation_input_tokens=33');
    expect(line).toContain('cache_read_input_tokens=44');
    expect(line).not.toContain('\n');
  });

  it('narrative: sends max_tokens 1024 and a 3-to-5 sentence rule', async () => {
    const f = mockFetch();
    await provider.generateNarrative(report);
    expect(sentBody(f).max_tokens).toBe(1024);
    expect(NARRATIVE_SYSTEM_PROMPT).toMatch(/3 to 5 sentences/);
  });

  it('warns on stop_reason max_tokens and still returns the text', async () => {
    vi.stubGlobal('fetch', vi.fn(async () =>
      new Response(JSON.stringify({
        content: [{ type: 'text', text: 'cut off' }],
        stop_reason: 'max_tokens',
        usage: {},
      }), { status: 200 })));
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(provider.generateNarrative(report)).resolves.toBe('cut off');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('does not warn on a normal stop', async () => {
    mockFetch();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await provider.generateNarrative(report);
    expect(warn).not.toHaveBeenCalled();
  });
});
