/**
 * F217.2 — the registry's decisions, as signed records in a tamper-evident log.
 *
 * MATT, 2026-12-02 (his exact words are on kb:registry-listing-policy): every registry entry gets a
 * trusted human review, by him or a person he pays, and the reviewer co-signs to authorize the listing.
 * The co-signature gates the Reckons.AI registry only (a signed package sent straight to a person stays
 * as F217.1 made it), and the reviewer and the publisher must be two separate people.
 *
 * THE CHAIN, each link an Ed25519 signature made with F217.1's primitives:
 *   1. the registry OWNER's key signs an APPOINTMENT: this reviewer key belongs to this named person,
 *      who also publishes with these keys. Only the owner appoints, and only the owner REVOKES;
 *   2. an appointed reviewer, having read the package against the written policy, signs a REVIEW
 *      (the co-signature) over the package's digest (package-manifest.ts packageDigest), the
 *      publisher's key, the verdict, the reason, the policy version read and the automatic checks;
 *   3. the owner or an appointed reviewer may SUSPEND, REINSTATE or TAKE DOWN a listing, and may
 *      REFUSE a publisher key, each with a reason.
 *
 * A package is LISTED only when: F217.1 finds it intact; a review of exactly its digest says 'listed';
 * that reviewer's appointment is signed by the owner, comes earlier in the log, and is not revoked;
 * the reviewer is not the publisher; no later action suspends or takes it down; and the publisher's
 * key is not refused. Anything else is reported with the reason.
 *
 * WHAT THIS DOES NOT PROVE, said where it is decided: a key is not a person. Separation is checked
 * between KEYS (the reviewer's key, the keys their appointment declares, the publisher's key and its
 * handover chain). That the declared keys are all of a person's keys is what the owner attests by
 * signing the appointment; a reviewer who publishes with an undeclared key defeats the check.
 *
 * DELIBERATELY CONSERVATIVE. A revoked reviewer's co-signatures all stop counting, earlier ones too,
 * because the usual reason to revoke is a key that can no longer be trusted; those packages need a new
 * review. A revoked key stays revoked: a person who returns is appointed with a new key. A takedown is
 * final for that digest; reinstating lifts a suspension only.
 *
 * THE LOG. Every record is appended as an entry that carries the hash of the entry before it (an idea
 * from nano-ontology, starred by Matt on 2026-12-02), so an edited, deleted or reordered entry is
 * detected. Order in the log, not a record's own timestamp, decides what came first: timestamps are
 * claims made by the signer.
 */
import { DataFactory, Parser, Writer } from 'n3';
import type { Quad } from '@rdfjs/types';
import {
  keyFingerprint, packageDigest, sha256Hex, signBytes, signedBytes, verifyBytes, verifyPackage, canonicalLine,
  type SigningKey,
} from './package-manifest';

const KPRED = 'urn:kbase:predicate/';
const KTYPE = 'urn:kbase:type/';
const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const XSD = 'http://www.w3.org/2001/XMLSchema#';
const REC = 'urn:reckons:registry/record/';
const ENTRY = 'urn:reckons:registry/entry/';
const REGISTRY = 'urn:reckons:registry';

/** The hash an empty log starts from. */
export const GENESIS = 'sha256:' + '0'.repeat(64);

export type RecordKind = 'appointment' | 'revocation' | 'review' | 'action' | 'key-refusal';

type Base = { id: string; at: string; signer: string; signature: string };
export type Appointment = Base & { kind: 'appointment'; reviewerKey: string; reviewerName: string; alsoPublishesWith: string[] };
export type Revocation = Base & { kind: 'revocation'; reviewerKey: string; reason: string };
export type Review = Base & {
  kind: 'review'; packageDigest: string; publisherKey: string; verdict: 'listed' | 'refused';
  reason: string; policyVersion: string; autoChecks: string;
};
export type ListingAction = Base & { kind: 'action'; packageDigest: string; action: 'suspend' | 'reinstate' | 'takedown'; reason: string };
export type KeyRefusal = Base & { kind: 'key-refusal'; publisherKey: string; reason: string };
export type RegistryRecord = Appointment | Revocation | Review | ListingAction | KeyRefusal;

/** What a caller supplies to sign a record: everything but the id, time, signer and signature. */
type BodyOf<R> = R extends RegistryRecord ? Omit<R, keyof Base> : never;
export type RecordBody = BodyOf<RegistryRecord>;

export type LogEntry = { seq: number; prev: string; hash: string; record: RegistryRecord };
export type Registry = { ownerKey: string; entries: LogEntry[] };

// ── Canonical facts and signatures ────────────────────────────────────────────────────────────

/** Each kind signs under its own domain, so a signature for one kind can never be replayed as another. */
const domain = (kind: RecordKind) => `reckons-registry-${kind}-v1`;

const TYPE: Record<RecordKind, string> = {
  appointment: `${KTYPE}RegistryAppointment`,
  revocation: `${KTYPE}RegistryRevocation`,
  review: `${KTYPE}RegistryReview`,
  action: `${KTYPE}RegistryAction`,
  'key-refusal': `${KTYPE}RegistryKeyRefusal`,
};

/** The record's fields, in the order they are read back. Multi-valued fields are arrays. */
const FIELDS: Record<RecordKind, readonly string[]> = {
  appointment: ['reviewerKey', 'reviewerName', 'alsoPublishesWith'],
  revocation: ['reviewerKey', 'reason'],
  review: ['packageDigest', 'publisherKey', 'verdict', 'reason', 'policyVersion', 'autoChecks'],
  action: ['packageDigest', 'action', 'reason'],
  'key-refusal': ['publisherKey', 'reason'],
};
const pred = (field: string) => `${KPRED}registry-${field.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
const P_AT = `${KPRED}registry-at`;
const P_SIGNER = `${KPRED}registry-signer`;
const P_SIGNATURE = `${KPRED}registry-signature`;

/** The record's facts without its signature: exactly what the signature covers. */
function recordQuads(r: Omit<RegistryRecord, 'signature'>): Quad[] {
  const { namedNode: nn, literal: lit, quad } = DataFactory;
  if (!/^[A-Za-z0-9-]+$/.test(r.id)) throw new Error(`unusable record id ${JSON.stringify(r.id)}`);
  const s = nn(`${REC}${r.id}`);
  const out: Quad[] = [
    quad(s, nn(RDF_TYPE), nn(TYPE[r.kind])),
    quad(s, nn(P_AT), lit(r.at, nn(`${XSD}dateTime`))),
    quad(s, nn(P_SIGNER), lit(r.signer)),
  ];
  for (const field of FIELDS[r.kind]) {
    const v = (r as unknown as Record<string, string | string[]>)[field];
    for (const one of Array.isArray(v) ? v : [v]) out.push(quad(s, nn(pred(field)), lit(String(one))));
  }
  return out;
}

const withSignature = (r: RegistryRecord): Quad[] => {
  const { namedNode: nn, literal: lit, quad } = DataFactory;
  return [...recordQuads(r), quad(nn(`${REC}${r.id}`), nn(P_SIGNATURE), lit(r.signature))];
};

/** Sign a record with a held key. The signer is the key's public half; nothing else is trusted from the caller. */
export async function signRecord(key: SigningKey, body: RecordBody, now = new Date(), id: string = crypto.randomUUID()): Promise<RegistryRecord> {
  const unsigned = { ...body, id, at: now.toISOString(), signer: key.publicKey } as Omit<RegistryRecord, 'signature'>;
  const signature = await signBytes(key, signedBytes(domain(body.kind), recordQuads(unsigned)));
  return { ...unsigned, signature } as RegistryRecord;
}

export async function verifyRecord(r: RegistryRecord): Promise<boolean> {
  try {
    return await verifyBytes(r.signer, r.signature, signedBytes(domain(r.kind), recordQuads(r)));
  } catch {
    return false;
  }
}

// ── The log ───────────────────────────────────────────────────────────────────────────────────

async function entryHash(prev: string, seq: number, r: RegistryRecord): Promise<string> {
  const lines = [...new Set(withSignature(r).map(canonicalLine))].sort().join('\n');
  return 'sha256:' + (await sha256Hex(new TextEncoder().encode(`reckons-registry-log-v1\n${seq}\n${prev}\n${lines}\n`)));
}

export function emptyRegistry(ownerKey: string): Registry {
  return { ownerKey, entries: [] };
}

/** A new registry with the record appended. The input is not changed. */
export async function append(reg: Registry, record: RegistryRecord): Promise<Registry> {
  const last = reg.entries[reg.entries.length - 1];
  const seq = last ? last.seq + 1 : 1;
  const prev = last ? last.hash : GENESIS;
  return { ...reg, entries: [...reg.entries, { seq, prev, hash: await entryHash(prev, seq, record), record }] };
}

export type LogProblem =
  | { kind: 'sequence'; seq: number; expected: number }
  | { kind: 'link'; seq: number }
  | { kind: 'hash'; seq: number }
  | { kind: 'signature'; seq: number };

/** Every entry in order, linked, hashed and signed as written. An empty list means the log is whole. */
export async function verifyLog(reg: Registry): Promise<LogProblem[]> {
  const problems: LogProblem[] = [];
  let prev = GENESIS;
  for (let i = 0; i < reg.entries.length; i++) {
    const e = reg.entries[i];
    if (e.seq !== i + 1) problems.push({ kind: 'sequence', seq: e.seq, expected: i + 1 });
    if (e.prev !== prev) problems.push({ kind: 'link', seq: e.seq });
    if (e.hash !== (await entryHash(e.prev, e.seq, e.record))) problems.push({ kind: 'hash', seq: e.seq });
    if (!(await verifyRecord(e.record))) problems.push({ kind: 'signature', seq: e.seq });
    prev = e.hash;
  }
  return problems;
}

// ── Deciding a listing ────────────────────────────────────────────────────────────────────────

export type ListingState =
  /** Intact, co-signed 'listed' by an appointed reviewer who is not the publisher, and not suspended. */
  | 'listed'
  /** An appointed reviewer read it and refused it. */
  | 'refused'
  /** No co-signature that counts: not reviewed yet, or every review was discounted (see `discounted`). */
  | 'pending'
  | 'suspended'
  | 'taken-down'
  /** The publisher's key is refused by the registry. */
  | 'publisher-refused'
  /** The package fails F217.1 (unsigned, altered or unverifiable), or the log itself is not whole. */
  | 'invalid';

export type Discounted =
  | { kind: 'not-appointed'; seq: number }
  | { kind: 'revoked'; seq: number }
  | { kind: 'self-review'; seq: number }
  | { kind: 'publisher-mismatch'; seq: number };

export type ListingStatus = {
  state: ListingState;
  digest: string | null;
  /** The review that decided it, when one did. */
  review?: { seq: number; reviewerName: string; reviewerFingerprint: string; verdict: 'listed' | 'refused'; reason: string; policyVersion: string };
  /** The suspension, takedown or key refusal that decided it, when one did. */
  action?: { seq: number; what: string; reason: string };
  /** Reviews of this digest that did not count, and why. */
  discounted: Discounted[];
  /** Why the package or the log is invalid, when it is. */
  invalidBecause?: string;
};

/**
 * Whether a package is listed in this registry, and why. Never throws on bad input; it reports it.
 * `files` are the package's files as extracted from its zip.
 *
 * `trustedOwnerKey` COMES FROM OUTSIDE THE FILE: the app's configuration or the person checking. A
 * registry file names its own owner, and a file is only bytes; trusting that name would let anyone
 * write a registry that appoints themselves. A file whose owner is not the trusted key is invalid.
 */
export async function listingStatus(reg: Registry, files: Record<string, Uint8Array>, trustedOwnerKey: string): Promise<ListingStatus> {
  if (reg.ownerKey !== trustedOwnerKey) {
    return { state: 'invalid', digest: null, discounted: [], invalidBecause: 'the registry names a different owner key than the one trusted' };
  }
  const logProblems = await verifyLog(reg);
  if (logProblems.length > 0) {
    return { state: 'invalid', digest: null, discounted: [], invalidBecause: `the registry log is not whole (${logProblems.map((p) => `${p.kind} at entry ${p.seq}`).join(', ')})` };
  }
  const pkg = await verifyPackage(files);
  if (pkg.state !== 'intact') {
    return { state: 'invalid', digest: null, discounted: [], invalidBecause: `the package is ${pkg.state}` };
  }
  const digest = await packageDigest(files);
  if (!digest) return { state: 'invalid', digest: null, discounted: [], invalidBecause: 'the package has no readable manifest' };

  const ownerFp = await keyFingerprint(reg.ownerKey);
  const fp = (k: string) => keyFingerprint(k).catch(() => '');
  const publisherFps = new Set([pkg.fingerprint!, ...pkg.earlierKeys.map((k) => k.fingerprint)].filter(Boolean));

  // Appointments in force, by reviewer fingerprint, with the log position they took effect.
  const appointed = new Map<string, { seq: number; name: string; declared: Set<string> }>();
  const revoked = new Set<string>();
  for (const e of reg.entries) {
    const r = e.record;
    if ((r.kind === 'appointment' || r.kind === 'revocation') && (await fp(r.signer)) !== ownerFp) continue; // only the owner appoints or revokes
    if (r.kind === 'appointment') {
      const declared = new Set(await Promise.all(r.alsoPublishesWith.map(fp)));
      appointed.set(await fp(r.reviewerKey), { seq: e.seq, name: r.reviewerName, declared });
    } else if (r.kind === 'revocation') {
      revoked.add(await fp(r.reviewerKey));
    }
  }
  /*
   * Who may act at a position in the log. A RESTRICTIVE action (suspend, take down, refuse a key) counts
   * when its signer was the owner or an appointed reviewer at that point, even if revoked later: a
   * revocation must never quietly put back what a reviewer took down. A PERMISSIVE action (reinstate)
   * needs a signer still trusted now.
   */
  const mayAct = async (signer: string, seq: number, permissive: boolean) => {
    const s = await fp(signer);
    if (s === ownerFp) return true;
    const appt = appointed.get(s);
    if (!appt || appt.seq > seq) return false;
    return permissive ? !revoked.has(s) : true;
  };

  const discounted: Discounted[] = [];
  let decided: ListingStatus['review'];
  let action: ListingStatus['action'];
  let state: ListingState = 'pending';

  for (const e of reg.entries) {
    const r = e.record;
    if (r.kind === 'key-refusal' && publisherFps.has(await fp(r.publisherKey)) && (await mayAct(r.signer, e.seq, false))) {
      action = { seq: e.seq, what: 'publisher key refused', reason: r.reason };
      state = 'publisher-refused';
      continue;
    }
    if (state === 'publisher-refused' || state === 'taken-down') continue;
    if (r.kind === 'review' && r.packageDigest === digest) {
      const reviewer = await fp(r.signer);
      const appt = appointed.get(reviewer);
      if (!appt || appt.seq > e.seq) { discounted.push({ kind: 'not-appointed', seq: e.seq }); continue; }
      if (revoked.has(reviewer)) { discounted.push({ kind: 'revoked', seq: e.seq }); continue; }
      if (!publisherFps.has(await fp(r.publisherKey))) { discounted.push({ kind: 'publisher-mismatch', seq: e.seq }); continue; }
      if (publisherFps.has(reviewer) || [...publisherFps].some((p) => appt.declared.has(p))) {
        discounted.push({ kind: 'self-review', seq: e.seq });
        continue;
      }
      decided = { seq: e.seq, reviewerName: appt.name, reviewerFingerprint: reviewer, verdict: r.verdict, reason: r.reason, policyVersion: r.policyVersion };
      state = r.verdict === 'listed' ? 'listed' : 'refused';
      action = undefined;
    } else if (r.kind === 'action' && r.packageDigest === digest && (await mayAct(r.signer, e.seq, r.action === 'reinstate'))) {
      if (r.action === 'takedown') { state = 'taken-down'; action = { seq: e.seq, what: 'taken down', reason: r.reason }; }
      else if (r.action === 'suspend' && state === 'listed') { state = 'suspended'; action = { seq: e.seq, what: 'suspended', reason: r.reason }; }
      else if (r.action === 'reinstate' && state === 'suspended') { state = 'listed'; action = undefined; }
    }
  }
  return { state, digest, review: decided, action, discounted };
}

// ── Turtle ────────────────────────────────────────────────────────────────────────────────────

const P_OWNER = `${KPRED}registry-owner-key`;
const P_SEQ = `${KPRED}registry-seq`;
const P_PREV = `${KPRED}registry-previous-hash`;
const P_HASH = `${KPRED}registry-entry-hash`;
const P_RECORD = `${KPRED}registry-record`;
const T_ENTRY = `${KTYPE}RegistryLogEntry`;
const T_REGISTRY = `${KTYPE}Registry`;

export function registryToTurtle(reg: Registry): Promise<string> {
  const { namedNode: nn, literal: lit, quad } = DataFactory;
  const quads: Quad[] = [quad(nn(REGISTRY), nn(RDF_TYPE), nn(T_REGISTRY)), quad(nn(REGISTRY), nn(P_OWNER), lit(reg.ownerKey))];
  for (const e of reg.entries) {
    const s = nn(`${ENTRY}${e.seq}`);
    quads.push(
      quad(s, nn(RDF_TYPE), nn(T_ENTRY)),
      quad(s, nn(P_SEQ), lit(String(e.seq), nn(`${XSD}integer`))),
      quad(s, nn(P_PREV), lit(e.prev)),
      quad(s, nn(P_HASH), lit(e.hash)),
      quad(s, nn(P_RECORD), nn(`${REC}${e.record.id}`)),
      ...withSignature(e.record),
    );
  }
  const writer = new Writer({ prefixes: { kpred: KPRED, ktype: KTYPE, xsd: XSD } });
  writer.addQuads(quads);
  return new Promise((resolve, reject) => writer.end((err: Error | null, out: string) => err ? reject(err) : resolve(
    '# Reckons.AI registry decisions (F217.2): signed records in a hash-chained log. Editing, deleting or\n' +
    '# reordering an entry is detected; only the registry owner appoints and revokes reviewers.\n' + out,
  )));
}

/** Read a registry back. Throws on a file that is not one; verifyLog then says whether it is whole. */
export function registryFromTurtle(text: string): Registry {
  const quads: Quad[] = new Parser({ format: 'text/turtle' }).parse(text);
  const val = (s: string, p: string): string[] =>
    quads.filter((q) => q.subject.value === s && q.predicate.value === p).map((q) => q.object.value);
  const ownerKey = val(REGISTRY, P_OWNER)[0];
  if (!ownerKey) throw new Error('not a registry: no owner key');
  const kindOf = new Map(Object.entries(TYPE).map(([k, t]) => [t, k as RecordKind]));
  const entries: LogEntry[] = [];
  for (const s of new Set(quads.filter((q) => q.predicate.value === RDF_TYPE && q.object.value === T_ENTRY).map((q) => q.subject.value))) {
    const recIri = val(s, P_RECORD)[0];
    const kind = kindOf.get(val(recIri, RDF_TYPE)[0] ?? '');
    if (!recIri || !kind) throw new Error(`registry entry ${s} has no readable record`);
    const rec: Record<string, unknown> = {
      kind, id: recIri.slice(REC.length), at: val(recIri, P_AT)[0], signer: val(recIri, P_SIGNER)[0], signature: val(recIri, P_SIGNATURE)[0],
    };
    for (const field of FIELDS[kind]) {
      const vs = val(recIri, pred(field));
      rec[field] = field === 'alsoPublishesWith' ? vs.sort() : vs[0];
    }
    entries.push({ seq: Number(val(s, P_SEQ)[0]), prev: val(s, P_PREV)[0], hash: val(s, P_HASH)[0], record: rec as RegistryRecord });
  }
  entries.sort((a, b) => a.seq - b.seq);
  return { ownerKey, entries };
}
