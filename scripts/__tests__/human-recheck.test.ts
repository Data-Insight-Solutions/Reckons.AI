import { describe, expect, it } from 'vitest';
import { assess, dateOf, malformed, readEntities, type Entity } from '../offline/human-recheck';

/**
 * F34.6 (Matt, 2026-11-25): "One human validation in the past, does not mean a feature is validated
 * now." Synthetic provenance records only — urn:test-recheck/… entities, linked files like
 * src/example/a.ts. Nothing here reads the real static/*.ttl: `lastChange` is a plain function from
 * a Record the test writes, so every verdict below is decided by dates alone.
 */
const e = (over: Partial<Entity>): Entity => ({ iri: 'urn:test-recheck/x', checked: [], asked: [], files: [], ...over });
const changed = (m: Record<string, string>) => (f: string) => m[f] ?? null;

describe('dateOf', () => {
  it('returns the leading ISO date of a dated provenance record', () => {
    expect(dateOf('2026-11-25: listened in Firefox')).toBe('2026-11-25');
    expect(dateOf('2026-11-25 words follow the date')).toBe('2026-11-25');
  });

  it('gives null for text that carries no leading date', () => {
    expect(dateOf('listened 2026-11-25')).toBeNull();
    expect(dateOf('no date given')).toBeNull();
    expect(dateOf('')).toBeNull();
  });

  it('trims leading spaces before reading the date', () => {
    expect(dateOf('   2026-11-25: looked')).toBe('2026-11-25');
    expect(dateOf('\t2026-11-25: looked')).toBe('2026-11-25');
  });
});

describe('assess — OPEN', () => {
  it('a recheck asked for and never checked is OPEN', () => {
    expect(assess(e({ asked: ['2026-11-25: listen after a reload'] }), changed({}))?.state).toBe('OPEN');
  });

  it('an ask dated after the latest check reopens an entity as OPEN', () => {
    expect(assess(e({ asked: ['2026-11-25: again'], checked: ['2026-11-01: once'] }), changed({}))?.state).toBe('OPEN');
  });

  it('an undated ask is always OPEN — deliberate: an undated request cannot be shown to be answered', () => {
    // assess treats a null date as "never answered": there is nothing to compare the check against,
    // so the request stays open forever until a person dates it. This is the intended behaviour,
    // not an accident — pinned here so a future change has to fail this test first.
    expect(assess(e({ asked: ['no date given'], checked: ['2026-11-01: once'] }), changed({}))?.state).toBe('OPEN');
    expect(assess(e({ asked: ['no date given'] }), changed({}))?.state).toBe('OPEN');
  });

  it('a same-day ask stays open — current behaviour, flagged for the council', () => {
    // The comparison in assess is `d >= checked`, so an ask dated the same day as the latest
    // check counts as open today. Pinned as current behaviour; deliberately NOT changed here.
    expect(assess(e({ asked: ['2026-11-25: look again'], checked: ['2026-11-25: Matt looked'] }), changed({}))?.state).toBe('OPEN');
  });

  it('the LATEST check is the one compared: an ask between two checks does not reopen an entity checked after it', () => {
    const v = assess(
      e({ checked: ['2026-11-01: first', '2026-11-20: second'], asked: ['2026-11-10: mid'], files: ['src/example/a.ts'] }),
      changed({ 'src/example/a.ts': '2026-11-05' })
    );
    expect(v?.state).toBe('CURRENT');
    // …and an ask after the newer check still reopens it
    expect(assess(e({ checked: ['2026-11-01: first', '2026-11-20: second'], asked: ['2026-11-21: again'] }), changed({}))?.state).toBe('OPEN');
  });
});

describe('assess — STALE', () => {
  it('a check goes STALE when a linked file changes after it, naming the newest change', () => {
    const v = assess(
      e({ checked: ['2026-11-01: Matt looked'], files: ['src/example/a.ts', 'src/example/b.ts'] }),
      changed({ 'src/example/a.ts': '2026-11-10', 'src/example/b.ts': '2026-11-20' })
    );
    expect(v).toMatchObject({ state: 'STALE', why: 'checked 2026-11-01; src/example/b.ts changed 2026-11-20' });
  });
});

describe('assess — CURRENT', () => {
  it('a check made after the request closes it, and is CURRENT while its linked files stay unchanged', () => {
    const v = assess(
      e({ asked: ['2026-11-25: listen'], checked: ['2026-11-26: Matt listened'], files: ['src/example/a.ts'] }),
      changed({ 'src/example/a.ts': '2026-11-20' })
    );
    expect(v?.state).toBe('CURRENT');
  });

  it('a linked file unknown to git (lastChange returns null) does not make it STALE', () => {
    const v = assess(
      e({ checked: ['2026-11-26: Matt looked'], files: ['src/example/a.ts', 'src/example/never-committed.ts'] }),
      changed({ 'src/example/a.ts': '2026-11-20' })
    );
    expect(v?.state).toBe('CURRENT');
  });
});

describe('assess — nothing to say', () => {
  it('says nothing about an entity nobody asked about or checked', () => {
    expect(assess(e({ files: ['src/example/a.ts'] }), changed({ 'src/example/a.ts': '2026-11-20' }))).toBeNull();
  });
});

describe('readEntities', () => {
  const q = (s: string, p: string, o: string) => ({ subject: { value: s }, predicate: { value: p }, object: { value: o } });
  const P = 'urn:kbase:predicate/';
  const LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';

  it('collects the provenance records, requests, the three linked-file predicates and the first label; drops entities with neither a check nor an ask', () => {
    const entities = readEntities([
      q('urn:test-recheck/x', P + 'human-checked', '2026-11-01: ok'),
      q('urn:test-recheck/x', P + 'tested-by', 'src/example/t.ts'),
      q('urn:test-recheck/x', P + 'has-file', 'src/example/h.ts'),
      q('urn:test-recheck/x', P + 'touches-file', 'src/example/c.ts'),
      q('urn:test-recheck/x', LABEL, 'First label'),
      q('urn:test-recheck/x', LABEL, 'Second label'),
      q('urn:test-recheck/y', P + 'needs-human-recheck', '2026-11-02: look here'),
      q('urn:test-recheck/z', P + 'tested-by', 'src/example/z.ts') // a file link alone is not a request: dropped
    ]);
    expect(entities).toHaveLength(2);
    expect(entities[0]).toMatchObject({
      iri: 'urn:test-recheck/x',
      label: 'First label',
      checked: ['2026-11-01: ok'],
      asked: [],
      files: ['src/example/t.ts', 'src/example/h.ts', 'src/example/c.ts']
    });
    expect(entities[1]).toMatchObject({ iri: 'urn:test-recheck/y', asked: ['2026-11-02: look here'], files: [] });
  });
});

describe('malformed', () => {
  it('accepts a value that starts with "YYYY-MM-DD: " and carries at least 12 more characters of text', () => {
    expect(malformed(e({ checked: ['2026-11-25: listened to the full story on a phone'], asked: ['2026-11-26: abcdefghijkl'] }))).toEqual([]);
  });

  it('flags a value with no date', () => {
    expect(malformed(e({ asked: ['no date given'] }))).toEqual(['no date given']);
  });

  it('flags a date with no text after it — a date alone says nothing to look at', () => {
    expect(malformed(e({ checked: ['2026-11-25:'] }))).toEqual(['2026-11-25:']);
  });

  it('flags a date with too little text, and accepts the 12-character boundary', () => {
    expect(malformed(e({ checked: ['2026-11-25: short'] }))).toEqual(['2026-11-25: short']);
    expect(malformed(e({ checked: ['2026-11-25: abcdefghijk'] }))).toEqual(['2026-11-25: abcdefghijk']); // 11 characters: not enough
    expect(malformed(e({ checked: ['2026-11-25: abcdefghijkl'] }))).toEqual([]); // 12 characters: enough
  });
});