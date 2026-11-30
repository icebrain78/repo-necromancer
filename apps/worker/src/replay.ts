/**
 * Replay mode: streams a real recording (`<owner>__<name>.json`, written by a
 * live job) through `replayWithTiming`. Needs no Docker, network or LLM.
 * Synthesized or hand-written logs are never replayed.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { replayWithTiming } from '@repo-necromancer/core/resurrect';
import type { ResurrectionEvent } from '@repo-necromancer/core/types';
import { loadRecording } from './replay-recording.js';

const CHECKOUT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

export function resolveReplayDir(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env['REPLAY_DIR'];
  return configured !== undefined && configured !== ''
    ? path.resolve(configured)
    : path.join(CHECKOUT_ROOT, 'fixtures', 'replays');
}

/**
 * Loads the events of a real recording; null when none exists or the file is
 * malformed. Only `<owner>__<name>.json` files produced by a live job qualify.
 */
export async function loadReplayEvents(
  repo: string,
  replayDir: string = resolveReplayDir(),
): Promise<ResurrectionEvent[] | null> {
  const recording = await loadRecording(replayDir, repo);
  return recording === null ? null : recording.events;
}

/** Emits recorded events (re-stamped with this job's id) with scaled timing. */
export async function replayJob(
  events: ResurrectionEvent[],
  jobId: string,
  emit: (event: ResurrectionEvent) => void,
  maxDurationMs?: number,
): Promise<void> {
  await replayWithTiming(
    events,
    (e) => emit({ ...e, jobId }),
    maxDurationMs,
  );
}
