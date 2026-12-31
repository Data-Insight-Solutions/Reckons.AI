/**
 * A whole book from one sentence (F294.15), on this computer: a small model writes it, and a picture model draws the
 * character once in every pose and paints each place empty. What the writer decides about looks and light is kept with the
 * book as statements, so another picture later is drawn from the same words.
 */
import { work, type JobState } from '$lib/runner/client';
import { cutSheet } from './cut';
import { POSES, type Place, type Pose } from './kit';
import { LIMITS, finished, okPicture, type Book, type OwnId } from './plan';

const LIGHTS: Record<string, Place> = { morning: 'bedroom', rain: 'lane', 'green shade': 'forest-floor', sunny: 'hill', fog: 'dark-forest', night: 'night-path', moonlight: 'lake', sunset: 'oak', firelight: 'hearth' };
const IDS = ['a', 'b', 'c', 'd'] as const, S = (maxLength: number) => ({ type: 'string', maxLength }), O = (properties: Record<string, object>) => ({ type: 'object', properties, required: Object.keys(properties) });
export const SHAPE = O({
  title: S(LIMITS.title), hero: S(LIMITS.hero), looks: S(200), wears: S(140),
  places: { type: 'array', minItems: 3, maxItems: 4, items: O({ id: { type: 'string', enum: IDS }, name: S(30), looks: S(200), light: { type: 'string', enum: Object.keys(LIGHTS) } }) },
  pages: { type: 'array', minItems: 8, maxItems: 8, items: O({ text: S(240), place: { type: 'string', enum: IDS }, pose: { type: 'string', enum: Object.keys(POSES) } }) },
});
export const RULES = `You write a picture book for young children from one wish.
hero: a short first name only, one word. looks: IN ENGLISH, what kind of animal or creature the hero is, its size, its colors and one special thing, in simple words a painter can use. wears: IN ENGLISH, one or two simple pieces of clothing with their colors.
places: 3 or 4 with the letters a, b, c, d. The looks of a place IN ENGLISH: only scenery, never the hero or another living being.
pages: exactly 8. Each text is one or two short sentences to read aloud, in the language of the wish. Pages 1 and 2: who the hero is and what the hero wants. Pages 3 to 5: something goes wrong, and gets harder. Pages 6 and 7: the hero has an idea and tries it. Page 8: a calm and kind ending. Every page moves the story on.
pose: what the hero does on that page. It fits the words, and neighboring pages have different ones. ${Object.entries(POSES).map(([k, v]) => `${k}: ${v}`).join('; ')}. Use asleep only at the very end.
Only the hero can be seen in the pictures, so do not promise other animals in them. No violence, no brands, no real people.`;
export interface Draft { title: string; hero: string; looks: string; wears: string; places: { id: OwnId; name: string; looks: string; like: Place }[]; pages: { text: string; place: OwnId; pose: Pose }[] }
export function readDraft(u: unknown): Draft {
  const o = u as Record<string, unknown> | null, str = (v: unknown, most: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, most) : ''), rows = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
  const places: Draft['places'] = []; for (const p of rows(o?.places)) { const id = IDS.find((x) => x === p?.id); if (id && !places.some((x) => x.id === `own-${id}`)) places.push({ id: `own-${id}`, name: str(p.name, 30) || 'A place', looks: str(p.looks, 200), like: LIGHTS[str(p.light, 20)] ?? 'hill' }); }
  const pages = rows(o?.pages).slice(0, LIMITS.pages).map((p) => ({ text: str(p?.text, LIMITS.text), place: places.find((x) => x.id === `own-${p?.place as string}`)?.id ?? places[0]?.id, pose: Object.hasOwn(POSES, str(p?.pose, 20)) ? (p.pose as Pose) : ('front' as Pose) }));
  const d = { title: str(o?.title, LIMITS.title), hero: str(o?.hero, LIMITS.hero) || 'Pip', looks: str(o?.looks, 200), wears: str(o?.wears, 140), places: places.filter((p) => pages.some((x) => x.place === p.id)), pages };
  if (!d.looks || !places.length || pages.filter((p) => p.text).length < 3) throw new Error('The story that was written cannot be used. Try once more, or say it in other words.'); return d;
}

const STYLE = 'Soft watercolor and ink picture book illustration, warm paper texture, gentle light. No text, no letters.';
/** Two sheets of six, in the order they are drawn. An empty name is a drawing that no page uses. */
export const SHEETS: readonly (readonly (readonly [Pose | '', string])[])[] = [
  [['front', 'stands still facing the viewer'], ['walk', 'walks, seen from the side'], ['look-up', 'stands and looks up with raised chin'], ['run', 'runs very fast, seen from the side, both feet off the ground'], ['jump', 'jumps high in the air with both arms stretched up and a big smile'], ['cry', 'sits on the ground and cries']],
  [['lantern', 'holds up a small glowing lantern in one hand'], ['look-down', 'bends down and looks at the ground'], ['arms-up', 'cheers with both arms stretched straight up'], ['asleep', 'lies on the ground curled up, asleep with closed eyes'], ['', 'sits and thinks'], ['', 'waves with one hand']],
];
export const sheetWords = (d: Pick<Draft, 'hero' | 'looks' | 'wears'>, n: number) => { const p = SHEETS[n].map(([, w]) => w); return `Character pose sheet: exactly 6 drawings, 3 columns and 2 rows, evenly spaced and not touching, on a plain white background without scenery. Every drawing is the same single character, full body: ${d.hero}, ${d.looks}${d.wears ? `, wearing: ${d.wears}` : ''}. ${n ? 'The character looks exactly like the one in the reference picture. ' : ''}Top row, left to right: ${p.slice(0, 3).join('; ')}. Bottom row, left to right: ${p.slice(3).join('; ')}. Identical face, colors and clothes in every drawing. ${STYLE}`; };
const DAY: Record<string, string> = Object.fromEntries(Object.entries({ morning: 'early morning sun', rain: 'gray rainy daylight', 'green shade': 'soft green shade', sunny: 'bright sunny day', fog: 'dim blue dusk with fog', night: 'dark night', moonlight: 'moonlight', sunset: 'pink sunset', firelight: 'warm firelight' }).map(([k, v]) => [LIGHTS[k], v]));
export const placeWords = (p: Draft['places'][number]) => `Empty scenery with no animal and no person: ${p.looks} ${DAY[p.like] ?? ''}. Clear flat ground across the whole lower part. ${STYLE}`;

const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true })!; g.imageSmoothingQuality = 'high'; return { c, g }; };
/** As small as it has to be, so that a book with all its pictures can still be sent. */
function keep(from: CanvasImageSource, x: number, y: number, w: number, h: number, most: number): string { for (let k = Math.min(1, most / Math.max(w, h)); ; k *= 0.8) { const { c, g } = canvas(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))); g.drawImage(from, x, y, w, h, 0, 0, c.width, c.height); const v = c.toDataURL('image/webp', 0.86); if (okPicture(v)) return v; if (k < 0.1) throw new Error('A picture could not be kept.'); } }
export interface Step { say: string; done: number; of: number; state?: JobState }

/** Writes and draws the book. `first` is called with the story before any picture is there, so there is something to read. */
export async function bookFromWish(wish: string, by: string, seed: number, tell: (s: Step) => void, signal: AbortSignal, first?: (d: Draft) => void): Promise<Book> {
  tell({ say: 'Writing the story', done: 0, of: 7 }); const told = (say: string, done: number, of: number) => (state: JobState) => tell({ say, done, of, state });
  const d = readDraft(JSON.parse(await (await work({ kind: 'story', rules: RULES, wish, schema: SHAPE, seed }, told('Writing the story', 0, 7), signal)).blob.text())); first?.(d); const of = 3 + d.places.length, cast: Partial<Record<Pose, string>> = {}; let like: string | undefined;
  for (const n of [0, 1]) {
    const say = n ? `Drawing ${d.hero} in more poses` : `Drawing ${d.hero}`; tell({ say, done: 1 + n, of }); const { id, blob } = await work({ kind: 'picture', prompt: sheetWords(d, n), width: 1536, height: 1024, seed: seed + n, like }, told(say, 1 + n, of), signal); like ??= id;
    const pic = await createImageBitmap(blob), { c, g } = canvas(pic.width, pic.height); g.drawImage(pic, 0, 0); pic.close(); const px = g.getImageData(0, 0, c.width, c.height), pieces = cutSheet(px.data, c.width, c.height); g.putImageData(px, 0, 0);
    for (const p of pieces) { const pose = SHEETS[n][p.cell]?.[0]; if (pose) cast[pose] = keep(c, p.x, p.y, p.w, p.h, 480); } if (!n && !cast.front) throw new Error(`${d.hero} could not be cut out of the drawing. Try once more.`);
  }
  const places: Book['places'] = []; for (const [i, p] of d.places.entries()) { const say = `Painting ${p.name}`; tell({ say, done: 3 + i, of }); const { blob } = await work({ kind: 'picture', prompt: placeWords(p), width: 1024, height: 1024, seed: seed + 10 + i }, told(say, 3 + i, of), signal), pic = await createImageBitmap(blob); places.push({ ...p, picture: keep(pic, 0, 0, pic.width, pic.height, 1024) }); pic.close(); }
  tell({ say: 'Putting it together', done: of, of });
  return finished({ title: d.title, by, hero: d.hero, looks: d.looks, wears: d.wears, cast, places, pages: d.pages.map((p, i) => ({ text: p.text, place: p.place, pose: cast[p.pose] ? p.pose : 'front', flip: i % 3 === 2, own: '' })) });
}
