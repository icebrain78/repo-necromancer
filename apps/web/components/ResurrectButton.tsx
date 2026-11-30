'use client';

/**
 * ResurrectButton - client component on the autopsy page. POSTs the autopsy
 * report to /api/resurrect/start, then navigates to the live resurrection view.
 */

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { AutopsyReport } from '@repo-necromancer/core/types';

interface ResurrectButtonProps {
  report: AutopsyReport;
  owner: string;
  name: string;
}

export function ResurrectButton({ report, owner, name }: ResurrectButtonProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const repo = `${owner}/${name}`;

  async function handleClick() {
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/resurrect/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repo, autopsyReport: report }),
      });
      const data: unknown = await res.json().catch(() => null);
      const rec = (typeof data === 'object' && data !== null ? data : {}) as Record<string, unknown>;
      if (!res.ok || typeof rec['jobId'] !== 'string') {
        throw new Error(typeof rec['error'] === 'string' ? rec['error'] : 'start failed');
      }
      router.push(
        `/resurrect?repo=${encodeURIComponent(repo)}&jobId=${encodeURIComponent(rec['jobId'])}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The ritual failed to start.');
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <button
        onClick={handleClick}
        disabled={loading}
        className="px-4 py-2 bg-green-900 border border-green-500 text-green-300 hover:bg-green-800 rounded transition-colors disabled:opacity-60 disabled:cursor-wait"
      >
        {loading ? 'Starting the ritual…' : '⚡ Resurrect'}
      </button>
      {error !== null && (
        <p role="alert" className="text-red-400 text-sm">
          {error}
        </p>
      )}
    </div>
  );
}
