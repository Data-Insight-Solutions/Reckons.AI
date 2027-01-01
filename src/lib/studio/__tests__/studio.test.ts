import { describe, expect, it } from 'vitest';
import type { Source, Statement } from '$lib/rdf/types';
import type { GenerationJob, GenerationRequest } from '$lib/generation/protocol';
import { controllerName, jobRows, spaceFacts } from '../studio';

const row = (s: string, p: string, o: string, status: Statement['status'], updatedAt = 1) => ({ s: { kind: 'iri', value: s }, p: { kind: 'iri', value: p }, o: { kind: 'literal', value: o }, status, createdAt: 1, updatedAt }) as Statement;
const TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
describe('what it holds', () => {
  it('counts what is accepted, and apart from it what waits', () => {
    const f = spaceFacts([row('a', TYPE, 'urn:kbase:type/Game', 'confirmed', 5), row('b', TYPE, 'urn:kbase:type/GameThing', 'refined'), row('c', TYPE, 'urn:kbase:type/GameThing', 'confirmed'), row('a', 'photo', `data:image/webp;base64,${'A'.repeat(400)}`, 'confirmed'), row('a', 'photo', 'data:image/webp;base64,AAAA', 'pending', 9), row('z', 'x', 'old', 'superseded'), row('z', 'x', 'no', 'rejected')], [{} as Source]);
    expect(f).toEqual({ facts: 4, things: 3, sources: 1, waiting: 1, pictures: 1, pictureBytes: 300, changed: 9, kinds: [['Game thing', 2], ['Game', 1]] });
  });
  it('is quiet about an empty one', () => expect(spaceFacts([], [])).toMatchObject({ facts: 0, changed: null, kinds: [] }));
});
describe('the line of jobs', () => {
  const ask = (id: string) => ({ id, stage: 'image', prompt: id }) as GenerationRequest, job = (id: string, state: GenerationJob['state'], more = {}) => ({ request: ask(id), state, ...more }) as GenerationJob;
  it('shows the running one first, numbers those that wait, and puts what is over last', () => {
    const rows = jobRows(['a', 'b', 'c', 'd', 'e', 'f'].map(ask), [job('a', 'completed', { receipt: { durationS: 12 } }), job('b', 'failed', { error: 'no memory' }), job('c', 'queued'), job('d', 'running'), job('f', 'completed')], ['a']);
    expect(rows.map((r) => [r.request.id, r.state, r.line])).toEqual([['d', 'running', undefined], ['f', 'saving', undefined], ['c', 'queued', 1], ['e', 'queued', 2], ['b', 'failed', undefined], ['a', 'completed', undefined]]);
    expect(rows.find((r) => r.request.id === 'b')!.error).toBe('no memory'); expect(rows.at(-1)!.seconds).toBe(12);
  });
});
it('names a controller without its numbers', () => {
  expect(controllerName('Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)')).toBe('Wireless Controller'); expect(controllerName('045e-028e-Microsoft X-Box 360 pad')).toBe('Microsoft X-Box 360 pad'); expect(controllerName('')).toBe('Game controller');
});
