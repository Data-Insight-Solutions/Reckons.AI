/** The pictures of a made game (F294.9): which there are, and the words that ask for a new one. */
import { LOOKS } from './looks';
import { PLACE, WIN, thingIri, type GamePlan } from './plan';

export interface Part { iri: string; name: string; picture: string; wide: boolean }
export const partsOf = (plan: GamePlan): Part[] => [
  { iri: PLACE, name: 'The place', picture: plan.view || LOOKS[plan.look].view, wide: true },
  ...(plan.kind === 'claw' ? plan.things : plan.things.slice(0, 1)).map((t, i) => ({ iri: thingIri(i), name: t.name, picture: t.picture, wide: false })),
  { iri: WIN, name: plan.win.name, picture: plan.win.picture, wide: false },
];
export const firstWords = (plan: GamePlan, iri: string, name: string) => (iri === PLACE ? `A wide place ${LOOKS[plan.look].where}` : `A cute glossy toy: ${name}`);
/** The words for the model: what the person typed, what they like, and what every picture here needs. Never the name of what they like. */
export const askFor = (plan: GamePlan, iri: string, name: string, typed = '') => [typed.trim() || firstWords(plan, iri, name), ...plan.likes.flatMap((l) => l.aspects).map((a) => a.trim()).filter(Boolean), iri === PLACE ? 'eye level, wide open ground in front, soft light, rich detail, no people, no text' : 'one single toy in the middle, whole toy visible, plain smooth background, soft studio light, no text'].join(', ').slice(0, 1800);
