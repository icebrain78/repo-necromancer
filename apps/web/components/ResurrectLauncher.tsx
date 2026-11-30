'use client';

/**
 * ResurrectLauncher - reads (and clears) the autopsy report handed over by the
 * autopsy page, POSTs it to the job-start route, then renders the live view.
 * Without a stored report it shows an error state and never starts a job.
 */

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { parseStoredReport, reportStorageKey } from '@repo-necromancer/core/report-handoff';
import { RecordedReplayLink } from './RecordedReplayLink';
import { ResurrectPage } from './ResurrectPage';

type StartResult = { jobId: string } | { error: string; limited?: boolean };

async function startReplay(repo: string): Promise<StartResult> {
  return postStart({ repo, replay: true });
}

async function startJob(repo: string): Promise<StartResult> {
  const key = reportStorageKey(repo);
  let raw: string | null = null;
  try {
    raw = window.sessionStorage.getItem(key);
    window.sessionStorage.removeItem(key);
  } catch {
    raw = null;
  }
  const report = parseStoredReport(raw, repo);
  if (report === null) {
    return { error: 'No autopsy report found for this repository. Run the autopsy first, then press Resurrect.' };
  }
  return postStart({ repo, autopsyReport: report });
}

async function postStart(payload: Record<string, unknown>): Promise<StartResult> {
  try {
    const res = await fetch('/api/resurrect/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data: unknown = await res.json().catch(() => null);
    const rec = (typeof data === 'object' && data !== null ? data : {}) as Record<string, unknown>;
    if (!res.ok || typeof rec['jobId'] !== 'string') {
      return {
        error: typeof rec['error'] === 'string' ? rec['error'] : 'The ritual failed to start.',
        ...(rec['code'] === 'daily-limit' ? { limited: true } : {}),
      };
    }
    return { jobId: rec['jobId'] };
  } catch {
    return { error: 'The ritual failed to start.' };
  }
}

export function ResurrectLauncher({ repo, replay = false }: { repo: string; replay?: boolean }) {
  const [result, setResult] = useState<StartResult | null>(null);
  // The ref keeps a single start per repo+mode even under React StrictMode's
  // double-invoked effects (the stored report is consumed on the first read).
  // It is keyed so that client-side navigation from a live-mode error to
  // `replay=1` (same component instance) starts the replay instead of reusing
  // the earlier failed start.
  const started = useRef<{ key: string; promise: Promise<StartResult> } | null>(null);

  useEffect(() => {
    const key = `${repo}|${replay ? 'replay' : 'live'}`;
    if (started.current?.key !== key) {
      setResult(null);
      started.current = { key, promise: replay ? startReplay(repo) : startJob(repo) };
    }
    let live = true;
    void started.current.promise.then((r) => {
      if (live) setResult(r);
    });
    return () => {
      live = false;
    };
  }, [repo, replay]);

  if (result === null) {
    return (
      <div className="min-h-screen text-stone-100 p-8">
        <p role="status">{replay ? 'Replaying the recorded ritual…' : 'Starting the ritual…'}</p>
      </div>
    );
  }
  if ('error' in result) {
    return (
      <div className="min-h-screen text-stone-100 flex items-center justify-center p-8">
        <div className="max-w-lg text-center space-y-4">
          <p className="text-2xl" aria-hidden="true">
            ⚰
          </p>
          <h1 className="sr-only">Resurrection could not start</h1>
          <p role="alert" className="text-red-300 font-serif text-lg">
            {result.error}
          </p>
          {!replay && !result.limited && (
            <Link
              href={`/autopsy?repo=${encodeURIComponent(repo)}`}
              className="inline-block px-4 py-2 bg-purple-900 border border-purple-400 text-purple-100 hover:bg-purple-800 rounded transition-colors"
            >
              Run the autopsy
            </Link>
          )}
          {(replay || result.limited) && (
            <Link href={`/autopsy?repo=${encodeURIComponent(repo)}`} className="block text-purple-400 underline">
              Back to the autopsy
            </Link>
          )}
          {!replay && <RecordedReplayLink repo={repo} />}
        </div>
      </div>
    );
  }
  return (
    <>
      {replay && (
        <div className="px-8 pt-8">
          <RecordedReplayLink repo={repo} labelOnly />
        </div>
      )}
      <ResurrectPage repo={repo} jobId={result.jobId} />
      {!replay && (
        <div className="px-8 pb-8">
          <RecordedReplayLink repo={repo} />
        </div>
      )}
    </>
  );
}
