import type { Statement } from '$lib/rdf/types';
import { LOCAL_MODEL_PREFIX } from '$lib/storage/model-files';

export const MODEL_PREDICATE = 'urn:kbase:meta/glbModel';
export const isModelUrl = (v: string): boolean => v.startsWith('/') || v.startsWith('http') || v.startsWith('data:') || v.startsWith(LOCAL_MODEL_PREFIX);

/** A generated asset still waiting for review, offered to the item it was made for (generation/attach.ts). */
const isOffer = (s: Statement): boolean =>
  s.status === 'pending' && s.sourceId.startsWith('generation-') && !s.s.value.startsWith('urn:kbase:concept/generated-');

/**
 * Each item's 3D model. A kept one beats a waiting one, and the newest kept one wins. A model that was generated
 * for an item is not shown on that item until a person keeps it (Matt, 2026-07-23: it lands pending, never over
 * what is there); the generated model's own entry shows it meanwhile.
 */
export function modelMapFrom(all: readonly Statement[]): Map<string, string> {
  const best = new Map<string, { url: string; rank: number }>();
  for (const s of all) {
    if (s.p.value !== MODEL_PREDICATE || s.s.kind !== 'iri' || s.o.kind !== 'literal' || !isModelUrl(s.o.value)) continue;
    if (s.status === 'rejected' || s.status === 'superseded' || isOffer(s)) continue;
    const rank = s.status === 'pending' ? 0 : s.updatedAt;
    const had = best.get(s.s.value);
    if (!had || rank >= had.rank) best.set(s.s.value, { url: s.o.value, rank });
  }
  return new Map([...best].map(([iri, m]) => [iri, m.url]));
}
