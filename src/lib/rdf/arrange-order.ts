/**
 * F287.4 — the default arrange order, as one pure function (kb:arrange-keeps-order).
 *
 * Where arrange starts, by rule: the things with a stated order (urn:reckons:nav/order)
 * come first, lowest first; the rest follow, sorted by type IRI, then by how many live
 * facts touch them (most first), then by label, then by IRI. Same facts in, same order
 * out — plain codepoint comparison throughout, never localeCompare, so the answer is
 * identical on every device.
 *
 * This function only reads. The later half of F287.4 — a drag writing hnav:order on the
 * things moved — is where anything is written, and an automatic layout never does that.
 *
 * FIRST DRAFT FOR REVIEW — judgment calls the brief left open:
 *   - a thing with more than one live stated order uses the LOWEST one;
 *   - a stated order on a rejected or superseded fact is not a stated order;
 *   - a stated order whose value does not parse to a number is not a stated order;
 *   - a thing with several types sorts by its LOWEST type IRI;
 *   - a thing with no type sorts after every typed thing;
 *   - a thing with several labels sorts by the first one in the input;
 *   - a thing with no label sorts as an empty string, so the IRI tie-break reaches it;
 *   - ties on the stated-order value fall through to the type/connections/label/IRI chain.
 */

import { NAV_ORDER } from './hierarchy';
import { type Statement } from './types';

const RDFS_LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';
const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';

/** Sorts after every IRI a thing could actually carry. */
const NO_TYPE = '￿';

/** A live fact is neither rejected nor superseded — the same test the other F287 drafts use. */
function isLive(f: Statement): boolean {
  return f.status !== 'rejected' && f.status !== 'superseded';
}

interface Thing {
  iri: string;
  /** The stated order, when a live one names a finite number; null when there is none. */
  order: number | null;
  /** The lowest type IRI, or NO_TYPE when the thing is untyped. */
  type: string;
  /** How many live facts touch the thing — one per fact, subject and object together. */
  connections: number;
  /** The first label in the input, or null when the thing carries none. */
  label: string | null;
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** The chain every thing is sorted by: type, connections (most first), label, IRI. */
function restOfChain(a: Thing, b: Thing): number {
  let c = compare(a.type, b.type);
  if (c !== 0) return c;
  if (a.connections !== b.connections) return a.connections > b.connections ? -1 : 1;
  c = compare(a.label ?? '', b.label ?? '');
  if (c !== 0) return c;
  return compare(a.iri, b.iri);
}

/**
 * The default arrange order for these facts: every thing in them, once, in a stable order.
 * Deterministic — the same input always gives the same list, on every run and device.
 */
export function defaultOrder(facts: readonly Statement[]): string[] {
  const things = new Map<string, Thing>();
  const touch = (value: string): Thing => {
    let t = things.get(value);
    if (!t) {
      t = { iri: value, order: null, type: NO_TYPE, connections: 0, label: null };
      things.set(value, t);
    }
    t.connections += 1;
    return t;
  };

  for (const f of facts) {
    if (!isLive(f)) continue;
    const subject = f.s.kind === 'iri' ? f.s.value : null;
    const object = f.o.kind === 'iri' ? f.o.value : null;
    // One connection per fact: a fact whose both ends are the same thing still touches it once.
    if (subject) touch(subject);
    if (object && object !== subject) touch(object);

    if (subject === null) continue;
    const t = things.get(subject)!;
    if (f.p.value === NAV_ORDER && f.o.kind === 'literal') {
      const n = Number(f.o.value);
      if (Number.isFinite(n) && (t.order === null || n < t.order)) t.order = n;
    }
    if (f.p.value === RDF_TYPE && f.o.kind === 'iri' && f.o.value < t.type) t.type = f.o.value;
    if (f.p.value === RDFS_LABEL && f.o.kind === 'literal' && t.label === null) t.label = f.o.value;
  }

  const entries = [...things.values()];
  const stated = entries
    .filter((t) => t.order !== null)
    .sort((a, b) => {
      const byOrder = (a.order as number) - (b.order as number);
      return byOrder !== 0 ? byOrder : restOfChain(a, b);
    });
  const unstated = entries.filter((t) => t.order === null).sort(restOfChain);
  return [...stated, ...unstated].map((t) => t.iri);
}
