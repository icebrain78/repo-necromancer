/**
 * Replay recording (demo-polish task 2): the full ordered event log and the
 * final result JSON of one `resurrected` job. Pure parse/serialize only; the
 * worker does all file I/O.
 */

import type { ResurrectionEvent, ResurrectionStage } from '../types.js';

/** The final result as streamed in the `result` event (JSON-safe, `kiroPack` as an object). */
export type RecordedResult = Record<string, unknown>;

export interface Recording {
  /** `owner/name` */
  repo: string;
  /** ISO 8601 UTC timestamp of when the recording was written. */
  recordedAt: string;
  events: ResurrectionEvent[];
  result: RecordedResult;
}

const STAGES: readonly string[] = ['clone', 'baseline', 'upgrade', 'fix-loop', 'result'] satisfies ResurrectionStage[];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isEvent(value: unknown): value is ResurrectionEvent {
  if (!isRecord(value)) return false;
  return (
    typeof value['jobId'] === 'string' &&
    typeof value['repo'] === 'string' &&
    typeof value['stage'] === 'string' &&
    STAGES.includes(value['stage']) &&
    typeof value['message'] === 'string' &&
    typeof value['timestamp'] === 'string' &&
    (value['data'] === undefined || isRecord(value['data']))
  );
}

/** Returns a valid `Recording`, or null for anything else. Never throws. */
export function parseRecording(input: unknown): Recording | null {
  try {
    if (!isRecord(input)) return null;
    const { repo, recordedAt, events, result } = input;
    if (typeof repo !== 'string' || typeof recordedAt !== 'string') return null;
    if (!Array.isArray(events) || events.length === 0 || !events.every(isEvent)) return null;
    if (!isRecord(result)) return null;
    // Integrity: only real live-run recordings are accepted, never synthesized logs.
    if (events.some((e) => e.data?.['synthesized'] !== undefined) || result['synthesized'] !== undefined) return null;
    return { repo, recordedAt, events, result };
  } catch {
    return null;
  }
}

export function serializeRecording(recording: Recording): string {
  return `${JSON.stringify(recording, null, 2)}\n`;
}
