/**
 * Tests for `replayWithTiming` (Resurrect task 4). Timers are mocked.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fc from 'fast-check';
import { replayWithTiming } from '../../src/resurrect/replay-timing.js';
import type { ResurrectionEvent } from '../../src/types.js';

const BASE = Date.parse('2026-01-01T00:00:00.000Z');

function ev(i: number, offsetMs: number): ResurrectionEvent {
  return {
    jobId: 'job',
    repo: 'o/n',
    stage: 'clone',
    message: `m${i}`,
    timestamp: new Date(BASE + offsetMs).toISOString(),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('replayWithTiming', () => {
  it('emits a 3-event log with 10 s gaps within 90 s', async () => {
    const events = [ev(0, 0), ev(1, 10_000), ev(2, 20_000)];
    const out: ResurrectionEvent[] = [];
    const start = Date.now();
    const p = replayWithTiming(events, (e) => out.push(e));
    await vi.advanceTimersByTimeAsync(90_000);
    await p;
    expect(out).toEqual(events);
    expect(Date.now() - start).toBeLessThanOrEqual(90_000);
  });

  it('keeps recorded gaps when under budget', async () => {
    const events = [ev(0, 0), ev(1, 10_000)];
    const out: ResurrectionEvent[] = [];
    const p = replayWithTiming(events, (e) => out.push(e));
    await vi.advanceTimersByTimeAsync(9_999);
    expect(out).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    await p;
    expect(out).toHaveLength(2);
  });

  it('emits a single-event log immediately', async () => {
    const out: ResurrectionEvent[] = [];
    const p = replayWithTiming([ev(0, 0)], (e) => out.push(e));
    await vi.advanceTimersByTimeAsync(0);
    await p;
    expect(out).toHaveLength(1);
  });

  it('handles an empty log', async () => {
    const out: ResurrectionEvent[] = [];
    await replayWithTiming([], (e) => out.push(e));
    expect(out).toEqual([]);
  });

  it('treats out-of-order or invalid timestamps as zero gaps', async () => {
    const bad = { ...ev(1, 0), timestamp: 'not-a-date' };
    const events = [ev(0, 5_000), bad, ev(2, 0)];
    const out: ResurrectionEvent[] = [];
    const p = replayWithTiming(events, (e) => out.push(e));
    await vi.advanceTimersByTimeAsync(0);
    await p;
    expect(out).toEqual(events);
  });

  it('property: wall time <= maxDurationMs + 50 and events emitted once in order', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.integer({ min: 0, max: 600_000 }), { minLength: 1, maxLength: 20 }),
        fc.integer({ min: 0, max: 120_000 }),
        async (gaps, maxMs) => {
          let t = 0;
          const events = gaps.map((g, i) => ev(i, (t += g)));
          const out: ResurrectionEvent[] = [];
          const start = Date.now();
          const p = replayWithTiming(events, (e) => out.push(e), maxMs);
          await vi.advanceTimersByTimeAsync(maxMs + 50);
          await p;
          expect(Date.now() - start).toBeLessThanOrEqual(maxMs + 50);
          expect(out).toEqual(events);
        },
      ),
      { numRuns: 100 },
    );
  });
});
