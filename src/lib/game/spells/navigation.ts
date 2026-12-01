/** Stable destinations shared with the gallery without importing the game's assets or runtime. */
export const GAME_SPACE_IDS = {
  room: 'b0314000-0000-4000-8000-000000000001',
  book: 'b0314000-0000-4000-8000-000000000002',
  workshop: 'b0314000-0000-4000-8000-000000000003',
  grove: 'b0314000-0000-4000-8000-000000000004',
} as const;
export const isGameSpace = (stableId?: string) => Object.values(GAME_SPACE_IDS).some(id => id === stableId);
