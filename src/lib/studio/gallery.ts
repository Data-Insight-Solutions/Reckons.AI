/**
 * Every version of a picture, side by side (F294.10). MATT, 2026-12-30: "A gallery viewer, to select from different
 * asset variations being generated." A version that is not used stays in its knowledge base, so it can be chosen again later.
 */
import { generationEntity } from '$lib/generation/protocol';
import type { ReviewStatus, Statement } from '$lib/rdf/types';

const P = 'urn:kbase:predicate/', PHOTO = `${P}photo`, LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';
const MADE = generationEntity(''), said = (s: { status: ReviewStatus }) => s.status === 'confirmed' || s.status === 'refined';
export type Standing = 'used' | 'new' | 'before';
export interface Version { picture: string; standing: Standing; at: number; /** The statements that say this thing looks like this. */ rows: Statement[]; /** Of one a model made. */ seed?: string; took?: string }
/** `one`: a thing has one picture at a time. Without it, pictures made from the same words, and any of them can be kept. */
export interface Shelf { iri: string; name: string; one: boolean; versions: Version[] }

/** Only a picture held here is shown; an address on the web would be asked for by looking at the page. */
const shows = (v: string) => /^data:image\/(png|webp|jpeg|gif);base64,/.test(v) || /^\/[a-z0-9]/i.test(v);
const ORDER: Record<Standing, number> = { used: 0, new: 1, before: 2 };

export function shelves(all: readonly Statement[], names: Readonly<Record<string, string>> = {}): Shelf[] {
  const photos = all.filter((s) => s.p.value === PHOTO && s.s.kind === 'iri' && shows(s.o.value)), forThing = new Set(photos.filter((s) => !s.s.value.startsWith(MADE)).map((s) => s.sourceId)), out = new Map<string, Shelf>();
  const label = (iri: string) => all.filter((s) => s.s.value === iri && s.p.value === LABEL && s.status !== 'rejected').sort((a, b) => Number(said(b)) - Number(said(a)) || b.updatedAt - a.updatedAt)[0]?.o.value;
  const told = (from: string, p: string) => all.find((s) => s.sourceId === from && s.p.value === P + p && s.s.value.startsWith(MADE))?.o.value;
  for (const s of photos) {
    const made = s.s.value.startsWith(MADE); if (made && forThing.has(s.sourceId)) continue; // it is on the shelf of the thing it was made for
    const name = names[s.s.value] ?? label(s.s.value) ?? s.s.value.split(/[/#:]/).at(-1)!, key = made ? `words:${name}` : s.s.value;
    const shelf = out.get(key) ?? { iri: key, name: name.replace(/^Image: /, ''), one: !made, versions: [] }; out.set(key, shelf);
    const had = shelf.one ? shelf.versions.find((v) => v.picture === s.o.value) : undefined, standing: Standing = said(s) ? 'used' : s.status === 'pending' ? 'new' : 'before';
    if (had) { had.rows.push(s); if (ORDER[standing] < ORDER[had.standing]) had.standing = standing; had.at = Math.max(had.at, s.createdAt); }
    else shelf.versions.push({ picture: s.o.value, standing, at: s.createdAt, rows: [s], seed: told(s.sourceId, 'generated-seed'), took: told(s.sourceId, 'generated-duration') });
  }
  for (const f of out.values()) f.versions.sort((a, b) => ORDER[a.standing] - ORDER[b.standing] || b.at - a.at);
  return [...out.values()];
}

type Change = { id: string; status: ReviewStatus };
/** Use this one. What was used before is put away, never deleted; versions nobody has looked at keep waiting. */
export function choose(all: readonly Statement[], shelf: Shelf, picture: Version): Change[] {
  const out = new Map<string, ReviewStatus>(), row = [...picture.rows].sort((a, b) => b.updatedAt - a.updatedAt)[0];
  if (shelf.one) for (const v of shelf.versions) for (const s of v.rows) if (said(s) && s !== row) out.set(s.id, 'superseded');
  // What a model said about the picture comes with it: who made it, from which words, under which license.
  if (row.sourceId.startsWith('generation-')) for (const s of all) if (s.sourceId === row.sourceId && !said(s)) out.set(s.id, 'confirmed');
  if (!said(row)) out.set(row.id, 'confirmed'); return [...out].map(([id, status]) => ({ id, status }));
}
/** Put away versions that wait. */
export function putAway(all: readonly Statement[], versions: readonly Version[]): Change[] {
  const from = new Set(versions.filter((v) => v.standing === 'new').flatMap((v) => v.rows.map((r) => r.sourceId))), own = new Set(versions.flatMap((v) => v.rows.map((r) => r.id)));
  return all.filter((s) => s.status === 'pending' && from.has(s.sourceId) && (s.sourceId.startsWith('generation-') || own.has(s.id))).map((s) => ({ id: s.id, status: 'rejected' }));
}
