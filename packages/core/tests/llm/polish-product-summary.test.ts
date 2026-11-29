/**
 * Tests for the LLM product-summary polish pass (soul-restore task 5,
 * REQ-S5.1–S5.3, REQ-S7.3).
 *
 * All tests run with `LLM_PROVIDER=none` (the default and test
 * configuration) and with every network call mocked: no provider ever
 * reaches a real endpoint.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import * as fc from 'fast-check';
import { polishProductSummary } from '../../llm/index.js';
import { NoneProvider } from '../../llm/none-provider.js';

// ── Test environment: LLM_PROVIDER=none, network fully mocked ───────────────

const savedEnv: Record<string, string | undefined> = {};

function setEnv(key: string, value: string | undefined): void {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}

let fetchCalls: unknown[][];

beforeAll(() => {
  for (const key of ['LLM_PROVIDER', 'ANTHROPIC_API_KEY', 'LOCAL_LLM_BASE_URL', 'LOCAL_LLM_MODEL']) {
    savedEnv[key] = process.env[key];
  }
});

afterAll(() => {
  for (const [key, value] of Object.entries(savedEnv)) {
    setEnv(key, value);
  }
  vi.unstubAllGlobals();
});

beforeEach(() => {
  setEnv('LLM_PROVIDER', 'none');
  // Every test mocks the network; a real call would be caught by this
  // throwing mock and fail the test.
  fetchCalls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((...args: unknown[]) => {
      fetchCalls.push(args);
      throw new Error('unexpected network call in test');
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// ── none-provider: output equals input ──────────────────────────────────────

describe('polishProductSummary – LLM_PROVIDER=none', () => {
  it('returns the raw summary unchanged', async () => {
    const raw = 'my-app — a fast task runner. Keywords: cli, tasks.';
    const result = await polishProductSummary(raw, 'my-app', 'a fast task runner');
    expect(result).toBe(raw);
  });

  it('returns the raw summary unchanged even when repoName and description differ', async () => {
    const raw = 'TODO: no README or description found — describe the product here.';
    const result = await polishProductSummary(raw, 'other-repo', 'unrelated description');
    expect(result).toBe(raw);
  });

  it('preserves the TODO placeholder verbatim', async () => {
    const raw = 'TODO: no README or description found — describe the product here.';
    const result = await polishProductSummary(raw, 'dead-repo', '');
    expect(result).toBe('TODO: no README or description found — describe the product here.');
  });

  it('handles the empty string', async () => {
    const result = await polishProductSummary('', 'repo', 'desc');
    expect(result).toBe('');
  });
});

// ── Property: output === input for arbitrary strings ─────────────────────────

describe('polishProductSummary – property tests (none provider)', () => {
  it('for any raw summary, output equals input', async () => {
    const rawArb = fc.string({ maxLength: 600 });
    const repoArb = fc.string({ minLength: 1, maxLength: 40 });
    const descArb = fc.string({ maxLength: 200 });
    await fc.assert(
      fc.asyncProperty(rawArb, repoArb, descArb, async (raw, repo, desc) => {
        const out = await polishProductSummary(raw, repo, desc);
        return out === raw;
      }),
      { numRuns: 50 },
    );
  });
});

// ── No network calls with the none provider ─────────────────────────────────

describe('polishProductSummary – no network with none provider', () => {
  it('makes zero fetch calls', async () => {
    await polishProductSummary('summary text', 'repo', 'description');
    expect(fetchCalls.length).toBe(0);
  });

  it('NoneProvider.polishProductSummary makes zero fetch calls', async () => {
    const provider = new NoneProvider();
    await provider.polishProductSummary('summary', 'repo', 'desc');
    expect(fetchCalls.length).toBe(0);
  });
});

// ── Fallback: provider failure returns rawSummary (REQ-S5.2) ────────────────
// The network is still mocked (fetch rejects); no real call is made.

describe('polishProductSummary – fallback on provider failure', () => {
  it('returns the raw summary when the local provider call fails', async () => {
    setEnv('LLM_PROVIDER', 'local');
    setEnv('LOCAL_LLM_BASE_URL', 'http://127.0.0.1:9');
    setEnv('LOCAL_LLM_MODEL', 'test-model');

    const raw = 'deterministic summary — must survive LLM failure.';
    const result = await polishProductSummary(raw, 'repo', 'description');

    expect(result).toBe(raw);
    expect(fetchCalls.length).toBeGreaterThan(0); // the call was attempted (mocked)
  });

  it('returns the raw summary when the anthropic provider call fails', async () => {
    setEnv('LLM_PROVIDER', 'anthropic');
    setEnv('ANTHROPIC_API_KEY', 'test-key');

    const raw = 'deterministic summary — must survive LLM failure.';
    const result = await polishProductSummary(raw, 'repo', 'description');

    expect(result).toBe(raw);
  });

  it('returns the raw summary when config is incomplete (no API key)', async () => {
    setEnv('LLM_PROVIDER', 'anthropic');
    setEnv('ANTHROPIC_API_KEY', undefined);

    const raw = 'summary without credentials.';
    const result = await polishProductSummary(raw, 'repo', 'description');

    expect(result).toBe(raw);
    expect(fetchCalls.length).toBe(0); // provider construction failed before any call
  });
});
