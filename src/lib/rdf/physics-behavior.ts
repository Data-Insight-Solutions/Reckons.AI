/**
 * F285.4 — how a thing moves when physics is on in interactive mode, declared as a fact about it,
 * the way F285.2 declares what a click does: `kpred:physics "swing"`. A thing that declares none
 * falls. An unknown value is left out, so a typo never makes a thing do something unexpected.
 */
import type { Statement } from './types';

export const PHYSICS_PRED = 'urn:kbase:predicate/physics';
/** For a thing that swings: what it hangs from. Without it, it hangs from a point above its place. */
export const HANGS_FROM_PRED = 'urn:kbase:predicate/hangs-from';

export const BEHAVIORS = ['fall', 'bounce', 'float', 'swing', 'still'] as const;
export type Behavior = (typeof BEHAVIORS)[number];
export const BEHAVIOR_WORDS: Record<Behavior, string> = {
  fall: 'falls', bounce: 'bounces', float: 'floats', swing: 'swings', still: 'stays put',
};
export const isBehavior = (v: string): v is Behavior => (BEHAVIORS as readonly string[]).includes(v);

const live = (s: Statement) => s.status !== 'rejected' && s.status !== 'superseded';

/** What each thing declares, by IRI. With more than one valid declaration the latest one wins. */
export function declaredBehaviors(statements: readonly Statement[]): Map<string, { behavior: Behavior; from: string | null }> {
  const said = new Map<string, { value: Behavior; at: number }>(), from = new Map<string, string>();
  for (const s of statements) {
    if (!live(s) || s.s.kind !== 'iri') continue;
    if (s.p.value === HANGS_FROM_PRED && s.o.kind === 'iri') from.set(s.s.value, s.o.value);
    if (s.p.value !== PHYSICS_PRED || s.o.kind !== 'literal') continue;
    const v = s.o.value.trim().toLowerCase(), at = s.updatedAt ?? s.createdAt ?? 0, prev = said.get(s.s.value);
    if (isBehavior(v) && (!prev || at >= prev.at)) said.set(s.s.value, { value: v, at });
  }
  return new Map([...said].map(([iri, d]) => [iri, { behavior: d.value, from: from.get(iri) ?? null }]));
}
