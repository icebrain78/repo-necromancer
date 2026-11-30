import { describe, it, expect, vi, afterEach } from 'vitest';
import { LocalProvider } from '../../llm/local-provider.js';
import type { AutopsyReport } from '../../src/types.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const report: AutopsyReport = {
  owner: 'o', name: 'n', generatedAt: '2020-01-01T00:00:00Z',
  findings: [], causeOfDeath: null, narrative: '', truncatedDepCount: 0,
};
const provider = new LocalProvider({ localBaseUrl: 'http://localhost:11434', localModel: 'm' });

function stub(finish: string) {
  const f = vi.fn(async () =>
    new Response(JSON.stringify({
      choices: [{ message: { content: 'text' }, finish_reason: finish }],
    }), { status: 200 }));
  vi.stubGlobal('fetch', f);
  return f;
}

describe('LocalProvider narrative', () => {
  it('sends max_tokens 1024', async () => {
    const f = stub('stop');
    await provider.generateNarrative(report);
    const init = (f.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(JSON.parse(init.body as string).max_tokens).toBe(1024);
  });

  it('warns on finish_reason length and still returns the text', async () => {
    stub('length');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(provider.generateNarrative(report)).resolves.toBe('text');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('does not warn on a normal stop', async () => {
    stub('stop');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await provider.generateNarrative(report);
    expect(warn).not.toHaveBeenCalled();
  });
});
