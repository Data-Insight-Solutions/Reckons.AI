/**
 * F115.4 — trigger-to-action rules, kept as statements in the camera knowledge base.
 *
 * Matt, 2026-12-10: "Yes great detection customizations. I want some method of listener job,
 * trigger action." A rule is a fact about the house, not a toggle in an app: "chickens live at the
 * coop, stay silent about them" is written the same way as every other fact a person keeps here,
 * so it can be read, changed, rejected and dated like one. Silence is a designed outcome and the
 * reason for it comes back on the decision (`Decision.reason`), which is what makes "why did it
 * not tell me" answerable after the fact.
 *
 * THE UNIT IS THE EVENT, NOT THE CAMERA. Several cameras seeing one dog is one event with several
 * observers; a rule fires on the event and `noticesFor` keeps one notice per event id, so folding
 * six observers into one event cannot silently turn into one notice each.
 *
 * PURE: no DOM, no fetch, no Svelte. Statements in, decisions out, so the whole matcher is unit
 * testable at the script tier and the listener job that feeds it stays a thin transport.
 */
import type { Statement } from '$lib/rdf/types';

/* ---------- the predicate names, spelled once ---------- */

export const TRIGGER_RULE_TYPE = 'urn:kbase:type/TriggerRule';
export const RDFS_LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';
export const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
export const RULE_OBJECT = 'urn:kbase:predicate/rule-object';
export const RULE_CAMERA = 'urn:kbase:predicate/rule-camera';
export const RULE_ZONE = 'urn:kbase:predicate/rule-zone';
export const RULE_HOURS = 'urn:kbase:predicate/rule-hours';
export const RULE_HOME = 'urn:kbase:predicate/rule-home';
export const RULE_LABEL = 'urn:kbase:predicate/rule-label';
export const RULE_ACTION = 'urn:kbase:predicate/rule-action';
export const RULE_CHANNEL = 'urn:kbase:predicate/rule-channel';
export const RULE_PRIORITY = 'urn:kbase:predicate/rule-priority';

/** Every predicate a rule entity uses. Anything else on the entity is not this feature's business. */
export const RULE_PREDICATES = new Set<string>([
  RDFS_LABEL,
  RULE_OBJECT,
  RULE_CAMERA,
  RULE_ZONE,
  RULE_HOURS,
  RULE_HOME,
  RULE_LABEL,
  RULE_ACTION,
  RULE_CHANNEL,
  RULE_PRIORITY
]);

/** What a rule does. Ordered loudest first: a tie must never silence an alarm. */
export const TRIGGER_ACTIONS = ['notify', 'keep-clip', 'run-job', 'silent'] as const;
export type TriggerAction = (typeof TRIGGER_ACTIONS)[number];

/** Where a notice may go (F115.4, Matt 2026-12-10: "All three?" — built in this order). */
export const NOTIFY_CHANNELS = ['n8n', 'ntfy', 'home-assistant'] as const;
export type NotifyChannel = (typeof NOTIFY_CHANNELS)[number];

/** The first channel Matt chose, used when a notify rule names none. */
export const DEFAULT_CHANNEL: NotifyChannel = 'n8n';

/* ---------- events and rules ---------- */

/**
 * One folded event: what the detector saw, where, and when. `cameras` holds go2rtc stream names —
 * the same names `kpred:live-stream` carries on the camera entity markers — and `object` is the
 * detector's class in lower case (person, car, dog, chicken). `label` is a recognized name (an
 * enrolled face, a known plate) or null/undefined when nothing recognized it; `householdHome`
 * undefined means the household's presence is unknown, which is not the same as away.
 */
export type CameraEvent = {
  id: string;
  object: string;
  label?: string | null;
  cameras: string[];
  zones: string[];
  /** ISO 8601 time of the observation. */
  at: string;
  householdHome?: boolean;
};

/** An hours condition as written ("22:00-06:00") plus the same thing in minutes past midnight. */
export type HoursRange = {
  text: string;
  /** Minutes past local midnight; may be greater than `end` when the range wraps midnight. */
  start: number;
  end: number;
};

/**
 * One rule, validated. An empty array on a condition list means "any" — a condition that is absent
 * matches everything, which is why `conditionCount` (not the array lengths) decides specificity.
 */
export type TriggerRule = {
  /** The rule entity's IRI, used as the tie-break and in `Decision.rule`. */
  iri: string;
  /** The rule's name (rdfs:label), quoted in every reason it causes. */
  name: string | null;
  objects: string[];
  cameras: string[];
  zones: string[];
  hours: HoursRange[];
  home: Array<'home' | 'away'>;
  /** "known" / "unknown" / an exact recognized name. */
  labels: string[];
  action: TriggerAction;
  channels: string[];
  priority: number;
  /** How many conditions this rule actually states; more is more specific. */
  conditionCount: number;
};

/** What to do about one event. `'ask'` is the fallback when no rule places it. */
export type Decision = {
  eventId: string;
  action: 'notify' | 'keep-clip' | 'run-job' | 'silent' | 'ask';
  /** The winning rule's IRI, absent only for 'ask'. */
  rule?: string;
  channels: string[];
  /** Names the winning rule and the conditions it matched, so silence has a reason attached. */
  reason: string;
};

/* ---------- reading rules out of statements ---------- */

const INACTIVE = new Set(['rejected', 'superseded', 'pending-removal']);

const value = (s: Statement): string | null => (s.o.kind === 'literal' ? s.o.value.trim() : null);

/**
 * Parse "HH:MM-HH:MM". Hours 00-23, minutes 00-59, either side padded or not. A range may wrap
 * midnight ("22:00-06:00"); equal ends are reported rather than guessed at, because "00:00-00:00"
 * could mean an empty window or the whole day and only the person who wrote it knows which.
 */
export function parseHours(text: string): HoursRange | null {
  const m = /^(\d{1,2}):([0-5]\d)\s*-\s*(\d{1,2}):([0-5]\d)$/.exec(text);
  if (!m) return null;
  const startH = Number(m[1]);
  const endH = Number(m[3]);
  if (startH > 23 || endH > 23) return null;
  const start = startH * 60 + Number(m[2]);
  const end = endH * 60 + Number(m[4]);
  if (start === end) return null;
  return { text, start, end };
}

type Draft = {
  iri: string;
  name: string | null;
  objects: string[];
  cameras: string[];
  zones: string[];
  hoursText: string[];
  home: string[];
  labels: string[];
  actions: string[];
  channels: string[];
  priorities: string[];
};

const push = (list: string[], v: string): void => {
  if (!list.includes(v)) list.push(v);
};

/**
 * Group a knowledge base's statements into rules. A subject is a rule when it carries at least one
 * `urn:kbase:predicate/rule-*` (or rdfs:label alongside them); the `rdf:type` triple is how the
 * knowledge base describes the entity, and it is not required here — a rule that lost its type
 * should still fire rather than silently stop silencing the coop.
 *
 * `problems` names every rule that was dropped and why. Dropping is deliberate: a malformed rule
 * leaves the event unplaced, and an unplaced event becomes an 'ask', which is louder than any rule
 * and puts a question in front of a person instead of guessing.
 */
export function rulesFrom(statements: readonly Statement[]): { rules: TriggerRule[]; problems: string[] } {
  // Which subjects ARE rules: those typed TriggerRule, or carrying a rule-* predicate. A label alone
  // never makes a rule; without this, every labelled camera, hub and house model in a camera knowledge
  // base was drafted as a rule and reported as 'no rule-action' (found in review, 2026-12-10).
  const ruleSubjects = new Set<string>();
  for (const s of statements) {
    if (s.s.kind !== 'iri' || INACTIVE.has(s.status)) continue;
    if ((s.p.value === RDF_TYPE && s.o.kind === 'iri' && s.o.value === TRIGGER_RULE_TYPE)
      || (s.p.value !== RDFS_LABEL && RULE_PREDICATES.has(s.p.value))) ruleSubjects.add(s.s.value);
  }
  const drafts = new Map<string, Draft>();
  const problems: string[] = [];

  for (const s of statements) {
    if (s.s.kind !== 'iri') continue;
    if (INACTIVE.has(s.status)) continue;
    if (!ruleSubjects.has(s.s.value)) continue;
    if (!RULE_PREDICATES.has(s.p.value)) continue;
    const v = value(s);
    if (v === null) continue;

    let draft = drafts.get(s.s.value);
    if (!draft) {
      draft = { iri: s.s.value, name: null, objects: [], cameras: [], zones: [], hoursText: [], home: [], labels: [], actions: [], channels: [], priorities: [] };
      drafts.set(s.s.value, draft);
    }

    switch (s.p.value) {
      case RDFS_LABEL:
        if (v && draft.name === null) draft.name = v;
        break;
      case RULE_OBJECT:
        if (v) push(draft.objects, v.toLowerCase());
        break;
      case RULE_CAMERA:
        if (v) push(draft.cameras, v);
        break;
      case RULE_ZONE:
        if (v) push(draft.zones, v);
        break;
      case RULE_HOURS:
        if (v) push(draft.hoursText, v);
        break;
      case RULE_HOME:
        if (v) push(draft.home, v.toLowerCase());
        break;
      case RULE_LABEL:
        if (v) push(draft.labels, v);
        break;
      case RULE_ACTION:
        if (v) push(draft.actions, v.toLowerCase());
        break;
      case RULE_CHANNEL:
        if (v) push(draft.channels, v.toLowerCase());
        break;
      case RULE_PRIORITY:
        if (v) push(draft.priorities, v);
        break;
    }
  }

  const rules: TriggerRule[] = [];
  for (const draft of drafts.values()) {
    const why: string[] = [];

    if (draft.actions.length === 0) why.push('no rule-action');
    const actions = draft.actions.filter((a) => (TRIGGER_ACTIONS as readonly string[]).includes(a));
    if (actions.length === 0 && draft.actions.length > 0) why.push(`unknown action "${draft.actions.join(', ')}"`);
    if (draft.actions.length > 1) why.push(`more than one rule-action (${draft.actions.join(', ')})`);

    const homes = draft.home.filter((h) => h === 'home' || h === 'away');
    const badHome = draft.home.filter((h) => h !== 'home' && h !== 'away');
    if (badHome.length > 0) why.push(`unknown rule-home value (${badHome.join(', ')})`);

    const channels = draft.channels.filter((c) => (NOTIFY_CHANNELS as readonly string[]).includes(c));
    const badChannels = draft.channels.filter((c) => !(NOTIFY_CHANNELS as readonly string[]).includes(c));
    if (badChannels.length > 0) why.push(`unknown channel (${badChannels.join(', ')})`);

    const hours: HoursRange[] = [];
    for (const text of draft.hoursText) {
      const range = parseHours(text);
      if (range) hours.push(range);
      else why.push(`unreadable rule-hours "${text}"`);
    }

    let priority = 0;
    for (const text of draft.priorities) {
      const n = Number(text);
      if (Number.isInteger(n)) priority = n;
      else why.push(`rule-priority "${text}" is not an integer; using 0`);
    }

    if (why.length > 0) {
      problems.push(`${draft.iri}: ${[...new Set(why)].join('; ')}`);
      continue;
    }

    const conditionCount =
      (draft.objects.length > 0 ? 1 : 0) +
      (draft.cameras.length > 0 ? 1 : 0) +
      (draft.zones.length > 0 ? 1 : 0) +
      (hours.length > 0 ? 1 : 0) +
      (homes.length > 0 ? 1 : 0) +
      (draft.labels.length > 0 ? 1 : 0);

    rules.push({
      iri: draft.iri,
      name: draft.name,
      objects: draft.objects,
      cameras: draft.cameras,
      zones: draft.zones,
      hours,
      home: homes as Array<'home' | 'away'>,
      labels: draft.labels,
      action: actions[0] as TriggerAction,
      channels,
      priority,
      conditionCount
    });
  }

  // Deterministic order: a tie inside `decide` is broken by IRI, never by import order.
  rules.sort((a, b) => (a.iri < b.iri ? -1 : a.iri > b.iri ? 1 : 0));
  return { rules, problems };
}

/* ---------- matching ---------- */

/** Local minutes past midnight for an ISO time, in `tz` (default: the runtime's own zone). */
function localMinutes(at: string, tz?: string): number | null {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return null;
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      // h23, not hour12:false — some ICU versions render midnight as "24" under the latter.
      hourCycle: 'h23'
    }).formatToParts(date);
    const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? 'NaN');
    const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? 'NaN');
    if (!Number.isInteger(hour) || !Number.isInteger(minute)) return null;
    return hour * 60 + minute;
  } catch {
    // An unknown zone name throws; treat it as "no local time known" rather than crashing a listener.
    return null;
  }
}

function inHours(hours: readonly HoursRange[], at: string, tz?: string): boolean {
  if (hours.length === 0) return true;
  const minutes = localMinutes(at, tz);
  if (minutes === null) return false;
  return hours.some((range) => (range.start <= range.end ? minutes >= range.start && minutes < range.end : minutes >= range.start || minutes < range.end));
}

function matchesLabels(rule: TriggerRule, event: CameraEvent): boolean {
  if (rule.labels.length === 0) return true;
  const trimmed = event.label == null ? '' : event.label.trim();
  const seen = trimmed !== '';
  const named = seen ? trimmed.toLowerCase() : null;
  return rule.labels.some((wanted) => {
    if (wanted.toLowerCase() === 'known') return seen;
    if (wanted.toLowerCase() === 'unknown') return !seen;
    return named !== null && named === wanted.toLowerCase();
  });
}

/** Every condition a rule states, in a fixed order, as the words used in a reason. */
function matchedConditions(rule: TriggerRule, event: CameraEvent): string[] {
  const out: string[] = [];
  if (rule.objects.length > 0) out.push(`object ${event.object.trim().toLowerCase()}`);
  if (rule.labels.length > 0) out.push(rule.labels.map((l) => `label ${l}`).join(' | '));
  if (rule.cameras.length > 0) out.push(rule.cameras.map((c) => `camera ${c}`).join(' | '));
  if (rule.zones.length > 0) out.push(rule.zones.map((z) => `zone ${z}`).join(' | '));
  if (rule.hours.length > 0) out.push(rule.hours.map((h) => `hours ${h.text}`).join(' | '));
  if (rule.home.length > 0) out.push(rule.home.map((h) => `home ${h}`).join(' | '));
  return out;
}

function ruleMatches(rule: TriggerRule, event: CameraEvent, tz?: string): boolean {
  const object = event.object.trim().toLowerCase();
  if (rule.objects.length > 0 && !rule.objects.includes(object)) return false;
  if (rule.cameras.length > 0 && !event.cameras.some((c) => rule.cameras.includes(c.trim()))) return false;
  if (rule.zones.length > 0 && !event.zones.some((z) => rule.zones.includes(z.trim()))) return false;
  if (!inHours(rule.hours, event.at, tz)) return false;
  if (rule.home.length > 0) {
    if (event.householdHome === undefined) return false;
    const wanted = event.householdHome ? 'home' : 'away';
    if (!rule.home.includes(wanted)) return false;
  }
  if (!matchesLabels(rule, event)) return false;
  return true;
}

/** Loudest first: for a security assistant a tie must not silence an alarm. */
function loudness(action: TriggerAction): number {
  const i = (TRIGGER_ACTIONS as readonly string[]).indexOf(action);
  return i < 0 ? TRIGGER_ACTIONS.length : i;
}

function winner(candidates: readonly TriggerRule[]): TriggerRule {
  return candidates.reduce((best, rule) => {
    if (rule.priority !== best.priority) return rule.priority > best.priority ? rule : best;
    if (rule.conditionCount !== best.conditionCount) return rule.conditionCount > best.conditionCount ? rule : best;
    if (loudness(rule.action) !== loudness(best.action)) return loudness(rule.action) < loudness(best.action) ? rule : best;
    return rule.iri < best.iri ? rule : best;
  });
}

/**
 * Decide what to do about one event. Every rule whose conditions all match is a candidate; the
 * winner is the highest priority, then the most specific, then the loudest action, then the IRI that
 * sorts first. No candidate at all is not silence — it is `'ask'`, because an event no rule places
 * is exactly the fact a person has not been asked about yet.
 *
 * `tz` is an IANA zone name for the hours check; omitted, the runtime's own zone is used.
 */
export function decide(event: CameraEvent, rules: readonly TriggerRule[], tz?: string): Decision {
  const candidates = rules.filter((rule) => ruleMatches(rule, event, tz));
  if (candidates.length === 0) {
    return { eventId: event.id, action: 'ask', channels: [], reason: 'no rule places this event; ask the household' };
  }
  const rule = winner(candidates);
  // Channels mean something only for a notify; a silent or keep-clip rule that names one is not
  // promising a delivery, so the decision does not repeat it.
  const channels = rule.action === 'notify' ? (rule.channels.length > 0 ? rule.channels : [DEFAULT_CHANNEL]) : [];
  const conditions = matchedConditions(rule, event);
  const name = rule.name ? `"${rule.name}"` : rule.iri;
  return {
    eventId: event.id,
    action: rule.action,
    rule: rule.iri,
    channels,
    reason: conditions.length > 0 ? `${rule.action}: ${name} (${conditions.join(', ')})` : `${rule.action}: ${name}`
  };
}

/**
 * One notice per EVENT, not per camera: the notify decisions, in order, at most one per event id.
 * This is the step that makes the fold pay — six observers of one dog are one event and one notice.
 */
export function noticesFor(decisions: readonly Decision[]): Decision[] {
  const seen = new Map<string, Decision>();
  for (const decision of decisions) {
    if (decision.action !== 'notify') continue;
    if (!seen.has(decision.eventId)) seen.set(decision.eventId, decision);
  }
  return [...seen.values()];
}