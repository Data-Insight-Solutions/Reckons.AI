import type { Statement } from './types';

/**
 * F322 — an entity's description, wherever it is written.
 *
 * Matt, 2026-12-03: an entity's description is always its hover detail when it has no visual preview (his words are on
 * kb:entity-hover-description in static/reckons-roadmap.ttl).
 * The hover tooltip used to read skos:definition only, so an entity described with kpred:description (most of ours),
 * rdfs:comment or schema.org/description showed nothing on hover. One resolver, used wherever a description is shown,
 * keeps them from drifting apart again.
 *
 * Order is the preference when an entity has several: a definition is written to define, so it wins; then this
 * project's own description, then the common vocabularies.
 */
export const DESCRIPTION_PREDICATES: readonly string[] = [
  'http://www.w3.org/2004/02/skos/core#definition',
  'urn:kbase:predicate/description',
  'http://www.w3.org/2000/01/rdf-schema#comment',
  'http://purl.org/dc/terms/description',
  'http://purl.org/dc/elements/1.1/description',
  'https://schema.org/description',
  'http://schema.org/description',
];

/** Statuses whose facts a person may be shown as the entity's own description. */
const SHOWN = new Set(['confirmed', 'refined']);

/**
 * The description to show for `iri`, or null. Only confirmed (or refined) literal facts count: a pending proposal is not
 * yet the entity's description. Among several facts on the same predicate the newest wins. Long text is cut at a word
 * boundary near `max` characters and ends with an ellipsis.
 */
export function entityDescription(statements: Iterable<Statement>, iri: string | null | undefined, max = 300): string | null {
  if (!iri) return null;
  const best = new Map<string, Statement>();
  for (const s of statements) {
    if (s.s.kind !== 'iri' || s.s.value !== iri || s.o.kind !== 'literal') continue;
    if (!DESCRIPTION_PREDICATES.includes(s.p.value)) continue;
    if (s.status && !SHOWN.has(s.status)) continue;
    const text = s.o.value.trim();
    if (!text) continue;
    const prev = best.get(s.p.value);
    if (!prev || (s.updatedAt ?? 0) > (prev.updatedAt ?? 0)) best.set(s.p.value, s);
  }
  for (const p of DESCRIPTION_PREDICATES) {
    const st = best.get(p);
    if (st) return clip(st.o.value.trim().replace(/\s+/g, ' '), max);
  }
  return null;
}

function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return (space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, '') + '…';
}

/**
 * What the hover shows for an entity (F322). A visual preview wins; with none, the description; with neither, nothing.
 * The type's field card (hover meta) is shown in either case and is not decided here.
 */
export function hoverDetail(opts: { hasVisualPreview: boolean; description: string | null }): { kind: 'preview' } | { kind: 'description'; text: string } | null {
  if (opts.hasVisualPreview) return { kind: 'preview' };
  return opts.description ? { kind: 'description', text: opts.description } : null;
}
