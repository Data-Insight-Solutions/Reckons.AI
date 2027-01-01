import { describe, expect, it } from 'vitest';
import { aspectEntity } from '../reckoning-references';
import { JUDGED, readVersions, readingAs, versionEntity, writeVersions, type NewVersion } from '../track-record';
import type { Statement } from '../types';

const THING = 'urn:kbase:concept/lamp', way = aspectEntity('r', '1', 'Warm light');
const made = (id: string, yes: number): NewVersion => ({ id, name: `Lamp ${id}`, date: '2026-01-02', changed: 'A new shade.', pictures: [{ view: 'from the side', src: `/a/${id}.webp` }, { view: 'from above', src: 'https://example.org/b.webp' }], reads: [{ reference: '1', aspect: 'Warm light', ours: { yes, of: 2 } }] });
function rows(versions: NewVersion[]): Statement[] {
  const out: Statement[] = [];
  writeVersions('r', THING, versions, (key, s, p, value, isIri) => out.push({ id: key, s: { kind: 'iri', value: s }, p: { kind: 'iri', value: p }, o: { kind: isIri ? 'iri' : 'literal', value }, status: 'confirmed' } as Statement));
  return out;
}

describe('track record', () => {
  it('reads back what was written, the oldest first, however the lines are ordered', () => {
    const back = readVersions(rows([made('v1', 0), made('v2', 1), made('v3', 2)]).reverse(), THING);
    expect(back.map((v) => v.name)).toEqual(['Lamp v1', 'Lamp v2', 'Lamp v3']);
    expect(back.map((v) => v.read.get(way))).toEqual(['not yet', 'nearly', 'like']);
    expect(back[0].pictures.map((p) => p.view).sort()).toEqual(['from above', 'from the side']);
    expect(back[0]).toMatchObject({ made: '2026-01-02', changed: 'A new shade.' });
  });
  it('keeps what a person says apart from what an instrument read', () => {
    const all = rows([made('v1', 2)]);
    all.push({ id: 'said', s: { kind: 'iri', value: versionEntity(THING, 'v1') }, p: { kind: 'iri', value: JUDGED['not yet'] }, o: { kind: 'iri', value: way }, status: 'confirmed' } as Statement);
    const [v] = readVersions(all, THING);
    expect([v.read.get(way), v.judged.get(way)]).toEqual(['like', 'not yet']);
  });
  it('shows no picture from an address it does not trust, and no rejected line', () => {
    const bad = made('v1', 2); bad.pictures = ['javascript:alert(1)', '//evil.example/x.png', 'http://example.org/x.png'].map((src, i) => ({ view: `view ${i}`, src }));
    const all = rows([bad]).map((s) => (s.p.value.endsWith('looks-like') ? { ...s, status: 'rejected' as const } : s));
    const [v] = readVersions(all, THING);
    expect([v.pictures, v.read.size]).toEqual([[], 0]);
  });
  it('calls three in four a yes and one in four a no', () => expect([[3, 4], [2, 4], [1, 4], [0, 2]].map(([yes, of]) => readingAs({ yes, of }))).toEqual(['like', 'nearly', 'not yet', 'not yet']));
});
