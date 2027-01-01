/**
 * Which picture of the keeper to show, and where (F315). The rules know only where the gloves are; this puts a body
 * behind them. The pictures come from scripts/game/soccer-pictures.py. They dive to the left; to the right they are turned over.
 */
import type { ShootoutState } from './shootout';

const METRE = 170;
export const KEEPER = { file: 'keeper.webp', cols: 2, rows: 2, wide: 512 / METRE, high: 448 / METRE };
export const READY = 0, PUSH = 1, DIVE = 2, JUMP = 3;
/** In metres from the middle of the picture: how far down the feet are, and where the gloves are. */
export const FEET = { ready: -0.79, push: -0.73, jump: -1.14 }, GLOVES = { dive: { x: -0.93, y: 0.05 }, jump: 1.06 };
/** In the dive the body lies this far out of level, and this far is it from gloves to boots. */
const TILT = 0.162, LONG = 1.99, LOW = 0.22;
/** Seconds until he comes down again. */
const FALLS = 0.5;
/** x, y: the middle of the picture. lean: turned by so much, against the clock. */
export interface Frame { cell: number; flip: boolean; x: number; y: number; lean: number }

export function frameOf(s: ShootoutState, time: number): Frame {
  const k = s.keeper, side = k.to.x > 0 ? 1 : -1, flip = side > 0;
  const stand = (x: number): Frame => { const sway = Math.sin(time * 2.6); return { cell: READY, flip: false, x: x + sway * 0.05, y: -FEET.ready - Math.abs(Math.cos(time * 5.2)) * 0.015, lean: sway * -0.018 }; };
  if (k.dive < 0 || (k.to.x === 0 && k.to.y === 1.1)) return stand(0);
  const fall = Math.max(0, k.dive - FALLS);
  if (Math.abs(k.to.x) < 0.75) { // straight at him: up for a high one, and he only shifts for the rest
    return k.to.y > 1.55 ? { cell: JUMP, flip: false, x: k.x, y: Math.max(-FEET.jump, k.y - GLOVES.jump - fall * fall * 5), lean: 0 } : stand(k.x);
  }
  if (Math.abs(k.x) < 0.6 && k.dive < 0.2) return { cell: PUSH, flip, x: k.x * 0.6, y: -FEET.push, lean: 0 };
  const y = Math.max(LOW, k.y - fall * fall * 7), x = k.x + side * Math.min(0.35, fall * 0.9);
  const angle = Math.asin(Math.min(0.85, Math.max(0, (y - LOW) / LONG))), lean = side * (angle - TILT), g = { x: -side * GLOVES.dive.x, y: GLOVES.dive.y };
  return { cell: DIVE, flip, lean, x: x - (g.x * Math.cos(lean) - g.y * Math.sin(lean)), y: y - (g.x * Math.sin(lean) + g.y * Math.cos(lean)) };
}
