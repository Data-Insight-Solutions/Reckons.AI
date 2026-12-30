/**
 * What a mouse, a finger and the keys mean (F315). MATT, 2026-12-30: "The aim should be point with mouse, touch with
 * finger. Again touch with finger, hold and release on timing power." Pure: what was done goes in, a new state comes out.
 *
 * Mouse: moving aims, holding the button fills the meter, letting go kicks.
 * Finger: the first touch aims, and can be dragged; the second is held for power. A quick tap moves the aim instead.
 */
import { aimAt, charge, release, cancel, type ShootoutState } from './shootout';
export interface Hands { /** The aim was chosen with a finger, for this shot. */ placed: boolean; /** What the finger or button that is down is doing. */ doing: 'aim' | 'power' | null; id: number }
export const idle = (): Hands => ({ placed: false, doing: null, id: -1 });
/** A touch shorter than this, in seconds, is a tap. */
export const TAP = 0.14;
type Both = { s: ShootoutState; h: Hands };
export interface Touch { kind: 'mouse' | 'finger'; id: number; at: { x: number; y: number } }

export function down({ s, h }: Both, t: Touch): Both {
  if (h.doing || s.phase !== 'aim') return { s, h };
  if (t.kind === 'mouse') return { s: charge(aimAt(s, t.at.x, t.at.y)), h: { placed: true, doing: 'power', id: t.id } };
  return h.placed ? { s: charge(s), h: { ...h, doing: 'power', id: t.id } } : { s: aimAt(s, t.at.x, t.at.y), h: { placed: false, doing: 'aim', id: t.id } };
}
export function move({ s, h }: Both, t: Touch): Both {
  const aims = t.kind === 'mouse' ? !h.doing : h.doing === 'aim' && h.id === t.id;
  return aims ? { s: aimAt(s, t.at.x, t.at.y), h } : { s, h };
}
export function up({ s, h }: Both, t: Touch): Both {
  if (h.id !== t.id || !h.doing) return { s, h };
  if (h.doing === 'aim') return { s, h: { placed: s.phase === 'aim', doing: null, id: -1 } };
  if (t.kind === 'finger' && s.phase === 'charge' && s.held < TAP) return { s: aimAt(cancel(s), t.at.x, t.at.y), h: { placed: true, doing: null, id: -1 } };
  return { s: release(s), h: idle() };
}
/** The touch was taken away by the browser: nothing is kicked. */
export const lost = ({ s, h }: Both): Both => ({ s: cancel(s), h: { ...h, doing: null, id: -1 } });
