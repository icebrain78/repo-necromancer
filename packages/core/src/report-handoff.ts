/**
 * Pure helpers for handing an AutopsyReport from the autopsy page to the
 * resurrect page (sessionStorage) and for tombstone links.
 */

import type { AutopsyReport, TombstoneData } from './types.js';

/** sessionStorage key under which the report for `repo` ("owner/name") is stored. */
export function reportStorageKey(repo: string): string {
  return `necromancer:report:${repo}`;
}

/**
 * Parse a stored report. Returns null unless the value is valid JSON for an
 * AutopsyReport of exactly `repo`, so a job is never started with an empty or
 * mismatched report.
 */
export function parseStoredReport(raw: string | null, repo: string): AutopsyReport | null {
  if (raw === null) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof v !== 'object' || v === null) return null;
  const r = v as Record<string, unknown>;
  if (typeof r['owner'] !== 'string' || typeof r['name'] !== 'string') return null;
  if (`${r['owner']}/${r['name']}` !== repo) return null;
  if (typeof r['generatedAt'] !== 'string' || typeof r['narrative'] !== 'string') return null;
  if (!Array.isArray(r['findings']) || typeof r['truncatedDepCount'] !== 'number') return null;
  if (r['causeOfDeath'] !== null && (typeof r['causeOfDeath'] !== 'object')) return null;
  return v as AutopsyReport;
}

/** Autopsy link for Dead tombstones; null for every other status. */
export function tombstoneAutopsyHref(card: Pick<TombstoneData, 'owner' | 'name' | 'status'>): string | null {
  if (card.status !== 'Dead') return null;
  return `/autopsy?repo=${encodeURIComponent(card.owner)}/${encodeURIComponent(card.name)}`;
}
