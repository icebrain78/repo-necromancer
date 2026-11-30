/**
 * Replay mode: streams a recording (`<owner>__<name>.json`, or the legacy
 * `<owner>-<name>.jsonl`) from the replay dir through `replayWithTiming`. Needs no Docker, network or LLM.
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { replayWithTiming } from '@repo-necromancer/core/resurrect';
import type { ResurrectionEvent } from '@repo-necromancer/core/types';
import { loadRecording } from './replay-recording.js';
import { assertValidRepo } from './validate-repo.js';

const CHECKOUT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

export function resolveReplayDir(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env['REPLAY_DIR'];
  return configured !== undefined && configured !== ''
    ? path.resolve(configured)
    : path.join(CHECKOUT_ROOT, 'fixtures', 'replays');
}

/** `owner/name` -> `owner-name.jsonl` (repo must already be valid). */
export function replayFileName(repo: string): string {
  assertValidRepo(repo);
  return `${repo.replace('/', '-')}.jsonl`;
}

function isEvent(value: unknown): value is ResurrectionEvent {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v['stage'] === 'string' &&
    typeof v['message'] === 'string' &&
    typeof v['timestamp'] === 'string'
  );
}

/**
 * Loads recorded events; null when no recording exists for the repo or it is
 * empty/malformed. A `.json` recording wins over a legacy `.jsonl` log.
 */
export async function loadReplayEvents(
  repo: string,
  replayDir: string = resolveReplayDir(),
): Promise<ResurrectionEvent[] | null> {
  const recording = await loadRecording(replayDir, repo);
  if (recording !== null) return recording.events;
  return loadLegacyEvents(repo, replayDir);
}

async function loadLegacyEvents(repo: string, replayDir: string): Promise<ResurrectionEvent[] | null> {
  let raw: string;
  try {
    raw = await readFile(path.join(replayDir, replayFileName(repo)), 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
  const events: ResurrectionEvent[] = [];
  for (const line of raw.split('\n')) {
    if (line.trim() === '') continue;
    try {
      const parsed: unknown = JSON.parse(line);
      if (isEvent(parsed)) events.push(parsed);
    } catch {
      // skip malformed line
    }
  }
  return events.length > 0 ? events : null;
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
