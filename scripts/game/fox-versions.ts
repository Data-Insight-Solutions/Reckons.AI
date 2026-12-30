/**
 * How the fox game came to look as it does: one picture per view of every version, taken on 2026-12-29 by
 * running that version again from the repository's history, never drawn or chosen afterwards.
 */
export interface FoxVersion { id: string; name: string; date: string; changed: string }
export const FOX_VERSIONS: FoxVersion[] = [
  { id: 'v1', name: 'Shapes', date: '2026-12-18', changed: 'First playable: a side view to jump through and a map of six-sided tiles. The fox is a few blocks.' },
  { id: 'v2', name: 'An old map', date: '2026-12-19', changed: 'The view from above becomes a survey map on worn paper.' },
  { id: 'v3', name: 'Depth', date: '2026-12-20', changed: 'Hills and dark shapes at different distances behind and before the path. The stream gets its puzzle.' },
  { id: 'v4', name: 'Real shapes', date: '2026-12-21', changed: 'Trees and rocks come from a library of ready-made models.' },
  { id: 'v5', name: 'The drawn fox', date: '2026-12-21', changed: 'The fox is a drawing that runs. It is still the fox of the side view today.' },
  { id: 'v6', name: 'The story', date: '2026-12-21', changed: 'The shadow, the cliff, the cave and the lost family. The fox sits on a dark map of the places.' },
  { id: 'v7', name: 'The island', date: '2026-12-29', changed: 'After the reference games were named: an island in daylight, seen from a fixed high angle, as a game beside the old one.' },
  { id: 'v8', name: 'One game', date: '2026-12-29', changed: 'The island becomes the view from above, the side view is built again from the same trees and rocks, and both show the same fox.' },
  { id: 'v9', name: 'One map', date: '2026-12-29', changed: 'Every place is a walk along a line on the island. Behind the fox stands the island itself, so both views agree.' },
];
export const foxPicture = (id: string, view: 'side' | 'bird') => `/examples/fox/${id}-${view}.webp`;
