import { describe, expect, it } from 'vitest';
import type { ReviewStatus, Statement } from '$lib/rdf/types';
import { generationEntity } from '$lib/generation/protocol';
import { choose, putAway, shelves } from '../gallery';

const P = 'urn:kbase:predicate/', WIN = 'urn:kbase:concept/my-game-win', LABEL = 'http://www.w3.org/2000/01/rdf-schema#label', pic = (n: string) => `data:image/webp;base64,${n}`;
let n = 0; const row = (s: string, p: string, o: string, status: ReviewStatus, sourceId = 'file', at = ++n) => ({ id: `s${++n}`, s: { kind: 'iri', value: s }, p: { kind: 'iri', value: p }, o: { kind: 'literal', value: o }, status, sourceId, createdAt: at, updatedAt: at }) as Statement;
/** What attach.ts writes for one drawn picture, shortened. */
const drawn = (id: string, picture: string, status: ReviewStatus, forThing = true) => { const e = generationEntity(id), from = `generation-${id}`; return [row(e, LABEL, 'Image: a moon', status, from), row(e, `${P}photo`, picture, status, from), row(e, `${P}generated-seed`, '7', status, from), ...(forThing ? [row(WIN, `${P}photo`, picture, status, from)] : [])]; };
const after = (all: Statement[], ch: { id: string; status: ReviewStatus }[]) => all.map((s) => ({ ...s, status: ch.find((c) => c.id === s.id)?.status ?? s.status }));
const world = () => [row(WIN, LABEL, 'golden moon', 'confirmed'), row(WIN, `${P}photo`, '/assets/maker/moon.webp', 'confirmed'), ...drawn('a', pic('AAAA'), 'pending'), ...drawn('b', pic('BBBB'), 'pending'), ...drawn('c', pic('CCCC'), 'rejected')];
const stands = (all: Statement[]) => Object.fromEntries(shelves(all)[0].versions.map((v) => [v.picture.slice(-6), v.standing]));

describe('the gallery', () => {
  it('puts every version of a thing on one shelf, the used one first and earlier ones last', () => {
    const all = shelves(world()); expect(all).toHaveLength(1); expect(all[0]).toMatchObject({ iri: WIN, name: 'golden moon', one: true }); expect(all[0].versions.map((v) => v.standing)).toEqual(['used', 'new', 'new', 'before']); expect(all[0].versions[1].seed).toBe('7');
  });
  it('uses one at a time, brings its facts along, and lets the rest wait', () => {
    const all = world(), f = shelves(all)[0], b = f.versions.find((v) => v.picture === pic('BBBB'))!, now = after(all, choose(all, f, b));
    expect(stands(now)).toEqual({ [pic('BBBB').slice(-6)]: 'used', [pic('AAAA').slice(-6)]: 'new', [pic('CCCC').slice(-6)]: 'before', 'n.webp': 'before' });
    expect(now.filter((s) => s.sourceId === 'generation-b').every((s) => s.status === 'confirmed')).toBe(true);
  });
  it('can go back to the first one, and to one that was refused', () => {
    let all = world(); const pick = (p: string) => { const f = shelves(all)[0]; all = after(all, choose(all, f, f.versions.find((v) => v.picture === p)!)); return shelves(all)[0].versions.filter((v) => v.standing === 'used').map((v) => v.picture); };
    expect(pick(pic('CCCC'))).toEqual([pic('CCCC')]); expect(pick('/assets/maker/moon.webp')).toEqual(['/assets/maker/moon.webp']); expect(pick(pic('CCCC'))).toEqual([pic('CCCC')]);
  });
  it('puts away what waits and nothing else', () => { const all = world(), now = after(all, putAway(all, shelves(all)[0].versions)); expect(Object.values(stands(now)).sort()).toEqual(['before', 'before', 'before', 'used']); expect(now.some((s) => s.status === 'pending')).toBe(false); });
  it('keeps pictures made from words alone together, and more than one of them can be used', () => {
    let all = [...drawn('x', pic('XXXX'), 'pending', false), ...drawn('y', pic('YYYY'), 'pending', false)]; const f = shelves(all)[0]; expect(f).toMatchObject({ one: false, name: 'a moon' }); expect(f.versions).toHaveLength(2);
    for (const v of f.versions) all = after(all, choose(all, shelves(all)[0], shelves(all)[0].versions.find((w) => w.picture === v.picture)!)); expect(shelves(all)[0].versions.map((v) => v.standing)).toEqual(['used', 'used']);
  });
  it('never shows an address on the web', () => expect(shelves([row(WIN, `${P}photo`, 'https://example.com/a.png', 'confirmed'), row(WIN, `${P}photo`, '//example.com/a.png', 'confirmed')])).toEqual([]));
});
