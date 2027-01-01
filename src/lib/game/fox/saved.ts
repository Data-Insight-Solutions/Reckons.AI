/** The fox's walk, kept for the next visit (F316). The whole game is plain data, so it is kept whole. */
import { PAGES } from './island';
import { SCENES } from './world';
import { startGame, type FoxGame } from './game';

/** Raise it when a game kept before can no longer be played on. */
const FORM = 1;
/** Null while there is nothing worth coming back to, and during the last scene, which is played in one go. */
export function pack(g: FoxGame): { form: number; game: FoxGame } | null {
  return g.side.phase !== 'play' || g.side.ended || g.side.finale ? null : { form: FORM, game: g };
}
type Bag = Record<string, unknown>;
const bag = (v: unknown): v is Bag => typeof v === 'object' && v !== null && !Array.isArray(v);
/** The same fields of the same kinds as in a new game. Fields that are empty in a new game are not compared. */
function alike(got: unknown, fresh: Bag): boolean {
  return bag(got) && Object.entries(fresh).every(([k, v]) => v === null ? k in got : Array.isArray(v) ? Array.isArray(got[k]) : bag(v) ? alike(got[k], v) : typeof v === 'number' ? Number.isFinite(got[k]) : typeof got[k] === typeof v);
}
/** The kept game, or null when it is damaged or from another version: then a new one begins. */
export function unpack(kept: unknown): FoxGame | null {
  if (!bag(kept) || kept.form !== FORM || !alike(kept.game, startGame() as unknown as Bag)) return null;
  const g = kept.game as unknown as FoxGame;
  if ((g.view !== 'side' && g.view !== 'bird') || !Object.hasOwn(SCENES, g.side.clearing) || !g.island.pages.every((p) => Object.hasOwn(PAGES, p)) || !g.visited.every((p) => Object.hasOwn(SCENES, p))) return null;
  return pack(g) ? g : null;
}
