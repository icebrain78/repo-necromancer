/**
 * Replay integration test (Resurrect task 10): timers are faked; no Docker,
 * network or LLM involved.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { replayWithTiming } from '../../src/resurrect/replay-timing.js';
import type { ResurrectionEvent, ResurrectionStage } from '../../src/types.js';

const BASE = Date.parse('2026-01-01T00:00:00.000Z');
const STAGES: ResurrectionStage[] = ['clone', 'baseline', 'upgrade', 'fix-loop', 'result'];

const log: ResurrectionEvent[] = STAGES.map((stage, i) => ({
  jobId: 'job',
  repo: 'o/n',
  stage,
  message: `event ${i}`,
  timestamp: new Date(BASE + i * 20_000).toISOString(),
}));

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('replay integration', () => {
  it('emits a 5-event log in order within maxDurationMs + tolerance', async () => {
    const out: ResurrectionEvent[] = [];
    const start = Date.now();
    const p = replayWithTiming(log, (e) => out.push(e), 500);
    await vi.advanceTimersByTimeAsync(550);
    await p;
    expect(Date.now() - start).toBeLessThanOrEqual(550);
    expect(out).toEqual(log);
    expect(out.map((e) => e.stage)).toEqual(STAGES);
  });
});
