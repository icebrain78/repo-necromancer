/**
 * Tests for zip-pack.ts (REQ-S7.2).
 *
 * Property tests assert for arbitrary `KiroPack` inputs:
 *   - The zip contains exactly the pack's files under the same relative paths.
 *   - Zip entries never escape the archive root (no absolute paths, no `..`).
 *   - Zip entry contents round-trip correctly (encode → zip → unzip → decode).
 */

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { unzip, strFromU8 } from 'fflate';
import { zipPack, ZipPathError } from '../../src/soul-restore/zip-pack.js';
import { buildKiroPack } from '../../src/soul-restore/build-kiro-pack.js';
import { kiroPackInputArb } from './input-arbitrary.js';
import type { KiroPack } from '../../src/types.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Decompresses a zip `Uint8Array` and returns a Map of entry paths to contents.
 */
function unzipToMap(data: Uint8Array): Promise<Map<string, string>> {
  return new Promise((resolve, reject) => {
    unzip(data, (err, files) => {
      if (err !== null) {
        reject(err);
        return;
      }
      const result = new Map<string, string>();
      for (const [path, bytes] of Object.entries(files)) {
        result.set(path, strFromU8(bytes));
      }
      resolve(result);
    });
  });
}

function makeSmallPack(): KiroPack {
  const pack: KiroPack = new Map();
  pack.set('.kiro/steering/product.md', '---\ninclusion: always\n---\n\n# Product\n');
  pack.set('.kiro/steering/tech.md', '---\ninclusion: always\n---\n\n# Tech\n');
  return pack;
}

// ---------------------------------------------------------------------------
// Unit tests
// ---------------------------------------------------------------------------

describe('zipPack', () => {
  it('returns a Uint8Array', async () => {
    const data = await zipPack(makeSmallPack());
    expect(data).toBeInstanceOf(Uint8Array);
    expect(data.length).toBeGreaterThan(0);
  });

  it('round-trip: unzipped entries equal original pack paths and contents', async () => {
    const pack = makeSmallPack();
    const data = await zipPack(pack);
    const unzipped = await unzipToMap(data);

    expect(unzipped.size).toBe(pack.size);
    for (const [path, content] of pack) {
      expect(unzipped.has(path)).toBe(true);
      expect(unzipped.get(path)).toBe(content);
    }
  });

  it('works with an empty pack', async () => {
    const data = await zipPack(new Map());
    expect(data).toBeInstanceOf(Uint8Array);
    // An empty zip is still a valid zip (just very small)
    expect(data.length).toBeGreaterThan(0);
  });

  it('throws ZipPathError for an absolute entry path', async () => {
    const pack: KiroPack = new Map();
    pack.set('/etc/passwd', 'bad content');
    await expect(
      (async () => {
        await zipPack(pack);
      })(),
    ).rejects.toThrow(ZipPathError);
  });

  it('throws ZipPathError for a ".." traversal entry path', async () => {
    const pack: KiroPack = new Map();
    pack.set('../escape', 'bad content');
    await expect(
      (async () => {
        await zipPack(pack);
      })(),
    ).rejects.toThrow(ZipPathError);
  });

  it('round-trips a full 7-file pack built by buildKiroPack', async () => {
    const input = {
      owner: 'alice',
      name: 'my-repo',
      report: {
        owner: 'alice',
        name: 'my-repo',
        generatedAt: '2026-11-01T00:00:00Z',
        findings: [
          {
            id: 'node-eol',
            category: 'runtime' as const,
            severity: 'fatal' as const,
            title: 'Node.js runtime is EOL',
            evidence: 'Node 14 reached EOL.',
            fixHint: 'Upgrade to Node 22 LTS.',
          },
        ],
        causeOfDeath: null,
        narrative: 'Dead.',
        truncatedDepCount: 0,
      },
      packageJson: { name: 'my-repo', description: 'A test repo' },
      readme: null,
      tree: { topLevelDirs: ['src'], topLevelFiles: ['package.json'] },
      currentNodeMajor: 14,
      targetNodeLts: '22',
      packageManager: 'npm' as const,
      generatedAt: '2026-11-01T00:00:00Z',
    };

    const pack = buildKiroPack(input);
    const data = await zipPack(pack);
    const unzipped = await unzipToMap(data);

    expect(unzipped.size).toBe(pack.size);
    for (const [path, content] of pack) {
      expect(unzipped.get(path)).toBe(content);
    }
  });
});

// ---------------------------------------------------------------------------
// Property-based tests (REQ-S7.2)
// ---------------------------------------------------------------------------

describe('zipPack – property tests', () => {
  it('zip entries equal pack paths/contents (round-trip)', async () => {
    await fc.assert(
      fc.asyncProperty(kiroPackInputArb, async (input) => {
        const pack = buildKiroPack(input);
        const data = await zipPack(pack);
        const unzipped = await unzipToMap(data);

        // Same number of entries
        expect(unzipped.size).toBe(pack.size);

        // Every pack entry is in the zip with identical content
        for (const [path, content] of pack) {
          expect(unzipped.has(path)).toBe(true);
          expect(unzipped.get(path)).toBe(content);
        }
      }),
      { numRuns: 50 },
    );
  });

  it('no zip entry has an absolute path or ".." segment', async () => {
    await fc.assert(
      fc.asyncProperty(kiroPackInputArb, async (input) => {
        const pack = buildKiroPack(input);
        const data = await zipPack(pack);
        const unzipped = await unzipToMap(data);

        for (const entryPath of unzipped.keys()) {
          expect(entryPath.startsWith('/')).toBe(false);
          expect(entryPath.split('/').includes('..')).toBe(false);
        }
      }),
      { numRuns: 50 },
    );
  });

  it('zip entry paths match pack keys exactly', async () => {
    await fc.assert(
      fc.asyncProperty(kiroPackInputArb, async (input) => {
        const pack = buildKiroPack(input);
        const data = await zipPack(pack);
        const unzipped = await unzipToMap(data);

        const packPaths = [...pack.keys()].sort();
        const zipPaths = [...unzipped.keys()].sort();
        expect(zipPaths).toEqual(packPaths);
      }),
      { numRuns: 50 },
    );
  });
});
