'use client';

/**
 * RestoreSoulButton – client component.
 *
 * Renders the "Restore Soul" button on the autopsy page. On click, POSTs the
 * serialised AutopsyReport to /api/soul-restore (pack generation always
 * happens on the server, REQ-S8.3), shows a loading state ("Summoning
 * context…"), renders a KiroPackPreview on success, and an inline error
 * ("Soul escaped — try again") on failure. The pack itself is always the
 * deterministic one; the LLM polish is a server-side progressive enhancement
 * (REQ-S8.4).
 *
 * REQ-S8.1, REQ-S8.4
 */

import { useState } from 'react';
import type { AutopsyReport } from '@repo-necromancer/core/types';
import { KiroPackPreview } from './KiroPackPreview';

interface RestoreSoulButtonProps {
  /** The AutopsyReport shown on the autopsy page (serialised into the POST body). */
  report: AutopsyReport;
  owner: string;
  name: string;
}

/** Response shape of POST /api/soul-restore. */
interface SoulRestoreResponse {
  /** Serialised KiroPack: path → content. */
  files: Record<string, string>;
  /** Base64-encoded zip of the pack. */
  zip: string;
}

type Status = 'idle' | 'loading' | 'success' | 'error';

function isSoulRestoreResponse(value: unknown): value is SoulRestoreResponse {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  if (typeof v['zip'] !== 'string') return false;
  if (typeof v['files'] !== 'object' || v['files'] === null) return false;
  for (const content of Object.values(v['files'] as Record<string, unknown>)) {
    if (typeof content !== 'string') return false;
  }
  return true;
}

export function RestoreSoulButton({ report, owner, name }: RestoreSoulButtonProps) {
  const [status, setStatus] = useState<Status>('idle');
  const [pack, setPack] = useState<SoulRestoreResponse | null>(null);

  async function handleRestore() {
    if (status === 'loading') return;
    setStatus('loading');

    try {
      const response = await fetch('/api/soul-restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ autopsyReport: report, owner, name }),
      });

      if (!response.ok) {
        throw new Error(`soul-restore responded with ${response.status}`);
      }

      const data: unknown = await response.json();
      if (!isSoulRestoreResponse(data)) {
        throw new Error('soul-restore returned a malformed payload');
      }

      setPack(data);
      setStatus('success');
    } catch {
      setPack(null);
      setStatus('error');
    }
  }

  return (
    <div className="space-y-4">
      <button
        onClick={handleRestore}
        disabled={status === 'loading'}
        aria-label="Restore Soul: generate Kiro context pack for this repository"
        className="px-4 py-2 bg-stone-800 border border-purple-400 text-purple-400 hover:bg-stone-700 hover:text-purple-300 rounded transition-colors disabled:opacity-60 disabled:cursor-wait"
      >
        {status === 'loading' ? (
          <span className="animate-pulse">🕯️ Summoning context…</span>
        ) : (
          '🕯️ Restore Soul'
        )}
      </button>

      {status === 'error' && (
        <p
          role="alert"
          className="text-red-400 text-sm"
          aria-live="polite"
        >
          Soul escaped — try again
        </p>
      )}

      {status === 'success' && pack !== null && (
        <KiroPackPreview
          files={pack.files}
          zip={pack.zip}
          owner={owner}
          name={name}
        />
      )}
    </div>
  );
}
