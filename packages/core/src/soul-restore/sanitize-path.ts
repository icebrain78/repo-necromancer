/**
 * Path sanitisation for the Soul Restore pack (REQ-S6.2).
 *
 * Every output path of a generated `.kiro/` pack must live under `.kiro/`
 * and must never traverse outside it. `sanitizePath` normalises a path by
 * resolving `.` and `..` segments and forcing the `.kiro/` prefix; a path
 * that would escape the `.kiro/` root after resolution throws a
 * `SanitizationError` instead of being silently rewritten.
 */

/** Thrown when a path attempts to escape the `.kiro/` root. */
export class SanitizationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SanitizationError';
  }
}

/** Directory prefix every pack path must carry. */
const KIRO_PREFIX = '.kiro/';

/**
 * Normalises `p` and returns a path guaranteed to start with `.kiro/`.
 *
 * - Empty and `.` segments are dropped.
 * - `..` segments are resolved by popping the previous segment; a `..` that
 *   pops past the root is an escape attempt and throws `SanitizationError`.
 * - An existing `.kiro` / `.kiro/…` prefix is stripped first so it is never
 *   duplicated.
 * - Backslashes are treated as separators (Windows-style input cannot
 *   smuggle a segment through).
 *
 * Examples:
 *   sanitizePath('.kiro/steering/product.md') → '.kiro/steering/product.md'
 *   sanitizePath('steering/product.md')       → '.kiro/steering/product.md'
 *   sanitizePath('a/./b')                     → '.kiro/a/b'
 *   sanitizePath('a/../b')                    → '.kiro/b'
 *   sanitizePath('../../etc/passwd')          → throws SanitizationError
 */
export function sanitizePath(p: string): string {
  if (typeof p !== 'string') {
    throw new SanitizationError(`path must be a string, got ${String(p)}`);
  }

  // Treat backslashes as separators so Windows-style input cannot hide a segment.
  const normalised = p.replace(/\\/g, '/');

  // Strip an existing .kiro prefix so it is not duplicated.
  let body = normalised;
  if (body === '.kiro' || body.startsWith(KIRO_PREFIX)) {
    body = body.slice(KIRO_PREFIX.length);
  }

  const segments: string[] = [];
  for (const segment of body.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      if (segments.length === 0) {
        throw new SanitizationError(
          `path escapes the .kiro/ root: ${JSON.stringify(p)}`,
        );
      }
      segments.pop();
      continue;
    }
    segments.push(segment);
  }

  return KIRO_PREFIX + segments.join('/');
}
