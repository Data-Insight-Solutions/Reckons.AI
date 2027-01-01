/**
 * How the fox game ends (F316). MATT, 2026-12-30: "Very anti-climactic ending in the cave?"
 *
 * Climbing to the nest wakes what the shadow was. There is nothing to fight it with, and nothing is needed: the fox
 * calls, as it did to the sea, and its family comes out of the dark. Pure rules; finale-scene.ts draws them.
 */
export interface Finale {
  /** Seconds since it woke. */
  t: number;
  calls: number;
  /** Seconds since the last call. */
  since: number;
}
/** Until then the fox can only stare. */
export const WAKES = 4.6;
export const NEEDED = 3;
/** A call is heard out before the next. */
export const BREATH = 1.5;
/** After the last call: the wings fold, the egg opens, and it is morning. */
export const FOLDS = 4, HATCHES = 8, MORNING = 12.5;
/** When the fox jumps down to them, and for how long it is in the air. */
export const DOWN = 4.8, LEAP = 0.75;

export const wake = (): Finale => ({ t: 0, calls: 0, since: 0 });
export const canCall = (f: Finale) => f.t >= WAKES && f.calls < NEEDED && (f.calls === 0 || f.since >= BREATH);
export const over = (f: Finale) => f.calls >= NEEDED && f.since >= MORNING;
export const stepFinale = (f: Finale, dt: number): Finale => ({ ...f, t: f.t + dt, since: f.since + dt });
export const callOut = (f: Finale): Finale => (canCall(f) ? { ...f, calls: f.calls + 1, since: 0 } : f);

const ANSWERS = [
  'You call. It goes still. From behind it, out of the dark, comes your little brother.',
  'Again. Your sister. Your father.',
  'Again, and your mother. Five voices, and the whole mountain rings.',
];
/** What is told at this moment. */
export function told(f: Finale): string {
  if (f.calls === 0) return f.t < 2.2 ? 'That is no empty nest. Something in the dark opens its wings.' : f.t < WAKES ? 'The shadow from the cliff. It unfolds, and it goes on unfolding.' : 'It fills the cave. You are very small. Your voice is not.';
  if (f.calls < NEEDED || f.since < FOLDS) return ANSWERS[f.calls - 1];
  if (f.since < HATCHES) return 'It looks at the five of you, and folds its wings. In the nest, the egg is rocking.';
  return f.since < MORNING ? 'A beak. A very small screech. It was never hunting you. It was keeping everyone away from its nest.' : 'Morning comes in through the roof. All of you, together.';
}
