/**
 * The situations a meme can start from (F161). The well-known photos belong to somebody, and the face in
 * them belongs to somebody too. So each of these is our own drawing of an animal in a situation that everybody knows
 * (scripts/meme/situations.mjs). x, y and w are parts of the picture.
 */
export interface Slot { x: number; y: number; w: number; /** What belongs there. */ hint: string }
export interface Situation { name: string; /** What it says, for people and for a model. */ says: string; slots: Slot[]; /** Words to begin with. {news} and {means} are what the person typed. */ start: string[][] }
const TOP = { x: 0.5, y: 0.1, w: 0.94 }, END = { x: 0.5, y: 0.9, w: 0.94 };
export const SITUATIONS = {
  'two-doors': { name: 'Two choices', says: 'A sweating badger stands between a red and a blue door and cannot decide.', slots: [{ ...TOP, hint: 'Who, or when' }, { x: 0.225, y: 0.36, w: 0.38, hint: 'The first door' }, { x: 0.775, y: 0.36, w: 0.38, hint: 'The second door' }], start: [['{news}', '{means}', 'Say nothing'], ['Me today', 'Read about it', '{means}']] },
  'no-yes': { name: 'Not this, but that', says: 'A frog with a chef hat hates the first thing and loves the second.', slots: [{ x: 0.745, y: 0.26, w: 0.44, hint: 'What you do not want' }, { x: 0.745, y: 0.745, w: 0.44, hint: 'What you want' }], start: [['{news}', '{means}'], ['Talking about it for a week', '{means}']] },
  'new-thing': { name: 'Something new', says: 'A fox walks with a squirrel and only has eyes for a shiny new bicycle. The squirrel is offended.', slots: [{ x: 0.5, y: 0.1, w: 0.7, hint: 'The new thing' }, { x: 0.25, y: 0.93, w: 0.44, hint: 'Who is distracted' }, { x: 0.75, y: 0.93, w: 0.44, hint: 'What is forgotten' }], start: [['{news}', 'Me', '{means}'], ['{means}', 'Everybody', '{news}']] },
  'all-fine': { name: 'Everything is fine', says: 'A turtle calmly drinks tea while the house is flooded around him.', slots: [{ ...TOP, hint: 'What is going on' }, { ...END, hint: 'What the turtle says' }], start: [['{news}', '{means}'], ['{news}', 'Good tea, though']] },
  waiting: { name: 'Still waiting', says: 'A very old sloth has waited so long for the bus that plants grow on it.', slots: [{ ...TOP, hint: 'Who is waiting' }, { ...END, hint: 'For what' }], start: [['{news}', '{means}'], ['Any day now', '{means}']] },
  'big-plan': { name: 'The big explanation', says: 'A wild-eyed raccoon explains a mad theory in front of a wall of notes and red string.', slots: [{ ...TOP, hint: 'Who is explaining' }, { ...END, hint: 'The theory' }], start: [['Me, explaining this', '{news}'], ['{news}', '{means}']] },
  'too-late': { name: 'Too late', says: 'A goat arrives cheerfully with a present when the party is already over.', slots: [{ ...TOP, hint: 'What was over' }, { ...END, hint: 'Who arrives now' }], start: [['{news}', '{means}'], ['Everybody has moved on', 'Me: {means}']] },
  victory: { name: 'A small victory', says: 'A tiny hamster in a cape stands on an anthill like a mountain hero.', slots: [{ ...TOP, hint: 'What was won' }, { ...END, hint: 'How it feels' }], start: [['{news}', '{means}'], ['{means}', 'Nothing can stop me now']] },
  surprise: { name: 'Wait, what?', says: 'An owl stares at you, shocked, with an open beak.', slots: [{ ...TOP, hint: 'What you just heard' }, { ...END, hint: 'What you think' }], start: [['{news}', '{means}'], ['{news}', 'Wait, what?']] },
} satisfies Record<string, Situation>;
export type SituationId = keyof typeof SITUATIONS;
export const isSituation = (v: string): v is SituationId => Object.hasOwn(SITUATIONS, v);
export const situationFile = (id: SituationId) => `/assets/meme/${id}.webp`;
/** Any other picture: words at the top and at the bottom. */
export const PLAIN: Situation = { name: 'Your picture', says: 'A picture of the person\'s own.', slots: [{ ...TOP, hint: 'At the top' }, { ...END, hint: 'At the bottom' }], start: [['{news}', '{means}'], ['{means}', '']] };
export const situationOf = (picture: string): Situation => (isSituation(picture) ? SITUATIONS[picture] : PLAIN);
