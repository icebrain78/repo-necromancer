'use client';

/**
 * Recorded-run section of the resurrect page. Offers "Watch recorded
 * resurrection" only when the worker holds a real recording (one produced by a
 * live job), labelled with when it was recorded and the node/npm versions used.
 * Without one it says so; only a live run is offered.
 */

import { useEffect, useState } from 'react';
import Link from 'next/link';

export interface RecordingInfo {
  recordedAt: string;
  nodeVersion: string | null;
  npmVersion: string | null;
}

type State = { kind: 'loading' } | { kind: 'none' } | { kind: 'found'; info: RecordingInfo };

function str(v: unknown): string | null {
  return typeof v === 'string' && v !== '' ? v : null;
}

/** Parses the recording route payload; null when it lacks a usable `recordedAt`. */
export function parseRecordingInfo(data: unknown): RecordingInfo | null {
  if (typeof data !== 'object' || data === null) return null;
  const d = data as Record<string, unknown>;
  const recordedAt = str(d['recordedAt']);
  if (d['recorded'] !== true || recordedAt === null || Number.isNaN(Date.parse(recordedAt))) return null;
  return { recordedAt, nodeVersion: str(d['nodeVersion']), npmVersion: str(d['npmVersion']) };
}

/** "Recorded live run on <date> (node X, npm Y)". */
export function recordingLabel(info: RecordingInfo): string {
  const when = new Date(info.recordedAt).toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC');
  const versions = [
    info.nodeVersion !== null ? `node ${info.nodeVersion}` : null,
    info.npmVersion !== null ? `npm ${info.npmVersion}` : null,
  ].filter((v): v is string => v !== null);
  return `Recorded live run on ${when}${versions.length > 0 ? ` (${versions.join(', ')})` : ''}`;
}

export function RecordedReplayLink({ repo, labelOnly = false }: { repo: string; labelOnly?: boolean }) {
  const [state, setState] = useState<State>({ kind: 'loading' });

  useEffect(() => {
    let live = true;
    fetch(`/api/resurrect/recording?repo=${encodeURIComponent(repo)}`, { cache: 'no-store' })
      .then(async (res) => {
        const info = res.status === 200 ? parseRecordingInfo(await res.json().catch(() => null)) : null;
        if (live) setState(info === null ? { kind: 'none' } : { kind: 'found', info });
      })
      .catch(() => {
        if (live) setState({ kind: 'none' });
      });
    return () => {
      live = false;
    };
  }, [repo]);

  if (state.kind === 'loading') return null;
  if (state.kind === 'none') {
    return labelOnly ? null : (
      <p className="text-stone-400">No recorded run exists for this repository. Only a live run is available.</p>
    );
  }
  if (labelOnly) return <p className="text-sm text-stone-400">{recordingLabel(state.info)}</p>;
  return (
    <div className="space-y-1">
      <Link
        href={`/resurrect?repo=${encodeURIComponent(repo)}&replay=1`}
        className="inline-block text-purple-400 underline"
      >
        Watch recorded resurrection
      </Link>
      <p className="text-sm text-stone-400">{recordingLabel(state.info)}</p>
    </div>
  );
}
