import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { contrastRatio, parseHexColor } from '../../src/ui/contrast.js';

const css = readFileSync(
  fileURLToPath(new URL('../../../../apps/web/app/globals.css', import.meta.url)),
  'utf8',
);

function palette(): Record<string, string> {
  const root = /:root\s*{([^}]*)}/.exec(css)?.[1] ?? '';
  const out: Record<string, string> = {};
  for (const m of root.matchAll(/--(rn-[a-z-]+):\s*(#[0-9a-fA-F]{3,6})\s*;/g)) out[m[1]!] = m[2]!;
  return out;
}

/** [foreground, background, minimum ratio]. 4.5 text, 3 for UI components. */
const PAIRS: ReadonlyArray<[string, string, number]> = [
  ['rn-text', 'rn-bg', 4.5],
  ['rn-text', 'rn-surface', 4.5],
  ['rn-text', 'rn-surface-raised', 4.5],
  ['rn-text-muted', 'rn-bg', 4.5],
  ['rn-text-muted', 'rn-surface', 4.5],
  ['rn-text-muted', 'rn-surface-raised', 4.5],
  ['rn-accent', 'rn-bg', 4.5],
  ['rn-accent', 'rn-surface', 4.5],
  ['rn-danger', 'rn-bg', 4.5],
  ['rn-danger', 'rn-surface', 4.5],
  ['rn-ok', 'rn-bg', 4.5],
  ['rn-ok', 'rn-surface', 4.5],
  ['rn-warn', 'rn-bg', 4.5],
  ['rn-warn', 'rn-surface', 4.5],
  ['rn-ink', 'rn-paper', 4.5],
  ['rn-ink-muted', 'rn-paper', 4.5],
  ['rn-stamp', 'rn-paper', 4.5],
  ['rn-border', 'rn-bg', 3],
  ['rn-border', 'rn-surface', 3],
  ['rn-border', 'rn-surface-raised', 3],
];

describe('palette contrast (WCAG AA)', () => {
  const p = palette();

  it('defines every colour used in the pairs', () => {
    for (const [fg, bg] of PAIRS) {
      expect(p[fg], fg).toBeDefined();
      expect(p[bg], bg).toBeDefined();
    }
  });

  it.each(PAIRS)('%s on %s >= %s:1', (fg, bg, min) => {
    const ratio = contrastRatio(p[fg]!, p[bg]!);
    expect(ratio).not.toBeNull();
    expect(ratio!).toBeGreaterThanOrEqual(min);
  });
});

describe('contrastRatio', () => {
  const hex = fc.integer({ min: 0, max: 0xffffff }).map((n) => `#${n.toString(16).padStart(6, '0')}`);
  it('property: symmetric and within [1, 21]', () => {
    fc.assert(
      fc.property(hex, hex, (a, b) => {
        const r = contrastRatio(a, b)!;
        expect(r).toBeCloseTo(contrastRatio(b, a)!, 10);
        expect(r).toBeGreaterThanOrEqual(1);
        expect(r).toBeLessThanOrEqual(21.0001);
      }),
    );
  });
  it('black on white is 21 and junk is null', () => {
    expect(contrastRatio('#000', '#ffffff')).toBeCloseTo(21, 5);
    expect(parseHexColor('nope')).toBeNull();
    expect(contrastRatio('red', '#fff')).toBeNull();
  });
});
