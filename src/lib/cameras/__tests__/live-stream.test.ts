import { describe, expect, it } from 'vitest';
import { iri, lit, type Statement } from '$lib/rdf/types';
import { isStreamName, liveStreamMapFrom, LIVE_STREAM_PREDICATE } from '$lib/cameras/live-stream';
import { isMetaPredicate } from '$lib/rdf/types';

function stmt(subject: string, value: string, status: Statement['status'] = 'confirmed'): Statement {
  return {
    id: `${subject}-${value}-${status}`,
    s: iri(subject),
    p: iri(LIVE_STREAM_PREDICATE),
    o: lit(value),
    g: iri('urn:test:cameras'),
    sourceId: 'test',
    confidence: 1,
    status,
    createdAt: 0,
    updatedAt: 0
  };
}

describe('isStreamName', () => {
  it('accepts go2rtc stream keys', () => {
    for (const name of ['yard', 'side-gate', 'porch_hd', 'cam.1', 'A1']) expect(isStreamName(name)).toBe(true);
  });

  it('refuses URLs and anything that could carry a credential', () => {
    for (const value of ['rtsp://admin:pw@10.0.0.5:554/live', 'admin:pw@cam', 'http://localhost:1984', '../etc', '', ' ', 'a b', '-lead'])
      expect(isStreamName(value)).toBe(false);
  });
});

describe('liveStreamMapFrom', () => {
  it('maps each camera entity to its stream name', () => {
    const map = liveStreamMapFrom([stmt('urn:kbase:concept/yard-cam', 'yard'), stmt('urn:kbase:concept/gate-cam', ' gate ')]);
    expect([...map]).toEqual([
      ['urn:kbase:concept/yard-cam', 'yard'],
      ['urn:kbase:concept/gate-cam', 'gate']
    ]);
  });

  it('skips rejected, superseded and pending-removal values, and keeps the first valid one', () => {
    const map = liveStreamMapFrom([
      stmt('urn:kbase:concept/yard-cam', 'old', 'rejected'),
      stmt('urn:kbase:concept/yard-cam', 'rtsp://u:p@host/live'),
      stmt('urn:kbase:concept/yard-cam', 'yard'),
      stmt('urn:kbase:concept/yard-cam', 'yard-hd'),
      stmt('urn:kbase:concept/gone-cam', 'gone', 'pending-removal')
    ]);
    expect([...map]).toEqual([['urn:kbase:concept/yard-cam', 'yard']]);
  });

  it('is an attribute of the entity, never an edge to a literal value', () => {
    expect(isMetaPredicate(LIVE_STREAM_PREDICATE)).toBe(true);
  });
});
