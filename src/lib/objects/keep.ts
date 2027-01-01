/** Puts a 3D object on a thing (F307.1), with who made it, its license and where it came from as statements: "license is data". */
import { iri, lit, type Statement } from '$lib/rdf/types';
import { persistSourceBatch, prepareStatementsForWrite, setStatuses, statements } from '$lib/stores/kb.svelte';
import { clearGlb, glbOverrides, setGlb } from '$lib/stores/glb-overrides.svelte';
import { officialKbActive } from '$lib/stores/official-kb.svelte';
import type { License } from './libraries';

const P = 'urn:kbase:predicate/', LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';
export const OBJECT_FACTS = { name: `${P}model-name`, maker: `${P}model-credit`, license: `${P}model-license`, terms: `${P}model-license-url`, page: `${P}model-page` } as const;
export interface Origin { name: string; maker: string; license: Pick<License, 'name' | 'url'>; page: string }
export function objectRows(o: Origin): { p: string; o: string }[] {
  return [{ p: OBJECT_FACTS.name, o: o.name }, { p: OBJECT_FACTS.maker, o: o.maker }, { p: OBJECT_FACTS.license, o: o.license.name }, { p: OBJECT_FACTS.terms, o: o.license.url }, { p: OBJECT_FACTS.page, o: o.page }].filter((r) => r.o.trim());
}
const live = (s: Statement) => s.status === 'confirmed' || s.status === 'refined';
const mine = (about: string) => statements().filter((s) => s.s.value === about && live(s) && (Object.values(OBJECT_FACTS) as string[]).includes(s.p.value));
export const originOf = (about: string): Partial<Record<keyof typeof OBJECT_FACTS, string>> => { const m = mine(about); return Object.fromEntries(Object.entries(OBJECT_FACTS).flatMap(([k, p]) => { const s = m.find((x) => x.p.value === p); return s ? [[k, s.o.value]] : []; })); };

/** Returns the thing it is on, and how to put everything back. With no thing selected, a new one gets the name of the object. */
export async function keepObject(url: string, o: Origin, about: string): Promise<{ on: string; undo: () => Promise<void> }> {
  if (officialKbActive()) throw new Error('What is open can only be read. Open one of your own first.');
  const id = crypto.randomUUID(), on = about || `urn:kbase:concept/object-${id}`, from = `src-object-${id}`, now = Date.now(), old = mine(on), before = glbOverrides().get(on);
  const rows = [...(about ? [] : [{ p: LABEL, o: o.name }]), ...objectRows(o)];
  const fresh = rows.map((r): Statement => ({ id: crypto.randomUUID(), s: iri(on), p: iri(r.p), o: lit(r.o), g: iri(`urn:kbase:source/${from}`), sourceId: from, confidence: 1, status: 'refined', createdAt: now, updatedAt: now }));
  const plan = await prepareStatementsForWrite(fresh, from, { origin: 'manual' });
  if (plan.statements.length < fresh.length) throw new Error('The name or maker of this object is against the content rules of Reckons.AI, so it is not added.');
  await setGlb(on, url);
  try { await persistSourceBatch({ id: from, title: `3D object: ${o.name}`, uri: o.page || `object://${id}`, kind: 'note', ingestedAt: now, trustLevel: 'trusted' }, plan); }
  catch (e) { await (before ? setGlb(on, before) : clearGlb(on)); throw e; }
  await setStatuses(old.map((s) => ({ id: s.id, status: 'superseded' as const })));
  return { on, undo: async () => {
    await (before ? setGlb(on, before) : clearGlb(on));
    await setStatuses([...fresh.map((s) => ({ id: s.id, status: 'rejected' as const })), ...old.map((s) => ({ id: s.id, status: s.status }))]);
  } };
}
