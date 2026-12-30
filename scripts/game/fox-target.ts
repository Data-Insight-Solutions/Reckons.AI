/**
 * What the fox game should be like, in the words of its Reckoning. MATT, 2026-12-29: "Plays like Tunic
 * with puzzles not combat, and looks like [Evolving Islands] or a bit more realistic like [Dragon]".
 * The aspects are OPUS's reading: of the two pages' own pictures for the looks, and of reviews for Tunic,
 * which nobody here has measured. The split of the 60 into 45 and 15 is OPUS's too; he gave no numbers.
 */
import type { TargetReference } from '../../src/lib/rdf/reckoning-references.js';

/** Addresses of the games' own pictures. They state no license, so they are looked at there and never kept. */
const ISLANDS = ['NDYxNi5wbmc=/original/TDijkt.png', 'NDYxNy5wbmc=/original/Foi644.png', 'NDYxNS5wbmc=/original/iHPG4z.png'].map((p) => `https://img.itch.zone/aW1hZ2UvNTc5Nzk2Ni8zNTEz${p}`);
const DRAGON = ['c0NS5qcGc=/original/3uWpmM.jpg', 'c0OC5qcGc=/original/PkDoLq.jpg', 'c0My5qcGc=/original/306l04.jpg'].map((p) => `https://img.itch.zone/aW1hZ2UvNTc3NzUwNy8zNDk5OT${p}`);

export const FOX_REFERENCES: TargetReference[] = [
  {
    key: '1', name: 'Tunic', shownBy: null, address: 'https://tunicgame.com', weight: 40,
    aspects: [
      'Seen from a fixed high angle that hides places behind things',
      'It never explains itself: pages in a strange script are all the help there is',
      'Knowing is the key: a page opens nothing, understanding it does',
      'The ways loop back, and a shortcut was there all along',
    ],
    notWanted: 'Fighting, health and enemies. Its characters, names, script and drawings',
  },
  {
    key: '2', name: 'Evolving Islands', shownBy: null, address: 'https://sovereign-step-games.itch.io/evolving-islands', weight: 45,
    aspects: [
      'Land in large flat facets with hard edges',
      'Round leafy trees and pointed pines crowd together',
      'Strong daylight colors, with almost nothing dark',
      'The land is read from above like a map',
      'Water turns pale along the shore',
    ],
    notWanted: 'Its animals and its panels of numbers', pictures: ISLANDS,
  },
  {
    key: '3', name: 'Dragon', shownBy: null, address: 'https://vaula.itch.io/dragon', weight: 15,
    aspects: ['A bit closer to real: detailed ground, clouds and reflections'],
    notWanted: 'The dragon, and a world too big to know by heart', pictures: DRAGON,
  },
];
