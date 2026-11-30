/**
 * Replay recordings (demo-polish task 2): `REPLAY_DIR/<owner>__<name>.json`
 * holding `{ repo, recordedAt, events, result }` of a `resurrected` job.
 */

import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseRecording, serializeRecording, type Recording } from '@repo-necromancer/core/resurrect';
import { assertValidRepo } from './validate-repo.js';

/** `owner/name` -> `owner__name.json` (throws for an invalid repo). */
export function recordingFileName(repo: string): string {
  assertValidRepo(repo);
  return `${repo.replace('/', '__')}.json`;
}

/** Writes atomically: temp file in the same directory, then rename. */
export async function writeRecording(replayDir: string, recording: Recording): Promise<string> {
  const file = path.join(replayDir, recordingFileName(recording.repo));
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await mkdir(replayDir, { recursive: true });
  try {
    await writeFile(tmp, serializeRecording(recording), 'utf8');
    await rename(tmp, file);
  } catch (err) {
    await rm(tmp, { force: true }).catch(() => undefined);
    throw err;
  }
  return file;
}

/** Null when the file is missing, unreadable, or malformed. */
export async function loadRecording(replayDir: string, repo: string): Promise<Recording | null> {
  let raw: string;
  try {
    raw = await readFile(path.join(replayDir, recordingFileName(repo)), 'utf8');
  } catch {
    return null;
  }
  try {
    return parseRecording(JSON.parse(raw));
  } catch {
    return null;
  }
}

export async function hasRecording(replayDir: string, repo: string): Promise<boolean> {
  return (await loadRecording(replayDir, repo)) !== null;
}
