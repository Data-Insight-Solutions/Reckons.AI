/**
 * Leading the fox by touch, the same way in both views: it goes to the first finger. A jump is a touch above the
 * fox, a flick up, or a tap with a second finger. A finger that stays above is one jump, not many.
 */
const RISE = 34, WITHIN = 260, /** How far below the line it must come before it can cross it again. */ BACK = 24;

export function leadingFinger() {
  let lead: { id: number; x: number; y: number } | null = null, trail: { y: number; t: number }[] = [], above = false;
  return {
    /** True when this touch is a jump. `line` is where on the screen above the fox begins. */
    down(id: number, x: number, y: number, t: number, line = -Infinity): boolean {
      if (lead && lead.id !== id) return true;
      lead = { id, x, y }; trail = [{ y, t }]; above = y < line;
      return above;
    },
    /** True when the finger has just been flicked up, or has just gone above the fox. It must come to rest, or down again, before the next. */
    move(id: number, x: number, y: number, t: number, line = -Infinity): boolean {
      if (lead?.id !== id) return false;
      lead = { id, x, y };
      // Where it last rested counts too: a slow device may tell of a whole flick at once.
      trail = [...trail.filter((p, i) => i === trail.length - 1 || t - p.t <= WITHIN), { y, t }];
      const flicked = Math.max(...trail.map((p) => p.y)) - y >= RISE, crossed = !above && y < line;
      if (crossed) above = true; else if (y > line + BACK) above = false;
      if (flicked || crossed) trail = [{ y, t }];
      return flicked || crossed;
    },
    up(id: number) { if (lead?.id === id) lead = null; },
    clear() { lead = null; },
    at: () => lead,
  };
}
