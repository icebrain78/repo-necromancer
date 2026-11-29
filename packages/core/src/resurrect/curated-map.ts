/**
 * Curated map of deprecated/dead packages to their recommended replacements.
 * Keys are the deprecated package name; values are the replacement name.
 *
 * Used by `planDeterministicFixes` to generate package-swap fixes.
 * This is intentionally kept small and conservative — only add entries
 * when the replacement is a drop-in or the migration path is mechanical.
 */
export const DEPRECATED_PKG_MAP: Record<string, string> = {
  /** node-sass was deprecated in favour of the pure-JS Dart Sass port. */
  'node-sass': 'sass',
  /** request is unmaintained; node-fetch is the standard replacement for simple HTTP. */
  request: 'node-fetch',
  /** crypt is an ancient binding; bcrypt-ts is a maintained TypeScript alternative. */
  crypt: 'bcrypt-ts',
  /**
   * uuid versions below 4 are deprecated ("Please upgrade"); the recommended
   * replacement is a modern uuid. A self-mapping entry (`uuid` → `uuid`) marks
   * this as a version-gated bump: the planner only fires it when the declared
   * range resolves to a major below 4, and then plans an upgrade to the
   * modern major instead of a package-name swap.
   */
  uuid: 'uuid',
};
