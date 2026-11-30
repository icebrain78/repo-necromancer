import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  formatUsageSummary,
  limitsFromEnv,
  parsePositiveInt,
  UsageCounter,
  USAGE_FILE,
} from '../src/usage-counter.js';
import { resolveMaxFixIterations } from '../src/stages/fix-loop-stage.js';

let dir: string;
let nowMs: number;
let logs: string[];

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'usage-counter-'));
  nowMs = Date.parse('2026-10-31T12:00:00Z');
  logs = [];
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function make(limits = { liveRunsPerDay: 2, llmCallsPerDay: 3 }): UsageCounter {
  return new UsageCounter({ workDir: dir, limits, now: () => new Date(nowMs), log: (l) => logs.push(l) });
}

describe('UsageCounter', () => {
  it('allows live runs until the daily limit', () => {
    const c = make();
    expect(c.checkLive()).toBeNull();
    c.recordRun();
    expect(c.checkLive()).toBeNull();
    c.recordRun();
    expect(c.checkLive()).toBe('live-runs');
  });

  it('blocks live runs when the LLM budget is spent and stops LLM calls', () => {
    const c = make();
    for (let i = 0; i < 3; i++) c.recordLlmCall();
    expect(c.canCallLlm()).toBe(false);
    expect(c.checkLive()).toBe('llm-calls');
  });

  it('accumulates token counts', () => {
    const c = make();
    c.recordLlmCall({ inputTokens: 10, outputTokens: 5, cacheCreationInputTokens: 100, cacheReadInputTokens: 7 });
    c.recordLlmCall({ inputTokens: 1, outputTokens: 2 });
    expect(c.snapshot()).toMatchObject({
      llmCalls: 2,
      inputTokens: 11,
      outputTokens: 7,
      cacheCreationTokens: 100,
      cacheReadTokens: 7,
    });
  });

  it('persists across instances', () => {
    make().recordRun();
    expect(make().snapshot().runs).toBe(1);
    expect(JSON.parse(readFileSync(path.join(dir, USAGE_FILE), 'utf8')).runs).toBe(1);
  });

  it('keeps counting within the same UTC day, even at 23:59:59', () => {
    const c = make();
    c.recordRun();
    nowMs = Date.parse('2026-10-31T23:59:59.999Z');
    expect(c.snapshot().runs).toBe(1);
    expect(logs).toEqual([]);
  });

  it('resets at UTC midnight and logs the finished day once', () => {
    const c = make();
    c.recordRun();
    c.recordRun();
    c.recordLlmCall({ inputTokens: 4, outputTokens: 3, cacheCreationInputTokens: 2, cacheReadInputTokens: 1 });
    expect(c.checkLive()).toBe('live-runs');
    nowMs = Date.parse('2026-11-01T00:00:00Z');
    expect(c.checkLive()).toBeNull();
    expect(c.snapshot()).toMatchObject({ date: '2026-11-01', runs: 0, llmCalls: 0, inputTokens: 0 });
    expect(logs).toEqual([
      '[usage] 2026-10-31 runs=2 llm_calls=1 input_tokens=4 output_tokens=3 cache_creation_input_tokens=2 cache_read_input_tokens=1',
    ]);
    c.snapshot();
    expect(logs).toHaveLength(1);
  });

  it('rolls over on startup when the stored file is from an earlier day', () => {
    make().recordRun();
    nowMs = Date.parse('2026-11-03T08:00:00Z');
    const c = make();
    expect(c.snapshot()).toMatchObject({ date: '2026-11-03', runs: 0 });
    expect(logs).toHaveLength(1);
  });

  it('does not log days without activity', () => {
    const c = make();
    nowMs = Date.parse('2026-11-02T00:00:00Z');
    c.snapshot();
    expect(logs).toEqual([]);
  });

  it('starts fresh from a corrupt file', () => {
    writeFileSync(path.join(dir, USAGE_FILE), '{not json');
    expect(make().snapshot()).toMatchObject({ date: '2026-10-31', runs: 0, llmCalls: 0 });
  });

  it('formats a one-line summary', () => {
    const line = formatUsageSummary({
      date: '2026-10-31', runs: 1, llmCalls: 2, inputTokens: 3, outputTokens: 4, cacheCreationTokens: 5, cacheReadTokens: 6,
    });
    expect(line).not.toContain('\n');
    expect(line).toContain('runs=1 llm_calls=2');
  });
});

describe('env parsing', () => {
  it('uses defaults 5 and 25', () => {
    expect(limitsFromEnv({})).toEqual({ liveRunsPerDay: 5, llmCallsPerDay: 25 });
  });
  it('reads valid overrides and ignores invalid ones', () => {
    expect(limitsFromEnv({ LIVE_RUNS_PER_DAY: '2', LLM_CALLS_PER_DAY: '10' })).toEqual({ liveRunsPerDay: 2, llmCallsPerDay: 10 });
    expect(parsePositiveInt('abc', 7)).toBe(7);
    expect(parsePositiveInt('0', 7)).toBe(7);
    expect(parsePositiveInt('-1', 7)).toBe(7);
    expect(parsePositiveInt('1.5', 7)).toBe(7);
  });
  it('MAX_FIX_ITERATIONS defaults to 3', () => {
    expect(resolveMaxFixIterations({})).toBe(3);
    expect(resolveMaxFixIterations({ MAX_FIX_ITERATIONS: '5' })).toBe(5);
    expect(resolveMaxFixIterations({ MAX_FIX_ITERATIONS: 'x' })).toBe(3);
  });
});
