/**
 * REFERENCES: real things a target should be like (F336.1). Matt, 2026-12-29: "I want a video game,
 * about 40% like this game, in these ways, and 60% like this game in art style. That is a clear
 * objective."
 *
 * A reference names what it is a reference FOR, one aspect per line, because "like that game" cannot
 * be checked and "you always see where to go next" can. Each aspect is an entity of its own, so a
 * later check (F336.2) has something to hang its result on; until one says "met", the target is not
 * reached. The weight orders the work and settles a disagreement between two references. It is never
 * averaged into a score, because a good art style must not hide a game that does not run.
 */
import type { TargetShape } from './proposal';
import type { Statement } from './types';

const P = 'urn:kbase:predicate/';
const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';
/** The order rows are listed in; bookkeeping, hidden on the canvas like every navigation row. */
const ORDER = 'urn:reckons:nav/order';

export const REFERENCE_TYPE = 'urn:kbase:type/TargetReference';
export const ASPECT_TYPE = 'urn:kbase:type/ReferenceAspect';
export const REFERENCE_PREDICATES = {
  /** Reckoning -> each reference. */
  reference: `${P}target-reference`,
  /** Reference -> the document or entity here that shows it. */
  shownBy: `${P}reference-shown-by`,
  address: `${P}reference-address`,
  /** A whole number from 1 to 100. */
  weight: `${P}reference-weight`,
  aspect: `${P}reference-aspect`,
  /** Web addresses of its own pictures. The pictures stay where they are; a person asks to see them. */
  picture: `${P}reference-picture`,
  notWanted: `${P}reference-not-wanted`,
  /** Aspect -> "met": proposed by a check, confirmed by a person's verdict on the newest version. */
  result: `${P}aspect-result`,
} as const;
export const ASPECT_MET = 'met';
export const REFERENCE_LIMITS = { references: 6, aspects: 8, text: 300 } as const;

export type TargetReference = {
  /** Stable for the life of the reference: "1", "2"… */
  key: string;
  name: string;
  /** What here shows it: the IRI of a document or an entity. */
  shownBy: string | null;
  address: string;
  weight: number;
  aspects: string[];
  notWanted: string;
  pictures?: string[];
};

const clean = (v: string) => v.replace(/\s+/g, ' ').trim().slice(0, REFERENCE_LIMITS.text);
/** The lines a person typed: trimmed, each once, at most eight. */
export function cleanAspects(lines: readonly string[]): string[] {
  const seen = new Map<string, string>();
  for (const line of lines.map(clean)) if (line && !seen.has(line.toLowerCase())) seen.set(line.toLowerCase(), line);
  return [...seen.values()].slice(0, REFERENCE_LIMITS.aspects);
}
export const cleanWeight = (n: unknown): number => {
  const v = Math.round(Number(n));
  return Number.isFinite(v) ? Math.min(100, Math.max(1, v)) : 1;
};

/** What each counts for next to the others. 40 and 60 stay 40 and 60; 40 and 40 become 50 and 50. */
export function shares(references: readonly Pick<TargetReference, 'weight'>[]): number[] {
  const total = references.reduce((n, r) => n + cleanWeight(r.weight), 0);
  return references.map((r) => Math.round((cleanWeight(r.weight) / total) * 100));
}

/** One more, empty. Weights nobody has touched are split evenly again; touched ones are left alone. */
export function addReference(references: readonly TargetReference[]): TargetReference[] {
  if (references.length >= REFERENCE_LIMITS.references) return [...references];
  const n = references.length;
  const even = (count: number, i: number) => Math.floor(100 / count) + (i < 100 % count ? 1 : 0);
  const untouched = references.every((r, i) => r.weight === even(n, i));
  const used = references.reduce((sum, r) => sum + r.weight, 0);
  const key = String(Math.max(0, ...references.map((r) => Number(r.key) || 0)) + 1);
  const blank: TargetReference = { key, name: '', shownBy: null, address: '', weight: Math.max(10, Math.min(100, 100 - used)), aspects: [], notWanted: '' };
  const all = [...references, blank];
  return untouched ? all.map((r, i) => ({ ...r, weight: even(n + 1, i) })) : all;
}

/** Why it cannot be used yet, in the words shown beside it; null when it can. */
export function referenceProblem(r: TargetReference): string | null {
  if (!clean(r.name)) return 'Give it a name.';
  if (cleanAspects(r.aspects).length === 0) return 'Say at least one way your own should be like it.';
  return null;
}

/** Small and stable, so the same words keep the same entity when the lines around them change. */
function hash(text: string): string {
  let h = 0x811c9dc5;
  for (const c of text.toLowerCase()) h = Math.imul(h ^ (c.codePointAt(0) ?? 0), 0x01000193) >>> 0;
  return h.toString(36);
}
export const referenceEntity = (reckoning: string, key: string) => `urn:kbase:concept/reckoning-${reckoning}-ref-${key}`;
export const aspectEntity = (reckoning: string, key: string, aspect: string) => `${referenceEntity(reckoning, key)}-${hash(clean(aspect))}`;

export type AddRow = (key: string, subject: string, predicate: string, value: string, iri?: boolean) => void;
/** Every row of the usable references. One that is not finished is not written. */
export function writeReferences(reckoning: string, entity: string, references: readonly TargetReference[], add: AddRow): void {
  references.filter((r) => !referenceProblem(r)).forEach((r, i) => {
    const ref = referenceEntity(reckoning, r.key), k = `ref-${r.key}`;
    add(k, entity, REFERENCE_PREDICATES.reference, ref, true);
    add(`${k}-type`, ref, RDF_TYPE, REFERENCE_TYPE, true);
    add(`${k}-label`, ref, LABEL, clean(r.name));
    add(`${k}-order`, ref, ORDER, String(i + 1));
    add(`${k}-weight`, ref, REFERENCE_PREDICATES.weight, String(cleanWeight(r.weight)));
    if (r.shownBy) add(`${k}-shown`, ref, REFERENCE_PREDICATES.shownBy, r.shownBy, true);
    if (clean(r.address)) add(`${k}-address`, ref, REFERENCE_PREDICATES.address, clean(r.address));
    if (clean(r.notWanted)) add(`${k}-not`, ref, REFERENCE_PREDICATES.notWanted, clean(r.notWanted));
    (r.pictures ?? []).filter((p) => p.startsWith('https://')).slice(0, REFERENCE_LIMITS.references).forEach((p, n) => add(`${k}-picture-${n + 1}`, ref, REFERENCE_PREDICATES.picture, p));
    cleanAspects(r.aspects).forEach((a, n) => {
      const aspect = aspectEntity(reckoning, r.key, a), ak = `${k}-${hash(a)}`;
      add(ak, ref, REFERENCE_PREDICATES.aspect, aspect, true);
      add(`${ak}-type`, aspect, RDF_TYPE, ASPECT_TYPE, true);
      add(`${ak}-label`, aspect, LABEL, a);
      add(`${ak}-order`, aspect, ORDER, String(n + 1));
    });
  });
}

/** The references of one Reckoning, read back in the order they were written. */
export function readReferences(all: readonly Statement[], entity: string): TargetReference[] {
  const live = all.filter((s) => s.status !== 'rejected' && s.status !== 'superseded');
  const of = (iri: string) => live.filter((s) => s.s.kind === 'iri' && s.s.value === iri);
  const one = (rows: Statement[], p: string) => rows.find((s) => s.p.value === p)?.o.value ?? '';
  const inOrder = (iris: string[]) => iris.map((iri) => ({ iri, rows: of(iri) })).sort((a, b) => Number(one(a.rows, ORDER)) - Number(one(b.rows, ORDER)));
  return inOrder(of(entity).filter((s) => s.p.value === REFERENCE_PREDICATES.reference).map((s) => s.o.value)).map(({ iri, rows }) => ({ iri, rows, shots: rows.filter((s) => s.p.value === REFERENCE_PREDICATES.picture && s.o.value.startsWith('https://')).map((s) => s.o.value) })).map(({ iri, rows, shots }) => ({
    key: iri.slice(iri.lastIndexOf('-ref-') + 5),
    name: one(rows, LABEL),
    shownBy: one(rows, REFERENCE_PREDICATES.shownBy) || null,
    address: one(rows, REFERENCE_PREDICATES.address),
    weight: cleanWeight(one(rows, REFERENCE_PREDICATES.weight)),
    aspects: inOrder(rows.filter((s) => s.p.value === REFERENCE_PREDICATES.aspect).map((s) => s.o.value)).map((a) => one(a.rows, LABEL)),
    notWanted: one(rows, REFERENCE_PREDICATES.notWanted),
    ...(shots.length ? { pictures: shots } : {}),
  }));
}

/** One requirement per aspect: a check, or a person, has said it is met. */
export const referenceRequirements = (reckoning: string, references: readonly TargetReference[]): TargetShape['requirements'] =>
  references.flatMap((r) => cleanAspects(r.aspects).map((a) => ({ s: aspectEntity(reckoning, r.key, a), p: REFERENCE_PREDICATES.result, o: { literal: ASPECT_MET } })));

/** The references as the proposal prompt and the Confirm step read them, the heaviest first. */
export function describeReferences(references: readonly TargetReference[]): string {
  const usable = references.filter((r) => !referenceProblem(r));
  const share = shares(usable);
  return usable.map((r, i) => ({ r, share: share[i] })).sort((a, b) => b.share - a.share)
    .map(({ r, share: s }) => [
      `Be like "${clean(r.name)}" (${s}%) in these ways: ${cleanAspects(r.aspects).join('; ')}.`,
      clean(r.notWanted) && `Not wanted from it: ${clean(r.notWanted)}.`,
    ].filter(Boolean).join(' ')).join('\n');
}
