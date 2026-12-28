/**
 * How fast a 3D view turns when nobody is touching it.
 *
 * MATT, 2026-12-27: "We need to stop the automatic and relentless rotation of the gaussian
 * splats." Four viewers spun on their own — the knowledge-graph splat nodes at 0.35 rad/s, the
 * space background splat at 0.02, the graph scene's OrbitControls at 0.2, and the standalone
 * splat/GLB asset viewer at 1.2/1.4. None of them asked. A view that will not hold still takes
 * the camera out of the person's hands, and it makes every screenshot, every visual test and
 * every "look at this" moment a moving target.
 *
 * THE RULE IS NOW: nothing spins unless someone asks for it, and asking is explicit —
 * `?spin=<rate>` in the URL. Default 0. `prefers-reduced-motion` still wins over the flag:
 * a person who has said their system should not move does not get motion because a link said so.
 *
 * This is a decision about product behaviour, recorded in the graph as kb:auto-rotation-off
 * (F328). It is one function so that reversing it is one decision, not four edits.
 */

/** Parse a spin rate out of query params. Garbage yields 0, never NaN and never Infinity. */
export function spinRate(search?: URLSearchParams | null): number {
  const raw = (search?.get('spin') ?? '').trim();
  if (raw === '') return 0;
  const n = Number(raw);
  if (!Number.isFinite(n)) return 0;
  // A negative rate is a direction, not a mistake; an absurd one is a typo, not a feature.
  return Math.min(10, Math.max(-10, n));
}

/** True when the person's system says do not move things. Absent matchMedia (SSR, tests) = yes. */
export function reducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * The spin rate for THIS page: 0 unless the URL asks, and always 0 under reduced motion.
 * Safe to call during SSR — it returns 0 when there is no window.
 */
export function currentSpinRate(): number {
  if (typeof window === 'undefined') return 0;
  if (reducedMotion()) return 0;
  try {
    return spinRate(new URL(window.location.href).searchParams);
  } catch {
    return 0;
  }
}