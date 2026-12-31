/**
 * A game that is one file and plays by itself (F294.16). MATT, 2026-12-31: "The game is likely standalone and not
 * needing Reckons actually, just game editing would be import into reckons.ai?"
 *
 * In such a file every picture and sound sits in the page, under the address it has in the app. `at` gives that copy
 * there, and the address itself in the app.
 */
export interface Alone { files: Record<string, string>; /** Who made the pictures, sounds and code. */ credits: string; /** Where the game can be changed. */ edit: string }
const held = globalThis as typeof globalThis & { reckonsGame?: Alone };
export const alone = (): Alone | null => held.reckonsGame ?? null;
export const at = (url: string): string => { const f = held.reckonsGame?.files; return f && Object.hasOwn(f, url) ? f[url] : url; };

/** Reads what the file carries, before the game starts. */
export function wake(doc: Document = document): Alone {
  const read = (id: string) => JSON.parse(doc.getElementById(id)?.textContent || '{}') as Record<string, string>;
  return (held.reckonsGame = { files: { ...read('game-files'), ...read('game-more') }, credits: doc.getElementById('game-credits')?.textContent ?? '', edit: doc.querySelector<HTMLMetaElement>('meta[name="reckons-edit"]')?.content || 'https://reckons.ai/interact' });
}
