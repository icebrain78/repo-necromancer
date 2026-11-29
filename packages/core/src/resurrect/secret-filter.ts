/**
 * Secret filter for the LLM fix loop (REQ-R4.2).
 *
 * Before file contents are sent to the LLM, `filterSecrets`:
 *   1. Drops any file whose name matches a blocked pattern
 *      (`.env*`, `*token*`, `*secret*`, `*key*` — case-insensitive).
 *   2. Redacts individual lines inside surviving files when a line contains
 *      a base64-ish string of 40 or more characters.
 *
 * "base64-ish" means: a contiguous run of [A-Za-z0-9+/=_-] with length ≥ 40
 * that could be an API key, JWT, or similar credential.
 */

// ---------------------------------------------------------------------------
// File-name denylist
// ---------------------------------------------------------------------------

/**
 * Patterns that match risky filenames (basename only, not the full path).
 * All comparisons are case-insensitive.
 */
const BLOCKED_BASENAME_PATTERNS: RegExp[] = [
  /^\.env/i,         // .env, .env.local, .env.production, …
  /token/i,          // *token*, *tokens*
  /secret/i,         // *secret*, *secrets*
  /key/i,            // *key*, *keys*, *.pem (contains "key" via "privatekey" etc.)
];

/** Returns true when the file should be dropped entirely. */
function isBlockedFilename(filePath: string): boolean {
  // Use only the basename for the check
  const parts = filePath.replace(/\\/g, '/').split('/');
  const basename = parts[parts.length - 1] ?? filePath;
  return BLOCKED_BASENAME_PATTERNS.some((re) => re.test(basename));
}

// ---------------------------------------------------------------------------
// Line-level redaction
// ---------------------------------------------------------------------------

/**
 * Matches a contiguous run of base64-alphabet characters (including URL-safe
 * and standard variants, plus `=` padding) that is at least 40 chars long.
 * This is intentionally broad to catch JWT tokens, AWS keys, PEM bodies, etc.
 */
const BASE64_ISH_RE = /[A-Za-z0-9+/=_-]{40,}/g;

const REDACT_PLACEHOLDER = '[REDACTED]';

/** Redacts lines that contain a base64-ish string ≥ 40 characters. */
function redactLine(line: string): string {
  // If any match exists in the line, replace the whole match with the placeholder.
  return line.replace(BASE64_ISH_RE, REDACT_PLACEHOLDER);
}

/** Processes the full content of a single file, redacting credential lines. */
function redactContent(content: string): string {
  return content
    .split('\n')
    .map(redactLine)
    .join('\n');
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Filters a map of `filePath → fileContent` to remove secret-carrying files
 * and redact individual credential lines in surviving files.
 *
 * Returns a new object; the input is never mutated.
 */
export function filterSecrets(
  files: Record<string, string>,
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [path, content] of Object.entries(files)) {
    if (isBlockedFilename(path)) continue;
    result[path] = redactContent(content);
  }
  return result;
}
