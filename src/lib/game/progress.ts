/**
 * How far a player has come, kept until the next visit (F294.9). MATT, 2026-12-30: "The spell game has some persistent
 * storage for games, like the current player level, the persistence needs to be added to other game templates."
 *
 * A game somebody made keeps it as statements in itself (maker/games.ts), as the spellbook does. The games that
 * come with the app are not knowledge bases, so theirs stays in this browser.
 */
export interface Progress {
  /** The level to play next, counted from 0. */
  level: number;
  /** The most levels won in one go, ever. */
  best: number;
}
export const NONE: Progress = { level: 0, best: 0 };

const count = (v: unknown) => { const n = typeof v === 'string' && v.trim() ? Number(v) : v; return typeof n === 'number' && Number.isInteger(n) && n > 0 && n < 1000 ? n : 0; };
/** Whatever was kept, made safe for a game of this many levels; a game can have fewer now than when it was played. */
export const fit = (kept: { level?: unknown; best?: unknown } | null | undefined, levels: number): Progress => {
  const level = count(kept?.level), best = Math.min(levels, count(kept?.best)); return { level: level < levels ? level : 0, best };
};
/** After a level is won. Past the last one, the next visit begins at the first. */
export const won = (was: Progress, level: number, levels: number): Progress => ({ level: level + 1 < levels ? level + 1 : 0, best: Math.max(was.best, level + 1) });

/** In a few words, for the start of a game and its card; nothing before the first level is won. */
export function soFar(p: Progress): string {
  if (p.level) return `Level ${p.level + 1} is next`;
  return p.best ? `Most levels won: ${p.best}` : '';
}

const key = (game: string) => `reckons:game-progress:${game}`;
/** What a game that comes with the app kept in this browser. */
export function readHere(game: string): unknown { try { return JSON.parse(localStorage.getItem(key(game)) ?? 'null'); } catch { return null; } }
/** False when the browser keeps nothing, as in some private windows. */
export function keepHere(game: string, what: unknown): boolean { try { if (what === null) localStorage.removeItem(key(game)); else localStorage.setItem(key(game), JSON.stringify(what)); return true; } catch { return false; } }
