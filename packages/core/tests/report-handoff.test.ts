import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import {
  parseStoredReport,
  reportStorageKey,
  tombstoneAutopsyHref,
} from '../src/report-handoff.js';
import type { AutopsyReport, RepoStatus } from '../src/types.js';

const STATUSES: RepoStatus[] = ['Dead', 'Undead', 'UnknownSpecies'];
const seg = fc.stringMatching(/^[a-zA-Z0-9_.-]{1,20}$/);

const reportArb = fc.record({
  owner: seg,
  name: seg,
  generatedAt: fc.constant('2026-01-01T00:00:00.000Z'),
  findings: fc.constant([]),
  causeOfDeath: fc.constant(null),
  narrative: fc.string(),
  truncatedDepCount: fc.nat(),
}) as fc.Arbitrary<AutopsyReport>;

describe('tombstoneAutopsyHref', () => {
  it('links Dead tombstones to /autopsy?repo=owner/name', () => {
    expect(tombstoneAutopsyHref({ owner: 'a', name: 'b', status: 'Dead' })).toBe('/autopsy?repo=a/b');
  });

  it('property: only Dead tombstones get an autopsy link', () => {
    fc.assert(
      fc.property(seg, seg, fc.constantFrom(...STATUSES), (owner, name, status) => {
        const href = tombstoneAutopsyHref({ owner, name, status });
        if (status === 'Dead') expect(href).toBe(`/autopsy?repo=${encodeURIComponent(owner)}/${encodeURIComponent(name)}`);
        else expect(href).toBeNull();
      }),
    );
  });
});

describe('parseStoredReport', () => {
  it('property: round-trips a report for its own repo', () => {
    fc.assert(
      fc.property(reportArb, (r) => {
        expect(parseStoredReport(JSON.stringify(r), `${r.owner}/${r.name}`)).toEqual(r);
      }),
    );
  });

  it('property: rejects a report stored for a different repo', () => {
    fc.assert(
      fc.property(reportArb, (r) => {
        expect(parseStoredReport(JSON.stringify(r), `${r.owner}/${r.name}-x`)).toBeNull();
      }),
    );
  });

  it('property: never throws and rejects junk', () => {
    fc.assert(
      fc.property(fc.option(fc.string(), { nil: null }), (raw) => {
        expect(parseStoredReport(raw, 'a/b')).toBeNull();
      }),
    );
  });

  it('rejects null, empty object and non-object JSON', () => {
    for (const raw of [null, '', '{}', '[]', 'null', '42']) {
      expect(parseStoredReport(raw, 'a/b')).toBeNull();
    }
  });

  it('storage key is per repo', () => {
    expect(reportStorageKey('a/b')).toBe('necromancer:report:a/b');
  });
});
