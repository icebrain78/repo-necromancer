'use client';

/**
 * ResurrectButton - client component on the autopsy page. Stores the autopsy
 * report in sessionStorage (keyed by repo) and navigates to /resurrect, which
 * starts the job with that report.
 */

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { AutopsyReport } from '@repo-necromancer/core/types';
import { reportStorageKey } from '@repo-necromancer/core/report-handoff';

interface ResurrectButtonProps {
  report: AutopsyReport;
  owner: string;
  name: string;
}

export function ResurrectButton({ report, owner, name }: ResurrectButtonProps) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const repo = `${owner}/${name}`;

  function handleClick() {
    setError(null);
    try {
      window.sessionStorage.setItem(reportStorageKey(repo), JSON.stringify(report));
    } catch {
      setError('Could not carry the autopsy report to the ritual. Check browser storage settings.');
      return;
    }
    router.push(`/resurrect?repo=${encodeURIComponent(repo)}`);
  }

  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        onClick={handleClick}
        className="px-4 py-2 bg-green-900 border border-green-500 text-green-300 hover:bg-green-800 rounded transition-colors"
      >
        ⚡ Resurrect
      </button>
      {error !== null && (
        <p role="alert" className="text-red-400 text-sm">
          {error}
        </p>
      )}
    </div>
  );
}
