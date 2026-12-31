/** Stands in for maker/games.ts in a file that plays by itself: the game is in the page, and there are no spaces. */
import { unpack } from '$lib/send/pack';
import { keepHere, readHere, fit, NONE, type Progress } from '../progress';
import { safePlan, type GamePlan, type Kind } from '../maker/plan';

const letters = () => document.querySelector<HTMLMetaElement>('meta[name="reckons-game"]')?.content ?? '';
/** All files in a browser keep their levels in one place, so each game has its own name there. */
const drawer = (l: string) => { let h = 5381; for (let i = 0; i < l.length; i++) h = (h * 33 + l.charCodeAt(i)) >>> 0; return `file-${h.toString(36)}`; };
export async function keepProgress(id: string, p: Progress): Promise<void> { if (!keepHere(id, p)) throw new Error('This browser keeps nothing for a file.'); }
export async function gameToPlay(kind: Kind): Promise<{ plan: GamePlan | null; missing: boolean; id: string | null; progress: Progress }> {
  const l = letters(); if (!l) return { plan: null, missing: false, id: null, progress: NONE };
  const plan = safePlan(await unpack(l)); if (plan?.kind !== kind) throw new Error('The game in this file is not complete. Ask for it once more.');
  const id = drawer(l); return { plan, missing: false, id, progress: fit(readHere(id) as Progress | null, 1000) };
}
