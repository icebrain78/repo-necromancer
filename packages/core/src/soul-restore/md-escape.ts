/**
 * Inline sanitisation for untrusted repo data interpolated into markdown
 * (REQ-S6.2).
 *
 * Repo-provided strings (package names, descriptions, README fragments,
 * directory names) may contain control characters or CRLF sequences that
 * could otherwise break generated markdown structure. `inlineText` collapses
 * all whitespace runs to single spaces and strips control characters, making
 * the value safe for a single line of markdown. `multiLineText` keeps line
 * breaks but still strips control characters other than `\n` and `\t`.
 */

const CONTROL_CHARS = /[\u0000-\u0008\u000B-\u001F\u007F]/g;

/** Collapses whitespace and strips control characters (single-line use). */
export function inlineText(value: string): string {
  return value.replace(CONTROL_CHARS, ' ').replace(/\s+/g, ' ').trim();
}

/** Strips control characters but preserves line structure (README excerpts). */
export function multiLineText(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\r\n?/g, '\n');
}
