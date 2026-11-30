import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { formatBeforeAfter } from '../../src/ui/before-after.js';
import { caseNumber } from '../../src/ui/case-number.js';
import { groupStages, type StageState } from '../../src/ui/timeline.js';

const counts = fc.record({ pass: fc.nat(100000), fail: fc.nat(100000) });
const nullableCounts = fc.option(counts, { nil: null });

describe('formatBeforeAfter', () => {
  it('formats the documented example shape', () => {
    expect(formatBeforeAfter({ pass: 3, fail: 2 }, { pass: 5, fail: 0 })).toBe('3 passing / 2 failing -> 5 passing');
  });

  it('shows failures on the after side when any remain', () => {
    expect(formatBeforeAfter({ pass: 1, fail: 1 }, { pass: 1, fail: 1 })).toBe('1 passing / 1 failing -> 1 passing / 1 failing');
  });

  it('renders null counts as unknown', () => {
    expect(formatBeforeAfter(null, null)).toBe('unknown -> unknown');
    expect(formatBeforeAfter(null, { pass: 2, fail: 0 })).toBe('unknown -> 2 passing');
  });

  it('property: contains every measured number and "unknown" exactly for nulls', () => {
    fc.assert(
      fc.property(nullableCounts, nullableCounts, (b, a) => {
        const s = formatBeforeAfter(b, a);
        expect(s.includes(' -> ')).toBe(true);
        const [left, right] = s.split(' -> ') as [string, string];
        if (b === null) expect(left).toBe('unknown');
        else expect(left).toBe(`${b.pass} passing / ${b.fail} failing`);
        if (a === null) expect(right).toBe('unknown');
        else expect(right.startsWith(`${a.pass} passing`)).toBe(true);
      }),
    );
  });
});

describe('caseNumber', () => {
  it('property: deterministic, case-insensitive, well formed', () => {
    fc.assert(
      fc.property(fc.string(), fc.string(), (o, n) => {
        const c = caseNumber(o, n);
        expect(c).toMatch(/^RN-[0-9A-F]{6}$/);
        expect(caseNumber(o, n)).toBe(c);
        expect(caseNumber(o.toUpperCase(), n.toUpperCase())).toBe(caseNumber(o.toLowerCase(), n.toLowerCase()));
      }),
    );
  });
});

describe('groupStages', () => {
  const state = fc.constantFrom<StageState>('pending', 'active', 'done', 'failed');
  it('passes dig and rising through and fails heartbeat on any failure', () => {
    fc.assert(
      fc.property(fc.tuple(state, state, state, state, state), ([clone, baseline, upgrade, fix, result]) => {
        const g = groupStages({ clone, baseline, upgrade, 'fix-loop': fix, result });
        expect(g.dig).toBe(clone);
        expect(g.rising).toBe(result);
        if ([baseline, upgrade, fix].includes('failed')) expect(g.heartbeat).toBe('failed');
        if ([baseline, upgrade, fix].every((s) => s === 'done')) expect(g.heartbeat).toBe('done');
        if ([baseline, upgrade, fix].every((s) => s === 'pending')) expect(g.heartbeat).toBe('pending');
      }),
    );
  });
});
