/** F342 — the names and plain numbers of the hub looks, with no three.js in them, so any page can list them. */
import type { Statement } from '$lib/rdf/types';
import { leapNodeKeys } from '$lib/rdf/kb-leap';

export const HUB_LOOKS = ['tree', 'reef', 'world', 'door'] as const;
export type HubLook = (typeof HUB_LOOKS)[number];

export const HUB_LOOK_WORDS: Record<HubLook, { name: string; says: string }> = {
  tree: { name: 'Tree', says: 'A branch with leaves for each linked space. Light climbs from the root.' },
  reef: { name: 'Reef', says: 'A sea anemone with an arm for each linked space, moving in a slow current.' },
  world: { name: 'Small world', says: 'A moon for each linked space. Light runs round its ring to it.' },
  door: { name: 'Doorway', says: 'A stone arch onto moving water, with a lamp for each linked space.' }
};

/** Where an entity says which look it has: `urn:kbase:meta/hubLook "tree"`. */
export const HUB_LOOK_PRED = 'urn:kbase:meta/hubLook';

const COLORS = ['#ff7a45', '#6dd3c4', '#f2b84b', '#a68bff', '#7ccf6b', '#ff8fb1', '#59b6ff', '#e8e07a'];
export const hubColor = (i: number) => COLORS[i % COLORS.length];

/** Even places on a dome (or a whole ball): `up` runs from 0 at the rim to 1 at the top. */
export function spread(i: number, of: number, ball = false): { x: number; y: number; z: number; up: number } {
  const up = of === 1 ? (ball ? 0.5 : 0.9) : (i + 0.5) / of;
  const y = ball ? up * 2 - 1 : up;
  const flat = ball ? Math.sqrt(Math.max(0, 1 - y * y)) : 1;
  const a = i * 2.399963;
  return { x: Math.cos(a) * flat, y, z: Math.sin(a) * flat, up };
}

/** The entities that ask for a look, by the 3D view's key (`i:` + IRI). An unknown word is ignored. */
export function hubLooksFrom(statements: Statement[]): Map<string, HubLook> {
  const found = new Map<string, HubLook>();
  for (const st of statements) {
    if (st.p.value !== HUB_LOOK_PRED || st.s.kind !== 'iri' || st.o.kind !== 'literal') continue;
    if (st.status === 'rejected' || st.status === 'superseded') continue;
    const look = st.o.value.trim().toLowerCase();
    if ((HUB_LOOKS as readonly string[]).includes(look)) found.set('i:' + st.s.value, look as HubLook);
  }
  return found;
}

/**
 * How many leaps a hub shows. A hub on its own stands for everything around it, so it shows every one. Where there are several hubs, each shows the ones a step away from it.
 */
export function hubParts(statements: Statement[], key: string, linked: Set<string> = leapNodeKeys(statements)): number {
  const leaps = new Set(linked);
  leaps.delete(key);
  if (hubLooksFrom(statements).size < 2) return Math.max(1, leaps.size);
  const near = new Set<string>();
  for (const st of statements) {
    if (st.s.kind !== 'iri' || st.o.kind !== 'iri' || st.status === 'rejected' || st.status === 'superseded') continue;
    const a = 'i:' + st.s.value, b = 'i:' + st.o.value;
    if (a === key && leaps.has(b)) near.add(b);
    else if (b === key && leaps.has(a)) near.add(a);
  }
  return Math.max(1, near.size);
}
