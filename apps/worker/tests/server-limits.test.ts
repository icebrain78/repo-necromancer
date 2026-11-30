import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import type http from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AutopsyReport } from '@repo-necromancer/core/types';
import { createServer, defaultDeps } from '../src/server.js';
import { UsageCounter } from '../src/usage-counter.js';

const report: AutopsyReport = {
  owner: 'nobody', name: 'nothing', generatedAt: '2026-01-01T00:00:00Z',
  findings: [], causeOfDeath: null, narrative: '', truncatedDepCount: 0,
};

let server: http.Server;
let base: string;
let workDir: string;

beforeEach(async () => {
  workDir = await mkdtemp(path.join(os.tmpdir(), 'necro-limits-test-'));
});
afterEach(async () => {
  server.closeAllConnections();
  await new Promise<void>((r) => server.close(() => r()));
  await rm(workDir, { recursive: true, force: true });
});

async function boot(usage: UsageCounter): Promise<void> {
  server = createServer({ workDir, replayMode: false, deps: defaultDeps(), usage });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
const post = (body: unknown): Promise<Response> =>
  fetch(`${base}/start`, { method: 'POST', body: JSON.stringify(body) });

describe('/start daily limits', () => {
  it('returns 429 with a daily-limit code when live runs are exhausted', async () => {
    const usage = new UsageCounter({ workDir, limits: { liveRunsPerDay: 1, llmCallsPerDay: 5 }, log: () => {} });
    usage.recordRun();
    await boot(usage);
    const res = await post({ repo: 'nobody/nothing', autopsyReport: report });
    expect(res.status).toBe(429);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body['code']).toBe('daily-limit');
    expect(String(body['error'])).toContain('recorded resurrection');
    expect(usage.snapshot().runs).toBe(1);
  });

  it('returns 429 when the LLM call budget is exhausted', async () => {
    const usage = new UsageCounter({ workDir, limits: { liveRunsPerDay: 5, llmCallsPerDay: 1 }, log: () => {} });
    usage.recordLlmCall();
    await boot(usage);
    expect((await post({ repo: 'nobody/nothing', autopsyReport: report })).status).toBe(429);
  });

  it('does not apply to replay requests (404 here only because no recording exists)', async () => {
    const usage = new UsageCounter({ workDir, limits: { liveRunsPerDay: 1, llmCallsPerDay: 1 }, log: () => {} });
    usage.recordRun();
    await boot(usage);
    expect((await post({ repo: 'nobody/nothing', replay: true })).status).toBe(404);
  });
});
