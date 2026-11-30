import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import type http from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AutopsyReport, ResurrectionEvent } from '@repo-necromancer/core/types';
import { createServer, defaultDeps } from '../src/server.js';
import { loadReplayEvents, replayFileName, resolveReplayDir } from '../src/replay.js';

const report: AutopsyReport = {
  owner: 'tslide',
  name: 'tslide',
  generatedAt: '2026-01-01T00:00:00Z',
  findings: [],
  causeOfDeath: null,
  narrative: '',
  truncatedDepCount: 0,
};

let server: http.Server;
let base: string;
let workDir: string;

async function boot(replayMode: boolean): Promise<void> {
  workDir = await mkdtemp(path.join(os.tmpdir(), 'necro-server-test-'));
  server = createServer({ workDir, replayMode, replayMaxMs: 100, deps: defaultDeps() });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const post = (body: unknown): Promise<Response> =>
  fetch(`${base}/start`, { method: 'POST', body: JSON.stringify(body) });

describe('replay fixtures', () => {
  it('ships a parsable log per demo repo ending in a result event', async () => {
    for (const repo of ['juampi92/auto-updater', 'kevva/brightness-cli', 'tslide/tslide']) {
      const events = await loadReplayEvents(repo, resolveReplayDir());
      expect(events, repo).not.toBeNull();
      const last = events![events!.length - 1]!;
      expect(last.stage).toBe('result');
      expect(last.data?.['result']).toBeDefined();
    }
  });

  it('returns null when no log exists', async () => {
    expect(await loadReplayEvents('nobody/nothing', resolveReplayDir())).toBeNull();
  });

  it('maps owner/name to a file name', () => {
    expect(replayFileName('a/b')).toBe('a-b.jsonl');
  });
});

describe('worker HTTP server (replay mode)', () => {
  beforeEach(async () => {
    await boot(true);
  });

  afterEach(async () => {
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
    await rm(workDir, { recursive: true, force: true });
  });

  it('rejects invalid repos with 400 on every endpoint', async () => {
    expect((await post({ repo: '../etc', autopsyReport: report })).status).toBe(400);
    expect((await post({ repo: 'tslide/tslide' })).status).toBe(400);
    const id = '11111111-1111-4111-8111-111111111111';
    expect((await fetch(`${base}/events/${id}?repo=bad`)).status).toBe(400);
    expect((await fetch(`${base}/result/${id}?repo=a/b/c`)).status).toBe(400);
    expect((await fetch(`${base}/events/not-a-uuid`)).status).toBe(400);
    expect((await fetch(`${base}/result/${id}`)).status).toBe(404);
  });

  it('starts a replay, streams SSE events and serves the result', async () => {
    const res = await post({ repo: 'tslide/tslide', autopsyReport: report });
    expect(res.status).toBe(202);
    const { jobId } = (await res.json()) as { jobId: string };

    const sse = await fetch(`${base}/events/${jobId}`);
    expect(sse.headers.get('content-type')).toBe('text/event-stream');
    const text = await sse.text();
    const events = text
      .split('\n\n')
      .filter((c) => c.startsWith('data: '))
      .map((c) => JSON.parse(c.slice(6)) as ResurrectionEvent);
    expect(events.length).toBeGreaterThan(3);
    expect(events.every((e) => e.jobId === jobId)).toBe(true);
    expect(events[events.length - 1]?.stage).toBe('result');

    const result = await fetch(`${base}/result/${jobId}`);
    expect(result.status).toBe(200);
    expect(((await result.json()) as { status: string }).status).toBe('resurrected');
  });
});
