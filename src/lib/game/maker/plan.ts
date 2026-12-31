/**
 * What a person decided about their own game (F294.9), and how it is written down. A game is a template that already
 * works plus these answers. Each answer is a statement of the game's own, so changing one changes the game.
 * MATT, 2026-12-30: "answer what type of game, it uses a space template and asks them for inspirations".
 */
import type { Statement } from '$lib/rdf/types';
import { readReferences, writeReferences, type TargetReference } from '$lib/rdf/reckoning-references';
import { LOOKS, type LookId, type Thing } from './looks';

export type Kind = 'claw' | 'soccer';
export type Players = 'easy' | 'middle' | 'hard';
export interface GamePlan {
  kind: Kind; name: string; /** One or two sentences, told before the game starts. */ story: string;
  look: LookId; /** A picture of the person's own place, in place of the look's. */ view: string;
  things: Thing[]; win: Thing; players: Players;
  /** What it should feel like, as the Target of a Reckoning writes it. */ likes: TargetReference[];
}
export const KINDS: Record<Kind, { name: string; play: string; ask: string; page: string }> = {
  claw: { name: 'Catch and carry', play: 'claw game', ask: 'Steer a claw, grab things off moving carts, and carry them home.', page: '/claw' },
  soccer: { name: 'Aim and kick', play: 'soccer shootout', ask: 'Aim, hold for power, and beat the keeper.', page: '/soccer' },
};
export const PLAYERS: Record<Players, { name: string; hint: string }> = {
  easy: { name: 'Little kids', hint: 'Slow, forgiving, three levels' },
  middle: { name: 'Everyone', hint: 'Starts easy and gets quicker, five levels' },
  hard: { name: 'Experts', hint: 'Fast from the start' },
};
export const LIMITS = { name: 40, thing: 24, story: 240, /** Letters in a picture kept with a game: about 300 kB. */ picture: 420_000 } as const;

const P = 'urn:kbase:predicate/', C = 'urn:kbase:concept/', T = 'urn:kbase:type/', ORDER = 'urn:reckons:nav/order';
const TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type', LABEL = 'http://www.w3.org/2000/01/rdf-schema#label', COMMENT = 'http://www.w3.org/2000/01/rdf-schema#comment';
export const GAME = `${C}my-game`, PLACE = `${C}my-game-place`, WIN = `${C}my-game-win`;
export const thingIri = (i: number) => `${C}my-game-thing-${i + 1}`;

const words = (v: string, most: number) => v.replace(/\s+/g, ' ').trim().slice(0, most);
/** Only pictures that are here already: one of ours, one kept with the game, or an emoji. Never an address on the web. */
export function okPicture(v: string): boolean {
  return /^\/assets\/(maker|claw)\/[a-z0-9-]+\.webp$/.test(v) || (/^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/=]+$/.test(v) && v.length <= LIMITS.picture * 4) || isEmoji(v);
}
export const isEmoji = (v: string) => v.length > 0 && v.length <= 16 && /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(v) && !/[\p{L}\s/:]/u.test(v);

export function startPlan(kind: Kind = 'claw', look: LookId = 'moon'): GamePlan {
  const l = LOOKS[look];
  return { kind, look, name: '', story: '', view: '', things: l.things.map((t) => ({ ...t })), win: { ...l.win }, players: 'middle', likes: [] };
}
/** Another look brings its own things, except the ones the person changed. */
export function withLook(p: GamePlan, id: LookId): GamePlan {
  const was = LOOKS[p.look], now = LOOKS[id], keep = (mine: Thing, before: Thing, next: Thing): Thing => ({ name: mine.name === before.name ? next.name : mine.name, picture: mine.picture === before.picture ? next.picture : mine.picture });
  return { ...p, look: id, things: now.things.map((t, i) => keep(p.things[i] ?? was.things[i], was.things[i], t)), win: keep(p.win, was.win, now.win) };
}
/** A plan with nothing missing: what was left empty is filled in. */
export function finished(p: GamePlan): GamePlan {
  const l = LOOKS[p.look], thing = (t: Thing | undefined, d: Thing): Thing => ({ name: words(t?.name ?? '', LIMITS.thing) || d.name, picture: t && okPicture(t.picture) ? t.picture : d.picture });
  const win = thing(p.win, l.win), name = words(p.name, LIMITS.name) || suggestName({ ...p, win });
  return { ...p, name, win, things: l.things.map((d, i) => thing(p.things[i], d)), view: p.view && !isEmoji(p.view) && okPicture(p.view) ? p.view : '', story: words(p.story, LIMITS.story) || `Somewhere ${l.where}, a ${win.name} is waiting. Can you win it?` };
}
/** A game from somewhere else: a link or a file. Every part is checked. What somebody noted down about how it should feel is theirs, and is not sent. */
export function safePlan(u: unknown): GamePlan | null {
  const o = u as Partial<Record<keyof GamePlan, unknown>> | null, str = (v: unknown) => (typeof v === 'string' ? v : ''), thing = (t: unknown): Thing => ({ name: str((t as Thing | null)?.name), picture: str((t as Thing | null)?.picture) });
  if (!o || typeof o !== 'object' || !Object.hasOwn(KINDS, str(o.kind)) || !Object.hasOwn(LOOKS, str(o.look))) return null;
  return finished({ kind: o.kind as Kind, look: o.look as LookId, name: str(o.name), story: str(o.story), view: str(o.view), things: Array.isArray(o.things) ? o.things.slice(0, 5).map(thing) : [], win: thing(o.win), players: Object.hasOwn(PLAYERS, str(o.players)) ? (o.players as Players) : 'middle', likes: [] });
}
export function suggestName(p: Pick<GamePlan, 'win' | 'kind'>): string { const w = words(p.win.name, LIMITS.thing) || 'prize'; return p.kind === 'claw' ? `Catch the ${w}` : `The ${w} cup`; }
/** The answers so far in one sentence. */
export const inWords = (p: GamePlan) => `A ${KINDS[p.kind].play} ${p.view ? 'in a place of your own' : LOOKS[p.look].where}, for ${PLAYERS[p.players].name.toLowerCase()}. You win the ${words(p.win.name, LIMITS.thing) || LOOKS[p.look].win.name}.`;

export interface Row { s: string; p: string; o: string; iri: boolean }
/** Every statement that says what this game is. */
export function planRows(plan: GamePlan): Row[] {
  const p = finished(plan), rows: Row[] = [], add = (s: string, pr: string, o: string, iri = false) => { rows.push({ s, p: pr, o, iri }); };
  add(GAME, TYPE, `${T}Game`, true); add(GAME, LABEL, p.name); add(GAME, COMMENT, p.story);
  add(GAME, `${P}game-kind`, p.kind); add(GAME, `${P}game-players`, p.players); add(GAME, 'urn:reckons:leap', KINDS[p.kind].page);
  add(GAME, `${P}game-place`, PLACE, true); add(PLACE, TYPE, `${T}GamePlace`, true); add(PLACE, LABEL, p.view ? 'A place of my own' : LOOKS[p.look].name); add(PLACE, `${P}game-look`, p.look); add(PLACE, `${P}photo`, p.view || LOOKS[p.look].view);
  add(GAME, `${P}game-win`, WIN, true); add(WIN, TYPE, `${T}GameThing`, true); add(WIN, LABEL, p.win.name); add(WIN, `${P}photo`, p.win.picture);
  // Shootouts have one thing: the picture on the ball.
  (p.kind === 'claw' ? p.things : p.things.slice(0, 1)).forEach((t, i) => { const s = thingIri(i); add(GAME, `${P}game-thing`, s, true); add(s, TYPE, `${T}GameThing`, true); add(s, LABEL, t.name); add(s, `${P}photo`, t.picture); add(s, ORDER, String(i + 1)); });
  writeReferences('my-game', GAME, p.likes, (_k, s, pr, o, iri = false) => add(s, pr, o, iri));
  return rows;
}

/** The game written in these statements, or null. Anything that cannot be used falls back to the look's own, so a slip never stops the game. */
export function readPlan(all: readonly Statement[]): GamePlan | null {
  const live = all.filter((s) => s.status === 'confirmed' || s.status === 'refined').sort((a, b) => b.updatedAt - a.updatedAt);
  const one = (s: string, p: string) => live.find((x) => x.s.value === s && x.p.value === p)?.o.value ?? '';
  const kind = one(GAME, `${P}game-kind`), look = one(PLACE, `${P}game-look`) as LookId, players = one(GAME, `${P}game-players`) as Players;
  if (!Object.hasOwn(KINDS, kind)) return null;
  const id: LookId = Object.hasOwn(LOOKS, look) ? look : 'moon', l = LOOKS[id], thing = (s: string): Thing => ({ name: one(s, LABEL), picture: one(s, `${P}photo`) }), view = one(PLACE, `${P}photo`);
  return finished({ kind: kind as Kind, look: id, players: Object.hasOwn(PLAYERS, players) ? players : 'middle', name: one(GAME, LABEL), story: one(GAME, COMMENT), view: view === l.view ? '' : view, things: l.things.map((_, i) => thing(thingIri(i))), win: thing(WIN), likes: readReferences(live, GAME) });
}

const lit = (v: string) => JSON.stringify(v).replace(/[\u007f-\u009f]/g, ''), STORY = 'urn:reckons:story/';
/** The game as a file, with a short walk through it that Shelly tells. */
export function planTurtle(plan: GamePlan): string {
  const p = finished(plan), rows = planRows(p), tour = 'urn:reckons:story/MyGame';
  const steps: [string, string, string[]][] = [
    ['This is your game', `${p.name}: ${inWords(p)} Everything the game knows about itself is a statement in this space.`, [GAME]],
    p.kind === 'claw' ? ['What can be caught', 'These five things ride on the carts, light ones first. Select one and change its label or its photo, and the game changes with it.', p.things.map((_, i) => thingIri(i))] : ['The ball', 'The picture on the ball is the photo of this entity. Change it, and the ball changes with it.', [thingIri(0)]],
    ['Where it happens, and what is won', 'The place has a picture and a look. The prize is what the last level is about.', [PLACE, WIN]],
    ['Play it, then change it', `Press Play above the graph. When something is not right, come back and change one statement at a time.`, [GAME]],
  ];
  const rowsOut = rows.map((r) => `<${r.s}> <${r.p}> ${r.iri ? `<${r.o}>` : lit(r.o)} .`);
  const told = [`<${tour}> <${TYPE}> <${STORY}Story> ; <${LABEL}> ${lit(`About ${p.name}`)} ; <${STORY}description> ${lit('A short walk through your own game.')} ; <${STORY}autoplay> "false" .`,
    ...steps.map(([title, content, light], i) => `<${tour}-${i + 1}> <${TYPE}> <${STORY}Step> ; <${STORY}partOf> <${tour}> ; <${STORY}order> "${i + 1}" ; <${STORY}title> ${lit(title)} ; <${STORY}content> ${lit(content)} ; ${light.map((h) => `<${STORY}highlight> <${h}>`).join(' ; ')} .`)];
  return [...rowsOut, ...told].join('\n');
}
