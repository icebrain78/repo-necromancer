/**
 * Property tests for the replay recording format (demo-polish task 2).
 */

import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { parseRecording, serializeRecording, type Recording } from '../../src/resurrect/recording.js';
import type { ResurrectionEvent } from '../../src/types.js';

// JSON round-trip normalises nested -0 to 0 so deep equality is stable.
const jsonValue = fc.jsonValue({ maxDepth: 3 }).map((v) => JSON.parse(JSON.stringify(v)) as unknown);
const jsonRecord = fc.dictionary(fc.string(), jsonValue).map((d) => {
  // JSON.parse turns a "__proto__" key into an own property; drop it for a stable equality check.
  delete d['__proto__'];
  return d;
});

const eventArb: fc.Arbitrary<ResurrectionEvent> = fc
  .record(
    {
      jobId: fc.string(),
      repo: fc.string(),
      stage: fc.constantFrom('clone', 'baseline', 'upgrade', 'fix-loop', 'result' as const),
      message: fc.string(),
      timestamp: fc.date({ noInvalidDate: true }).map((d) => d.toISOString()),
      data: jsonRecord,
    },
    { requiredKeys: ['jobId', 'repo', 'stage', 'message', 'timestamp'] },
  )
  .map((e) => e as ResurrectionEvent);

const recordingArb: fc.Arbitrary<Recording> = fc.record({
  repo: fc.string(),
  recordedAt: fc.date({ noInvalidDate: true }).map((d) => d.toISOString()),
  events: fc.array(eventArb, { minLength: 1, maxLength: 8 }),
  result: jsonRecord,
});

describe('recording', () => {
  it('round-trips: parse(serialize(r)) equals r', () => {
    fc.assert(
      fc.property(recordingArb, (r) => {
        expect(parseRecording(JSON.parse(serializeRecording(r)))).toEqual(r);
      }),
    );
  });

  it('serialize is stable through a parse/serialize cycle', () => {
    fc.assert(
      fc.property(recordingArb, (r) => {
        const once = serializeRecording(r);
        const parsed = parseRecording(JSON.parse(once));
        expect(parsed).not.toBeNull();
        expect(serializeRecording(parsed!)).toBe(once);
      }),
    );
  });

  it('returns null and never throws for arbitrary junk', () => {
    fc.assert(
      fc.property(fc.anything(), (junk) => {
        expect(() => parseRecording(junk)).not.toThrow();
      }),
    );
    fc.assert(
      fc.property(jsonValue, (junk) => {
        expect(parseRecording(junk)).toBeNull();
      }),
    );
  });

  it('rejects a recording with no events or a malformed event', () => {
    fc.assert(
      fc.property(recordingArb, (r) => {
        expect(parseRecording({ ...r, events: [] })).toBeNull();
        expect(parseRecording({ ...r, events: [...r.events, { stage: 'clone' }] })).toBeNull();
        expect(parseRecording({ ...r, result: null })).toBeNull();
      }),
    );
  });
});
