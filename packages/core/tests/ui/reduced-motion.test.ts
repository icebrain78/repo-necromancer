import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const css = readFileSync(
  fileURLToPath(new URL('../../../../apps/web/app/globals.css', import.meta.url)),
  'utf8',
);

/** Extract the body of a block starting at `open` (index of the "{"). */
function block(src: string, open: number): { body: string; end: number } {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return { body: src.slice(open + 1, i), end: i };
  }
  throw new Error('unbalanced braces');
}

const mediaIdx = css.indexOf('@media (prefers-reduced-motion: reduce)');
const media = block(css, css.indexOf('{', mediaIdx));
const outside = css.slice(0, mediaIdx) + css.slice(media.end + 1);

describe('reduced motion', () => {
  it('has exactly one prefers-reduced-motion block', () => {
    expect(css.match(/prefers-reduced-motion/g)).toHaveLength(1);
  });

  it('disables every animated class (animation declared outside keyframes)', () => {
    const animated = new Set<string>();
    for (const m of outside.matchAll(/(\.[a-z0-9_-]+(?:\s*,\s*\.[a-z0-9_-]+)*)\s*{([^}]*)}/gi)) {
      if (/(^|[;\s])animation\s*:/.test(m[2]!)) {
        for (const sel of m[1]!.split(',')) animated.add(sel.trim().slice(1));
      }
    }
    expect(animated.size).toBeGreaterThan(0);

    const disabled = new Set<string>();
    for (const m of media.body.matchAll(/([^{}]+){([^}]*animation\s*:\s*none[^}]*)}/g)) {
      for (const sel of m[1]!.split(',')) disabled.add(sel.trim().replace(/^\./, ''));
    }
    for (const cls of animated) expect(disabled.has(cls), `.${cls} not disabled`).toBe(true);
  });
});
