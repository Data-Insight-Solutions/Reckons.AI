/**
 * Cameras as entities (F115, kb:camera-wall, 2026-12-09).
 *
 * An entity is a camera when it carries `kpred:live-stream "<name>"`, where the name is a stream
 * key in the user's own go2rtc restreamer. The camera's marker then shows its latest still frame
 * and plays it live when the entity is opened: the cameras sit beside everything else the person
 * knows about the property, not on a separate page.
 *
 * WHY A NAME AND NEVER A URL: an RTSP URL usually embeds the camera's user and password, and a
 * knowledge base is a file that gets copied and handed on. Its statements hold only the name; the
 * address and credentials stay in go2rtc's private config on the user's machine. So the check
 * below refuses anything that looks like a URL or carries an "@", rather than trying to mask it.
 */
import type { Statement } from '$lib/rdf/types';

export const LIVE_STREAM_PREDICATE = 'urn:kbase:predicate/live-stream';

/** go2rtc stream keys as this app accepts them: a short slug, never a URL or a credential. */
const STREAM_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;

export function isStreamName(value: string): boolean {
  return STREAM_NAME.test(value.trim());
}

const INACTIVE = new Set(['rejected', 'superseded', 'pending-removal']);

/** Entity IRI → go2rtc stream name, first valid value wins (imported metadata can repeat). */
export function liveStreamMapFrom(statements: readonly Statement[]): Map<string, string> {
  const result = new Map<string, string>();
  for (const s of statements) {
    if (s.p.value !== LIVE_STREAM_PREDICATE || s.s.kind !== 'iri' || s.o.kind !== 'literal' || INACTIVE.has(s.status)) continue;
    const name = s.o.value.trim();
    if (isStreamName(name) && !result.has(s.s.value)) result.set(s.s.value, name);
  }
  return result;
}
