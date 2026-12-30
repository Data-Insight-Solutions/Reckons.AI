/**
 * The ready-made looks a game can have (F294.9): a place, a ground, colors, five things and one prize to win. Their
 * pictures come from scripts/game/maker-pictures.py, so a game made with them works on any device, without a model.
 */
export type LookId = 'candy' | 'space' | 'sea' | 'dino' | 'farm';
export interface Thing { name: string; /** A path under /assets/maker/, a small picture as a data URL, or one emoji. */ picture: string }
export interface Look { id: LookId; name: string; /** Finishes "a claw game …". */ where: string; view: string; ground: string; case: string; stripe: string; things: readonly [Thing, Thing, Thing, Thing, Thing]; win: Thing }

const AT = '/assets/maker/';
const look = (id: LookId, name: string, where: string, colors: [string, string], things: [string, string][], win: [string, string]): Look => {
  const t = ([name, file]: [string, string]): Thing => ({ name, picture: `${AT}${id}-${file}.webp` });
  return { id, name, where, view: `${AT}${id}-view.webp`, ground: `${AT}${id}-ground.webp`, case: colors[0], stripe: colors[1], things: things.map(t) as unknown as Look['things'], win: t(win) };
};
export const LOOKS: Record<LookId, Look> = {
  candy: { ...look('candy', 'Candy land', 'in a candy land', ['#ff6fa5', '#e2264d'], [['gumdrop', 'gumdrop'], ['peppermint', 'mint'], ['gummy bear', 'bear'], ['lollipop', 'lolly'], ['donut', 'donut']], ['gold coin', 'coin']), view: '/assets/claw/view2.webp', ground: '/assets/claw/frosting.webp' },
  space: look('space', 'Space', 'on a purple moon', ['#5b4bd6', '#3a2fa8'], [['rocket', 'rocket'], ['star', 'star'], ['alien', 'alien'], ['planet', 'planet'], ['robot', 'robot']], ['golden moon', 'win']),
  sea: look('sea', 'Under the sea', 'on a coral reef', ['#1c9fb4', '#0d6f8c'], [['fish', 'fish'], ['shell', 'shell'], ['octopus', 'octopus'], ['starfish', 'star'], ['turtle', 'turtle']], ['pearl', 'win']),
  dino: look('dino', 'Dinosaurs', 'in the time of the dinosaurs', ['#4f9a3d', '#c25a1e'], [['egg', 'egg'], ['T. rex', 'trex'], ['longneck', 'long'], ['triceratops', 'horns'], ['fern', 'leaf']], ['golden egg', 'win']),
  farm: look('farm', 'The farm', 'on a sunny farm', ['#d8432f', '#d8432f'], [['chick', 'chick'], ['piglet', 'pig'], ['calf', 'cow'], ['pumpkin', 'pumpkin'], ['sheep', 'sheep']], ['golden apple', 'win']),
};
export const LOOK_IDS = Object.keys(LOOKS) as LookId[];
