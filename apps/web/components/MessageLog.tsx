'use client';

/** MessageLog - auto-scrolling list of resurrection events. */

import { useEffect, useRef } from 'react';
import type { ResurrectionEvent } from '@repo-necromancer/core/types';

function time(ts: string): string {
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? ts : d.toISOString().slice(11, 19);
}

export function MessageLog({ events }: { events: ResurrectionEvent[] }) {
  const endRef = useRef<HTMLLIElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [events.length]);

  return (
    <section aria-label="Event log">
      <ul
        role="log"
        aria-live="polite"
        className="max-h-72 overflow-y-auto bg-stone-900 border border-stone-800 rounded p-3 font-mono text-sm space-y-1"
      >
        {events.length === 0 && <li className="text-stone-500">Waiting for the first sign of life...</li>}
        {events.map((e, i) => (
          <li key={i} className="flex gap-2">
            <time dateTime={e.timestamp} className="text-stone-500 shrink-0">
              {time(e.timestamp)}
            </time>
            <span className="shrink-0 rounded bg-stone-800 px-1.5 text-purple-300">{e.stage}</span>
            <span className="text-stone-200">{e.message}</span>
          </li>
        ))}
        <li ref={endRef} aria-hidden="true" />
      </ul>
    </section>
  );
}
