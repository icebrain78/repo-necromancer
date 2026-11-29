/**
 * Tests for `filterSecrets` (Resurrect task 3, REQ-R4.2).
 *
 * Unit tests cover:
 *   - .env file is dropped entirely
 *   - file with a long base64-ish line is redacted
 *   - clean file passes through unchanged
 *
 * Property test: output never contains a key matching the blocked patterns.
 */

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { filterSecrets } from '../../src/resurrect/secret-filter.js';

// ---------------------------------------------------------------------------
// Unit tests: filename filtering
// ---------------------------------------------------------------------------

describe('filterSecrets – filename denylist', () => {
  it('drops a .env file', () => {
    const input = { '.env': 'NODE_ENV=production\nAPI_KEY=secret' };
    const output = filterSecrets(input);
    expect(output).not.toHaveProperty('.env');
  });

  it('drops .env.local, .env.production, etc.', () => {
    const input = {
      '.env.local': 'FOO=bar',
      '.env.production': 'BAZ=qux',
    };
    const output = filterSecrets(input);
    expect(Object.keys(output)).toHaveLength(0);
  });

  it('drops a file named "api-token.txt"', () => {
    const input = { 'api-token.txt': 'some-token-value' };
    const output = filterSecrets(input);
    expect(output).not.toHaveProperty('api-token.txt');
  });

  it('drops a file named "auth-secret.json"', () => {
    const input = { 'auth-secret.json': '{"key":"value"}' };
    const output = filterSecrets(input);
    expect(output).not.toHaveProperty('auth-secret.json');
  });

  it('drops a file named "private-key.pem"', () => {
    const input = { 'private-key.pem': '-----BEGIN RSA PRIVATE KEY-----\n...' };
    const output = filterSecrets(input);
    expect(output).not.toHaveProperty('private-key.pem');
  });

  it('keeps files in nested paths — only basename is checked', () => {
    // "src/config.ts" should NOT be dropped even though the path contains no blocked words
    const input = { 'src/config.ts': 'export const foo = 1;' };
    const output = filterSecrets(input);
    expect(output).toHaveProperty('src/config.ts');
  });

  it('drops a file in a nested path when basename is blocked', () => {
    const input = { 'config/.env': 'SECRET=value' };
    const output = filterSecrets(input);
    expect(output).not.toHaveProperty('config/.env');
  });
});

// ---------------------------------------------------------------------------
// Unit tests: line-level redaction
// ---------------------------------------------------------------------------

const LONG_BASE64 = 'A'.repeat(40); // exactly 40 chars — should be redacted
const SHORT_VALUE = 'A'.repeat(39); // 39 chars — should NOT be redacted

describe('filterSecrets – line redaction', () => {
  it('redacts a line containing a 40-char base64-ish string', () => {
    const input = { 'package.json': `{"name":"test","apiKey":"${LONG_BASE64}"}` };
    const output = filterSecrets(input);
    expect(output['package.json']).toBeDefined();
    expect(output['package.json']).not.toContain(LONG_BASE64);
    expect(output['package.json']).toContain('[REDACTED]');
  });

  it('does NOT redact a line with a 39-char string', () => {
    const content = `const short = "${SHORT_VALUE}";`;
    const input = { 'src/util.ts': content };
    const output = filterSecrets(input);
    expect(output['src/util.ts']).toBe(content);
  });

  it('clean file (no long base64) passes through unchanged', () => {
    const content = 'export const greeting = "hello world";\nconsole.log(greeting);\n';
    const input = { 'src/index.ts': content };
    const output = filterSecrets(input);
    expect(output['src/index.ts']).toBe(content);
  });

  it('redacts a JWT-looking token (long base64url segment ≥ 40 chars)', () => {
    // Realistic JWT: header (36) . payload (≥ 40) . signature
    const jwtLike =
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkphbmUgRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
    const input = { 'src/auth.ts': `const token = "${jwtLike}";` };
    const output = filterSecrets(input);
    expect(output['src/auth.ts']).not.toContain(jwtLike);
    expect(output['src/auth.ts']).toContain('[REDACTED]');
  });

  it('redacts only the matching portion on a line, preserving the rest', () => {
    const content = `name: myapp, token: ${LONG_BASE64}, other: clean`;
    const input = { 'config.yml': content };
    const output = filterSecrets(input);
    expect(output['config.yml']).toContain('name: myapp');
    expect(output['config.yml']).toContain('[REDACTED]');
    expect(output['config.yml']).not.toContain(LONG_BASE64);
  });

  it('handles multi-line content correctly', () => {
    const content = [
      'line 1 — clean',
      `line 2 — secret: ${LONG_BASE64}`,
      'line 3 — clean',
    ].join('\n');
    const input = { 'src/config.ts': content };
    const output = filterSecrets(input);
    const lines = (output['src/config.ts'] ?? '').split('\n');
    expect(lines[0]).toBe('line 1 — clean');
    expect(lines[1]).toContain('[REDACTED]');
    expect(lines[2]).toBe('line 3 — clean');
  });
});

// ---------------------------------------------------------------------------
// Unit tests: empty input
// ---------------------------------------------------------------------------

describe('filterSecrets – edge cases', () => {
  it('returns empty object for empty input', () => {
    expect(filterSecrets({})).toEqual({});
  });

  it('does not mutate the input object', () => {
    const input = { 'package.json': '{"name":"test"}', '.env': 'SECRET=1' };
    const inputCopy = { ...input };
    filterSecrets(input);
    expect(input).toEqual(inputCopy);
  });
});

// ---------------------------------------------------------------------------
// Property test
// ---------------------------------------------------------------------------

/** Blocked basename patterns from the implementation. */
const BLOCKED_PATTERNS = [/^\.env/i, /token/i, /secret/i, /key/i];

function isBlockedBasename(filePath: string): boolean {
  const parts = filePath.replace(/\\/g, '/').split('/');
  const basename = parts[parts.length - 1] ?? filePath;
  return BLOCKED_PATTERNS.some((re) => re.test(basename));
}

describe('filterSecrets (property)', () => {
  it('output never contains a key whose basename matches the blocked patterns', () => {
    const arbitraryFilePath = fc.oneof(
      // Definitely blocked names
      fc.constantFrom(
        '.env',
        '.env.local',
        'token.txt',
        'auth-secret.json',
        'private-key.pem',
        'secret_config.yml',
      ),
      // Safe names
      fc.constantFrom(
        'src/index.ts',
        'package.json',
        'README.md',
        'src/utils/helper.ts',
      ),
      // Arbitrary file name
      fc
        .string({ minLength: 1, maxLength: 30 })
        .map((s) => s.replace(/[/\\]/g, '-')),
    );

    const arbitraryFiles = fc.dictionary(
      arbitraryFilePath,
      fc.string({ maxLength: 200 }),
    );

    fc.assert(
      fc.property(arbitraryFiles, (files) => {
        const output = filterSecrets(files);
        for (const key of Object.keys(output)) {
          if (isBlockedBasename(key)) return false;
        }
        return true;
      }),
      { numRuns: 400 },
    );
  });
});
