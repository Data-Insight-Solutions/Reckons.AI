import { OBJECTS, SPELLBOOK_FACTS, type ObjectKind } from './registry';
import { PREDICATE, type Fact } from './settings';

export const POWERS = ['ward', 'slow-fall', 'keep-aloft', 'freeze-guard', 'bonus-cast'] as const;
export type Power = typeof POWERS[number];
export interface Treasure { id: Power; iri: string; title: string; kind: ObjectKind; seconds: number; description: string }
export function readTreasures(facts: readonly Fact[]): Treasure[] {
  const latest = [...facts].reverse();
  return facts.filter(f => f.predicate === PREDICATE + 'power-id').map(f => {
    const v = (key: string) => latest.find(a => a.subject === f.subject && a.predicate === PREDICATE + key)?.object ?? '';
    const seconds = Number(v('seconds')), kind = v('object-kind');
    if (!POWERS.includes(f.object as Power) || !Object.hasOwn(OBJECTS, kind) || kind === 'star' || !Number.isFinite(seconds) || seconds < 1 || seconds > 30) throw new Error(`Invalid treasure: ${f.object}`);
    return { id: f.object as Power, iri: f.subject, title: v('title'), kind: kind as ObjectKind, seconds, description: v('description') };
  });
}
export const TREASURES = readTreasures(SPELLBOOK_FACTS);
export function drawTreasure(pool: readonly Power[], catalog: readonly Treasure[] = TREASURES, random = Math.random): Treasure | undefined {
  const choices = catalog.filter(t => pool.includes(t.id));
  return choices[Math.min(choices.length - 1, Math.floor(Math.max(0, Math.min(1, random())) * choices.length))];
}
