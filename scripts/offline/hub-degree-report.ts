/**
 * Scratch analysis for the hub-model task: for each static/starter-*.ttl, list the
 * most-connected entities (hub candidates) with label/type/nav info.
 * Degree = number of outgoing triples + number of incoming "link" triples
 * (skos:broader / skos:related / kpred:depends-on / hnav:next / hnav:prev).
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { Parser } from 'n3';

const STATIC = join(import.meta.dirname, '..', '..', 'static');
const files = readdirSync(STATIC).filter(f => f.startsWith('starter-') && f.endsWith('.ttl')).sort();

for (const f of files) {
  const text = readFileSync(join(STATIC, f), 'utf8');
  let quads;
  try {
    quads = new Parser({ format: 'TriG' }).parse(text);
  } catch (e) {
    console.log(`\n### ${f}: PARSE FAIL ${(e as Error).message.slice(0, 120)}`);
    continue;
  }
  const deg = new Map<string, number>();
  const label = new Map<string, string>();
  const types = new Map<string, string[]>();
  const layer = new Map<string, string>();
  const glb = new Map<string, string>();
  const sub = (q: { subject: { value: string } }) => q.subject.value;
  for (const q of quads) {
    const s = sub(q);
    deg.set(s, (deg.get(s) ?? 0) + 1);
    const p = q.predicate.value;
    if (p === 'http://www.w3.org/2000/01/rdf-schema#label') label.set(s, q.object.value);
    if (p === 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type') types.set(s, [...(types.get(s) ?? []), q.object.value]);
    if (p === 'urn:reckons:nav/layer') layer.set(s, q.object.value);
    if (p === 'urn:kbase:meta/glbModel') glb.set(s, q.object.value);
    // incoming link-ness: object of a link predicate counts toward its degree too
    if (['http://www.w3.org/2004/02/skos/core#broader',
         'http://www.w3.org/2004/02/skos/core#related',
         'urn:kbase:predicate/depends-on',
         'urn:reckons:nav/next',
         'urn:reckons:nav/prev'].includes(p)) {
      const o = q.object.value;
      if (q.object.termType === 'NamedNode') deg.set(o, (deg.get(o) ?? 0) + 1);
    }
  }
  const isMetaIri = (iri: string) => iri.startsWith('urn:kbase:type/') || iri.startsWith('urn:kbase:stmt/');
  const top = [...deg.entries()].filter(([iri]) => !isMetaIri(iri)).sort((a, b) => b[1] - a[1]).slice(0, 8);
  console.log(`\n### ${f}  (${quads.length} quads)`);
  for (const [iri, d] of top) {
    console.log(`  deg=${d} layer=${layer.get(iri) ?? '-'} glb=${glb.get(iri) ?? '-'} types=[${(types.get(iri) ?? []).map(t => t.split(/[/#]/).pop()).join(',')}] label="${label.get(iri) ?? ''}" iri=${iri}`);
  }
}