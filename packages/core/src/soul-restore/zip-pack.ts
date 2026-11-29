/**
 * Zips a `KiroPack` into a `Uint8Array` using `fflate` (REQ-S7.2).
 *
 * Uses `fflate`'s async `zip` for compatibility with both Node.js and the
 * browser. All entry paths are validated to be relative (no leading `/`,
 * no `..` segments) before insertion — sanitizePath upstream already
 * guarantees this but we double-check here as a defence-in-depth measure.
 */

import { zip } from 'fflate';
import type { KiroPack } from '../types.js';

/** Thrown when a zip entry path is absolute or contains a `..` segment. */
export class ZipPathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ZipPathError';
  }
}

/**
 * Encodes a string as UTF-8 bytes.
 */
function encodeUtf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

/**
 * Returns `true` when `entryPath` is safe to include in a zip:
 *   - Not an absolute path (no leading `/`)
 *   - Contains no `..` path segment
 */
function isSafeZipPath(entryPath: string): boolean {
  if (entryPath.startsWith('/')) return false;
  const segments = entryPath.split('/');
  return !segments.includes('..');
}

/**
 * Builds a zip archive from `pack` and returns it as a `Uint8Array`.
 *
 * Entry paths in the zip match the pack's Map keys exactly (all begin with
 * `.kiro/` as guaranteed by `sanitizePath`). No absolute or traversal paths
 * are ever written (REQ-S7.2).
 *
 * @throws {ZipPathError} If any entry path is absolute or contains `..`.
 */
export function zipPack(pack: KiroPack): Promise<Uint8Array> {
  // Build the fflate input object: { [entryPath]: [Uint8Array, options] }
  const fflateInput: Record<string, [Uint8Array, { level: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 }]> = {};

  for (const [entryPath, content] of pack) {
    if (!isSafeZipPath(entryPath)) {
      throw new ZipPathError(
        `zipPack: unsafe entry path "${entryPath}" — absolute paths and ".." are not allowed`,
      );
    }
    fflateInput[entryPath] = [encodeUtf8(content), { level: 6 }];
  }

  return new Promise<Uint8Array>((resolve, reject) => {
    zip(fflateInput, (err, data) => {
      if (err !== null) {
        reject(err);
      } else {
        resolve(data);
      }
    });
  });
}
