'use client';

/**
 * ResurrectPage - owns the SSE connection and all state for the resurrection view.
 * Events arrive as `data: <ResurrectionEvent JSON>` frames; the `result` stage
 * event carries the final result in `data.result` once `data.state === 'done'`.
 */

import { useEffect, useState } from 'react';
import type { ResurrectionEvent, ResurrectionStage } from '@repo-necromancer/core/types';
import type { StageState } from '@repo-necromancer/core/ui/timeline';
import { ResurrectionTimeline } from './ResurrectionTimeline';
import { ZombieRising } from './ZombieRising';
import { ReburiedAnimation } from './ReburiedAnimation';
import { MessageLog } from './MessageLog';
import { BeforeAfterPanel, isResultView, type ResultView } from './BeforeAfterPanel';

interface ResurrectPageProps {
  repo: string;
  jobId: string;
}

const STAGES: readonly ResurrectionStage[] = ['clone', 'baseline', 'upgrade', 'fix-loop', 'result'];

type StageMap = Record<ResurrectionStage, StageState>;

const INITIAL: StageMap = {
  clone: 'pending',
  baseline: 'pending',
  upgrade: 'pending',
  'fix-loop': 'pending',
  result: 'pending',
};

function isEvent(v: unknown): v is ResurrectionEvent {
  if (typeof v !== 'object' || v === null) return false;
  const e = v as Record<string, unknown>;
  return (
    typeof e['stage'] === 'string' &&
    (STAGES as readonly string[]).includes(e['stage']) &&
    typeof e['message'] === 'string' &&
    typeof e['timestamp'] === 'string'
  );
}

function stateFor(event: ResurrectionEvent): StageState {
  const s = event.data?.['state'];
  if (s === 'done') return 'done';
  if (s === 'failed') return 'failed';
  return 'active';
}

export function ResurrectPage({ repo, jobId }: ResurrectPageProps) {
  const [stages, setStages] = useState<StageMap>(INITIAL);
  const [events, setEvents] = useState<ResurrectionEvent[]>([]);
  const [result, setResult] = useState<ResultView | null>(null);
  const [connError, setConnError] = useState(false);
  const [finished, setFinished] = useState(false);

  useEffect(() => {
    const url = `/api/resurrect/stream?repo=${encodeURIComponent(repo)}&jobId=${encodeURIComponent(jobId)}`;
    const source = new EventSource(url);
    let complete = false;

    source.onmessage = (msg: MessageEvent<string>) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(msg.data);
      } catch {
        return;
      }
      if (!isEvent(parsed)) return;
      const event = parsed;
      setEvents((prev) => [...prev, event]);
      setStages((prev) => {
        const next = { ...prev };
        const idx = STAGES.indexOf(event.stage);
        // Earlier stages that never reported completion are done by now.
        for (let i = 0; i < idx; i++) if (next[STAGES[i]!] === 'active' || next[STAGES[i]!] === 'pending') next[STAGES[i]!] = 'done';
        next[event.stage] = stateFor(event);
        return next;
      });
      if (event.stage === 'result' && event.data?.['state'] === 'done') {
        const r = event.data['result'];
        if (isResultView(r)) {
          setResult(r);
          const failed = r.status === 'reburied';
          setStages((prev) => ({ ...prev, result: failed ? 'failed' : 'done' }));
        }
        complete = true;
        setFinished(true);
        source.close();
      }
    };

    source.onerror = () => {
      source.close();
      if (!complete) setConnError(true);
    };

    return () => source.close();
  }, [repo, jobId]);

  return (
    <div className="min-h-screen text-stone-100 p-8 space-y-8">
      <header>
        <h1 className="text-3xl font-bold">Resurrecting {repo}</h1>
        <p className="text-stone-400 text-sm mt-1">
          {finished ? 'The ritual is over.' : 'The ritual is underway...'}
        </p>
      </header>

      <ResurrectionTimeline stages={stages} />

      {/* Status announcements for assistive tech (REQ-D3.8). */}
      <p role="status" aria-live="polite" className="sr-only">
        {result !== null
          ? `${result.status}: ${result.stopReason}`
          : finished
            ? 'The ritual is over.'
            : 'The ritual is underway.'}
      </p>

      {result?.status === 'resurrected' && (
        <div className="flex items-center gap-4">
          <ZombieRising />
          <p className="text-green-300 font-serif text-xl">It lives!</p>
        </div>
      )}
      {result?.status === 'reburied' && (
        <div className="flex items-center gap-4">
          <ReburiedAnimation />
          <div>
            <p className="text-red-300 font-serif text-xl">Reburied</p>
            <p className="text-stone-300 text-sm">{result.stopReason}</p>
          </div>
        </div>
      )}

      {connError && (
        <p role="alert" className="text-red-400 text-sm">
          Lost the connection to the necromancer. Reload to try again.
        </p>
      )}

      <MessageLog events={events} />

      {result !== null && <BeforeAfterPanel result={result} />}
    </div>
  );
}
