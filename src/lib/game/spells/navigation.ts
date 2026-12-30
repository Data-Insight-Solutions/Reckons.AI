/** Stable destinations shared with the gallery without importing the game's assets or runtime. */
export const GAME_SPACE_IDS = {
  room: 'b0314000-0000-4000-8000-000000000001',
  book: 'b0314000-0000-4000-8000-000000000002',
  workshop: 'b0314000-0000-4000-8000-000000000003',
  grove: 'b0314000-0000-4000-8000-000000000004',
} as const;
export const isGameSpace = (stableId?: string) => Object.values(GAME_SPACE_IDS).some(id => id === stableId);

/** The page that plays the game a space holds, if it holds one. The spell game was at /interact until 2026-12-30, and spaces made before then still say so. */
const PLAYED_AT: Record<string, string> = { '/interact': '/spells', '/spells': '/spells', '/claw': '/claw', '/soccer': '/soccer' };
export function playPath(statements: readonly { p: { value: string }; o: { value: string } }[]): string | null {
  for (const s of statements) if (s.p.value === 'urn:reckons:leap' && Object.hasOwn(PLAYED_AT, s.o.value)) return PLAYED_AT[s.o.value];
  return null;
}
