import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { importTurtleFull } from '$lib/rdf/import-ttl';
import { extractStories } from '$lib/rdf/story';
import type { Statement } from '$lib/rdf/types';
import { CANDY_KIT, CHUTE, DOWN, LOW, TOP, cartAt, missing, onward, press, startClaw, step, towards, overChute, tip, FALL, type ClawState } from '$lib/game/claw/machine';
import { playPath } from '$lib/game/spells/navigation';
import { clawKit, soccerKit } from '../kit';
import { LOOKS, LOOK_IDS } from '../looks';
import { GAME, PLACE, WIN, finished, inWords, isEmoji, okPicture, planTurtle, readPlan, startPlan, thingIri, withLook, type GamePlan, type Players } from '../plan';
import { QUESTIONS } from '../questions';
import { asked, beside } from '$lib/quiz/quiz';

const back = async (p: GamePlan): Promise<Statement[]> => (await importTurtleFull(planTurtle(p), { name: 'my-game.ttl' })).statements.map((s, i) => ({ ...s, status: 'confirmed' as const, updatedAt: i }));
const mine: GamePlan = { ...startPlan('claw', 'sea'), name: 'Tom "Tide" \\ race', story: 'Line one.\nLine two.', players: 'hard', win: { name: 'magic crab', picture: '🦀' }, things: [{ name: 'boat', picture: '⛵' }, ...startPlan('claw', 'sea').things.slice(1)],
  likes: [{ key: '1', name: 'A quiet diving film', shownBy: null, address: '', weight: 100, aspects: ['slow light', 'soft colors'], notWanted: 'sharks' }] };

describe('a game written down in a space', () => {
  it('comes back as it was, with what inspired it', async () => {
    const got = readPlan(await back(mine))!; expect(got).toEqual({ ...finished(mine) }); expect(got.likes[0].aspects).toEqual(['slow light', 'soft colors']);
  });
  it('tells the page where it is played, and has a walk that points at what is in it', async () => {
    const rows = await back(mine); expect(playPath(rows)).toBe('/claw'); expect(playPath(await back({ ...mine, kind: 'soccer' }))).toBe('/soccer');
    const [story] = extractStories(rows), there = new Set(rows.map((r) => r.s.value)); expect(story.steps).toHaveLength(4);
    for (const s of story.steps) { expect(s.highlights.length).toBeGreaterThan(0); for (const h of s.highlights) expect(there.has(h), h).toBe(true); }
  });
  it('follows a statement that was changed by hand, and takes no notice of one that is not accepted', async () => {
    const rows = await back(mine), add = (s: string, p: string, o: string, status: Statement['status']) => rows.push({ ...rows[0], id: `x${rows.length}`, s: { kind: 'iri', value: s }, p: { kind: 'iri', value: p }, o: { kind: 'literal', value: o }, status, updatedAt: 1e6 + rows.length });
    const label = 'http://www.w3.org/2000/01/rdf-schema#label', photo = 'urn:kbase:predicate/photo';
    add(thingIri(0), label, 'canoe', 'refined'); add(WIN, label, 'nothing', 'pending'); add(WIN, photo, 'https://example.com/spy.png', 'confirmed'); add(PLACE, 'urn:kbase:predicate/game-look', 'nowhere', 'confirmed'); add(GAME, 'urn:kbase:predicate/game-players', 'constructor', 'confirmed');
    const p = readPlan(rows)!; expect(p.things[0].name).toBe('canoe'); expect(p.win.name).toBe('magic crab'); expect(p.players).toBe('middle');
    expect(p.win.picture).toBe(LOOKS.space.win.picture); // an address on the web is never loaded
  });
  it('is not found in a space that holds something else', () => { expect(readPlan([])).toBeNull(); expect(playPath([{ p: { value: 'urn:reckons:leap' }, o: { value: '/settings' } }])).toBeNull(); expect(playPath([{ p: { value: 'urn:reckons:leap' }, o: { value: '/interact' } }])).toBe('/spells'); });
});

describe('answers', () => {
  it('left empty are filled in', () => { const p = finished({ ...startPlan('soccer', 'dino'), name: '  ', win: { name: '', picture: '' } }); expect(p.name).toBe('The golden egg cup'); expect(p.win).toEqual(LOOKS.dino.win); expect(p.story).toContain('golden egg'); expect(inWords(p)).toBe('A soccer shootout in the time of the dinosaurs, for everyone. You win the golden egg.'); });
  it('that the person changed are kept when the place changes', () => { const p = startPlan('claw', 'space'); p.things[1] = { name: 'comet', picture: '☄️' }; const q = withLook(p, 'farm'); expect(q.things[1]).toEqual({ name: 'comet', picture: '☄️' }); expect(q.things[0]).toEqual(LOOKS.farm.things[0]); });
  it('take a picture that is here, and nothing else', () => {
    for (const ok of ['🚀', '👩‍🚀', '🇧🇪', '/assets/maker/sea-fish.webp', 'data:image/webp;base64,AAAA']) expect(okPicture(ok), ok).toBe(true);
    for (const no of ['', 'x', 'https://example.com/a.webp', '//example.com/a.webp', '/assets/maker/../x.webp', 'data:image/svg+xml;base64,AAAA', 'data:image/webp;base64,AA"onload', '🚀 https://a']) expect(okPicture(no), no).toBe(false);
    expect(isEmoji('7')).toBe(false);
  });
  it('are asked one by one, to the end and back', () => { const p = startPlan(), ids = asked(QUESTIONS, p).map((q) => q.id); let at: string | null = ids[0]; for (const id of ids) { expect(at).toBe(id); at = beside(QUESTIONS, p, id, 1); } expect(at).toBeNull(); expect(beside(QUESTIONS, p, ids[0], -1)).toBeNull(); });
});

it('every ready-made picture is there', () => { for (const id of LOOK_IDS) { const l = LOOKS[id]; for (const f of [l.view, l.ground, l.win.picture, ...l.things.map((t) => t.picture)]) { expect(okPicture(f), f).toBe(true); expect(existsSync(`static${f}`), f).toBe(true); } } });

describe('the games made from it', () => {
  const dt = 1 / 60, still = { x: 0, z: 0 };
  const until = (s: ClawState, done: (s: ClawState) => boolean, want: (s: ClawState) => { x: number; z: number } = () => still) => { for (let t = 0; t < 40 && !done(s); t += dt) s = step(s, want(s), dt); return s; };
  /** Plays as a careful person does: waits where a cart will come, and carries slowly. */
  function fetchIt(s: ClawState, i: number): ClawState {
    const l = s.kit.levels[s.level], spot = cartAt({ ...l, jerky: 0, speed: [0, 0] }, i, 0), down = (TOP - LOW) / DOWN;
    s = until(s, (x) => Math.hypot(x.x - spot.x, x.z - spot.z) < 0.03 && Math.hypot(x.sx, x.sz) < 0.05, (x) => towards(x, spot));
    s = until(s, (x) => { const a = cartAt(l, i, x.time + down); return Math.hypot(a.x - spot.x, a.z - spot.z) < 0.12; });
    s = until(press(s), (x) => x.phase !== 'down' && x.phase !== 'up'); if (s.phase !== 'carry') return s;
    s = until(s, (x) => x.phase !== 'carry' || (overChute(tip(x)) && Math.hypot(x.x - CHUTE.x, x.z - CHUTE.z) < 0.25), (x) => { const w = towards(x, CHUTE); return { x: w.x * 0.45, z: w.z * 0.45 }; });
    s = press(s); for (let t = 0; t < FALL + 0.1; t += dt) s = step(s, still, dt); return s;
  }
  it.each(['easy', 'middle', 'hard'] as Players[])('a claw game for %s can be won, in the person’s own words', (players) => {
    const { kit } = clawKit(finished({ ...mine, players })); let s = startClaw(0, 0, kit); expect(s.kit.levels.length).toBe({ easy: 3, middle: 5, hard: 4 }[players]);
    for (const [n] of kit.levels.entries()) { for (let k = 0; k < 30 && s.phase === 'aim'; k++) { const want = missing(s)[0] ?? 'coin'; s = fetchIt(s, s.on.indexOf(want)); } expect(s.phase, `level ${n + 1}: ${s.message}`).toBe('won'); expect(s.message).toBe('The magic crab!'); s = onward(s); }
    expect(s.phase).toBe('final'); expect(s.message).toContain('magic crab'); expect(onward(s).kit).toBe(kit); for (const l of kit.levels) expect(l.brief).not.toMatch(/gumdrop|gold coin|lollipop/);
  });
  it('the candy one keeps its own sweets, except those with another picture', () => { const p = startPlan('claw', 'candy'); expect(clawKit(p).look).toMatchObject({ view: null, ground: null, pictures: {} }); p.things[2] = { name: 'cat', picture: '🐈' }; expect(clawKit(p).look.pictures).toEqual({ bear: '🐈' }); expect(startClaw().kit).toBe(CANDY_KIT); });
  it('a shootout is gentler for little kids and shorter for experts', () => { const of = (players: Players) => soccerKit(finished({ ...mine, kind: 'soccer', players })); expect(of('easy').levels[0].speed).toBeLessThan(of('middle').levels[0].speed); expect(of('easy').levels[0].green).toBeGreaterThan(of('middle').levels[0].green); expect(of('hard').levels).toHaveLength(3); expect(of('easy').look.ball).toBe('⛵'); });
});
