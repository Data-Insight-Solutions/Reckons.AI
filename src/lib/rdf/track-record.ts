/**
 * TRACK RECORD (F336.3): the versions a thing has gone through, each with its pictures, shown beside the real
 * examples it should be like. MATT, 2026-12-29: "I loved the images, tracking comparison of the generated
 * versus the goal ... at least me as a human could also review visually", then "show this process in a
 * space, with the visual track record of its development".
 *
 * Two voices speak of a version, and they are never mixed. An instrument's reading joins the version to an
 * aspect with `looks-like` and its kin. A person's verdict uses predicates of its own, and is the only one
 * that makes an aspect count as met.
 */
import { aspectEntity, type AddRow } from './reckoning-references';
import { FEW, MOST, type Reading } from './reference-checks';
import type { Statement } from './types';

const P = 'urn:kbase:predicate/', LABEL = 'http://www.w3.org/2000/01/rdf-schema#label', RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const ORDER = 'urn:reckons:nav/order', NEXT = 'urn:reckons:nav/next', ICON = `${P}icon2d`;
export const VERSION_TYPE = 'urn:kbase:type/Version';
export const VERSION_PREDICATES = { version: `${P}has-version`, made: `${P}made-on`, changed: `${P}what-changed`, picture: `${P}picture-` } as const;

export type Verdict = 'like' | 'nearly' | 'not yet';
export const VERDICTS: Verdict[] = ['like', 'nearly', 'not yet'];
const READ: Record<Verdict, string> = { like: `${P}looks-like`, nearly: `${P}partly-looks-like`, 'not yet': `${P}does-not-look-like` };
export const JUDGED: Record<Verdict, string> = { like: `${P}judged-like`, nearly: `${P}judged-nearly-like`, 'not yet': `${P}judged-not-yet-like` };

export interface Version {
  iri: string; name: string; made: string; changed: string;
  /** A view's name, such as "from above", and its picture. */
  pictures: { view: string; src: string }[];
  /** By aspect entity: what an instrument read, and what a person said. */
  read: Map<string, Verdict>;
  judged: Map<string, Verdict>;
}
/** Three in four pictures is a yes and one in four or fewer a no, as for the checks themselves. */
export const readingAs = (r: Reading): Verdict => (r.yes / r.of >= MOST ? 'like' : r.yes / r.of > FEW ? 'nearly' : 'not yet');

export interface NewVersion { id: string; name: string; date: string; changed: string; pictures: { view: string; src: string }[]; reads: { reference: string; aspect: string; ours: Reading }[] }
export const versionEntity = (entity: string, id: string) => `${entity}-${id}`;
export function writeVersions(reckoning: string, entity: string, versions: readonly NewVersion[], add: AddRow): void {
  versions.forEach((v, i) => {
    const me = versionEntity(entity, v.id), k = `version-${v.id}`;
    add(k, entity, VERSION_PREDICATES.version, me, true);
    add(`${k}-type`, me, RDF_TYPE, VERSION_TYPE, true);
    add(`${k}-label`, me, LABEL, v.name);
    add(`${k}-order`, me, ORDER, String(i + 1));
    if (versions[i + 1]) add(`${k}-next`, me, NEXT, versionEntity(entity, versions[i + 1].id), true);
    add(`${k}-made`, me, VERSION_PREDICATES.made, v.date);
    add(`${k}-changed`, me, VERSION_PREDICATES.changed, v.changed);
    v.pictures.forEach((p) => add(`${k}-${p.view.replace(/ /g, '-')}`, me, `${VERSION_PREDICATES.picture}${p.view.replace(/ /g, '-')}`, p.src));
    if (v.pictures.length) add(`${k}-icon`, me, ICON, v.pictures[v.pictures.length - 1].src);
    v.reads.forEach((r, n) => add(`${k}-read-${n + 1}`, me, READ[readingAs(r.ours)], aspectEntity(reckoning, r.reference, r.aspect), true));
  });
}

/** Pictures come from the space itself or from a web address; anything else is not shown. */
const safePicture = (src: string) => /^(\/(?!\/)|https:\/\/|data:image\/(png|jpeg|webp|gif);|blob:)/.test(src);
/** Every version of a thing, the oldest first. */
export function readVersions(all: readonly Statement[], entity: string): Version[] {
  const live = all.filter((s) => s.s.kind === 'iri' && s.status !== 'rejected' && s.status !== 'superseded');
  const iris = live.filter((s) => s.s.value === entity && s.p.value === VERSION_PREDICATES.version && s.o.kind === 'iri').map((s) => s.o.value);
  const rows = new Map(iris.map((iri) => [iri, [] as Statement[]]));
  for (const s of live) rows.get(s.s.value)?.push(s);
  const by = (of: Statement[], names: Record<Verdict, string>) => new Map(VERDICTS.flatMap((v) => of.filter((s) => s.p.value === names[v]).map((s) => [s.o.value, v] as const)));
  return [...rows].map(([iri, of]) => {
    const one = (p: string) => of.find((s) => s.p.value === p)?.o.value ?? '';
    return {
      order: Number(one(ORDER)) || 0, iri, name: one(LABEL), made: one(VERSION_PREDICATES.made), changed: one(VERSION_PREDICATES.changed),
      pictures: of.filter((s) => s.p.value.startsWith(VERSION_PREDICATES.picture) && safePicture(s.o.value)).map((s) => ({ view: s.p.value.slice(VERSION_PREDICATES.picture.length).replace(/-/g, ' '), src: s.o.value })),
      read: by(of, READ), judged: by(of, JUDGED),
    };
  }).sort((a, b) => a.order - b.order || a.made.localeCompare(b.made)).map(({ order: _order, ...v }) => v);
}
