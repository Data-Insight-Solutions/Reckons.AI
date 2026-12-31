/**
 * F285.2 — what a click does in interactive mode, declared as a fact about the entity.
 *
 * Matt, 2026-12-01, choosing the first actions: "Open and leap". Both are read-only:
 *   open — show the entity's preview large (or its panel when it has no preview);
 *   leap — go where the entity links: another knowledge base, a page in the app, or a website.
 * An entity declares its action with one fact, `kpred:interaction "leap"`. An entity that declares
 * none opens. Matt expects many kinds over time (2026-11-07: "maybe there will be many distinct
 * types of interactivity"), so adding a kind is adding a value here, not a new feature.
 *
 * Neither action changes a fact. An action that would (placing, editing) must go through the
 * review path as a proposal (kb:interactive-actions constraint), and is not built yet.
 */
import type { Statement } from './types';

export const INTERACTION_PRED = 'urn:kbase:predicate/interaction';

export const INTERACTIONS = ['open', 'leap'] as const;
export type Interaction = (typeof INTERACTIONS)[number];

const isInteraction = (v: string): v is Interaction => (INTERACTIONS as readonly string[]).includes(v);

/**
 * The action each entity declares, by entity IRI. A value that is not a known kind is left out
 * (the entity then opens, the default), so a typo never makes an entity do something unexpected.
 * With more than one valid declaration the latest one wins, the way a person's edit replaces the
 * value they changed.
 */
export function declaredInteractions(statements: readonly Statement[]): Map<string, Interaction> {
  const out = new Map<string, { value: Interaction; at: number }>();
  for (const st of statements) {
    if (st.status === 'rejected' || st.status === 'superseded') continue;
    if (st.p.value !== INTERACTION_PRED || st.s.kind !== 'iri' || st.o.kind !== 'literal') continue;
    const v = st.o.value.trim().toLowerCase();
    if (!isInteraction(v)) continue;
    const prev = out.get(st.s.value);
    const at = st.updatedAt ?? st.createdAt ?? 0;
    if (!prev || at >= prev.at) out.set(st.s.value, { value: v, at });
  }
  return new Map([...out].map(([iri, d]) => [iri, d.value]));
}

/**
 * What a click on this entity does. A declared leap with nowhere to go opens instead, so a click
 * always does something visible rather than nothing.
 */
export function interactionFor(declared: Interaction | undefined, hasLeapTarget: boolean): Interaction {
  if (declared === 'leap' && hasLeapTarget) return 'leap';
  return 'open';
}
