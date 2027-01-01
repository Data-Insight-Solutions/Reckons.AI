/**
 * Listeners and actions, defined as statements (F343). Deliberately small: a listener says what to hear
 * and who gets it, and an action names a workflow in the person's own n8n. Deciding, scheduling and
 * reaching other services is n8n's work, not ours.
 *
 * Pure: statements in, plans out. scripts/listen.ts holds the radio and the network.
 */
export type Fact = { s: string; p: string; o: string };

const P = 'urn:kbase:predicate/', T = 'urn:kbase:type/';
const LABEL = 'http://www.w3.org/2000/01/rdf-schema#label', TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';

/** What a listener can hear. `silent` and `back` are about a device that should be heard regularly. */
export const EVENT_KINDS = ['message', 'place', 'silent', 'back'] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export type Action = { iri: string; name: string; on: boolean; /** Where in the person's n8n. Never a full address: see webhookUrl. */ path: string; /** n8n's reply may be sent back. */ mayAnswer: boolean };
export type Listener = { iri: string; name: string; on: boolean; source: 'mesh-radio'; address: string; hears: EventKind[]; channels: string[]; actions: string[] };
export type Device = { iri: string; name: string; num: number; everyMs: number };
export type Automations = { listeners: Listener[]; actions: Action[]; devices: Device[]; /** What was left out, and why. */ problems: string[] };

/** What goes to n8n. The sender is what the radio claimed: on a group channel it can be forged. */
export type ListenerEvent = {
  id: string; kind: EventKind; at: string; listener: string;
  from: { id: string; name: string }; channel?: string; direct?: boolean; text?: string;
  place?: { lat: number; lon: number; at: string | null; from: string; within: number | null }; quietForMinutes?: number;
};

const WEBHOOK_PATH = /^\/webhook(-test)?\/[A-Za-z0-9][A-Za-z0-9_-]*$/;

export function readAutomations(facts: readonly Fact[]): Automations {
  const about = new Map<string, Map<string, string[]>>();
  for (const { s, p, o } of facts) {
    const mine = about.get(s) ?? about.set(s, new Map()).get(s)!;
    mine.set(p, [...(mine.get(p) ?? []), o.trim()]);
  }
  const all = (s: string, p: string) => about.get(s)?.get(P + p) ?? [];
  const name = (s: string) => about.get(s)?.get(LABEL)?.[0] || s.split(/[/#]/).pop() || s;
  const typed = (t: string) => [...about].filter(([, m]) => m.get(TYPE)?.includes(T + t)).map(([s]) => s).sort();
  /** Only a plain, single "yes" turns something on: missing, unclear or contradictory means off. */
  const yes = (s: string, p: string) => { const v = all(s, p); return v.length === 1 && v[0].toLowerCase() === 'yes'; };
  const problems: string[] = [];

  const actions = typed('Action').flatMap((iri): Action[] => {
    const path = all(iri, 'webhook-path'), by = all(iri, 'runs-in');
    if (by.length !== 1 || by[0] !== 'n8n') { problems.push(`${name(iri)}: runs-in must be n8n`); return []; }
    if (path.length !== 1 || !WEBHOOK_PATH.test(path[0])) { problems.push(`${name(iri)}: webhook-path must be one path such as /webhook/mesh, without a server address`); return []; }
    return [{ iri, name: name(iri), on: yes(iri, 'is-on'), path: path[0], mayAnswer: yes(iri, 'may-answer') }];
  });

  const listeners = typed('Listener').flatMap((iri): Listener[] => {
    const source = all(iri, 'listens-to'), address = all(iri, 'at-address'), hears = all(iri, 'hears'), to = all(iri, 'hands-to');
    // Other kinds of listener have the same type (F313); they are not broken, only not ours.
    if (!source.includes('mesh-radio')) return [];
    const bad = (why: string) => { problems.push(`${name(iri)}: ${why}`); return []; };
    if (source.length !== 1 || address.length !== 1) return bad('needs exactly one listens-to and one at-address');
    if (!/^(\/dev\/[\w./-]+|tcp:\/\/[\w.-]+(:\d+)?)$/.test(address[0]) || address[0].includes('..')) return bad('at-address must be a device such as /dev/ttyUSB0, or tcp:// and a host');
    const unknown = hears.filter((h) => !(EVENT_KINDS as readonly string[]).includes(h));
    if (unknown.length) return bad(`cannot hear ${unknown.join(', ')}`);
    const lost = to.filter((a) => !actions.some((x) => x.iri === a));
    if (lost.length) problems.push(`${name(iri)}: hands to ${lost.map(name).join(', ')}, which is not a usable action`);
    return [{ iri, name: name(iri), on: yes(iri, 'is-on'), source: 'mesh-radio', address: address[0], hears: hears as EventKind[], channels: all(iri, 'on-channel'), actions: to.filter((a) => !lost.includes(a)) }];
  });

  const devices = typed('Radio').flatMap((iri): Device[] => {
    const every = all(iri, 'heard-every-minutes'), hex = /mesh-radio-([0-9a-f]{8})$/.exec(iri)?.[1];
    if (!every.length || !hex) return [];
    const minutes = Number(every[0]);
    if (every.length > 1 || !(minutes >= 1)) { problems.push(`${name(iri)}: heard-every-minutes must be one number, 1 or more`); return []; }
    return [{ iri, name: name(iri), num: parseInt(hex, 16), everyMs: minutes * 60_000 }];
  });
  return { listeners, actions, devices, problems };
}

/**
 * The address to call. The server comes from this computer's own settings and the definitions give only
 * the path, so changed or borrowed definitions cannot send messages, or the key that goes with them, elsewhere.
 */
export function webhookUrl(base: string, path: string): string {
  const u = new URL(base);
  // Whole addresses only: "10.evil.example" starts like a home network and is not one.
  const near = /^(localhost|\[::1\]|127(\.\d+){3}|10(\.\d+){3}|192\.168(\.\d+){2}|172\.(1[6-9]|2\d|3[01])(\.\d+){2})$/.test(u.hostname);
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && near)) throw new Error('n8n must be reached over https, unless it is on this computer or your own network');
  if (!WEBHOOK_PATH.test(path)) throw new Error(`not a webhook path: ${path}`);
  return `${u.origin}${u.pathname.replace(/\/+$/, '')}${path}`;
}

/** Which actions get this event: both the listener and the action must be on. */
export const actionsFor = (l: Listener, kind: EventKind, all: readonly Action[]): Action[] =>
  l.on && l.hears.includes(kind) ? all.filter((a) => a.on && l.actions.includes(a.iri)) : [];

/** Text that can go out as one radio message, or null. Cut at a whole character, never through one. */
export function answerText(reply: unknown, maxBytes: number): string | null {
  if (typeof reply !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const clean = reply.replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').trim();
  let out = '', size = 0;
  for (const ch of clean) {
    const n = new TextEncoder().encode(ch).length;
    if (size + n > maxBytes) break;
    out += ch; size += n;
  }
  return out.trim() || null;
}

/** At most `max` in any `windowMs`: air time is scarce, and two answering machines must not talk forever. */
export class Limit {
  private sent: number[] = [];
  constructor(private max: number, private windowMs: number) {}
  take(now: number): boolean {
    this.sent = this.sent.filter((t) => now - t < this.windowMs);
    if (this.sent.length >= this.max) return false;
    this.sent.push(now);
    return true;
  }
}

/** One missed turn is normal on a radio; after two, something is wrong. */
export type Rhythm = 'heard' | 'late' | 'silent';
export const rhythm = (d: Device, lastHeard: number, now: number): Rhythm =>
  now - lastHeard <= d.everyMs ? 'heard' : now - lastHeard <= 2 * d.everyMs ? 'late' : 'silent';

/** Says "silent" once and "back" once. A device never heard is timed from when listening began. */
export class SilenceWatch {
  private last = new Map<number, number>();
  private quiet = new Set<number>();
  constructor(private devices: readonly Device[], private since: number) {}
  lastHeard = (num: number) => this.last.get(num) ?? this.since;
  heard(num: number, at: number): { kind: 'back'; device: Device; quietMs: number } | null {
    const device = this.devices.find((d) => d.num === num), before = this.lastHeard(num);
    if (!device || at < before) return null;
    this.last.set(num, at);
    return this.quiet.delete(num) ? { kind: 'back', device, quietMs: at - before } : null;
  }
  check(now: number): { kind: 'silent'; device: Device; quietMs: number }[] {
    return this.devices.filter((d) => !this.quiet.has(d.num) && rhythm(d, this.lastHeard(d.num), now) === 'silent')
      .map((device) => { this.quiet.add(device.num); return { kind: 'silent' as const, device, quietMs: now - this.lastHeard(device.num) }; });
  }
}
