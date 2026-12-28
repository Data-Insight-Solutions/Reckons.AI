/**
 * BUILD THE COMMUNITY-CALENDAR EXAMPLE SPACE — script tier, no model, same output every run.
 *
 * Matt, 2026-12-14: "I need a new Reckons.AI private (not listed) space shared (public link), that
 * is describing the complex topic of community calendar. MissoulaEvents.net or similar was what I
 * thought of, people could see free fun events, or communityvolunteering opportunities, and there
 * would be moderation on the event listings but anybody could suggest listing an event. The same
 * person likely would be gathering from Facebook pages and centralizing the notifications from
 * around the community. The chamber of commerce is another great example, but those are paid adverts
 * for businesses, not free calendar of not for profit events. Radio and newspaper and other
 * marketing channels are losing participation, and cost money. There should be a venn diagram
 * layout for overlap in Chamber of Commerce activity, vs Ava Citizen Action League proposal."
 *
 * THE VENN DIAGRAM IS THE POINT, so the space carries TWO sample sources — a Chamber-of-Commerce
 * claim set (src:coc-newsletter) and an Ava-Citizen-Action-League claim set (src:ava-proposals) —
 * and four claims BOTH hold, identically (community participation is declining; community events
 * rely on volunteers; local radio and the local newspaper are losing participation). The app's
 * compare layout (F306.2, src/lib/rdf/compare-venn.ts) draws exactly that as a Venn:
 * /?layout=compare&a=coc-newsletter&b=ava-proposals — left lobe = what only the chamber side
 * says, right lobe = what only the citizen-league side says, purple centre = the claims both hold.
 * A third source (space-curated) carries the framing facts and is "outside" the picture by design.
 *
 * Every sample source is FICTIONAL and labelled as one; no claim here is a report about a real
 * organization. "Ava Citizen Action League" and "Chamber of Commerce" name the SHAPES of two kinds
 * of organizer, not real bodies. MissoulaEvents.net is named only as the real-world form being
 * described. UNLISTED IS NOT PRIVATE (F304): the file is a public example in this repository.
 *
 * Usage: npx tsx scripts/starter/build-community-calendar.ts            write the space
 *        npx tsx scripts/starter/build-community-calendar.ts --check    fail if the file is stale
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { importTurtleFull } from '../../src/lib/rdf/import-ttl.js';
import { toTurtleFull } from '../../src/lib/rdf/serialize.js';
import type { Source, Statement, Term } from '../../src/lib/rdf/types.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const OUT = path.join(ROOT, 'static', 'starter-community-calendar.ttl');

const CONCEPT = 'urn:kbase:concept/';
const PRED = 'urn:kbase:predicate/';
const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const RDFS_LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';
const RDFS_COMMENT = 'http://www.w3.org/2000/01/rdf-schema#comment';
const HNAV_ORDER = 'urn:reckons:nav/order';

/** Fixed dates so the build is deterministic: same inputs, same bytes. */
const CURATED_AT = Date.parse('2026-12-14T00:00:00Z');
const COC_AT = Date.parse('2026-12-01T09:00:00Z');
const AVA_AT = Date.parse('2026-12-05T09:00:00Z');

const iri = (value: string): Term => ({ kind: 'iri', value });
const lit = (value: string): Term => ({ kind: 'literal', value });

/** Stable id: the same fact under the same source gets the same id on every build. */
const stableId = (key: string) => `cal-${createHash('sha256').update(key).digest('hex').slice(0, 16)}`;

const SOURCES: Source[] = [
  {
    id: 'space-curated', title: 'Reckons.AI example space, curated framing', uri: 'note://sample/community-calendar-curated',
    kind: 'turtle', ingestedAt: CURATED_AT, trustLevel: 'trusted',
  },
  {
    id: 'coc-newsletter', title: 'Sample: Chamber of Commerce newsletter (fictional)', uri: 'note://sample/coc-newsletter',
    kind: 'note', ingestedAt: COC_AT, trustLevel: 'review',
  },
  {
    id: 'ava-proposals', title: 'Sample: Ava Citizen Action League proposal packet (fictional)', uri: 'note://sample/ava-proposals',
    kind: 'note', ingestedAt: AVA_AT, trustLevel: 'review',
  },
];

/** A fact before attribution: subject, predicate, object, which source(s) hold it, review status. */
type Fact = {
  s: string;          // concept slug or a full IRI (starts with urn:/http:)
  p: string;          // predicate slug or a full IRI
  o: Term;            // literal or iri
  src: 'curated' | 'coc' | 'ava' | 'both';
  status?: 'confirmed' | 'pending';
  at?: number;
};

const SRC_ID: Record<Fact['src'], string> = {
  curated: 'space-curated', coc: 'coc-newsletter', ava: 'ava-proposals',
};
const SRC_AT: Record<Fact['src'], number> = {
  curated: CURATED_AT, coc: COC_AT, ava: AVA_AT,
};

const c = (slug: string) => CONCEPT + slug;
const p = (slug: string) => PRED + slug;
const full = (s: string) => /^(urn:|http:|note:)/.test(s);
const resolveS = (s: string) => (full(s) ? iri(s) : iri(c(s)));
const resolveP = (pv: string) => (full(pv) ? iri(pv) : iri(p(pv)));

// ---------------------------------------------------------------------------
// The facts. Subjects are concept slugs unless they name RDF/nav vocabulary.
// ---------------------------------------------------------------------------
const FACTS: Fact[] = [
  // ---- space root and framing (curated) ----
  { s: c('community-calendar-space'), p: RDF_TYPE, o: iri('urn:kbase:type/KnowledgeBase'), src: 'curated' },
  { s: c('community-calendar-space'), p: RDFS_LABEL, o: lit('Community calendar'), src: 'curated' },
  { s: c('community-calendar-space'), p: RDFS_COMMENT, o: lit('An example space describing the community-calendar topic: free fun events and volunteering opportunities, open suggestions with moderation, one coordinator gathering announcements from community channels, and the overlap between Chamber of Commerce activity and citizen action. UNLISTED IS NOT PRIVATE: this file is a public example.'), src: 'curated' },
  { s: c('community-calendar-space'), p: p('has-status'), o: lit('speculative'), src: 'curated', at: CURATED_AT },
  { s: c('community-calendar-space'), p: HNAV_ORDER, o: lit('10'), src: 'curated' },
  { s: c('community-calendar-space'), p: p('describes-topic-of'), o: lit('the community calendar, as a product shape'), src: 'curated' },

  // ---- the topic itself (curated) ----
  { s: c('community-calendar'), p: RDF_TYPE, o: iri('urn:kbase:type/Concept'), src: 'curated' },
  { s: c('community-calendar'), p: RDFS_LABEL, o: lit('Community calendar'), src: 'curated' },
  { s: c('community-calendar'), p: RDFS_COMMENT, o: lit('A central listing where people can see free fun events and community volunteering opportunities — the shape of MissoulaEvents.net and similar local calendars.'), src: 'curated' },
  { s: c('community-calendar'), p: p('part-of'), o: iri(c('community-calendar-space')), src: 'curated' },
  { s: c('community-calendar'), p: p('has-status'), o: lit('speculative'), src: 'curated' },

  // ---- what people look for (curated) ----
  { s: c('free-fun-events'), p: RDF_TYPE, o: iri('urn:kbase:type/Concept'), src: 'curated' },
  { s: c('free-fun-events'), p: RDFS_LABEL, o: lit('Free fun events'), src: 'curated' },
  { s: c('free-fun-events'), p: RDFS_COMMENT, o: lit('Events people attend because they are free and fun, not because they were advertised at.'), src: 'curated' },
  { s: c('free-fun-events'), p: p('cost-to-attend'), o: lit('$0'), src: 'both' },
  { s: c('free-fun-events'), p: p('part-of'), o: iri(c('community-calendar')), src: 'curated' },

  { s: c('volunteering-opportunities'), p: RDF_TYPE, o: iri('urn:kbase:type/Concept'), src: 'curated' },
  { s: c('volunteering-opportunities'), p: RDFS_LABEL, o: lit('Volunteering opportunities'), src: 'curated' },
  { s: c('volunteering-opportunities'), p: RDFS_COMMENT, o: lit('Ways to help that a community calendar can surface: cleanup days, food-bank shifts, library helpers, parade marshals.'), src: 'curated' },
  { s: c('volunteering-opportunities'), p: p('part-of'), o: iri(c('community-calendar')), src: 'curated' },

  // ---- the listing model: open suggestions, moderated publication (curated) ----
  { s: c('open-suggestions'), p: RDF_TYPE, o: iri('urn:kbase:type/Concept'), src: 'curated' },
  { s: c('open-suggestions'), p: RDFS_LABEL, o: lit('Open suggestions, moderated listing'), src: 'curated' },
  { s: c('open-suggestions'), p: RDFS_COMMENT, o: lit('Anybody can suggest listing an event; a moderator approves before it is published. The pending suggestions in this space are the queue in the app\'s own review statuses.'), src: 'curated' },
  { s: c('open-suggestions'), p: p('allows'), o: lit('anybody to suggest a listing'), src: 'curated' },
  { s: c('open-suggestions'), p: p('requires'), o: lit('moderation before publication'), src: 'curated' },
  { s: c('open-suggestions'), p: p('part-of'), o: iri(c('community-calendar')), src: 'curated' },

  // ---- the coordinator role (curated) ----
  { s: c('community-coordinator'), p: RDF_TYPE, o: iri('urn:kbase:type/Concept'), src: 'curated' },
  { s: c('community-coordinator'), p: RDFS_LABEL, o: lit('The community calendar coordinator'), src: 'curated' },
  { s: c('community-coordinator'), p: RDFS_COMMENT, o: lit('The same person likely gathers announcements from Facebook pages and centralizes the notifications from around the community, then keeps one calendar current.'), src: 'curated' },
  { s: c('community-coordinator'), p: p('aggregates-from'), o: lit('Facebook pages'), src: 'curated' },
  { s: c('community-coordinator'), p: p('centralizes'), o: lit('notifications from around the community'), src: 'curated' },
  { s: c('community-coordinator'), p: p('role-of'), o: iri(c('community-calendar')), src: 'curated' },
  { s: c('community-coordinator'), p: p('part-of'), o: iri(c('community-calendar')), src: 'curated' },

  // ---- legacy channels (curated framing; the trend claims are also held by BOTH samples) ----
  { s: c('legacy-channels'), p: RDF_TYPE, o: iri('urn:kbase:type/Concept'), src: 'curated' },
  { s: c('legacy-channels'), p: RDFS_LABEL, o: lit('Radio, newspaper and other legacy channels'), src: 'curated' },
  { s: c('legacy-channels'), p: RDFS_COMMENT, o: lit('Marketing channels that are losing participation and cost money — the reason a free community calendar is worth anyone\'s time.'), src: 'curated' },
  { s: c('legacy-channels'), p: p('trend'), o: lit('losing participation'), src: 'curated' },
  { s: c('legacy-channels'), p: p('costs'), o: lit('money'), src: 'curated' },
  { s: c('legacy-channels'), p: p('part-of'), o: iri(c('community-calendar')), src: 'curated' },

  { s: c('legacy-radio'), p: RDF_TYPE, o: iri('urn:kbase:type/Concept'), src: 'curated' },
  { s: c('legacy-radio'), p: RDFS_LABEL, o: lit('Local radio'), src: 'curated' },
  { s: c('legacy-radio'), p: p('trend'), o: lit('losing participation'), src: 'both' },
  { s: c('legacy-radio'), p: p('part-of'), o: iri(c('legacy-channels')), src: 'curated' },

  { s: c('legacy-newspaper'), p: RDF_TYPE, o: iri('urn:kbase:type/Concept'), src: 'curated' },
  { s: c('legacy-newspaper'), p: RDFS_LABEL, o: lit('Local newspaper'), src: 'curated' },
  { s: c('legacy-newspaper'), p: p('trend'), o: lit('losing participation'), src: 'both' },
  { s: c('legacy-newspaper'), p: p('part-of'), o: iri(c('legacy-channels')), src: 'curated' },

  // ---- the shared concepts the Venn overlap is drawn from ----
  { s: c('community-participation'), p: RDF_TYPE, o: iri('urn:kbase:type/Concept'), src: 'curated' },
  { s: c('community-participation'), p: RDFS_LABEL, o: lit('Community participation'), src: 'curated' },
  { s: c('community-participation'), p: p('trend'), o: lit('declining'), src: 'both' },

  { s: c('community-events'), p: RDF_TYPE, o: iri('urn:kbase:type/Concept'), src: 'curated' },
  { s: c('community-events'), p: RDFS_LABEL, o: lit('Community events'), src: 'curated' },
  { s: c('community-events'), p: p('rely-on'), o: iri(c('volunteers')), src: 'both' },

  { s: c('volunteers'), p: RDF_TYPE, o: iri('urn:kbase:type/Concept'), src: 'curated' },
  { s: c('volunteers'), p: RDFS_LABEL, o: lit('Volunteers'), src: 'curated' },

  // ---- the two organizer shapes: each sample source holds its own claim set ----
  { s: c('chamber-of-commerce'), p: RDF_TYPE, o: iri('urn:kbase:type/Organization'), src: 'coc' },
  { s: c('chamber-of-commerce'), p: RDFS_LABEL, o: lit('Chamber of Commerce (sample)'), src: 'coc' },
  { s: c('chamber-of-commerce'), p: RDFS_COMMENT, o: lit('Sample claim set: a chamber publishes paid adverts for member businesses. Its calendar is not a free listing of not-for-profit events.'), src: 'coc' },
  { s: c('chamber-of-commerce'), p: p('serves'), o: lit('member businesses'), src: 'coc' },
  { s: c('chamber-of-commerce'), p: p('publishes'), o: lit('paid adverts and a business directory'), src: 'coc' },
  { s: c('chamber-of-commerce'), p: p('charges-for'), o: lit('paid adverts for businesses'), src: 'coc' },
  { s: c('chamber-of-commerce'), p: p('hosts'), o: lit('business networking mixers'), src: 'coc' },

  { s: c('paid-advertising'), p: RDF_TYPE, o: iri('urn:kbase:type/Concept'), src: 'coc' },
  { s: c('paid-advertising'), p: RDFS_LABEL, o: lit('Paid advertising'), src: 'coc' },
  { s: c('paid-advertising'), p: RDFS_COMMENT, o: lit('What a chamber calendar sells: reach for member businesses, not a free listing of community events.'), src: 'coc' },
  { s: c('paid-advertising'), p: p('used-by'), o: iri(c('chamber-of-commerce')), src: 'coc' },
  { s: c('paid-advertising'), p: p('differs-from'), o: lit('a free calendar of not-for-profit events'), src: 'coc' },

  { s: c('ava-citizen-action-league'), p: RDF_TYPE, o: iri('urn:kbase:type/Organization'), src: 'ava' },
  { s: c('ava-citizen-action-league'), p: RDFS_LABEL, o: lit('Ava Citizen Action League (sample)'), src: 'ava' },
  { s: c('ava-citizen-action-league'), p: RDFS_COMMENT, o: lit('Sample claim set: a citizen action league proposes civic actions and hosts free community events; it needs volunteers more than it needs money.'), src: 'ava' },
  { s: c('ava-citizen-action-league'), p: p('proposes'), o: lit('citizen action proposals'), src: 'ava' },
  { s: c('ava-citizen-action-league'), p: p('hosts'), o: lit('free fun community events'), src: 'ava' },
  { s: c('ava-citizen-action-league'), p: p('needs'), o: iri(c('volunteers')), src: 'ava' },

  { s: c('volunteers'), p: p('needed-by'), o: iri(c('chamber-of-commerce')), src: 'coc' },
  { s: c('volunteers'), p: p('needed-by'), o: iri(c('ava-citizen-action-league')), src: 'ava' },

  // ---- the overlap edge: framing for the compare layout ----
  { s: c('chamber-of-commerce'), p: p('overlaps-with'), o: iri(c('ava-citizen-action-league')), src: 'curated' },
  { s: c('chamber-of-commerce'), p: p('overlap-note'), o: lit('The compare layout (/?layout=compare&a=coc-newsletter&b=ava-proposals) draws this overlap: what only one side says sits in its lobe; the four claims both sides hold sit in the purple centre.'), src: 'curated' },

  // ---- pending suggestions: the moderation queue, in the app's own statuses ----
  { s: c('event-suggestion-river-cleanup'), p: RDF_TYPE, o: iri('urn:kbase:type/Event'), src: 'curated', status: 'pending' },
  { s: c('event-suggestion-river-cleanup'), p: RDFS_LABEL, o: lit('River cleanup day (suggested, awaiting moderation)'), src: 'curated', status: 'pending' },
  { s: c('event-suggestion-river-cleanup'), p: p('suggested-by'), o: lit('a community member (sample)'), src: 'curated', status: 'pending' },
  { s: c('event-suggestion-river-cleanup'), p: p('for-calendar'), o: iri(c('community-calendar')), src: 'curated', status: 'pending' },

  { s: c('event-suggestion-food-truck-night'), p: RDF_TYPE, o: iri('urn:kbase:type/Event'), src: 'curated', status: 'pending' },
  { s: c('event-suggestion-food-truck-night'), p: RDFS_LABEL, o: lit('Food-truck night (suggested, awaiting moderation)'), src: 'curated', status: 'pending' },
  { s: c('event-suggestion-food-truck-night'), p: p('suggested-by'), o: lit('a community member (sample)'), src: 'curated', status: 'pending' },
  { s: c('event-suggestion-food-truck-night'), p: p('for-calendar'), o: iri(c('community-calendar')), src: 'curated', status: 'pending' },

  { s: c('event-suggestion-open-mic'), p: RDF_TYPE, o: iri('urn:kbase:type/Event'), src: 'curated', status: 'pending' },
  { s: c('event-suggestion-open-mic'), p: RDFS_LABEL, o: lit('Open-mic at the library (suggested, awaiting moderation)'), src: 'curated', status: 'pending' },
  { s: c('event-suggestion-open-mic'), p: p('suggested-by'), o: lit('a community member (sample)'), src: 'curated', status: 'pending' },
  { s: c('event-suggestion-open-mic'), p: p('for-calendar'), o: iri(c('community-calendar')), src: 'curated', status: 'pending' },
];

// ---------------------------------------------------------------------------
// Build
// ---------------------------------------------------------------------------
export function buildStatements(facts: Fact[]): Statement[] {
  const out: Statement[] = [];
  for (const f of facts) {
    const holders: Fact['src'][] = f.src === 'both' ? ['coc', 'ava'] : [f.src];
    for (const src of holders) {
      const srcId = SRC_ID[src];
      const key = `${f.s}|${f.p}|${f.o.value}|${srcId}`;
      out.push({
        id: stableId(key),
        s: resolveS(f.s),
        p: resolveP(f.p),
        o: f.o,
        g: { kind: 'iri', value: `urn:kbase:source/${srcId}` },
        sourceId: srcId,
        confidence: f.status === 'pending' ? 0.8 : 1,
        status: f.status ?? 'confirmed',
        createdAt: f.at ?? SRC_AT[src],
        updatedAt: f.at ?? SRC_AT[src],
      });
    }
  }
  out.sort((a, b) => a.id.localeCompare(b.id));
  return out;
}

const HEADER = [
  'Reckons.AI — Community calendar: an example space about the community-calendar topic.',
  'GENERATED by scripts/starter/build-community-calendar.ts. Do not edit by hand.',
  'Every sample source here is FICTIONAL and labelled as one. "Chamber of Commerce" and "Ava Citizen',
  'Action League" name the SHAPES of two kinds of organizer, not real bodies; no claim here reports',
  'about a real organization. MissoulaEvents.net is named only as the real-world form being described.',
  'UNLISTED IS NOT PRIVATE (F304): this file is a public example in the repository.',
  'The product area is SPECULATIVE: this space describes a topic, it does not promise a feature.',
].join('\n');

export function render(statements: Statement[], sources: Source[]): string {
  // The serializer stamps the current time; the file must not change unless its inputs do.
  return toTurtleFull(statements, sources, { header: HEADER }).replace(/^# generated .*\n/m, '');
}

function counts(statements: Statement[]) {
  const subjects = new Set(statements.map((s) => s.s.value));
  const byStatus: Record<string, number> = {};
  for (const s of statements) byStatus[s.status] = (byStatus[s.status] ?? 0) + 1;
  return { entities: subjects.size, triples: statements.length, byStatus };
}

async function main(): Promise<void> {
  const statements = buildStatements(FACTS);
  const ttl = render(statements, SOURCES);
  const n = counts(statements);
  const summary = `${n.triples} statements (${Object.entries(n.byStatus).map(([k, v]) => `${v} ${k}`).join(', ')}), ${SOURCES.length} sources, ${n.entities} entities`;
  if (process.argv.includes('--check')) {
    const onDisk = existsSync(OUT) ? readFileSync(OUT, 'utf8') : '';
    if (onDisk !== ttl) { console.error(`build-community-calendar --check: ${path.relative(ROOT, OUT)} is stale. Run: npx tsx scripts/starter/build-community-calendar.ts`); process.exit(1); }
    console.log(`build-community-calendar --check: up to date — ${summary}`);
    return;
  }
  writeFileSync(OUT, ttl);
  // Self-check: the app's own importer must read the file back with every fact attributed to a
  // declared source (no 'unknown' fallback) and the pending queue intact.
  const back = await importTurtleFull(readFileSync(OUT, 'utf8'), { name: 'starter-community-calendar.ttl' });
  const unknown = back.statements.filter((s) => !SOURCES.some((src) => src.id === s.sourceId));
  const pending = back.statements.filter((s) => s.status === 'pending');
  if (unknown.length) { console.error(`build-community-calendar: ${unknown.length} statement(s) imported without a declared source`); process.exit(1); }
  if (pending.length !== statements.filter((s) => s.status === 'pending').length) { console.error('build-community-calendar: pending queue did not survive the round trip'); process.exit(1); }
  console.log(`wrote ${path.relative(ROOT, OUT)} — ${summary}`);
}

if (process.argv[1] && process.argv[1].endsWith('build-community-calendar.ts')) void main();