/**
 * Movement for a mesh that has no skeleton (F305.2). TSL bends the finished shape on the graphics
 * card, and everything growing on it bends with it, because both ask for the same place.
 */
export const MOTIONS = { still: { label: 'Still' }, breathe: { label: 'Breathing' }, wings: { label: 'Wings' }, wind: { label: 'Wind' } };

/**
 * Find the plane that splits the object into two mirrored halves: its left-right direction, and how
 * wide it is near the ground. What reaches further out than that, higher up, is a wing or an arm.
 */
export function halves(pos, height) {
  const step = Math.max(1, Math.floor(pos.length / 3 / 2500)), cell = 0.07, pts = [], filled = new Set(), key = (x, y, z) => `${Math.round(x / cell)},${Math.round(y / cell)},${Math.round(z / cell)}`;
  for (let i = 0; i < pos.length / 3; i++) { const p = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]; filled.add(key(...p)); if (i % step === 0) pts.push(p); }
  let best = { score: -1, x: 1, z: 0, off: 0 };
  for (let a = 0; a < 180; a += 5) for (let off = -0.2; off <= 0.2; off += 0.04) {
    const x = Math.cos((a * Math.PI) / 180), z = Math.sin((a * Math.PI) / 180);
    let hit = 0;
    for (const p of pts) { const d = 2 * (p[0] * x + p[2] * z - off); if (filled.has(key(p[0] - d * x, p[1], p[2] - d * z))) hit++; }
    if (hit > best.score) best = { score: hit, x, z, off };
  }
  const low = pts.filter((p) => p[1] < height * 0.3).map((p) => Math.abs(p[0] * best.x + p[2] * best.z - best.off)).sort((a, b) => a - b);
  return { ...best, score: best.score / pts.length, body: low[Math.floor(low.length * 0.85)] ?? 0.2 };
}

/** @returns `bend(position)` for a shader, and `set(name)` to change the movement without a rebuild. */
export function mover(TSL, pos, height) {
  const h = halves(pos, height), on = Object.fromEntries(['breathe', 'wings', 'wind'].map((k) => [k, TSL.uniform(0)])), side = TSL.vec3(h.x, 0, h.z), t = TSL.time;
  const bend = TSL.Fn(([p]) => {
    const out = p.toVar(), across = TSL.dot(p, side).sub(h.off), up = p.y.div(height);
    // Breathing: the trunk swells, the feet stay put, and the head rises a little.
    const breath = TSL.sin(t.mul(1.5)).mul(0.5).add(0.5), trunk = TSL.smoothstep(0.12, 0.4, up).mul(TSL.smoothstep(0.95, 0.6, up)).mul(TSL.smoothstep(h.body + 0.25, h.body * 0.4, TSL.abs(across)));
    out.addAssign(side.mul(across).mul(breath).mul(trunk).mul(0.07).mul(on.breathe));
    out.y.addAssign(breath.mul(up).mul(up).mul(0.014).mul(on.breathe));
    // Wings turn about a line along the body; the tips lag behind, so they curl.
    const reach = TSL.max(TSL.abs(across).sub(h.body), 0), share = TSL.smoothstep(0, 0.22, reach).mul(TSL.smoothstep(0.3, 0.5, up)), hinge = height * 0.55;
    const turn = TSL.sin(t.mul(2.6).sub(reach.mul(2.4))).mul(0.34).add(0.06).mul(share).mul(on.wings), c = TSL.cos(turn), s = TSL.sin(turn), y = out.y.sub(hinge), way = TSL.sign(across);
    const wide = reach.mul(c).sub(y.mul(s)), tall = reach.mul(s).add(y.mul(c));
    out.addAssign(side.mul(way).mul(wide.sub(reach)).mul(share));
    out.y.addAssign(tall.sub(y).mul(share));
    out.y.addAssign(TSL.sin(t.mul(2.6).add(2.6)).mul(0.012).mul(up).mul(on.wings));
    // Wind: the higher, the further it leans.
    const gust = TSL.sin(t.mul(1.1).add(p.x)).add(TSL.sin(t.mul(2.7).add(p.y.mul(3))).mul(0.3));
    out.x.addAssign(gust.mul(up).mul(up).mul(0.035).mul(on.wind));
    return out;
  });
  return { bend, halves: h, set: (name) => { for (const [k, u] of Object.entries(on)) u.value = k === name ? 1 : 0; } };
}
