/**
 * Replay recording tests (demo-polish task 2). Temp REPLAY_DIR, fake runner,
 * no Docker, network or LLM.
 */

import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';
import * as fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateFixDiff } from '@repo-necromancer/core/llm';
import type {
  AutopsyReport,
  PatchApplier,
  RepoCloner,
  ResurrectionEvent,
  SandboxRunner,
  TestRunResult,
} from '@repo-necromancer/core/types';
import { runJob } from '../src/job-runner.js';
import { loadReplayEvents } from '../src/replay.js';
import { hasRecording, loadRecording, recordingFileName, writeRecording } from '../src/replay-recording.js';
import { createServer } from '../src/server.js';
import type { JobDeps } from '../src/stages/types.js';
import { isValidRepo } from '../src/validate-repo.js';

const report: AutopsyReport = {
  owner: 'o',
  name: 'n',
  generatedAt: '2026-01-01T00:00:00Z',
  findings: [],
  causeOfDeath: null,
  narrative: '',
  truncatedDepCount: 0,
};

const failingRun: TestRunResult = {
  exitCode: 1,
  durationMs: 10,
  counts: { pass: 2, fail: 1 },
  outputTail: '  2 passing\n  1 failing\n',
};
const greenRun: TestRunResult = {
  exitCode: 0,
  durationMs: 10,
  counts: { pass: 3, fail: 0 },
  outputTail: '  3 passing\n',
};

class FakeCloner implements RepoCloner {
  async clone(_repo: string, destDir: string): Promise<void> {
    await mkdir(destDir, { recursive: true });
    await writeFile(
      path.join(destDir, 'package.json'),
      `${JSON.stringify({ name: 'dead', scripts: { test: 'mocha' } }, null, 2)}\n`,
    );
  }
}

class FakeSandbox implements SandboxRunner {
  calls = 0;
  constructor(private readonly respond: (call: number) => TestRunResult) {}
  async run(): Promise<TestRunResult> {
    this.calls += 1;
    return this.respond(this.calls);
  }
}

class FakePatcher implements PatchApplier {
  async check(): Promise<boolean> {
    return true;
  }
  async apply(): Promise<void> {}
}

function deps(sandbox: SandboxRunner): JobDeps {
  return { cloner: new FakeCloner(), sandbox, patcher: new FakePatcher(), generateFixDiff };
}

async function collect(stream: AsyncIterable<ResurrectionEvent>): Promise<ResurrectionEvent[]> {
  const out: ResurrectionEvent[] = [];
  for await (const e of stream) out.push(e);
  return out;
}

let workDir: string;
let replayDir: string;

beforeEach(async () => {
  vi.stubEnv('LLM_PROVIDER', 'none');
  workDir = await mkdtemp(path.join(os.tmpdir(), 'necro-rec-work-'));
  replayDir = await mkdtemp(path.join(os.tmpdir(), 'necro-rec-replay-'));
  vi.stubEnv('REPLAY_DIR', replayDir);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await rm(workDir, { recursive: true, force: true });
  await rm(replayDir, { recursive: true, force: true });
});

describe('recording file name', () => {
  it('uses owner__name.json and always stays inside the replay dir', () => {
    expect(recordingFileName('a/b')).toBe('a__b.json');
    const seg = fc.stringMatching(/^[a-zA-Z0-9_.-]{1,12}$/);
    fc.assert(
      fc.property(seg, seg, (owner, name) => {
        const repo = `${owner}/${name}`;
        if (!isValidRepo(repo)) {
          expect(() => recordingFileName(repo)).toThrow();
          return;
        }
        const file = recordingFileName(repo);
        const resolved = path.resolve(replayDir, file);
        expect(path.dirname(resolved)).toBe(path.resolve(replayDir));
        expect(file).not.toMatch(/[\\/]/);
      }),
    );
  });

  it('rejects traversal attempts', () => {
    for (const bad of ['../x', 'a/..', '../../etc/passwd', 'a/b/c', '']) {
      expect(() => recordingFileName(bad), bad).toThrow();
    }
  });
});

describe('job runner recording', () => {
  it('writes a recording when the job is resurrected', async () => {
    const sandbox = new FakeSandbox((n) => (n === 1 ? failingRun : greenRun));
    const events = await collect(
      runJob({ jobId: 'rec-1', repo: 'o/n', autopsyReport: report, workDir }, deps(sandbox)),
    );
    expect(await readdir(replayDir)).toEqual(['o__n.json']);
    const rec = await loadRecording(replayDir, 'o/n');
    expect(rec).not.toBeNull();
    expect(rec!.repo).toBe('o/n');
    expect(rec!.events).toEqual(events);
    expect(rec!.result['status']).toBe('resurrected');
    expect(await hasRecording(replayDir, 'o/n')).toBe(true);
    // The recording feeds the existing replay path.
    expect(await loadReplayEvents('o/n', replayDir)).toEqual(events);
  });

  it('writes nothing when the job is reburied', async () => {
    const sandbox = new FakeSandbox(() => failingRun);
    await collect(runJob({ jobId: 'rec-2', repo: 'o/n', autopsyReport: report, workDir }, deps(sandbox)));
    expect(await readdir(replayDir)).toEqual([]);
    expect(await hasRecording(replayDir, 'o/n')).toBe(false);
  });

  it('logs and swallows a write failure without failing the job', async () => {
    // A regular file where the replay dir should be makes mkdir fail.
    const blocker = path.join(workDir, 'blocker');
    await writeFile(blocker, 'x');
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const sandbox = new FakeSandbox((n) => (n === 1 ? failingRun : greenRun));
    const events = await collect(
      runJob(
        { jobId: 'rec-4', repo: 'o/n', autopsyReport: report, workDir, replayDir: path.join(blocker, 'sub') },
        deps(sandbox),
      ),
    );
    const last = events[events.length - 1]!;
    expect(last.stage).toBe('result');
    expect((last.data?.['result'] as { status: string }).status).toBe('resurrected');
    expect(err.mock.calls.some((c) => String(c[0]).includes('writing recording failed'))).toBe(true);
  });
});

describe('recording files', () => {
  it('writes atomically and leaves no temp file', async () => {
    const recording = {
      repo: 'a/b',
      recordedAt: '2026-01-01T00:00:00.000Z',
      events: [
        { jobId: 'j', repo: 'a/b', stage: 'clone' as const, message: 'm', timestamp: '2026-01-01T00:00:00.000Z' },
      ],
      result: { repo: 'a/b', status: 'resurrected' },
    };
    await writeRecording(replayDir, recording);
    expect(await readdir(replayDir)).toEqual(['a__b.json']);
    expect(JSON.parse(await readFile(path.join(replayDir, 'a__b.json'), 'utf8'))).toEqual(recording);
  });

  it('treats malformed files as no recording', async () => {
    await writeFile(path.join(replayDir, 'a__b.json'), '{not json');
    expect(await loadRecording(replayDir, 'a/b')).toBeNull();
    await writeFile(path.join(replayDir, 'a__b.json'), JSON.stringify({ repo: 'a/b' }));
    expect(await hasRecording(replayDir, 'a/b')).toBe(false);
    expect(await loadReplayEvents('a/b', replayDir)).toBeNull();
  });

  it('ignores legacy .jsonl logs and synthesized recordings', async () => {
    const e = { jobId: 'j', repo: 'a/b', stage: 'clone', message: 'm', timestamp: '2026-01-01T00:00:00Z' };
    await writeFile(path.join(replayDir, 'a-b.jsonl'), `${JSON.stringify(e)}\n`);
    expect(await loadReplayEvents('a/b', replayDir)).toBeNull();
    const fake = { repo: 'a/b', recordedAt: '2026-01-01T00:00:00Z', events: [{ ...e, data: { synthesized: true } }], result: {} };
    await writeFile(path.join(replayDir, 'a__b.json'), JSON.stringify(fake));
    expect(await loadRecording(replayDir, 'a/b')).toBeNull();
    expect(await loadReplayEvents('a/b', replayDir)).toBeNull();
  });
});

describe('GET /recordings/:owner/:name and replay start', () => {
  let server: http.Server;
  let base: string;

  beforeEach(async () => {
    server = createServer({ workDir, replayMode: false, replayDir, replayMaxMs: 100, deps: deps(new FakeSandbox(() => failingRun)) });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()));
  });

  it('returns 404 without a recording, 200 with one, 400 for a bad repo', async () => {
    expect((await fetch(`${base}/recordings/a/b`)).status).toBe(404);
    const e = { jobId: 'j', repo: 'a/b', stage: 'clone' as const, message: 'm', timestamp: '2026-01-01T00:00:00.000Z' };
    await writeRecording(replayDir, {
      repo: 'a/b',
      recordedAt: '2026-01-01T00:00:00.000Z',
      events: [e],
      result: { repo: 'a/b', status: 'resurrected', nodeVersion: '22.1.0', npmVersion: '10.9.9' },
    });
    const ok = await fetch(`${base}/recordings/a/b`);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({
      repo: 'a/b',
      recorded: true,
      recordedAt: '2026-01-01T00:00:00.000Z',
      nodeVersion: '22.1.0',
      npmVersion: '10.9.9',
    });
    expect((await fetch(`${base}/recordings/a/b%20c`)).status).toBe(400);
  });

  it('replays a recording on request without an autopsy report', async () => {
    const miss = await fetch(`${base}/start`, { method: 'POST', body: JSON.stringify({ repo: 'a/b', replay: true }) });
    expect(miss.status).toBe(404);
    const events = [
      { jobId: 'j', repo: 'a/b', stage: 'clone' as const, message: 'm', timestamp: '2026-01-01T00:00:00.000Z' },
      {
        jobId: 'j',
        repo: 'a/b',
        stage: 'result' as const,
        message: 'It lives!',
        timestamp: '2026-01-01T00:00:01.000Z',
        data: { state: 'done', result: { status: 'resurrected' } },
      },
    ];
    await writeRecording(replayDir, { repo: 'a/b', recordedAt: '2026-01-01T00:00:00.000Z', events, result: { status: 'resurrected' } });
    const res = await fetch(`${base}/start`, { method: 'POST', body: JSON.stringify({ repo: 'a/b', replay: true }) });
    expect(res.status).toBe(202);
    const { jobId } = (await res.json()) as { jobId: string };
    const stream = await (await fetch(`${base}/events/${jobId}`)).text();
    const got = stream
      .split('\n\n')
      .filter((f) => f.startsWith('data: '))
      .map((f) => JSON.parse(f.slice(6)) as ResurrectionEvent);
    expect(got.map((g) => g.message)).toEqual(['m', 'It lives!']);
    expect(got.every((g) => g.jobId === jobId)).toBe(true);
  });
});
