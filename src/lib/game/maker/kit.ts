/** Turns the answers in plan.ts into what each game needs: its levels, its words and its pictures (F294.9). Pure. */
import { LEVELS as CLAW, type Candy, type ClawKit, type Level } from '$lib/game/claw/machine';
import type { ArcadeLook } from '$lib/game/claw/arcade';
import { LEVELS as KICKS, type LevelSpec } from '$lib/game/soccer/shootout';
import type { StadiumLook } from '$lib/game/soccer/stadium';
import { LOOKS } from './looks';
import type { GamePlan } from './plan';

/** The kinds a claw machine knows, light to heavy: a person's five things take their places. */
const PLACES: readonly Candy[] = ['gumdrop', 'mint', 'bear', 'lolly', 'donut'];
const NAMES = ['Warming up', 'Two to bring', 'Stop and go', 'Two tracks', 'The big one'];

export function clawKit(p: GamePlan): { kit: ClawKit; look: ArcadeLook } {
  const names = { coin: { name: p.win.name, plural: p.win.name } } as ClawKit['names']; PLACES.forEach((c, i) => { names[c] = { name: p.things[i].name, plural: `× ${p.things[i].name}` }; });
  const eased = (l: Level): Level => p.players === 'easy' ? { ...l, speed: [l.speed[0] * 0.8, l.speed[1] * 0.8], jerky: 0, reach: l.reach + 0.08, slippery: l.slippery * 0.4, tries: l.tries + 3 }
    : p.players === 'hard' ? { ...l, speed: [l.speed[0] * 1.15, l.speed[1] * 1.15], slippery: Math.min(1, l.slippery + 0.15) } : l;
  const say = (l: Level): string => (l.needs.length ? `First: ${l.needs.map((c) => names[c].name).join(', then ')}. Then the ${p.win.name} comes out.` : `Bring the claw over the ${p.win.name}, drop, and carry it to the chute.`);
  const from = p.players === 'easy' ? CLAW.slice(0, 3) : p.players === 'hard' ? CLAW.slice(1) : CLAW;
  const levels = from.map((l) => ({ ...eased(l), name: NAMES[CLAW.indexOf(l)], brief: say(l) }));
  const l = LOOKS[p.look], own = p.look !== 'candy', pictures: ArcadeLook['pictures'] = {};
  // The candy machine keeps its modeled sweets; only what the person changed gets a picture.
  PLACES.forEach((c, i) => { if (own || p.things[i].picture !== l.things[i].picture) pictures[c] = p.things[i].picture; }); if (own || p.win.picture !== l.win.picture) pictures.coin = p.win.picture;
  return { kit: { levels, names, end: `You won the ${p.win.name}, ${levels.length} times over. Well played!` }, look: { view: p.view || (own ? l.view : null), ground: own ? l.ground : null, case: l.case, stripe: l.stripe, pictures } };
}

export function soccerKit(p: GamePlan): { levels: readonly LevelSpec[]; look: StadiumLook; end: string } {
  const eased = (l: LevelSpec): LevelSpec => ({ ...l, speed: l.speed * 0.75, reaction: l.reaction + 0.1, green: l.green * 1.6, rise: l.rise * 1.2, wind: l.wind * 0.4, blurb: 'A gentle keeper, and a wide green.' });
  const levels = p.players === 'easy' ? KICKS.slice(0, 3).map(eased) : p.players === 'hard' ? KICKS.slice(2) : KICKS, l = LOOKS[p.look];
  return { levels, look: { view: p.view || l.view, ground: l.ground, ball: p.things[0].picture, words: [p.name, 'PLAY FAIR', p.name, 'AIM · HOLD · LET GO'].map((w) => w.toUpperCase()) }, end: `Champion! The ${p.win.name} is yours.` };
}
