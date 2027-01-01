/** A game as one file to send (F294.14, F294.16). It opens in any browser and plays there; what the game is made of is in its head, so Reckons.AI can open it to change it. */
import { fileName, plain } from '$lib/book/file';
import { LOOKS } from './looks';
import { finished, type GamePlan } from './plan';
export const gameFileName = (name: string) => fileName(name === '' ? 'game' : name);

/** The pictures of the app that this game shows, by address. A person's own are in the plan itself. */
export function picturesOf(plan: GamePlan): string[] {
  const p = finished(plan), l = LOOKS[p.look];
  return [...new Set([p.view || l.view, l.ground, p.win.picture, ...p.things.map((t) => t.picture)])].filter((f) => f.startsWith('/assets/'));
}
/** Puts a game into the page that plays it. `page` is /play/<kind>.html, made by scripts/game/standalone.ts. */
export function gameFile(page: string, p: GamePlan, tag: string, edit: string, pictures: Record<string, string>): string {
  if (!page.includes(`<meta name="reckons-plays" content="${p.kind}">`) || !page.includes('<!--game-head-->') || !page.includes('<!--game-more-->')) throw new Error('The page that plays the game did not load. Try again with the internet on, or send the link.');
  return page.replace(/<title>[^<]*<\/title>/, () => `<title>${plain(p.name)}</title>`).replace('<!--game-head-->', () => `${tag}<meta name="reckons-edit" content="${plain(edit)}">`)
    .replace('<!--game-more-->', () => `<script type="application/json" id="game-more">${JSON.stringify(pictures).replace(/</g, '\\u003c')}</script>`);
}
async function asData(url: string): Promise<string> {
  const r = await fetch(url), b = await r.blob(); if (!r.ok || !b.type.startsWith('image/')) throw new Error('A picture of the game did not load. Try again, or send the link.');
  return new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(String(f.result)); f.onerror = () => no(f.error); f.readAsDataURL(b); });
}
export async function makeGameFile(p: GamePlan, tag: string, edit: string): Promise<File> {
  const [page, pictures] = await Promise.all([fetch(`/play/${p.kind}.html`).then((r) => r.text()), Promise.all(picturesOf(p).map(async (f) => [f, await asData(f)] as const))]);
  return new File([gameFile(page, p, tag, edit, Object.fromEntries(pictures))], gameFileName(p.name), { type: 'text/html' });
}
