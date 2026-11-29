import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { sanitizePath, SanitizationError } from '../../src/soul-restore/sanitize-path.js';

// ---------------------------------------------------------------------------
// Unit tests
// ---------------------------------------------------------------------------

describe('sanitizePath – unit tests', () => {
  it('passes through a well-formed .kiro/ path unchanged', () => {
    expect(sanitizePath('.kiro/steering/product.md')).toBe('.kiro/steering/product.md');
  });

  it('prepends .kiro/ when the prefix is absent', () => {
    expect(sanitizePath('steering/product.md')).toBe('.kiro/steering/product.md');
  });

  it('does not duplicate .kiro/ when the prefix is already present', () => {
    expect(sanitizePath('.kiro/hooks/test-on-save.json')).toBe('.kiro/hooks/test-on-save.json');
  });

  it('resolves a . segment', () => {
    expect(sanitizePath('.kiro/a/./b')).toBe('.kiro/a/b');
  });

  it('resolves a .. segment within the .kiro/ root', () => {
    expect(sanitizePath('.kiro/a/../b')).toBe('.kiro/b');
  });

  it('throws SanitizationError for .. that escapes .kiro/', () => {
    expect(() => sanitizePath('.kiro/../etc/passwd')).toThrow(SanitizationError);
  });

  it('throws SanitizationError for a path starting with ../../', () => {
    expect(() => sanitizePath('../../etc/passwd')).toThrow(SanitizationError);
  });

  it('throws SanitizationError for a path that is just ..', () => {
    expect(() => sanitizePath('.kiro/..')).toThrow(SanitizationError);
  });

  it('handles an empty string gracefully (no segments → .kiro/)', () => {
    expect(sanitizePath('')).toBe('.kiro/');
  });

  it('handles a path that is just .kiro (no trailing slash)', () => {
    expect(sanitizePath('.kiro')).toBe('.kiro/');
  });

  it('normalises backslash separators', () => {
    expect(sanitizePath('.kiro\\steering\\product.md')).toBe('.kiro/steering/product.md');
  });

  it('removes redundant leading slashes', () => {
    // Leading slash becomes an empty segment, dropped
    expect(sanitizePath('/steering/product.md')).toBe('.kiro/steering/product.md');
  });

  it('throws SanitizationError mentioning the original input', () => {
    const bad = '.kiro/../etc/secret';
    try {
      sanitizePath(bad);
      expect.fail('expected SanitizationError');
    } catch (err) {
      expect(err).toBeInstanceOf(SanitizationError);
      expect((err as SanitizationError).message).toContain(bad);
    }
  });
});

// ---------------------------------------------------------------------------
// Property-based tests (REQ-S7.1 path safety invariants)
// ---------------------------------------------------------------------------

describe('sanitizePath – property tests', () => {
  /**
   * For any string that does NOT contain a `..`-escape sequence that would
   * blow past the root, the output always starts with `.kiro/`.
   */
  it('output always starts with .kiro/', () => {
    // We generate paths that are safe (no upward escapes above .kiro/)
    const safePath = fc
      .array(
        fc.stringMatching(/^[a-z0-9_-]+$/),
        { minLength: 0, maxLength: 6 },
      )
      .map((segs) => '.kiro/' + segs.join('/'));

    fc.assert(
      fc.property(safePath, (p) => {
        const result = sanitizePath(p);
        return result.startsWith('.kiro/');
      }),
    );
  });

  /**
   * The output never contains a `..` segment, regardless of input.
   * When input tries to escape, we expect a throw — either outcome
   * satisfies the invariant that `..` never appears in a returned value.
   */
  it('output never contains a .. segment', () => {
    fc.assert(
      fc.property(fc.string(), (p) => {
        try {
          const result = sanitizePath(p);
          // Ensure no `..` segment in the output
          const segments = result.split('/');
          return segments.every((s) => s !== '..');
        } catch (err) {
          // A SanitizationError is an acceptable outcome for escape attempts
          return err instanceof SanitizationError;
        }
      }),
    );
  });

  /**
   * Paths that cannot possibly escape (no `..` in input after stripping
   * the .kiro prefix) always return without throwing.
   */
  it('never throws for inputs without .. segments', () => {
    const noDoubleDot = fc
      .array(
        fc
          .stringMatching(/^[a-zA-Z0-9_.-]+$/)
          .filter((s) => s !== '..' && s !== '.'),
        { minLength: 1, maxLength: 5 },
      )
      .map((segs) => segs.join('/'));

    fc.assert(
      fc.property(noDoubleDot, (p) => {
        expect(() => sanitizePath(p)).not.toThrow();
      }),
    );
  });

  /**
   * The function is idempotent: applying it twice gives the same result
   * as applying it once (for inputs that do not throw).
   */
  it('is idempotent: sanitizePath(sanitizePath(p)) === sanitizePath(p)', () => {
    const safePath = fc
      .array(
        fc.stringMatching(/^[a-z0-9_-]+$/),
        { minLength: 1, maxLength: 4 },
      )
      .map((segs) => segs.join('/'));

    fc.assert(
      fc.property(safePath, (p) => {
        const once = sanitizePath(p);
        const twice = sanitizePath(once);
        return once === twice;
      }),
    );
  });
});
