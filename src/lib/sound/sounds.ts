/** Kept sounds (F337.1): one thing each, with what made it, so nobody takes it for a recording. */
import type { Statement } from '../rdf/types';

const P = 'urn:kbase:predicate/', T = 'urn:kbase:type/', RDFS = 'http://www.w3.org/2000/01/rdf-schema#';
const TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
export const AUDIO = `${P}audio`;
export const soundEntity = (id: string) => `urn:kbase:concept/sound-${id}`;

export type NewSound = { id: string; kind: 'Music' | 'Speech'; name: string; url: string; seconds: number; madeWith: string; /** What was said, or how it was made. */ about: string; seed?: number };

export function soundRows(s: NewSound, at: number): Statement[] {
  const sourceId = `sound-${s.id}`, subject = soundEntity(s.id);
  const row = (key: string, p: string, value: string, isIri = false): Statement => ({
    id: `${sourceId}-${key}`, s: { kind: 'iri', value: subject }, p: { kind: 'iri', value: p }, o: { kind: isIri ? 'iri' : 'literal', value },
    g: { kind: 'iri', value: `urn:kbase:source/${sourceId}` }, sourceId, status: 'confirmed', confidence: 1, createdAt: at, updatedAt: at,
  });
  return [
    row('type', TYPE, `${T}${s.kind}`, true), row('label', `${RDFS}label`, s.name), row('about', `${RDFS}comment`, s.about),
    row('audio', AUDIO, s.url), row('with', `${P}generated-with`, s.madeWith), row('long', `${P}duration`, `${Math.round(s.seconds)} s`),
    ...(s.seed === undefined ? [] : [row('seed', `${P}generated-seed`, String(s.seed))]),
  ];
}

/** An address a player may open: a kept sound, or a file of this site. The site's own rules (app.html, media-src) allow no other. */
export const playable = (v: string) => v.startsWith('data:audio/') || /^\/[^/\\]/.test(v);

export function audioMapFrom(statements: readonly Statement[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const s of statements) if (s.p.value === AUDIO && s.s.kind === 'iri' && s.o.kind === 'literal' && s.status !== 'rejected' && s.status !== 'superseded' && playable(s.o.value)) out.set(s.s.value, s.o.value);
  return out;
}
