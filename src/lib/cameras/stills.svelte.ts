/**
 * Camera still frames, one cache for every place a camera is drawn (F115, kb:camera-wall).
 *
 * WHY A MODULE CACHE AND NOT A FETCH PER COMPONENT: measured 2026-12-09 on the real cameras, the
 * canvas redraws an entity marker's thumbnail far more often than go2rtc takes to answer (about 2 s per
 * still), and a component that fetched on mount and aborted on unmount cancelled every request
 * before it finished, so no still ever appeared. Here a fetch outlives the component that asked
 * for it, the same camera is never fetched twice at once, and a remount within the refresh
 * interval reuses the picture already held.
 */
import { fetchFrame } from './go2rtc';

export const STILL_REFRESH_MS = 60_000;
/** After a failure, wait this long before asking again, so a camera that is down is not hammered. */
export const STILL_RETRY_MS = 15_000;

export type Still = {
  /** Object URL of the latest picture, kept after a later failure so the tile still shows something. */
  url: string | null;
  /** When `url` was taken (ms since epoch); null before the first success. */
  takenAt: number | null;
  /** The most recent attempt failed. */
  failed: boolean;
};

const stills = $state<Record<string, Still>>({});
const inflight = new Map<string, Promise<void>>();
const attemptedAt = new Map<string, number>();
const watchers = new Map<string, number>();
const timers = new Map<string, ReturnType<typeof setInterval>>();

const keyOf = (base: string, name: string) => `${base}\n${name}`;

function load(key: string, base: string, name: string): Promise<void> {
  const running = inflight.get(key);
  if (running) return running;
  attemptedAt.set(key, Date.now());
  const job = (async () => {
    try {
      const url = URL.createObjectURL(await fetchFrame(base, name));
      const previous = stills[key]?.url;
      stills[key] = { url, takenAt: Date.now(), failed: false };
      if (previous) URL.revokeObjectURL(previous);
    } catch {
      const held = stills[key];
      stills[key] = { url: held?.url ?? null, takenAt: held?.takenAt ?? null, failed: true };
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, job);
  return job;
}

function due(key: string, refreshMs: number): boolean {
  const last = attemptedAt.get(key);
  if (last === undefined) return true;
  const wait = stills[key]?.failed ? Math.min(refreshMs, STILL_RETRY_MS) : refreshMs;
  return Date.now() - last >= wait;
}

/**
 * Keep a camera's still fresh while something shows it. Returns the release function; call it on
 * unmount. Releasing never cancels a fetch in flight.
 */
export function watchStill(base: string, name: string, refreshMs = STILL_REFRESH_MS): () => void {
  const key = keyOf(base, name);
  watchers.set(key, (watchers.get(key) ?? 0) + 1);
  if (due(key, refreshMs)) void load(key, base, name);
  if (!timers.has(key)) {
    timers.set(key, setInterval(() => { if (due(key, refreshMs)) void load(key, base, name); }, Math.min(refreshMs, STILL_RETRY_MS)));
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const left = (watchers.get(key) ?? 1) - 1;
    if (left > 0) { watchers.set(key, left); return; }
    watchers.delete(key);
    clearInterval(timers.get(key));
    timers.delete(key);
  };
}

/** The still for a camera, reactive; undefined until the first attempt finishes. */
export function stillFor(base: string, name: string): Still | undefined {
  return stills[keyOf(base, name)];
}

/** Test seam: forget every still and stop every timer. */
export function resetStillsForTest(): void {
  for (const t of timers.values()) clearInterval(t);
  timers.clear(); watchers.clear(); inflight.clear(); attemptedAt.clear();
  for (const key of Object.keys(stills)) delete stills[key];
}
