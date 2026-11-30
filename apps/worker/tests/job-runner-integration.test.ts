/**
 * Job runner integration tests with fake RepoCloner / SandboxRunner /
 * PatchApplier (Resurrect task 10). No Docker, no network, LLM_PROVIDER=none.
 *
 * These live in apps/worker (not packages/core) because `runJob` is worker code
 * and core must not depend on apps.
 */

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateFixDiff } from '@repo-necromancer/core/llm';
import type {
  AutopsyReport,
  PatchApplier,
  RepoCloner,
  ResurrectionEvent,
  ResurrectionResult,
  SandboxOpts,
  SandboxRunner,
  TestRunResult,
} from '@repo-necromancer/core/types';
import { runJob } from '../src/job-runner.js';
import type { JobDeps } from '../src/stages/types.js';

const report: AutopsyReport = {
  owner: 'o',
  name: 'n',
  generatedAt: '2026-01-01T00:00:00Z',
  findings: [],
  causeOfDeath: null,
  narrative: '',
  truncatedDepCount: 0,
};

const MOCHA_FAILING = '  2 passing\n  1 failing\n';
const failingRun: TestRunResult = {
  exitCode: 1,
  durationMs: 10,
  counts: { pass: 2, fail: 1 },
  outputTail: MOCHA_FAILING,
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
  async run(_opts: SandboxOpts): Promise<TestRunResult> {
    this.calls += 1;
    return this.respond(this.calls);
  }
}

class FakePatcher implements PatchApplier {
  applied: string[] = [];
  async check(): Promise<boolean> {
    return true;
  }
  async apply(_dir: string, diff: string): Promise<void> {
    this.applied.push(diff);
  }
}

async function collect(stream: AsyncIterable<ResurrectionEvent>): Promise<ResurrectionEvent[]> {
  const out: ResurrectionEvent[] = [];
  for await (const e of stream) out.push(e);
  return out;
}

function resultOf(events: ResurrectionEvent[]): ResurrectionResult {
  const last = events[events.length - 1]!;
  expect(last.stage).toBe('result');
  return last.data?.['result'] as ResurrectionResult;
}

let workDir: string;
let replayDir: string;

beforeEach(async () => {
  vi.stubEnv('LLM_PROVIDER', 'none');
  // Keep recordings out of the committed fixtures/replays directory.
  replayDir = await mkdtemp(path.join(os.tmpdir(), 'necro-job-replays-'));
  vi.stubEnv('REPLAY_DIR', replayDir);
  workDir = await mkdtemp(path.join(os.tmpdir(), 'necro-job-test-'));
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(workDir, { recursive: true, force: true });
  await rm(replayDir, { recursive: true, force: true });
});

function deps(sandbox: SandboxRunner, gen: JobDeps['generateFixDiff']): JobDeps {
  return { cloner: new FakeCloner(), sandbox, patcher: new FakePatcher(), generateFixDiff: gen };
}

describe('runJob integration (fakes)', () => {
  it('resurrects via a deterministic fix when the second run is green', async () => {
    const sandbox = new FakeSandbox((n) => (n === 1 ? failingRun : greenRun));
    const events = await collect(
      runJob(
        { jobId: 'job-1', repo: 'o/n', autopsyReport: report, workDir },
        deps(sandbox, generateFixDiff),
      ),
    );

    const stages = new Set(events.map((e) => e.stage));
    for (const s of ['clone', 'baseline', 'upgrade', 'result'] as const) {
      expect(stages.has(s), s).toBe(true);
    }
    expect(stages.has('fix-loop')).toBe(false);

    const result = resultOf(events);
    expect(result.status).toBe('resurrected');
    expect(result.baseline.counts).toEqual({ pass: 2, fail: 1 });
    expect(result.final.counts).toEqual({ pass: 3, fail: 0 });
    expect(result.fixes.length).toBeGreaterThan(0);
    expect(result.fixes[0]!.kind).toBe('deterministic');
    expect(sandbox.calls).toBeGreaterThanOrEqual(2);
  });

  it('reburies with the none provider: empty diff stops the loop at once', async () => {
    const sandbox = new FakeSandbox(() => failingRun);
    const events = await collect(
      runJob(
        { jobId: 'job-2', repo: 'o/n', autopsyReport: report, workDir },
        deps(sandbox, generateFixDiff),
      ),
    );
    const result = resultOf(events);
    expect(result.status).toBe('reburied');
    expect(result.stopReason).toBe('LLM returned no diff');
    expect(result.fixes.every((f) => f.kind === 'deterministic')).toBe(true);
  });

  it('reburies with stop reason "no progress" when patches never change the failure', async () => {
    const sandbox = new FakeSandbox(() => failingRun);
    let n = 0;
    const gen = vi.fn(async () => {
      n += 1;
      return `--- a/x${n}.txt\n+++ b/x${n}.txt\n@@ -0,0 +1 @@\n+${n}\n`;
    });
    const events = await collect(
      runJob({ jobId: 'job-3', repo: 'o/n', autopsyReport: report, workDir }, deps(sandbox, gen)),
    );
    const result = resultOf(events);
    expect(result.status).toBe('reburied');
    expect(result.stopReason).toBe('no progress');
    expect(gen).toHaveBeenCalled();
    expect(gen.mock.calls.length).toBeLessThanOrEqual(5);
    expect(result.fixes.some((f) => f.kind === 'llm')).toBe(true);
  });
});
