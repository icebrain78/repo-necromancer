/** Append-only per-job event log (newline-delimited JSON). */

import { appendFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { ResurrectionEvent } from '@repo-necromancer/core/types';

export const EVENT_LOG_FILE = 'events.jsonl';

export async function appendEvent(jobDir: string, event: ResurrectionEvent): Promise<void> {
  await mkdir(jobDir, { recursive: true });
  await appendFile(path.join(jobDir, EVENT_LOG_FILE), `${JSON.stringify(event)}\n`, 'utf8');
}

/** Reads all events; returns [] when the log does not exist. Malformed lines are skipped. */
export async function readEvents(jobDir: string): Promise<ResurrectionEvent[]> {
  let raw: string;
  try {
    raw = await readFile(path.join(jobDir, EVENT_LOG_FILE), 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
  const events: ResurrectionEvent[] = [];
  for (const line of raw.split('\n')) {
    if (line.trim() === '') continue;
    try {
      events.push(JSON.parse(line) as ResurrectionEvent);
    } catch {
      // skip a torn/partial line
    }
  }
  return events;
}
