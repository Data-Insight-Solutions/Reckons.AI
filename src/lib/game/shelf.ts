/** The games that come with the app, in the order they are shown: on the games page, the welcome page and About. */
import type { Kind } from './maker/plan';
export interface ShelfGame { href: string; name: string; say: string; picture: string; by: string; /** The kind of game that Shelly's questions can make one like. */ make?: Kind }
export const GAMES: readonly ShelfGame[] = [
  { href: '/fox', name: 'Fox adventure', say: 'Explore an island, follow scents and solve its puzzles.', picture: '/assets/maker/play-fox.webp', by: 'Aspen Roe and Matthew Roe' },
  { href: '/soccer', name: 'Soccer shootout', say: 'Aim, hold for power, let go in the green.', picture: '/assets/maker/play-soccer.webp', by: 'Orion Roe', make: 'soccer' },
  { href: '/claw', name: 'Candy claw', say: 'Lift sweets off moving carts and carry them to the chute.', picture: '/assets/maker/play-claw.webp', by: 'Skylar Roe', make: 'claw' },
  { href: '/spells', name: 'Spell Canvas', say: 'Draw or say a spell in three rooms, which are spaces you can edit.', picture: '/assets/maker/play-spells.webp', by: 'Aspen Roe and Matthew Roe' },
];
