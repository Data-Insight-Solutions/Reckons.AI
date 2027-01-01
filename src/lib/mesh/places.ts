/**
 * Radios as things on the map (F335.1). Saved only when the person asks: where a radio is, is
 * usually where a person is. Saving again moves a radio: the old position is marked replaced.
 */
import { v4 as uuid } from 'uuid';
import type { MeshNode, PlaceFrom } from './meshtastic';
import type { Statement, Term } from '../rdf/types';
import { ACCURACY_PREDICATE } from '../rdf/map-layout';

export const PLACE_FROM: Record<PlaceFrom, string> = { hand: 'typed in by hand', satellites: 'its own satellite receiver', phone: 'from a phone', unknown: 'it does not say how it knows' };
const P = 'urn:kbase:predicate/', WHERE = 'mesh-radio';
export const radioIri = (id: string) => `urn:kbase:concept/mesh-radio-${id.replace('!', '')}`;

/** What to write for these radios, and which held statements it replaces. Pure, so it is tested without a database. */
export function placeStatements(nodes: readonly MeshNode[], held: readonly Statement[], now = Date.now()): { add: Statement[]; replace: string[] } {
  const add: Statement[] = [], replace: string[] = [];
  const live = held.filter((s) => s.status !== 'rejected' && s.status !== 'superseded');
  for (const n of nodes) {
    if (!n.place) continue;
    const s = radioIri(n.id), { lat, lon, altitude, within, at, from } = n.place;
    const says = (p: string, value: string | null, kind: 'iri' | 'literal' = 'literal') => {
      const old = live.filter((x) => x.s.value === s && x.p.value === p);
      if (value !== null && old.some((x) => x.o.value === value)) return;
      // A name the person gave it is theirs; everything measured follows the radio.
      if (old.length && p.endsWith('#label')) return;
      replace.push(...old.map((x) => x.id));
      if (value === null) return;
      const o: Term = kind === 'iri' ? { kind, value } : { kind, value };
      add.push({ id: uuid(), s: { kind: 'iri', value: s }, p: { kind: 'iri', value: p }, o, g: { kind: 'iri', value: `urn:kbase:source/${WHERE}` }, sourceId: WHERE, confidence: 1, status: 'confirmed', createdAt: now, updatedAt: now });
    };
    says('http://www.w3.org/2000/01/rdf-schema#label', n.name);
    says('http://www.w3.org/1999/02/22-rdf-syntax-ns#type', 'urn:kbase:type/Radio', 'iri');
    says(`${P}latitude`, lat.toFixed(7)); says(`${P}longitude`, lon.toFixed(7));
    says(ACCURACY_PREDICATE, within ? String(Math.max(1, Math.round(within))) : null);
    says(`${P}altitude-m`, altitude === null ? null : String(altitude));
    says(`${P}located-by`, PLACE_FROM[from]);
    says(`${P}located-at`, at ? new Date(at).toISOString() : null);
  }
  return { add, replace };
}

export async function keepPlaces(nodes: readonly MeshNode[]): Promise<number> {
  const { statements, addStatements, addSource, sources, setStatus } = await import('../stores/kb.svelte');
  const { add, replace } = placeStatements(nodes, statements());
  if (!sources().some((s) => s.id === WHERE)) await addSource({ id: WHERE, title: 'Mesh radio positions', uri: 'mesh://positions', kind: 'note', ingestedAt: Date.now() });
  await addStatements(add, WHERE, { origin: 'manual' });
  for (const id of replace) await setStatus(id, 'superseded');
  return nodes.filter((n) => n.place).length;
}
