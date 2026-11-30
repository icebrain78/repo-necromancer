'use client';

/**
 * BeforeAfterPanel - final result: test counts before/after, status badge,
 * fixes, cumulative diff and the .kiro pack download. Counts come only from
 * parsed TestCounts; a null count is shown as "unknown".
 */

import { useEffect, useState } from 'react';
import type {
  Fix,
  ResurrectionResult,
  ResurrectionStatus,
  TestRunResult,
} from '@repo-necromancer/core/types';
import { formatBeforeAfter } from '@repo-necromancer/core/ui/before-after';
import { zipPack } from '@repo-necromancer/core/soul-restore/zip-pack';

/** JSON form of ResurrectionResult: `kiroPack` is a path -> content object. */
export type ResultView = Omit<ResurrectionResult, 'kiroPack'> & {
  kiroPack: Record<string, string>;
};

function isRun(v: unknown): v is TestRunResult {
  if (typeof v !== 'object' || v === null) return false;
  const r = v as Record<string, unknown>;
  return typeof r['exitCode'] === 'number';
}

export function isResultView(v: unknown): v is ResultView {
  if (typeof v !== 'object' || v === null) return false;
  const r = v as Record<string, unknown>;
  return (
    typeof r['repo'] === 'string' &&
    (r['status'] === 'resurrected' || r['status'] === 'partially' || r['status'] === 'reburied') &&
    isRun(r['baseline']) &&
    isRun(r['final']) &&
    Array.isArray(r['fixes']) &&
    typeof r['diff'] === 'string' &&
    typeof r['kiroPack'] === 'object' &&
    r['kiroPack'] !== null
  );
}

const BADGE: Record<ResurrectionStatus, { label: string; cls: string }> = {
  resurrected: { label: '🧟 Resurrected', cls: 'bg-green-900 text-green-300 border-green-500' },
  partially: { label: '🩹 Partially resurrected', cls: 'bg-amber-900 text-amber-300 border-amber-500' },
  reburied: { label: '🪦 Reburied', cls: 'bg-red-900 text-red-300 border-red-500' },
};

function count(run: TestRunResult, key: 'pass' | 'fail'): string {
  return run.counts === null ? 'unknown' : String(run.counts[key]);
}

function DiffViewer({ diff }: { diff: string }) {
  const lines = diff.split('\n');
  return (
    <pre className="overflow-x-auto bg-stone-900 border border-stone-800 rounded p-3 text-xs font-mono">
      {lines.map((line, i) => {
        let cls = 'text-stone-300';
        if (line.startsWith('+++') || line.startsWith('---')) cls = 'text-stone-400 font-bold';
        else if (line.startsWith('@@')) cls = 'text-purple-300';
        else if (line.startsWith('+')) cls = 'text-green-400';
        else if (line.startsWith('-')) cls = 'text-red-400';
        return (
          <span key={i} className={`block ${cls}`}>
            {line === '' ? ' ' : line}
          </span>
        );
      })}
    </pre>
  );
}

function PackDownload({ pack, repo }: { pack: Record<string, string>; repo: string }) {
  const [href, setHref] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const empty = Object.keys(pack).length === 0;

  useEffect(() => {
    if (empty) return;
    let url: string | null = null;
    let cancelled = false;
    zipPack(new Map(Object.entries(pack)))
      .then((bytes) => {
        if (cancelled) return;
        url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/zip' }));
        setHref(url);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      if (url !== null) URL.revokeObjectURL(url);
    };
  }, [pack, empty]);

  if (empty) return <p className="text-stone-500 text-sm">No .kiro pack was generated for this run.</p>;
  if (failed) return <p className="text-red-400 text-sm">The zip could not be prepared for download.</p>;
  if (href === null) return <p className="text-stone-400 text-sm">Preparing .kiro pack...</p>;
  return (
    <a
      href={href}
      download={`${repo.replace('/', '-')}-kiro-pack.zip`}
      className="inline-block px-4 py-2 bg-stone-800 border border-purple-400 text-purple-400 hover:text-purple-300 rounded"
    >
      Download .kiro pack (zip)
    </a>
  );
}

function FixesList({ fixes }: { fixes: Fix[] }) {
  return (
    <details className="bg-stone-900 border border-stone-800 rounded p-3">
      <summary className="cursor-pointer">Fixes applied ({fixes.length})</summary>
      <ul className="mt-2 space-y-2 text-sm">
        {fixes.map((f, i) => (
          <li key={i}>
            <span className="rounded bg-stone-800 px-1.5 mr-2 text-purple-300">{f.kind}</span>
            {f.description}
            <span className="block text-stone-500 text-xs">{f.filesTouched.join(', ')}</span>
          </li>
        ))}
        {fixes.length === 0 && <li className="text-stone-500">No fixes were applied.</li>}
      </ul>
    </details>
  );
}

export function BeforeAfterPanel({ result }: { result: ResultView }) {
  const badge = BADGE[result.status];
  return (
    <section aria-label="Resurrection result" className="space-y-4">
      <div className="flex items-center gap-3">
        <span className={`px-3 py-1 rounded border font-semibold ${badge.cls}`}>{badge.label}</span>
        <span className="text-stone-400 text-sm">{result.stopReason}</span>
      </div>

      <p className="text-lg font-mono" data-testid="before-after-summary">
        {formatBeforeAfter(result.baseline.counts, result.final.counts)}
      </p>

      <table className="text-sm border border-stone-800">
        <thead>
          <tr className="bg-stone-900 text-stone-400">
            <th className="px-4 py-2 text-left" />
            <th className="px-4 py-2 text-left">Passing</th>
            <th className="px-4 py-2 text-left">Failing</th>
            <th className="px-4 py-2 text-left">Exit code</th>
          </tr>
        </thead>
        <tbody>
          {(
            [
              ['Before', result.baseline],
              ['After', result.final],
            ] as const
          ).map(([label, run]) => (
            <tr key={label} className="border-t border-stone-800">
              <th scope="row" className="px-4 py-2 text-left">{label}</th>
              <td className="px-4 py-2">{count(run, 'pass')}</td>
              <td className="px-4 py-2">{count(run, 'fail')}</td>
              <td className="px-4 py-2">{run.exitCode}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <FixesList fixes={result.fixes} />

      <div>
        <h2 className="text-lg mb-2">Diff</h2>
        {result.diff.trim() === '' ? (
          <p className="text-stone-500 text-sm">No diff recorded for this run.</p>
        ) : (
          <DiffViewer diff={result.diff} />
        )}
      </div>

      <PackDownload pack={result.kiroPack} repo={result.repo} />
    </section>
  );
}
