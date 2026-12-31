import type { Light } from './kit';
/**
 * One drawing, lit by the place it stands in. The outline is puffed up like a pillow, which gives every pixel a side it
 * faces; the light of the place then falls on the sides that face it. The drawing itself is never drawn again, so the
 * character cannot change. A shader does the same for a moving game; a page of a book stands still, so once is enough.
 */
export function relight(px: Uint8ClampedArray, w: number, h: number, l: Light): Uint8ClampedArray {
  const n = w * h, a = new Float32Array(n), gray = new Float32Array(n), out = new Uint8ClampedArray(px.length);
  for (let i = 0; i < n; i++) { a[i] = px[i * 4 + 3] / 255; gray[i] = (px[i * 4] + px[i * 4 + 1] + px[i * 4 + 2]) / 765; }
  const high = new Float32Array(n); for (const r of [0.02, 0.05, 0.1]) { const b = blur(a, w, h, Math.max(1, Math.round(h * r))); for (let i = 0; i < n; i++) high[i] += b[i] / 3; }
  const fine = blur(gray, w, h, 1), edge = blur(a, w, h, Math.max(1, Math.round(h * 0.012))), up = h * 0.35, long = Math.hypot(...l.from) || 1, lx = l.from[0] / long, ly = l.from[1] / long;
  const at = (x: number, y: number) => { const i = y * w + x; return high[i] * a[i] * up + fine[i] * 4; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, k = i * 4; out[k + 3] = px[k + 3]; if (!px[k + 3]) continue;
    const gx = (at(Math.min(w - 1, x + 1), y) - at(Math.max(0, x - 1), y)) / 2, gy = (at(x, Math.min(h - 1, y + 1)) - at(x, Math.max(0, y - 1))) / 2, nz = 1 / Math.sqrt(gx * gx + gy * gy + 1);
    const lit = clamp((-gx * lx - gy * ly) * nz), rim = clamp(1 - edge[i]) * 2 * clamp(lit * 1.6);
    for (let c = 0; c < 3; c++) { const v = px[k + c] / 255, o = v * l.tint[c] * l.dark * (1 - 0.25 * (1 - lit) * l.power) + v * l.color[c] * lit * l.power * 0.9 + l.color[c] * rim * l.power * 0.35; out[k + c] = 255 * clamp(o * (1 - l.hazy) + l.haze[c] * l.hazy); }
  }
  return out;
}
const clamp = (v: number) => Math.min(1, Math.max(0, v));
/** Three passes of a moving average in each direction: close to a round blur, and as quick for a wide one as for a narrow one. */
function blur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  let a = Float32Array.from(src), b = new Float32Array(src.length);
  const pass = (from: Float32Array, to: Float32Array, lines: number, len: number, step: number, next: number) => { for (let j = 0; j < lines; j++) { const o = j * next; let sum = 0; for (let i = -r; i <= r; i++) sum += i >= 0 && i < len ? from[o + i * step] : 0; for (let i = 0; i < len; i++) { to[o + i * step] = sum / (2 * r + 1); sum += (i + r + 1 < len ? from[o + (i + r + 1) * step] : 0) - (i - r >= 0 ? from[o + (i - r) * step] : 0); } } };
  for (let t = 0; t < 2; t++) { pass(a, b, h, w, 1, w); pass(b, a, w, h, w, 1); }
  return a;
}
