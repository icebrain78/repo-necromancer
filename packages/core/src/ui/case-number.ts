/** Deterministic coroner's case number derived from a repo name. */

/** "RN-" + 6 uppercase hex digits (FNV-1a of the lower-cased "owner/name"). */
export function caseNumber(owner: string, name: string): string {
  const s = `${owner}/${name}`.toLowerCase();
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `RN-${(h & 0xffffff).toString(16).toUpperCase().padStart(6, '0')}`;
}
