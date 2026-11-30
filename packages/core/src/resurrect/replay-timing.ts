/**
 * Replay timing for recorded resurrection event logs (Resurrect task 4).
 *
 * Events are emitted spaced by their recorded timestamp deltas. When the
 * recorded duration exceeds `maxDurationMs`, all gaps are scaled down by the
 * same factor so the whole replay fits in the budget. Gaps are never stretched.
 */

import type { ResurrectionEvent } from '../types.js';

export const DEFAULT_REPLAY_MAX_MS = 90_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Gap before each event in ms; first is 0. Invalid or negative gaps become 0. */
function computeGaps(events: ResurrectionEvent[]): number[] {
  const gaps: number[] = [];
  for (let i = 0; i < events.length; i++) {
    if (i === 0) {
      gaps.push(0);
      continue;
    }
    const prev = Date.parse(events[i - 1]!.timestamp);
    const cur = Date.parse(events[i]!.timestamp);
    const delta = cur - prev;
    gaps.push(Number.isFinite(delta) && delta > 0 ? delta : 0);
  }
  return gaps;
}

export async function replayWithTiming(
  events: ResurrectionEvent[],
  emit: (e: ResurrectionEvent) => void,
  maxDurationMs: number = DEFAULT_REPLAY_MAX_MS,
): Promise<void> {
  const gaps = computeGaps(events);
  const total = gaps.reduce((a, b) => a + b, 0);
  const budget = Number.isFinite(maxDurationMs) ? Math.max(0, maxDurationMs) : DEFAULT_REPLAY_MAX_MS;
  const scale = total > budget && total > 0 ? budget / total : 1;

  for (let i = 0; i < events.length; i++) {
    const wait = Math.floor(gaps[i]! * scale);
    if (wait > 0) await sleep(wait);
    emit(events[i]!);
  }
}
