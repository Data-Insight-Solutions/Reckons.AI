/** The keys and buttons held now. One pressed and let go between two pictures still counts for one, so a slow device loses no tap. */
export function heldKeys() {
  const held = new Set<string>(), fresh = new Set<string>(), lifted = new Set<string>();
  return {
    down(key: string) { held.add(key); fresh.add(key); lifted.delete(key); },
    up(key: string) { if (fresh.has(key)) lifted.add(key); else held.delete(key); },
    has: (key: string) => held.has(key),
    all: () => [...held],
    /** Call when the game has used them, once a picture. */
    used() { for (const key of lifted) held.delete(key); lifted.clear(); fresh.clear(); },
    clear() { held.clear(); fresh.clear(); lifted.clear(); },
  };
}
