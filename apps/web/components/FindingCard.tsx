/**
 * FindingCard – server component.
 *
 * Renders a single autopsy finding: title, evidence (monospace), and fix hint.
 *
 * REQ-A8.3
 */

import type { AutopsyFinding } from '@repo-necromancer/core/types';

interface FindingCardProps {
  finding: AutopsyFinding;
  /** 1-based finding number shown in the coroner's report. */
  number: number;
}

export function FindingCard({ finding, number }: FindingCardProps) {
  return (
    <article className="rn-paper p-4 space-y-1">
      <p className="font-semibold">
        <span className="font-mono mr-2">{number}.</span>
        {finding.title}
      </p>
      <p className="font-mono text-sm break-words">{finding.evidence}</p>
      <p className="text-sm" style={{ color: 'var(--rn-ink-muted)' }}>Fix: {finding.fixHint}</p>
    </article>
  );
}
