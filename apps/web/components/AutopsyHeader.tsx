/**
 * AutopsyHeader – server component.
 *
 * Displays the repo name (linked to GitHub), the primary cause of death,
 * and the LLM narrative blockquote.
 *
 * REQ-A8.2, REQ-A9.4
 */

import type { AutopsyReport } from '@repo-necromancer/core/types';
import { caseNumber } from '@repo-necromancer/core/ui/case-number';

interface AutopsyHeaderProps {
  report: AutopsyReport;
}

export function AutopsyHeader({ report }: AutopsyHeaderProps) {
  const { owner, name, causeOfDeath, narrative } = report;

  return (
    <header className="rn-paper mb-8 space-y-3 p-6">
      <p className="font-mono text-sm flex justify-between" style={{ color: 'var(--rn-ink-muted)' }}>
        <span>CORONER&apos;S REPORT</span>
        <span>Case No. {caseNumber(owner, name)}</span>
      </p>

      <h1 className="font-serif text-3xl">
        <a
          href={`https://github.com/${owner}/${name}`}
          target="_blank"
          rel="noopener noreferrer"
          className="underline underline-offset-4"
        >
          {owner}/{name}
        </a>
      </h1>

      <p className="font-semibold">
        <span style={{ color: 'var(--rn-ink-muted)' }}>Cause of death: </span>
        <span className="rn-stamp inline-block px-2 py-0.5 uppercase tracking-wide text-sm">
          {causeOfDeath ? causeOfDeath.title : 'No cause identified'}
        </span>
      </p>

      <blockquote
        className="border-l-4 pl-4 italic leading-relaxed"
        style={{ borderColor: 'var(--rn-ink-muted)' }}
      >
        {narrative}
      </blockquote>
    </header>
  );
}
