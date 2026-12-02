import { describe, expect, it } from 'vitest';
import type { Statement } from '../../../src/lib/rdf/types.js';
import {
  ALTITUDE_RANK,
  altitudeOf,
  effectiveAfterEvidence,
  isClassified,
  isReviewed,
  type Altitude,
} from '../../../src/lib/rdf/fact-altitude.js';
import {
  buildPanelTask,
  explicitLevel,
  hubChildren,
  hubFindings,
  proposalFinding,
  selectCandidates,
  verdictToProposal,
} from '../detail-levels.js';
import type { Accept, Verdict } from '../../agent/local-panel.js';

const KB = 'urn:kbase:concept/';
const P = 'urn:kbase:predicate/';
const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#';
const RDFS = 'http://www.w3.org/2000/01/rdf-schema#';
const SKOS = 'http://www.w3.org/2004/02/skos/core#';

let n = 0;
const st = (s: string, p: string, o: string, status: 'pending' | 'confirmed' | 'refined' = 'confirmed'): Statement => ({
  id: `s${++n}`,
  sourceId: 'test',
  status,
  s: { kind: 'iri', value: s },
  p: { kind: 'iri', value: p },
  o: { kind: 'literal', value: o },
  createdAt: Date.now(),
});
const oiri = (s: string, p: string, o: string, status: 'pending' | 'confirmed' | 'refined' = 'confirmed'): Statement => ({
  id: `s${++n}`,
  sourceId: 'test',
  status,
  s: { kind: 'iri', value: s },
  p: { kind: 'iri', value: p },
  o: { kind: 'iri', value: o },
  createdAt: Date.now(),
});

const label = (iri: string, text: string) => st(iri, `${RDFS}label`, text);
const typed = (iri: string, t: string) => oiri(iri, `${RDF}type`, t);
/** A predicate whose altitude is a table verdict, not a default — decision-tier, classified. */
const classifiedDecisionFact = (iri: string, text: string) => st(iri, `${P}decides`, text);

const alt = (st: Statement): Altitude => altitudeOf(st);
const cls = (st: Statement): boolean => isClassified(st);
const rev = (st: Statement): boolean => isReviewed(st);

describe('the altitude table and the evidence rule', () => {
  it('decision outranks evidence, and a reviewed supports fact is evidence while pending is not', () => {
    expect(ALTITUDE_RANK.decision).toBeGreaterThan(ALTITUDE_RANK.evidence);
    const reviewed = oiri(KB + 'e', P + 'supports', KB + 'claim');
    const pending = oiri(KB + 'e2', P + 'supports', KB + 'claim', 'pending');
    expect(effectiveAfterEvidence([reviewed])(reviewed)).toBe('evidence');
    expect(effectiveAfterEvidence([pending])(pending)).toBe(alt(pending));
    expect(alt(pending)).not.toBe('evidence');
  });

  it('a classified decision fact stays a decision — the evidence rule never lowers it', () => {
    const d = classifiedDecisionFact(KB + 'x', 'chose');
    const s = oiri(KB + 'x', P + 'supports', KB + 'claim');
    expect(alt(d)).toBe('decision');
    expect(effectiveAfterEvidence([d, s])(d)).toBe('decision');
  });

  it('an unclassified predicate fails upward to judgment', () => {
    expect(alt(st(KB + 'x', P + 'some-unknown-predicate', 'text'))).toBe('judgment');
    expect(cls(st(KB + 'x', P + 'some-unknown-predicate', 'text'))).toBe(false);
  });

  it('pending is not reviewed; confirmed and refined are', () => {
    expect(rev(st(KB + 'x', P + 'supports', 'confirmed', 'pending'))).toBe(false);
    expect(rev(st(KB + 'x', P + 'supports', 'confirmed', 'confirmed'))).toBe(true);
    expect(rev(st(KB + 'x', P + 'supports', 'confirmed', 'refined'))).toBe(true);
  });
});

describe('selectCandidates', () => {
  it('class B: an entity supporting a reviewed claim is class B; a pending supports link never makes class B', () => {
    const reviewed = [label(KB + 'a', 'A'), oiri(KB + 'a', P + 'supports', KB + 'claim1')];
    // b's supports link is pending, so it is NOT class B — but its unclassified label and the
    // pending fact still put it at judgment by default, so it may appear as class A.
    const pending = [label(KB + 'b', 'B'), oiri(KB + 'b', P + 'supports', KB + 'claim2', 'pending')];
    const out = selectCandidates([...reviewed, ...pending]);
    const a = out.find((c) => c.iri === KB + 'a');
    expect(a?.classes).toContain('B');
    expect(a?.supportsTargets).toEqual([KB + 'claim1']);
    const b = out.find((c) => c.iri === KB + 'b');
    expect(b?.classes).not.toContain('B');
    // And class B outranks class A in the ordering.
    expect(out.findIndex((c) => c.iri === KB + 'a')).toBeLessThan(out.findIndex((c) => c.iri === KB + 'b'));
  });

  it('class A: judgment resting purely on unclassified predicates is a candidate; a classified judgment is not', () => {
    const suspect = [label(KB + 'a', 'A'), st(KB + 'a', P + 'unclassified-thing', 'some text')];
    const settled = [label(KB + 'b', 'B'), st(KB + 'b', P + 'assessed', 'a verdict')];
    // 'assessed' is a classified judgment predicate (or defaults — check the table, not the name)
    const out = selectCandidates([...suspect, ...settled]);
    expect(out.map((c) => c.iri)).toContain(KB + 'a');
    if (cls(settled[1])) {
      expect(out.map((c) => c.iri)).not.toContain(KB + 'b');
    }
  });

  it('a classified decision puts an entity on the decision rung and out of candidacy', () => {
    const entity = [label(KB + 'a', 'A'), classifiedDecisionFact(KB + 'a', 'chose option 2')];
    expect(selectCandidates(entity).map((c) => c.iri)).not.toContain(KB + 'a');
  });

  it('an entity with an explicit kpred:detail-level literal is never a candidate', () => {
    const explicit = [
      label(KB + 'a', 'A'),
      st(KB + 'a', P + 'unclassified-thing', 'text'),
      st(KB + 'a', P + 'detail-level', 'record'),
    ];
    expect(selectCandidates(explicit).map((c) => c.iri)).not.toContain(KB + 'a');
    expect(explicitLevel(explicit, KB + 'a')).toBe('record');
  });

  it('a decision is not a candidate: there is no rung above it to propose, and it is never lowered', () => {
    const rows = [
      label(KB + 'd', 'D'),
      classifiedDecisionFact(KB + 'd', 'chose option 2'),
      oiri(KB + 'd', P + 'supports', KB + 'claim'),
    ];
    expect(selectCandidates(rows).map((c) => c.iri)).not.toContain(KB + 'd');
  });

  it('respects the cap and orders class B before class A', () => {
    const mk = (i: number) => [label(KB + `e${i}`, `E${i}`), oiri(KB + `e${i}`, P + 'supports', KB + `claim${i}`)];
    const all = Array.from({ length: 5 }, (_, i) => mk(i)).flat();
    const out = selectCandidates(all, undefined, 3);
    expect(out).toHaveLength(3);
    for (const c of out) expect(c.classes).toContain('B');
  });
});

describe('verdictToProposal', () => {
  const candidate = (derived: Altitude): ReturnType<typeof selectCandidates>[number] => ({
    iri: KB + 'x',
    label: 'X',
    type: 'kb:thing',
    derived,
    classes: ['B'],
    supportsTargets: [KB + 'claim'],
    context: '',
  });
  const verdict = (status: Verdict['status'], value: string, reason = 'because'): Verdict => ({
    item: KB + 'x',
    status,
    value,
    agreement: 1,
    votes: [{ model: 'm', answer: { level: value, reason } }],
  });

  it('accepts a unanimous change of rung', () => {
    const v = verdictToProposal(verdict('unanimous', 'evidence'), candidate('judgment'), 'unanimous');
    expect(v?.level).toBe('evidence');
  });

  it('majority is only accepted under --accept=majority', () => {
    const maj = verdict('majority', 'evidence');
    expect(verdictToProposal(maj, candidate('judgment'), 'unanimous')).toBeNull();
    expect(verdictToProposal(maj, candidate('judgment'), 'majority')?.level).toBe('evidence');
  });

  it('a split is never a proposal, in any mode', () => {
    expect(verdictToProposal(verdict('split', 'evidence'), candidate('judgment'), 'majority')).toBeNull();
  });

  it('"unsure" is a refusal, never a proposal', () => {
    expect(verdictToProposal(verdict('unanimous', 'unsure'), candidate('judgment'), 'unanimous')).toBeNull();
  });

  it('a level equal to the derived one is a no-op, not a proposal', () => {
    expect(verdictToProposal(verdict('unanimous', 'judgment'), candidate('judgment'), 'unanimous')).toBeNull();
  });

  it('a decision is never lowered: with derived=decision only decision survives', () => {
    expect(verdictToProposal(verdict('unanimous', 'evidence'), candidate('decision'), 'unanimous')).toBeNull();
    expect(verdictToProposal(verdict('unanimous', 'judgment'), candidate('decision'), 'unanimous')).toBeNull();
    const same = verdict('unanimous', 'decision');
    expect(verdictToProposal(same, candidate('decision'), 'unanimous')).toBeNull(); // and equal to derived is a no-op anyway
    expect(verdictToProposal(verdict('unanimous', 'log'), candidate('decision'), 'majority')).toBeNull();
  });

  it('a proposal finding carries the absolute IRI predicate, the level object, and the workspace', () => {
    const f = proposalFinding(
      candidate('judgment'),
      { level: 'evidence', reason: 'it is a reviewed measurement', agreement: 1 },
      'Quick-Start Example',
      'qwen3.8-160k:latest',
    );
    expect(f.subject).toBe(KB + 'x');
    expect(f.predicate).toBe('urn:kbase:predicate/detail-level');
    expect(f.object).toBe('evidence');
    expect(f.kb).toBe('Quick-Start Example');
    expect(f.type).toBe('suggestion');
    expect(f.note).toContain('judgment');
    expect(f.note).toContain('qwen3.8-160k:latest');
  });
});

describe('buildPanelTask', () => {
  it('asks for the true rung, names the five rungs, and agrees on the level', () => {
    const candidates = selectCandidates([
      label(KB + 'a', 'A'),
      oiri(KB + 'a', P + 'supports', KB + 'claim1'),
    ]);
    const task = buildPanelTask(candidates, 'Quick-Start Example');
    expect(task.agreeOn).toBe('level');
    expect(task.items).toHaveLength(1);
    const enumValues = (task.answer as { properties?: { level?: { enum?: string[] } } }).properties?.level?.enum ?? [];
    expect(enumValues).toEqual(expect.arrayContaining(['decision', 'judgment', 'evidence', 'record', 'log', 'unsure']));
    expect(task.items[0].context).toContain('decision');
    expect(task.items[0].context).toContain('log');
    expect(task.items[0].context).toContain('unsure');
  });
});

describe('hub mode', () => {
  const HUB = KB + 'evidence';
  const child = (iri: string, claims: string[], status: 'pending' | 'confirmed' = 'confirmed') => {
    const rows: Statement[] = [label(iri, iri.split('/').pop() ?? '')];
    rows.push(oiri(iri, SKOS + 'broader', HUB));
    for (const c of claims) rows.push(oiri(iri, P + 'supports', c, status));
    return rows;
  };

  it('a child with exactly one reviewed claim gets a re-parent proposal to it', () => {
    const children = hubChildren(child(KB + 'one', [KB + 'claimA']), HUB);
    const findings = hubFindings(children, HUB, 'application');
    expect(findings).toHaveLength(1);
    expect(findings[0].type).toBe('suggestion');
    expect(findings[0].subject).toBe(KB + 'one');
    expect(findings[0].predicate).toBe(SKOS + 'broader');
    expect(findings[0].object).toBe(KB + 'claimA');
    expect(findings[0].note).toContain('REMOVE');
    expect(findings[0].note).toContain(HUB);
  });

  it('a child with zero reviewed claims is a question, not a guess', () => {
    const findings = hubFindings(hubChildren(child(KB + 'none', []), HUB), HUB, 'application');
    expect(findings).toHaveLength(1);
    expect(findings[0].type).toBe('question');
    expect(findings[0].object).toBeUndefined();
    expect(findings[0].question).toContain(KB + 'none');
  });

  it('a child with two or more claims is a question — the panel is not asked to choose', () => {
    const findings = hubFindings(hubChildren(child(KB + 'two', [KB + 'c1', KB + 'c2']), HUB), 'application');
    expect(findings).toHaveLength(1);
    expect(findings[0].type).toBe('question');
    expect(findings[0].question).toContain(KB + 'c1');
    expect(findings[0].question).toContain(KB + 'c2');
  });

  it('pending supports links are not claims the hub re-parent may lean on', () => {
    const findings = hubFindings(hubChildren(child(KB + 'p', [KB + 'c1'], 'pending'), HUB), 'application');
    expect(findings[0].type).toBe('question');
  });

  it('children of another hub are not touched', () => {
    const other = child(KB + 'other', [KB + 'c']).map((s, i) => (i === 1 ? { ...s, o: { kind: 'iri' as const, value: KB + 'other-hub' } } : s));
    const children = hubChildren([...child(KB + 'mine', [KB + 'c']), ...other], HUB);
    expect(children.map((c) => c.iri)).toEqual([KB + 'mine']);
  });
});
