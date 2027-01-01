import { describe, expect, it } from 'vitest';
import type { Statement } from '$lib/rdf/types';
import { generationEntity, type GenerationRequest } from '$lib/generation/protocol';
import { FOR_3D, ask, resultOf, verdict, wishOf } from '../assets';
const P = 'urn:kbase:predicate/', LAMP = 'urn:kbase:concept/lamp', ID = 'd67cf353-5af2-404b-b93d-41d10ffb6f15';
const st = (id: string, s: string, p: string, o: string, status: Statement['status'], sourceId = `generation-${ID}`) => ({ id, s: { kind: 'iri', value: s }, p: { kind: 'iri', value: P + p }, o: { kind: 'literal', value: o }, g: { kind: 'iri', value: 'urn:g' }, sourceId, confidence: 1, status, createdAt: 1, updatedAt: 1 }) as Statement;
const request = (more: Partial<GenerationRequest> = {}): GenerationRequest => ({ version: 1, id: ID, spaceId: 'a', stage: 'image', prompt: 'x', seed: 1, forEntity: LAMP, ...more });
describe('a picture on the way to 3D', () => {
  it('shows one thing on white, and the person still reads their own words', () => { expect(ask(' a lamp ', 'picture')).toBe('a lamp'); expect(ask('a lamp', 'model')).toBe(`a lamp${FOR_3D}`); expect(wishOf({ prompt: ask('a lamp', 'model') })).toBe('a lamp'); expect(ask('x'.repeat(5000), 'model').length).toBe(2000); });
});
describe('a yes or a no', () => {
  const all = [st('1', generationEntity(ID), 'photo', 'data:new', 'pending'), st('2', LAMP, 'photo', 'data:new', 'pending'), st('3', LAMP, 'photo', 'data:old', 'confirmed', 'other'), st('4', LAMP, 'splat', '/old', 'confirmed', 'other'), st('5', LAMP, 'photo', 'data:else', 'pending', 'other')];
  it('to a picture replaces the one the thing had, and nothing else', () => expect(verdict(all, request(), true)).toEqual([{ id: '3', status: 'superseded' }, { id: '1', status: 'confirmed' }, { id: '2', status: 'confirmed' }]));
  it('of no leaves the thing as it was', () => expect(verdict(all, request(), false)).toEqual([{ id: '1', status: 'rejected' }, { id: '2', status: 'rejected' }]));
  it('is seen afterwards', () => { expect(resultOf(all, ID)).toEqual({ url: 'data:new', kept: false }); expect(resultOf([{ ...all[0], status: 'confirmed' }], ID)?.kept).toBe(true); expect(resultOf([{ ...all[0], status: 'rejected' }], ID)).toBeNull(); });
});
