/** Pictures a person brings or picks, made small enough to keep in a space, and an emoji drawn as a picture. */
function fit(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): HTMLCanvasElement { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d')!; g.imageSmoothingQuality = 'high'; draw(g); return c; }

const COLORS = ['#ffd9e4', '#d9ecff', '#fff0c2', '#dcf5d8', '#e9dcff'];
/** An emoji on a soft round color. */
export function emojiPicture(emoji: string, size = 256): string {
  const n = [...emoji].reduce((a, c) => a + c.codePointAt(0)!, 0);
  return fit(size, size, (g) => { const f = g.createRadialGradient(size * 0.38, size * 0.3, 0, size / 2, size / 2, size * 0.75); f.addColorStop(0, '#ffffff'); f.addColorStop(1, COLORS[n % COLORS.length]); g.fillStyle = f; g.fillRect(0, 0, size, size); g.font = `${size * 0.6}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(emoji, size / 2, size * 0.54); }).toDataURL('image/png');
}
/** A file from the person's device, cut to the middle and made small. Drawing it again also leaves out what a camera writes in a photo, such as the place. */
export async function smallPicture(file: Blob, w: number, h: number): Promise<string> {
  if (file.size > 40_000_000) throw new Error('That picture is over 40 MB. Pick a smaller one.');
  let b: ImageBitmap; try { b = await createImageBitmap(file); } catch { throw new Error('This browser cannot open that file as a picture. Try a JPEG, PNG or WebP.'); }
  try { const k = Math.max(w / b.width, h / b.height), c = fit(w, h, (g) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(b, (w - b.width * k) / 2, (h - b.height * k) / 2, b.width * k, b.height * k); }); const small = c.toDataURL('image/webp', 0.82); return small.startsWith('data:image/webp') ? small : c.toDataURL('image/jpeg', 0.82); } finally { b.close(); }
}
