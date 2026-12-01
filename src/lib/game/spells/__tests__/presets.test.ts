import { expect, it } from 'vitest';
import type { Statement } from '$lib/rdf/types';
import { presetChanges } from '../presets';

function row(value: string, patch: Partial<Statement> = {}): Statement {
  return { id: value, s: { kind: 'iri', value: 'urn:kbase:concept/spell-accio' },
    p: { kind: 'iri', value: 'urn:kbase:predicate/effect' }, o: { kind: 'literal', value },
    g: { kind: 'iri', value: 'urn:kbase:source/seed' }, status: 'confirmed', confidence: 1,
    sourceId: 'seed', createdAt: 10, updatedAt: 10, ...patch };
}
it('upgrades untouched defaults idempotently and adds new spells', () => {
  expect(presetChanges([row('pull')], [row('summon')], 'seed')).toEqual({ supersede: ['pull'], add: [row('summon')] });
  expect(presetChanges([row('summon')], [row('summon')], 'seed')).toEqual({ supersede: [], add: [] });
  expect(presetChanges([], [row('summon')], 'seed').add).toHaveLength(1);
});
it('preserves authored, refined, rejected and externally authored values', () => {
  for (const patch of [{ updatedAt: 20 }, { status: 'refined' as const }, { status: 'rejected' as const }, { sourceId: 'personal' }]) {
    expect(presetChanges([row('pull', patch)], [row('summon')], 'seed')).toEqual({ supersede: [], add: [] });
  }
});
it('never replaces a settings attribute or re-adds a removed predicate', () => {
  const attribute = { s: { kind: 'iri' as const, value: 'urn:kbase:concept/spell-balloons' }, p: { kind: 'iri' as const, value: 'urn:kbase:predicate/count' } };
  expect(presetChanges([row('8', attribute)], [row('5', attribute)], 'seed')).toEqual({ supersede: [], add: [] });
  expect(presetChanges([], [row('5', attribute)], 'seed').add).toEqual([row('5', attribute)]);
  expect(presetChanges([row('8', { ...attribute, status: 'superseded' })], [row('5', attribute)], 'seed').add).toEqual([]);
  expect(presetChanges([row('pull', { status: 'superseded' })], [row('summon')], 'seed')).toEqual({ supersede: [], add: [] });
});
it('upgrades the untouched tap-to-cast default, preserving explicit off and all other settings', () => {
  const attribute = { s: { kind: 'iri' as const, value: 'urn:kbase:concept/spell-room-settings' }, p: { kind: 'iri' as const, value: 'urn:kbase:predicate/click-to-cast' } };
  const old = row('false', attribute), enabled = row('true', attribute);
  expect(presetChanges([old], [enabled], 'seed')).toEqual({ supersede: ['false'], add: [enabled] });
  for (const authored of [{ ...old, status: 'refined' as const }, { ...old, updatedAt: 11 }, { ...old, sourceId: 'person' }]) {
    expect(presetChanges([authored], [enabled], 'seed')).toEqual({ supersede: [], add: [] });
  }
  expect(presetChanges([{ ...enabled, status: 'superseded' }, old], [enabled], 'seed')).toEqual({ supersede: [], add: [] });
  expect(presetChanges([{ ...old, status: 'superseded' }, enabled], [enabled], 'seed')).toEqual({ supersede: [], add: [] });
});
it('retires the old bird spelling only if every fact is still a pristine default', () => {
  const bird = row('transfigure:bird', { s: { kind: 'iri', value: 'urn:kbase:concept/spell-avifauna' } });
  expect(presetChanges([bird], [], 'seed').supersede).toEqual([bird.id]);
  expect(presetChanges([{ ...bird, status: 'refined' }], [], 'seed').supersede).toEqual([]);
});
it('upgrades Lapifors independently of a personally edited old bird', () => {
  const bird = row('bird', { s: { kind: 'iri', value: 'urn:kbase:concept/spell-avifauna' }, status: 'refined' });
  const rabbit = row('rabbit', { s: { kind: 'iri', value: 'urn:kbase:concept/spell-leporida' } });
  expect(presetChanges([bird, rabbit], [], 'seed').supersede).toEqual(['rabbit']);
});
it('retires pristine star rewards without removing authored chest contents', () => {
  const star = row('star', { s: { kind: 'iri', value: 'urn:kbase:concept/spell-study-treasure' } });
  const contains = row('contents', { s: { kind: 'iri', value: 'urn:kbase:concept/spell-room-chest' }, p: { kind: 'iri', value: 'urn:kbase:predicate/contains' }, o: { kind: 'iri', value: star.s.value } });
  expect(presetChanges([star, contains], [], 'seed').supersede).toEqual(['star', 'contents']);
  expect(presetChanges([{ ...star, status: 'refined' }, { ...contains, updatedAt: 20 }], [], 'seed').supersede).toEqual([]);
});
