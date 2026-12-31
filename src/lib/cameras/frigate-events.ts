/**
 * F115.4 — Frigate event messages in, folded camera events out. The PURE half of the listener: no
 * MQTT client, no Svelte, no DOM. A transport (the listener job) owns the connection; this file owns
 * the meaning of one message on Frigate's `frigate/events` topic, and the correlation step that
 * turns many observations into ONE event per sighting (F115: "THE UNIT IS THE EVENT, NOT THE
 * DETECTION"). `foldObservations` produces trigger-rules.ts's `CameraEvent` directly, so a folded
 * event feeds `decide()` with nothing in between.
 *
 * WHAT THE FOLD DELIBERATELY DOES NOT DO YET (all of it is entity resolution against a knowledge
 * base the user owns, per kb:digital-twin-orchestration's scope-decision — not a per-camera
 * threshold):
 *  - NO identity across object classes. Two detections fold together only when they carry the same
 *    detector class string. A dog that a camera relabels "cat" halfway across the yard becomes two
 *    events; nothing here knows it is one animal.
 *  - NO camera-coverage or travel-time model. Merging uses time only: two observations of the same
 *    class join when their spans overlap, or when their starts are within `windowMs` (default 30 s).
 *    Which cameras can see which zone, and how long the walk between them takes, is not modelled —
 *    a person on the far side of the house 10 s later folds into the same event at the default
 *    window.
 *  - TWO dogs at the same moment fold into ONE event when both are class "dog": the fold has no way
 *    to tell them apart, and inventing one is exactly the entity resolution this file defers.
 *  - `zones` and `cameras` are sorted unions kept for the rule matcher, not evidence of where one
 *    animal actually was.
 */
import type { CameraEvent } from './trigger-rules';

/* ---------- one MQTT message ---------- */

/**
 * One Frigate `frigate/events` message, reduced to what the listener needs. `start`/`end` are epoch
 * MILLISECONDS (Frigate publishes seconds); `end` is null while the object is still in view.
 */
export type Observation = {
  /** Frigate's own tracked-object id, e.g. "1700000000.0-abc123". */
  frigateId: string;
  type: 'new' | 'update' | 'end';
  /** The camera name from the message (Frigate's configured camera name). */
  camera: string;
  /** The detector's object class, lower-cased ("person", "dog", "car"). */
  object: string;
  /** A recognized name (an enrolled face, a known plate) — only when Frigate actually sent one. */
  label: string | null;
  /** current_zones and entered_zones, unioned. */
  zones: string[];
  /** Epoch milliseconds of start_time. */
  start: number;
  /** Epoch milliseconds of end_time; null while the object is still in view. */
  end: number | null;
};

const TYPES = new Set(['new', 'update', 'end']);

const isString = (v: unknown): v is string => typeof v === 'string';
const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * sub_label is null, a bare string, or a [name, score] pair depending on Frigate's version and
 * settings; all three appear in the wild. A name counts only when present and a non-empty string —
 * a null sub_label is "nothing recognized", which is NOT the same as an empty name.
 */
function readLabel(after: Record<string, unknown>): string | null {
  const sub = after['sub_label'];
  if (isString(sub)) return sub.trim() === '' ? null : sub;
  if (Array.isArray(sub) && sub.length >= 1 && isString(sub[0])) {
    return sub[0].trim() === '' ? null : sub[0];
  }
  return null;
}

function readZones(after: Record<string, unknown>): string[] {
  const zones = new Set<string>();
  for (const key of ['current_zones', 'entered_zones'] as const) {
    const list = after[key];
    if (!Array.isArray(list)) continue;
    for (const z of list) if (isString(z) && z !== '') zones.add(z);
  }
  return [...zones].sort();
}

/** Frigate times are seconds since epoch; a missing end_time means "still in view", not zero. */
function readTime(v: unknown): number | null {
  return isFiniteNumber(v) ? v * 1000 : null;
}

/**
 * One message from the `frigate/events` topic -> an Observation, or null when the payload is not
 * one we can use (not an object, no usable `after`, wrong type, missing camera/label/times, or a
 * false-positive detection). Never throws: a listener must survive one malformed message and keep
 * the connection.
 */
export function frigateMessageToObservation(json: unknown): Observation | null {
  if (json === null || typeof json !== 'object' || Array.isArray(json)) return null;
  const top = json as Record<string, unknown>;
  if (!TYPES.has(String(top['type']))) return null;

  const after = top['after'];
  if (after === null || typeof after !== 'object' || Array.isArray(after)) return null;
  const a = after as Record<string, unknown>;

  // A true false_positive is Frigate telling us it retracted this detection: drop the observation.
  if (a['false_positive'] === true) return null;

  if (!isString(a['id']) || a['id'] === '') return null;
  if (!isString(a['camera']) || a['camera'] === '') return null;
  if (!isString(a['label']) || a['label'] === '') return null;

  const start = readTime(a['start_time']);
  if (start === null) return null;
  const end = readTime(a['end_time']);

  return {
    frigateId: a['id'],
    type: top['type'] as Observation['type'],
    camera: a['camera'],
    object: a['label'].toLowerCase(),
    label: readLabel(a),
    zones: readZones(a),
    start,
    end
  };
}

/* ---------- the fold ---------- */

const DEFAULT_WINDOW_MS = 30_000;

/**
 * Correlate observations into ONE event per sighting, at its simplest (see the file header for what
 * this does NOT do yet). Two observations of the same object class belong to one event when their
 * time spans overlap, or when their starts are within `windowMs` (default 30 s). Merging is
 * transitive: an observation that connects to ANY member of a group joins that group, so a chain of
 * overlapping detections on the same class becomes one event however many cameras it crossed.
 *
 * Observations sharing a frigateId are ONE SPAN by construction: the latest end wins, because an
 * 'end' message is the tracker saying the object left view.
 *
 * Output order is by `at`; ties break on the event id, so the result is deterministic whatever
 * order the listener happened to deliver messages in.
 */
export function foldObservations(
  observations: readonly Observation[],
  opts?: { windowMs?: number; householdHome?: boolean }
): CameraEvent[] {
  const windowMs = opts?.windowMs ?? DEFAULT_WINDOW_MS;

  // 1. Group by frigate id: the updates of one tracked object are one span, not several.
  const byFrigateId = new Map<string, Observation[]>();
  for (const o of observations) {
    const list = byFrigateId.get(o.frigateId);
    if (list) list.push(o);
    else byFrigateId.set(o.frigateId, [o]);
  }

  type Span = {
    /** The frigateId whose observations became this span. */
    id: string;
    object: string;
    cameras: Set<string>;
    zones: Set<string>;
    /** The earliest start among the span's observations. */
    start: number;
    /** The LATEST end among them: an 'end' message is the tracker saying the object left view. */
    end: number | null;
    /** The first non-null label in start order across the span's observations. */
    label: string | null;
  };

  const spans: Span[] = [];
  for (const group of byFrigateId.values()) {
    const object = group[0]!.object;
    let start = Infinity;
    let end: number | null = null;
    let label: string | null = null;
    const cameras = new Set<string>();
    const zones = new Set<string>();
    for (const o of group) {
      if (o.start < start) start = o.start;
      if (o.end !== null && (end === null || o.end > end)) end = o.end;
      if (label === null && o.label !== null) label = o.label;
      cameras.add(o.camera);
      for (const z of o.zones) zones.add(z);
    }
    spans.push({ id: group[0]!.frigateId, object, cameras, zones, start, end, label });
  }

  // 2. Merge spans of the same class whose times connect: overlapping spans, or starts within the
  //    window. An open span (end null) means "still in view as far as the messages we have say",
  //    so it connects to anything starting after its own start.
  spans.sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const events: CameraEvent[] = [];

  const closeGroup = (group: Span[]): void => {
    if (group.length === 0) return;
    let start = Infinity;
    let end: number | null = null;
    let label: string | null = null;
    const cameras = new Set<string>();
    const zones = new Set<string>();
    for (const s of group) {
      if (s.start < start) start = s.start;
      if (s.end !== null && (end === null || s.end > end)) end = s.end;
      if (label === null) label = s.label;
      for (const c of s.cameras) cameras.add(c);
      for (const z of s.zones) zones.add(z);
    }
    // The event id is the frigateId of its EARLIEST observation; the sorted group's first member
    // carries it, with the id as the tie-break so the result never depends on delivery order.
    const id = group[0]!.id;
    events.push({
      id,
      object: group[0]!.object,
      label: label ?? null,
      cameras: [...cameras].sort(),
      zones: [...zones].sort(),
      at: new Date(start).toISOString(),
      householdHome: opts?.householdHome
    });
  };

  // Every group stays open: a span joins each group it connects to, and a span that connects two
  // groups merges them. Review fix (2026-12-10): the draft kept ONE open group and closed it whenever
  // a span of another class arrived, so a dog, then a person, then the same dog 5 s later became two
  // dog events; interleaved classes must not split a sighting.
  const connectsTo = (g: Span, span: Span): boolean => {
    if (g.object !== span.object) return false;
    const overlapping = (g.end === null || span.start <= g.end) && (span.end === null || g.start <= span.end);
    return overlapping || Math.abs(g.start - span.start) <= windowMs;
  };
  let groups: Span[][] = [];
  for (const span of spans) {
    const joined = groups.filter((group) => group.some((g) => connectsTo(g, span)));
    if (joined.length === 0) { groups.push([span]); continue; }
    const merged = [...joined.flat(), span];
    groups = [...groups.filter((group) => !joined.includes(group)), merged];
  }
  for (const group of groups) closeGroup(group.sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)));

  events.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return events;
}