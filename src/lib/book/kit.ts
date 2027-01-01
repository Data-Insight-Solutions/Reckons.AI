/**
 * What comes with the book maker (F294.11): one character in ten poses, and nine places. The poses were drawn together
 * on two sheets, so the character is the same in all of them; the places were painted empty. A place carries its own
 * light, and light.ts puts that light on the character, so one drawing fits everywhere.
 */
export interface Light {
  /** Multiplies the colors of the drawing: the color of the air. */ tint: readonly [number, number, number]; dark: number;
  /** Where light comes from, right and down, and its color and strength. */ from: readonly [number, number]; color: readonly [number, number, number]; power: number;
  haze: readonly [number, number, number]; hazy: number;
}
export const POSES = {
  front: 'Stands and looks at you', 'look-up': 'Looks up', 'look-down': 'Looks down', 'arms-up': 'Arms in the air', walk: 'Walks', run: 'Runs', jump: 'Jumps', cry: 'Cries', lantern: 'Holds a lantern', asleep: 'Sleeps',
} as const;
export type Pose = keyof typeof POSES;
const P = (name: string, feet: number, tall: number, light: Light) => ({ name, feet, tall, light });
/** feet: how far down the picture the ground is. tall: how much of the height the standing character takes. */
export const PLACES = {
  bedroom: P('Bedroom', 0.92, 0.56, { tint: [1.05, 0.98, 0.88], dark: 0.95, color: [1, 0.85, 0.55], from: [0.7, -0.6], power: 0.55, haze: [1, 0.95, 0.85], hazy: 0.05 }),
  lane: P('Rainy lane', 0.92, 0.5, { tint: [0.86, 0.93, 1], dark: 0.86, color: [0.8, 0.88, 1], from: [0, -1], power: 0.2, haze: [0.75, 0.8, 0.86], hazy: 0.12 }),
  'forest-floor': P('Mossy forest', 0.92, 0.5, { tint: [0.88, 1, 0.86], dark: 0.86, color: [0.9, 1, 0.7], from: [-0.4, -0.9], power: 0.35, haze: [0.75, 0.88, 0.7], hazy: 0.1 }),
  hill: P('Windy hill', 0.92, 0.5, { tint: [1.02, 1, 0.94], dark: 1, color: [1, 0.95, 0.75], from: [0.6, -0.8], power: 0.4, haze: [1, 1, 1], hazy: 0.03 }),
  'dark-forest': P('Dark forest', 0.93, 0.5, { tint: [0.8, 0.86, 0.96], dark: 0.74, color: [0.6, 0.75, 1], from: [-0.5, -0.8], power: 0.3, haze: [0.45, 0.52, 0.68], hazy: 0.2 }),
  'night-path': P('Fireflies', 0.93, 0.5, { tint: [0.84, 0.82, 0.92], dark: 0.72, color: [1, 0.75, 0.35], from: [0.9, 0], power: 0.8, haze: [0.12, 0.16, 0.32], hazy: 0.1 }),
  lake: P('Moonlit lake', 0.95, 0.48, { tint: [0.78, 0.85, 1], dark: 0.74, color: [0.8, 0.9, 1], from: [0.4, -0.9], power: 0.6, haze: [0.25, 0.33, 0.5], hazy: 0.1 }),
  oak: P('Old oak', 0.92, 0.48, { tint: [1.05, 0.9, 0.88], dark: 0.92, color: [1, 0.7, 0.6], from: [-0.8, -0.5], power: 0.6, haze: [1, 0.82, 0.78], hazy: 0.1 }),
  hearth: P('By the fire', 0.92, 0.54, { tint: [1.05, 0.88, 0.72], dark: 0.82, color: [1, 0.6, 0.25], from: [0.9, -0.1], power: 0.75, haze: [0.5, 0.25, 0.1], hazy: 0.07 }),
} as const;
export type Place = keyof typeof PLACES;
export const poseFile = (p: Pose) => `/assets/book/pose-${p}.webp`, placeFile = (p: Place) => `/assets/book/place-${p}.webp`;
/** Where the flame of the lantern is in its drawing, across and down. */
export const FLAME = [0.88, 0.47] as const;
/** Lying down is as wide as standing is tall, so it takes less of the height. */
export const TALL: Partial<Record<Pose, number>> = { asleep: 0.6, run: 0.92, jump: 0.95 };

export interface PageStart { text: string; place: Place; pose: Pose; flip?: boolean }
export interface StoryStart { id: string; name: string; hint: string; title: string; pages: PageStart[] }
/** {hero} becomes the name the person gives. Every sentence is there to be changed. */
export const STORIES: readonly StoryStart[] = [
  { id: 'puddles', name: 'A rainy day', hint: 'Nobody wants to go out in the rain. Almost nobody.', title: '{hero} and the biggest puddle', pages: [
    { text: 'One morning, {hero} woke up and heard a sound. Pit, pat, pit, pat.', place: 'bedroom', pose: 'arms-up' },
    { text: 'It was raining! All the neighbors stayed in. Not {hero}.', place: 'lane', pose: 'look-up' },
    { text: 'The first puddle was small. Splash!', place: 'lane', pose: 'jump' },
    { text: 'The second puddle was hiding in the moss. Was something moving in it?', place: 'forest-floor', pose: 'look-down' },
    { text: 'Then the wind came. {hero} ran up the hill as fast as two red boots can run.', place: 'hill', pose: 'run' },
    { text: 'And there it was, behind the hill. The biggest puddle in the world.', place: 'lake', pose: 'front' },
    { text: 'The moon was floating in it. So {hero} did not jump. {hero} just said good night to it.', place: 'lake', pose: 'look-down', flip: true },
    { text: 'At home the boots dried by the fire. Pit, pat, went the rain. {hero} did not hear it.', place: 'hearth', pose: 'asleep' }] },
  { id: 'lantern', name: 'A brave night', hint: 'It is dark, and somebody has to go first.', title: '{hero} and the little light', pages: [
    { text: '{hero} was not afraid of anything. Except the dark forest.', place: 'oak', pose: 'front' },
    { text: 'But one evening the path home went right through it.', place: 'forest-floor', pose: 'walk' },
    { text: 'The trees creaked. The fog came closer. {hero} sat down and cried a little.', place: 'dark-forest', pose: 'cry' },
    { text: 'Crying helped. Now {hero} could think. There was a lantern in the bag!', place: 'dark-forest', pose: 'look-down' },
    { text: 'The light was small. But the dark had to make room for it.', place: 'night-path', pose: 'lantern' },
    { text: 'And then other small lights came to look. One, two, ten, a hundred.', place: 'night-path', pose: 'look-up' },
    { text: 'They danced all the way to the last tree.', place: 'night-path', pose: 'jump', flip: true },
    { text: '{hero} left the lantern in the window that night. In case somebody else was still on the way.', place: 'bedroom', pose: 'asleep' }] },
  { id: 'lost', name: 'Something is lost', hint: 'Look everywhere. Then look once more.', title: 'Where is it, {hero}?', pages: [
    { text: '{hero} had lost something very important.', place: 'bedroom', pose: 'look-down' },
    { text: 'It was not in the lane.', place: 'lane', pose: 'walk' },
    { text: 'It was not under the mushrooms. The snail had not seen it either.', place: 'forest-floor', pose: 'look-down', flip: true },
    { text: 'It was not on top of the hill, and {hero} looked there twice.', place: 'hill', pose: 'look-up' },
    { text: 'It is lost forever, thought {hero}.', place: 'oak', pose: 'cry' },
    { text: 'Then {hero} remembered. Yesterday! The lake!', place: 'hill', pose: 'run', flip: true },
    { text: 'And there it was. What do you think it was?', place: 'lake', pose: 'arms-up' },
    { text: 'That night {hero} held on to it very tightly.', place: 'hearth', pose: 'asleep' }] },
  { id: 'own', name: 'My own story', hint: 'Eight empty pages. You write every word.', title: 'A story about {hero}', pages: (['bedroom', 'lane', 'forest-floor', 'hill', 'dark-forest', 'night-path', 'oak', 'hearth'] as const).map((place, i) => ({ text: '', place, pose: (['arms-up', 'walk', 'look-down', 'run', 'cry', 'lantern', 'front', 'asleep'] as const)[i] })) },
];
/** What an empty page asks, so that nobody looks at a blank one. */
export const NUDGES = ['Who is this, and what do they want today?', 'Where do they go first?', 'What do they find there?', 'What happens suddenly?', 'What goes wrong?', 'Who or what helps?', 'How does it turn out?', 'How does the day end?'] as const;
