/**
 * Six drawings on white paper, cut out (F294.15). Paper is what is near white AND touches the edge of the sheet, so white
 * fur or a white eye inside a drawing stays. The faint shadow under the feet goes too, because the page draws its own.
 */
export interface Piece { /** 0 to 5: the place on the sheet, row by row. */ cell: number; x: number; y: number; w: number; h: number }
/** Changes the see-through part of `px`, and says where each drawing is. */
export function cutSheet(px: Uint8ClampedArray, w: number, h: number, cols = 3, rows = 2): Piece[] {
  const n = w * h, paper = new Uint8Array(n), stack = new Int32Array(n); let top = 0;
  // Pale and nearly without color: paper, or a soft shadow on it.
  const pale = (i: number) => { const r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2], lo = Math.min(r, g, b); return lo > 236 || (lo > 192 && Math.max(r, g, b) - lo < 34); };
  const put = (i: number) => { if (!paper[i] && pale(i)) { paper[i] = 1; stack[top++] = i; } };
  for (let x = 0; x < w; x++) { put(x); put(n - 1 - x); } for (let y = 0; y < h; y++) { put(y * w); put(y * w + w - 1); }
  while (top) { const i = stack[--top], x = i % w; if (x) put(i - 1); if (x < w - 1) put(i + 1); if (i >= w) put(i - w); if (i < n - w) put(i + w); }
  // What is left falls into blobs. Specks are dust; a big one belongs to the cell that its middle is in.
  const blob = new Int32Array(n), cw = w / cols, ch = h / rows, cells: ({ x0: number; y0: number; x1: number; y1: number; n: number } | undefined)[] = [], owner: number[] = [-1]; let id = 0;
  for (let s = 0; s < n; s++) {
    if (paper[s] || blob[s]) continue; id++; let size = 0, sx = 0, sy = 0, x0 = w, y0 = h, x1 = 0, y1 = 0; blob[s] = id; stack[top++] = s;
    while (top) { const i = stack[--top], x = i % w, y = (i - x) / w; size++; sx += x; sy += y; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; const go = (j: number) => { if (!paper[j] && !blob[j]) { blob[j] = id; stack[top++] = j; } }; if (x) go(i - 1); if (x < w - 1) go(i + 1); if (i >= w) go(i - w); if (i < n - w) go(i + w); }
    if (size < cw * ch * 0.004) { owner.push(-1); continue; } const c = Math.min(rows - 1, Math.floor(sy / size / ch)) * cols + Math.min(cols - 1, Math.floor(sx / size / cw)), was = cells[c]; owner.push(c);
    cells[c] = was ? { x0: Math.min(was.x0, x0), y0: Math.min(was.y0, y0), x1: Math.max(was.x1, x1), y1: Math.max(was.y1, y1), n: was.n + size } : { x0, y0, x1, y1, n: size };
  }
  // The outermost row of pixels is half paper, so it fades.
  const solid = (i: number) => !paper[i] && owner[blob[i]] >= 0;
  for (let i = 0; i < n; i++) { if (!solid(i)) { px[i * 4 + 3] = 0; continue; } const x = i % w; let near = 0; if (x && !solid(i - 1)) near++; if (x < w - 1 && !solid(i + 1)) near++; if (i >= w && !solid(i - w)) near++; if (i < n - w && !solid(i + w)) near++; px[i * 4 + 3] = near ? Math.max(40, 175 - near * 45) : 255; }
  return cells.flatMap((c, cell) => (c && c.n > cw * ch * 0.05 ? [{ cell, x: c.x0, y: c.y0, w: c.x1 - c.x0 + 1, h: c.y1 - c.y0 + 1 }] : []));
}
