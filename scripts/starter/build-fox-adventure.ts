// Builds static/starter-fox-adventure.ttl: what the fox game is today, read from the game itself, and a
// Reckoning about it: the games it should be like (F336.1), what the checks said of them (F336.2), and every version in pictures (F336.3). `--check` fails when the file is out of date.
import { readFileSync, writeFileSync } from 'node:fs';
import { SCENES, type Scene } from '../../src/lib/game/fox/world.js';
import { reckoningSource, reckoningStatements, NO_TARGET } from '../../src/lib/rdf/reckoning-entity.js';
import { toTurtleFull } from '../../src/lib/rdf/serialize.js';
import { writeChecks, type AspectCheck } from '../../src/lib/rdf/reference-checks.js';
import { writeVersions, versionEntity } from '../../src/lib/rdf/track-record.js';
import { mapChecks } from '../../src/lib/game/fox/map-check.js';
import { FOX_REFERENCES } from '../game/fox-target.js';
import { FOX_VERSIONS, foxPicture } from '../game/fox-versions.js';
import type { Source, Statement, Term } from '../../src/lib/rdf/types.js';

const AT = Date.UTC(2026, 11, 29);
const C = 'urn:kbase:concept/', P = 'urn:kbase:predicate/', T = 'urn:kbase:type/';
const TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type', LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';
const iri = (value: string): Term => ({ kind: 'iri', value });
const lit = (value: string): Term => ({ kind: 'literal', value });
const GAME = `${C}fox-adventure`;
const SOURCE = 'fox-adventure-game';
const rows: Statement[] = [];
function say(id: string, s: string, p: string, o: Term, extra: Partial<Statement> = {}) {
  rows.push({ id: `fox-${id}`, s: iri(s), p: iri(p), o, g: iri(`urn:kbase:source/${SOURCE}`), sourceId: SOURCE, status: 'confirmed', confidence: 1, createdAt: AT, updatedAt: AT, ...extra } as Statement);
}

const scenes = Object.values(SCENES) as Scene[];
say('type', GAME, TYPE, iri(`${T}Project`));
say('label', GAME, LABEL, lit('Fox adventure'));
for (const [i, name] of ['Aspen Roe', 'Matthew Roe'].entries()) say(`made-by-${i}`, GAME, 'http://purl.org/dc/terms/creator', lit(name));
say('story', GAME, `${P}story`, lit('A flying shadow drives a young fox off a cliff, and it looks for its family.'));
say('side', GAME, `${P}second-view`, lit('from the side, running and jumping inside each place'));
say('goal-1', GAME, `${P}goal`, lit('find out what the flying creature is'));
say('goal-2', GAME, `${P}goal`, lit('find the missing family'));
say('look', GAME, `${P}art-style`, lit('low-poly land in 3D; the fox is drawn from the side and modelled from above'));
say('controls', GAME, `${P}controls`, lit('keyboard, or buttons on the screen'));
for (const s of scenes) {
  const place = `${C}fox-${s.id}`, name = s.name[0].toUpperCase() + s.name.slice(1);
  say(`${s.id}-type`, place, TYPE, iri(`${T}Place`));
  say(`${s.id}-label`, place, LABEL, lit(name));
  say(`${s.id}-in`, GAME, `${P}has-place`, iri(place));
  for (const e of s.exits) if (e.to === 'out') say(`${s.id}-to-out-${e.x}`, place, `${P}leads-to`, iri(`${C}fox-island`)); else say(`${s.id}-to-${e.to}`, place, `${P}leads-to`, iri(`${C}fox-${e.to}`));
  for (const c of s.clues) say(`${s.id}-clue-${c.id}`, place, `${P}holds-clue`, lit(c.label));
  if (s.plates?.length) say(`${s.id}-puzzle`, place, `${P}holds-puzzle`, lit(`${s.plates.length} stones to step on in the right order`));
}
say('island', GAME, `${P}main-view`, lit('from above at a fixed high angle: an island with three secrets and nobody to fight'));
say('pages', GAME, `${P}help-given`, lit('four pages of drawings, in a script that is not explained'));
say('sparkles', GAME, `${P}help-given`, lit('sparkles: the smaller the sparkle, the smaller the clue'));
for (const act of ['sit', 'sniff, which says what is near and which way', 'dig', 'call']) say(`act-${act.slice(0, 4).trim()}`, GAME, `${P}fox-can`, lit(act));
say('island-type', `${C}fox-island`, TYPE, iri(`${T}Place`));
say('island-label', `${C}fox-island`, LABEL, lit('The island, seen from above'));
say('island-in', GAME, `${P}has-place`, iri(`${C}fox-island`));
const map = mapChecks(), agree = map.filter((c) => c.ok).length;
say('one-map', GAME, `${P}both-views-agree`, lit(`${agree} of ${map.length} map checks pass`));
// Not true yet: nobody has played it on a real tablet (kb:fox-exploration says so).
say('tablet', GAME, `${P}tried-on`, lit('a real tablet'), { status: 'pending' });

const NOTE = 'The fox game can be played from start to end. It should play like Tunic with puzzles and no fighting, and look like Evolving Islands, or a bit closer to real like Dragon.';
const situation = ['story', 'side', 'island', 'pages', 'sparkles', 'act-snif', 'look', 'controls'].map((k) => `fox-${k}`);
rows.push(...reckoningStatements('fox', situation, NOTE, AT, { ...NO_TARGET, statementIds: ['fox-tablet'], entity: GAME, references: FOX_REFERENCES }));
const { date, checks } = JSON.parse(readFileSync('scripts/game/fox-checks.json', 'utf8')) as { date: string; checks: AspectCheck[] };
const known = new Set(FOX_REFERENCES.flatMap((ref) => ref.aspects.map((a) => `${ref.key} ${a}`)));
// A reworded aspect would leave its check hanging on nothing.
for (const c of checks) if (!known.has(`${c.reference} ${c.aspect}`)) throw new Error(`scripts/game/fox-checks.json is about "${c.aspect}", which the target no longer says. Run fox-checks.ts again.`);
const row = (status: Statement['status']) => (key: string, s: string, p: string, value: string, isIri = false) => say(key, s, p, isIri ? iri(value) : lit(value), { status });
writeChecks('fox', checks, date, row('confirmed'), row('pending'));

// Its history in pictures, and a walk through it.
const { versions: read } = JSON.parse(readFileSync('scripts/game/fox-history.json', 'utf8')) as { versions: { id: string; reads: Parameters<typeof writeVersions>[2][number]['reads'] }[] };
writeVersions('fox', GAME, FOX_VERSIONS.map((v) => ({
  ...v, pictures: [{ view: 'from the side', src: foxPicture(v.id, 'side') }, { view: 'from above', src: foxPicture(v.id, 'bird') }], reads: read.find((r) => r.id === v.id)!.reads,
})), row('confirmed'));
const STORY = 'urn:reckons:story/', tale = `${STORY}fox-track-record`;
say('story-type', tale, TYPE, iri(`${STORY}Story`));
say('story-label', tale, LABEL, lit('How the fox game came to look like this'));
say('story-about', tale, `${STORY}description`, lit('Nine versions in eleven days, each with its picture, and how to judge them beside the real games.'));
say('story-pace', tale, `${STORY}pace`, lit('9'));
const STEPS: [string, string, string, string | null][] = [
  ...FOX_VERSIONS.map((v) => [v.id, `${v.name}, ${v.date}`, v.changed, foxPicture(v.id, v.id === 'v3' || v.id === 'v5' || v.id === 'v9' ? 'side' : 'bird')] as [string, string, string, string]),
  ['judge', 'Now you', 'Open A Reckoning and choose the one about this game. It shows any version beside the real games, with what the checks read. Only what you say there counts as met.', null],
];
STEPS.forEach(([id, title, content, picture], i) => {
  const step = `${tale}-${id}`;
  say(`step-${id}-type`, step, TYPE, iri(`${STORY}Step`));
  say(`step-${id}-label`, step, LABEL, lit(title));
  say(`step-${id}-of`, step, `${STORY}partOf`, iri(tale));
  say(`step-${id}-order`, step, `${STORY}order`, lit(String(i + 1)));
  say(`step-${id}-title`, step, `${STORY}title`, lit(title));
  say(`step-${id}-content`, step, `${STORY}content`, lit(content));
  say(`step-${id}-light`, step, `${STORY}highlight`, iri(id === 'judge' ? GAME : versionEntity(GAME, id)));
  if (picture) say(`step-${id}-icon`, step, `${P}icon2d`, lit(picture));
});

const sources: Source[] = [
  { id: SOURCE, title: 'The fox game, read from its own code', uri: 'https://reckons.ai/fox', kind: 'note', ingestedAt: AT } as Source,
  reckoningSource('fox', NOTE, AT),
];
const file = 'static/starter-fox-adventure.ttl', text = toTurtleFull(rows, sources);
// The first line is the time it was made.
const body = (t: string) => t.slice(t.indexOf('\n') + 1);
if (process.argv.includes('--check')) { if (body(readFileSync(file, 'utf8')) !== body(text)) throw new Error(`${file} needs regeneration`); }
else writeFileSync(file, text);
console.log(`${file}: ${rows.length} statements, ${new Set(rows.map((r) => r.s.value)).size} entities`);
