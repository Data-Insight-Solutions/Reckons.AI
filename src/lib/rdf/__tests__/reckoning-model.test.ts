import { describe, it, expect } from 'vitest';
import type { Statement } from '../types';
import { targetReached } from '../proposal';
import { itemPictures, modelProposal } from '../reckoning-model';
import { buildProposalRows, parseProposalReply, withPictures, PROPOSAL_PREDICATES } from '../reckoning-proposal';
import { acceptOption, readStoredProposal } from '../reckoning-accept';
import { MODEL_3D, readReckoning, reckoningStatements, targetShapeFor } from '../reckoning-entity';
import { modelMapFrom, MODEL_PREDICATE } from '../../3d/model';

const TOWER = 'urn:kbase:concept/tower';
const PHOTO = 'data:image/webp;base64,AAAA';
let n = 0;
const st = (s: string, p: string, o: string, extra: Partial<Statement> = {}): Statement => ({
  id: `s${n++}`, s: { kind: 'iri', value: s }, p: { kind: 'iri', value: p }, o: { kind: 'literal', value: o },
  g: { kind: 'iri', value: 'urn:kbase:source/a' }, sourceId: 'a', status: 'confirmed', confidence: 1, createdAt: 1, updatedAt: 1, ...extra,
});
const photo = (o: string, extra: Partial<Statement> = {}) => st(TOWER, 'urn:kbase:predicate/photo', o, extra);
const target = { statementId: null, assetType: MODEL_3D, note: '', itemIri: TOWER };
const propose = (picture: string | null, words = '') => {
  const made = modelProposal({ itemIri: TOWER, itemLabel: 'Tower', words, picture, citations: ['x'] });
  const rows = reckoningStatements('r1', ['x'], '', 1, target);
  const all = [...rows, ...buildProposalRows(made, { reckoning: readReckoning(rows, 'r1')!, at: 1, all: rows }).rows];
  return { made, all };
};
const accept = (all: Statement[], key: string) => {
  const stored = readStoredProposal(all, 'r1')!;
  const out = acceptOption(stored.proposal, `reckoning-r1-option-${key}`, all, stored.statusRowId);
  if (!out.ok) throw new Error(out.message);
  return out.plan.jobs.map((j) => j.item);
};

describe('a 3D model as the goal of a Reckoning', () => {
  it('keeps the item it is for with the goal', () => {
    expect(readReckoning(reckoningStatements('r1', [], '', 1, target), 'r1')!.target.itemIri).toBe(TOWER);
  });
  it('offers the pictures an item has, kept ones first, and no drawings or emoji', () => {
    const waiting = photo('/new.webp', { status: 'pending' }), kept = photo(PHOTO);
    const all = [waiting, kept, photo('/no.webp', { status: 'rejected' }), st(TOWER, 'urn:kbase:predicate/icon2d', '🗼'),
      st(TOWER, 'urn:kbase:predicate/icon2d', 'data:image/svg+xml;base64,AA'), photo('/flat.svg'), st('urn:kbase:concept/owl', 'urn:kbase:predicate/photo', '/owl.webp')];
    expect(itemPictures(all, TOWER)).toEqual([{ ref: `statement:${kept.id}`, url: PHOTO }, { ref: `statement:${waiting.id}`, url: '/new.webp' }]);
    expect(itemPictures([], TOWER, { icon: 'blob:x', preview: 'blob:x' })).toEqual([{ ref: 'preview', url: 'blob:x' }]);
  });
  it('from its picture: one job, naming the picture and the item', () => {
    const { all } = propose('statement:s1');
    expect(accept(all, 'a')).toEqual([{ stage: 'mesh', prompt: 'Tower', forEntity: TOWER, pictureRef: 'statement:s1' }]);
  });
  it('with no picture: draws one first, and only the model goes to the item', () => {
    const { made, all } = propose(null, 'an old stone watchtower');
    expect(made.options).toHaveLength(3);
    expect(made.options[1].jobs[0].prompt).toMatch(/^an old stone watchtower\. Full body character reference/);
    expect(modelProposal({ itemIri: TOWER, itemLabel: 'T', words: 'x'.repeat(900), picture: null, citations: [] }).options[1].jobs[0].prompt).toMatch(/3D game character\.$/);
    const [drawing, model] = accept(all, 'a');
    expect(drawing).toMatchObject({ stage: 'image' });
    expect(drawing.prompt).toMatch(/^an old stone watchtower\. Single complete object/);
    expect(drawing.forEntity).toBeUndefined();
    expect(model).toMatchObject({ stage: 'mesh', parent: 0, forEntity: TOWER });
  });
  it('is reached only by keeping the model this Reckoning made, not by an older one', () => {
    const { all } = propose('statement:s1');
    const r = readReckoning(all, 'r1')!;
    const given = (made: string, status: Statement['status'] = 'confirmed') => st(TOWER, 'urn:kbase:predicate/generated-asset', '', { o: { kind: 'iri', value: `urn:kbase:concept/generated-${made}` }, status });
    const queued = st('urn:kbase:concept/reckoning-r1-option-a-job-1', PROPOSAL_PREDICATES.queuedAs, '', { o: { kind: 'iri', value: 'urn:kbase:concept/job-new' } });
    const reached = (extra: Statement[]) => targetReached(targetShapeFor(r, [...all, ...extra])!, [...all, ...extra]).reached;
    expect(reached([given('old')])).toBe(false);
    expect(reached([given('old'), queued])).toBe(false);
    expect(reached([queued, given('new', 'pending')])).toBe(false);
    expect(reached([queued, given('new')])).toBe(true);
  });
});

describe('jobs a language model proposes', () => {
  it('get the picture they are made from', () => {
    expect(withPictures([{ kind: 'splat', prompt: 'a turtle' }])).toEqual([{ kind: 'image', prompt: 'a turtle' }, { kind: 'splat', prompt: 'a turtle', from: 0 }]);
    expect(withPictures([{ kind: 'image', prompt: 'p' }, { kind: 'mesh', prompt: 'm' }])[1]).toEqual({ kind: 'mesh', prompt: 'm', from: 0 });
    const option = { label: 'L', rationale: 'R', jobs: [{ kind: 'mesh', params: { prompt: 'an owl' } }] };
    const out = parseProposalReply(JSON.stringify({ recommended: 'a', options: [option, option] }), []);
    expect(out.ok && out.proposal.options[0].jobs.map((j) => j.kind)).toEqual(['image', 'mesh']);
  });
});

describe('which model an item shows', () => {
  const model = (url: string, extra: Partial<Statement> = {}) => st(TOWER, MODEL_PREDICATE, url, extra);
  it('a generated model waits for review before it shows on the item, and never replaces the kept one', () => {
    const offer = model('asset:model/new.glb', { status: 'pending', sourceId: 'generation-1' });
    expect(modelMapFrom([offer]).size).toBe(0);
    expect(modelMapFrom([model('/kept.glb'), offer]).get(TOWER)).toBe('/kept.glb');
    expect(modelMapFrom([{ ...offer, status: 'confirmed', updatedAt: 9 }, model('/kept.glb')]).get(TOWER)).toBe('asset:model/new.glb');
    expect(modelMapFrom([model('/gone.glb', { status: 'rejected' })]).size).toBe(0);
  });
  it('the generated model shows itself while it waits', () => {
    const own = st('urn:kbase:concept/generated-1', MODEL_PREDICATE, 'asset:model/new.glb', { status: 'pending', sourceId: 'generation-1' });
    expect(modelMapFrom([own]).size).toBe(1);
  });
});
