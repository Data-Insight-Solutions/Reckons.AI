/** Draws a meme. The words stay words until the picture is saved or sent. */
import { pictureUrl, type Meme, type Words } from './plan';

const kept = new Map<string, Promise<HTMLImageElement>>();
export function load(url: string): Promise<HTMLImageElement> {
  let p = kept.get(url); if (!p) { p = new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => { kept.delete(url); no(new Error('That picture could not be opened.')); }; i.src = url; }); if (kept.size > 30) kept.clear(); kept.set(url, p); } return p;
}
const FONT = (px: number) => `800 ${px}px Supreme, "Arial Black", system-ui, sans-serif`;
/** Splits between words, and inside a word only when it is wider than the picture allows. */
export function wrap(text: string, wide: number, measure: (t: string) => number): string[] {
  const out: string[] = []; let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (!line || measure(`${line} ${word}`) <= wide) line = line ? `${line} ${word}` : word; else { out.push(line); line = word; }
    while (measure(line) > wide && [...line].length > 1) { const c = [...line]; let n = c.length - 1; while (n > 1 && measure(c.slice(0, n).join('')) > wide) n--; out.push(c.slice(0, n).join('')); line = c.slice(n).join(''); }
  }
  if (line) out.push(line); return out;
}
export interface Box { x: number; y: number; w: number; h: number }
/** Returns the box of each text, so that it can be taken hold of. */
export async function drawMeme(c: HTMLCanvasElement, m: Meme, longest = 1080, held = -1): Promise<Box[]> {
  const img = await load(pictureUrl(m)); await document.fonts?.load(FONT(40)).catch(() => {});
  const k = longest / Math.max(img.naturalWidth, img.naturalHeight), W = Math.round(img.naturalWidth * k), H = Math.round(img.naturalHeight * k); c.width = W; c.height = H;
  const g = c.getContext('2d')!; g.imageSmoothingQuality = 'high'; g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.drawImage(img, 0, 0, W, H); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  return m.words.map((w, i) => one(g, w, m.look, W, H, i === held));
}
function one(g: CanvasRenderingContext2D, w: Words, look: Meme['look'], W: number, H: number, held: boolean): Box {
  const wide = w.w * W, most = H * 0.3 * Math.max(1, w.size); let px = Math.min(W, H) * 0.078 * w.size, lines: string[] = [];
  for (;;) { g.font = FONT(px); lines = wrap(w.text, wide - px * 0.5, (t) => g.measureText(t).width); if (lines.length * px * 1.12 <= most || px < 14) break; px *= 0.93; }
  const high = Math.max(1, lines.length) * px * 1.12, across = Math.max(px * 2, ...lines.map((l) => g.measureText(l).width)) + px * 0.7, pad = px * 0.22;
  // Kept inside the picture, however far it was dragged.
  const x = Math.min(W - across / 2, Math.max(across / 2, w.x * W)), y = Math.min(H - high / 2 - pad, Math.max(high / 2 + pad, w.y * H)), box = { x: x - across / 2, y: y - high / 2 - pad, w: across, h: high + pad * 2 };
  if (lines.length && look === 'strip') { g.fillStyle = 'rgba(255,255,255,0.94)'; g.beginPath(); g.roundRect(box.x, box.y, box.w, box.h, px * 0.25); g.fill(); }
  lines.forEach((l, i) => { const at = y - high / 2 + (i + 0.5) * px * 1.12 + px * 0.04; if (look === 'outline') { g.strokeStyle = '#111'; g.lineWidth = px * 0.2; g.strokeText(l, x, at); } g.fillStyle = look === 'outline' ? '#fff' : '#161616'; g.fillText(l, x, at); });
  if (held) { g.strokeStyle = '#12b5a5'; g.lineWidth = 4; g.setLineDash([12, 8]); g.strokeRect(box.x, box.y, box.w, box.h); g.setLineDash([]); }
  return { x: box.x / W, y: box.y / H, w: box.w / W, h: box.h / H };
}
export async function picture(m: Meme, longest: number, type: string, quality?: number): Promise<Blob> { const c = document.createElement('canvas'); await drawMeme(c, m, longest); return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('The picture could not be saved.'))), type, quality)); }
export async function small(m: Meme): Promise<string> { const c = document.createElement('canvas'); await drawMeme(c, m, 480); const v = c.toDataURL('image/webp', 0.82); return v.startsWith('data:image/webp') ? v : c.toDataURL('image/jpeg', 0.82); }
