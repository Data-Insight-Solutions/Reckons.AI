/** The picture of a page: the place, a shadow, and the character in the light of the place. */
import { FLAME, TALL } from './kit';
import { relight } from './light';
import { placeOf, poseOf, type Book, type BookPage } from './plan';

const loaded = new Map<string, Promise<HTMLImageElement>>();
function load(src: string): Promise<HTMLImageElement> {
  let p = loaded.get(src); if (p) return p;
  p = new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => { loaded.delete(src); no(new Error('A picture could not be loaded.')); }; i.src = src; });
  if (!src.startsWith('data:')) loaded.set(src, p); return p;
}
const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true })!; g.imageSmoothingQuality = 'high'; return { c, g }; };
const lit = new Map<string, HTMLCanvasElement>();
export async function drawPage(page: BookPage, size: number, book: Pick<Book, 'cast' | 'places'> = {}): Promise<HTMLCanvasElement> {
  const { c, g } = canvas(size, size);
  if (page.own) { const i = await load(page.own), k = Math.max(size / i.width, size / i.height); g.fillStyle = '#fff'; g.fillRect(0, 0, size, size); g.drawImage(i, (size - i.width * k) / 2, (size - i.height * k) / 2, i.width * k, i.height * k); return c; }
  const place = placeOf(book, page.place); g.drawImage(await load(place.picture), 0, 0, size, size); if (page.pose === 'nobody') return c;
  const pose = await load(poseOf(book, page.pose)), h = Math.round(size * place.tall * (TALL[page.pose] ?? 1)), w = Math.round((pose.width * h) / pose.height), mine = !!book.cast?.front, key = [page.place, page.pose, page.flip, h, mine ? pose.src.length + pose.src.slice(-60) : '', place.picture.slice(-40)].join();
  let who = lit.get(key);
  if (!who) { const d = canvas(w, h); if (page.flip) { d.g.translate(w, 0); d.g.scale(-1, 1); } d.g.drawImage(pose, 0, 0, w, h); const px = d.g.getImageData(0, 0, w, h); px.data.set(relight(px.data, w, h, place.light)); d.g.putImageData(px, 0, 0); who = d.c; if (lit.size > 60) lit.clear(); lit.set(key, who); }
  const feet = size * place.feet, x = size / 2, off = -place.light.from[0] * w * 0.18, up = page.pose === 'jump' ? h * 0.16 : 0;
  g.save(); g.translate(x + off, feet - h * 0.015); g.scale(1, 0.13); const r = w * 0.55, s = g.createRadialGradient(0, 0, 0, 0, 0, r); s.addColorStop(0, 'rgba(12,14,30,0.5)'); s.addColorStop(1, 'rgba(12,14,30,0)'); g.fillStyle = s; g.fillRect(-r, -r, 2 * r, 2 * r); g.restore();
  g.drawImage(who, Math.round(x - w / 2), Math.round(feet - h - up));
  if (page.pose === 'lantern' && !mine) { const fx = x + (page.flip ? -1 : 1) * (FLAME[0] - 0.5) * w, fy = feet - h * (1 - FLAME[1]), R = h * 0.55, f = g.createRadialGradient(fx, fy, 0, fx, fy, R); f.addColorStop(0, 'rgba(255,196,96,0.75)'); f.addColorStop(0.18, 'rgba(255,170,70,0.38)'); f.addColorStop(1, 'rgba(255,150,50,0)'); g.save(); g.globalCompositeOperation = 'screen'; g.fillStyle = f; g.fillRect(fx - R, fy - R, 2 * R, 2 * R); g.restore(); }
  return c;
}
