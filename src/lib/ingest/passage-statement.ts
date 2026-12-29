/**
 * Write a statement from a passage by hand (F332) — pure.
 *
 * The person picks the words, so this goes through the same conversion an extractor's output does
 * (same IRIs, same quote check, same anchor) and differs in one way: it is confirmed, because the
 * person who would review it is the one who wrote it.
 */
import { v4 as uuid } from 'uuid';
import { triplesToStatements } from '../integrations/llm/extractor';
import { labelFromIRI } from '../rdf/semantic-diff';
import { RDFS_LABEL } from '../rdf/entity-types';
import type { Source, Statement } from '../rdf/types';

export type EntityChoice = { label: string; iri: string };

export type PassageStatementInput = {
  subject: string;
  relation: string;
  object: string;
  /** True: the object is a value (a date, a number, some words). False: it is another thing. */
  objectIsValue: boolean;
  /** The words in the source this came from. Empty is allowed; the statement then has no quote. */
  excerpt?: string;
};

export function canWritePassageStatement(input: PassageStatementInput): boolean {
  // Letters or digits in any script are needed to make an identifier from.
  const named = (s: string) => /[\p{L}\p{N}]/u.test(s);
  // A relation's identifier keeps Latin letters and digits only; without any it would be saved as
  // the generic "related to", which is not what was written.
  return named(input.subject) && /[a-z0-9]/i.test(input.relation)
    && (input.objectIsValue ? input.object.trim() !== '' : named(input.object));
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function passageStatements(
  input: PassageStatementInput,
  source: Source,
  sourceText: string,
  known: { entities: readonly EntityChoice[]; relations: readonly EntityChoice[] } = { entities: [], relations: [] },
): Statement[] {
  if (!canWritePassageStatement(input)) return [];
  const subject = input.subject.trim();
  const object = input.object.trim();
  const relation = input.relation.trim();
  const excerpt = input.excerpt?.trim();
  const [fact] = triplesToStatements([{
    subject, predicate: relation, object,
    objectIsLiteral: input.objectIsValue,
    confidence: 1,
    gloss: `${subject} ${relation} ${object}`,
    ...(excerpt ? { excerpt } : {}),
  }], source, sourceText);

  const out: Statement[] = [];
  const minted = new Set<string>();
  // An existing name reuses that entity. A new one keeps the spelling the person typed.
  const resolve = (typed: string, slugged: string): string => {
    const hit = known.entities.find((e) => same(e.label, typed)) ?? known.entities.find((e) => e.iri === slugged);
    if (hit) return hit.iri;
    if (labelFromIRI(slugged) !== typed && !minted.has(slugged)) {
      minted.add(slugged);
      out.push({
        ...fact, id: uuid(), s: { kind: 'iri', value: slugged }, p: { kind: 'iri', value: RDFS_LABEL },
        o: { kind: 'literal', value: typed }, gloss: undefined, excerpt: undefined, grounded: undefined, anchor: undefined,
        confidence: 1, status: 'confirmed',
      });
    }
    return slugged;
  };
  fact.s = { kind: 'iri', value: resolve(subject, fact.s.value) };
  if (!input.objectIsValue) fact.o = { kind: 'iri', value: resolve(object, fact.o.value) };
  const rel = known.relations.find((r) => same(r.label, relation));
  if (rel) fact.p = { kind: 'iri', value: rel.iri };
  fact.confidence = 1;
  fact.status = 'confirmed';
  return [fact, ...out];
}
