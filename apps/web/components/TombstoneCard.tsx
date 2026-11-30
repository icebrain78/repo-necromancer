/**
 * TombstoneCard – server component rendering a single tombstone.
 *
 * Dead repos get a red glow, Undead get a green glow (design.md).
 * Unknown-species tombstones only show name, language, and badge (REQ-7.2).
 * The card is tombstone-shaped (rounded arch top, engraved text; REQ-D3.2).
 * The card uses semantic <article> with aria-label (REQ-9.3).
 * Dead repos link their name to the autopsy page (REQ-A1.1).
 */

import Link from 'next/link';
import type { TombstoneData } from '@repo-necromancer/core/types';
import { tombstoneAutopsyHref } from '@repo-necromancer/core/report-handoff';
import { StatusBadge } from './StatusBadge';

interface TombstoneCardProps {
  card: TombstoneData;
}

/** Format an ISO timestamp to YYYY-MM-DD. */
function formatDate(iso: string): string {
  return iso.slice(0, 10);
}

function glowStyle(card: TombstoneData): React.CSSProperties {
  if (card.status === 'Dead') {
    return { boxShadow: '0 0 10px rgba(127,29,29,0.5)' };
  }
  if (card.status === 'Undead') {
    return { boxShadow: '0 0 10px rgba(20,83,45,0.5)' };
  }
  return {};
}

export function TombstoneCard({ card }: TombstoneCardProps) {
  const autopsyHref = tombstoneAutopsyHref(card);
  return (
    <article
      aria-label={`${card.name} – ${card.status}`}
      className="rn-tombstone px-6 pt-12 pb-5 flex flex-col items-center text-center gap-2"
      style={glowStyle(card)}
    >
      <h2 className="rn-engraved font-serif text-stone-100 text-lg font-semibold break-all">
        {autopsyHref !== null ? (
          <Link
            href={autopsyHref}
            className="hover:text-stone-300 underline underline-offset-2"
          >
            {card.name}
          </Link>
        ) : (
          <a
            href={card.url}
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-stone-300 underline underline-offset-2"
          >
            {card.name}
          </a>
        )}
      </h2>

      <p className="text-stone-300 text-sm">
        {card.language ?? 'Unknown language'}
      </p>

      {card.status !== 'UnknownSpecies' && (
        <>
          <p className="text-stone-300 text-sm font-mono">
            {card.status === 'Dead' ? 'Died: ' : 'Last seen: '}
            <time dateTime={card.pushedAt}>{formatDate(card.pushedAt)}</time>
          </p>

          <p className="text-stone-300 text-sm">
            {card.deprecatedDepCount === null
              ? 'deps unknown'
              : `${card.deprecatedDepCount} deprecated dep${card.deprecatedDepCount === 1 ? '' : 's'}`}
          </p>

          <p className="text-stone-300 text-sm font-mono">
            {card.nodeVersion === null
              ? 'runtime unknown'
              : card.nodeVersionEol === true
                ? `Node ${card.nodeVersion} (EOL)`
                : `Node ${card.nodeVersion}`}
          </p>
        </>
      )}

      <div className="mt-auto pt-2">
        <StatusBadge status={card.status} />
      </div>
    </article>
  );
}
