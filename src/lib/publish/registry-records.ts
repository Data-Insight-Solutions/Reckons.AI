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
 *   3. the owner or an appointed reviewer may SUSPEND or TAKE DOWN a listing and REFUSE a publisher
 *      key; only the owner REINSTATES a suspended listing.
 *
 * A package is LISTED only when: F217.1 finds it intact; a review of exactly its digest says 'listed';
 * that reviewer's appointment is signed by the owner, comes earlier in the log, and is not revoked;
 * the reviewer is not the publisher; no suspension holds it; nothing took it down; and the
 * publisher's key is not refused. Anything else is reported with the reason.
 *
 * BOTH SIDES ATTEST (Matt, 2026-12-30). The sharer's sentence is signed inside the package, the
 * reviewer's inside the review, each naming the policy version. A review counts only when both are
 * there and name the same version. Everyone who shared or reviewed is named in the status.
 *
 * WHAT THIS DOES NOT PROVE, said where it is decided: a key is not a person. Separation is checked
 * between KEYS (the reviewer's key, the keys their appointment declares, the publisher's key and its
 * handover chain). That the declared keys are all of a person's keys is what the owner attests by
 * signing the appointment; a reviewer who publishes with an undeclared key defeats the check.
 *
 * DELIBERATELY CONSERVATIVE.
 * - A revoked reviewer's co-signatures all stop counting, earlier ones too, because the usual reason
 *   to revoke is a key that can no longer be trusted; those packages need a new review.
 * - A suspension or takedown a reviewer made BEFORE their revocation still holds (a revocation must
 *   never quietly put back what a reviewer took down); one made AFTER it does not count.
 * - A revoked key stays revoked: a person who returns is appointed with a new key.
 * - A suspension holds whatever happens to reviews; only the owner's reinstatement lifts it. A
 *   takedown is final for that digest.
 *
 * THE LOG, and exactly what it detects. Every record signs its registry's id, its own position and
 * the hash of the entry before it, and each entry's hash covers the signed record. So editing,
 * deleting or reordering an entry breaks a signature that only that entry's signer could remake,
 * and a record cannot be carried from one registry into another (an idea from nano-ontology, starred
 * by Matt on 2026-12-02, made signer-bound here). What a file CANNOT show on its own is that its
 * newest entries were cut off: a shortened log is still a whole log. Truncation is detected only
 * against a head (position and hash) pinned from outside the file, which listingStatus accepts.
 * Order in the log, not a record's own timestamp, decides what came first: timestamps are claims.
 */
import { DataFactory, Parser, Writer } from 'n3';
import type { Quad } from '@rdfjs/types';
import {
  attestation, keyFingerprint, packageDigest, sha256Hex, signBytes, signedBytes, verifyBytes, verifyPackage, canonicalLine,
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

/** Fields every record signs. `registry`, `seq` and `prev` bind it to one place in one log. */
type Base = { id: string; at: string; signer: string; registry: string; seq: number; prev: string; signature: string };
export type Appointment = Base & { kind: 'appointment'; reviewerKey: string; reviewerName: string; alsoPublishesWith: string[] };
export type Revocation = Base & { kind: 'revocation'; reviewerKey: string; reason: string };
export type Review = Base & {
  kind: 'review'; packageDigest: string; publisherKey: string; verdict: 'listed' | 'refused';
  reason: string; policyVersion: string; autoChecks: string;
  /** The reviewer's sentence (package-manifest.ts). Missing on reviews made before 2026-12-30, which no longer count. */
  attestation?: string;
};
export type ListingAction = Base & { kind: 'action'; packageDigest: string; action: 'suspend' | 'reinstate' | 'takedown'; reason: string };
export type KeyRefusal = Base & { kind: 'key-refusal'; publisherKey: string; reason: string };
export type RegistryRecord = Appointment | Revocation | Review | ListingAction | KeyRefusal;

/** What a caller supplies to sign a record: everything but the fields the signing fills in. */
type BodyOf<R> = R extends RegistryRecord ? Omit<R, keyof Base> : never;
export type RecordBody = BodyOf<RegistryRecord>;

export type LogEntry = { hash: string; record: RegistryRecord };
export type Registry = { id: string; ownerKey: string; entries: LogEntry[] };
/** A position and hash a verifier got from outside the file, so a cut-off log shows. */
export type PinnedHead = { seq: number; hash: string };

// ── Canonical facts and signatures ────────────────────────────────────────────────────────────

/** Each kind signs under its own domain, so a signature for one kind can never be replayed as another. */
const domain = (kind: RecordKind) => `reckons-registry-${kind}-v2`;

const TYPE: Record<RecordKind, string> = {
  appointment: `${KTYPE}RegistryAppointment`,
  revocation: `${KTYPE}RegistryRevocation`,
  review: `${KTYPE}RegistryReview`,
  action: `${KTYPE}RegistryAction`,
  'key-refusal': `${KTYPE}RegistryKeyRefusal`,
};

/** The record's own fields, in the order they are read back. Multi-valued fields are arrays. */
const FIELDS: Record<RecordKind, readonly string[]> = {
  appointment: ['reviewerKey', 'reviewerName', 'alsoPublishesWith'],
  revocation: ['reviewerKey', 'reason'],
  review: ['packageDigest', 'publisherKey', 'verdict', 'reason', 'policyVersion', 'autoChecks', 'attestation'],
  action: ['packageDigest', 'action', 'reason'],
  'key-refusal': ['publisherKey', 'reason'],
};
const pred = (field: string) => `${KPRED}registry-${field.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
const P_AT = `${KPRED}registry-at`;
const P_SIGNER = `${KPRED}registry-signer`;
const P_IN = `${KPRED}registry-in`;
const P_SEQ = `${KPRED}registry-seq`;
const P_PREV = `${KPRED}registry-previous-hash`;
const P_SIGNATURE = `${KPRED}registry-signature`;

const ID_OK = /^[A-Za-z0-9-]+$/;

/** The record's facts without its signature: exactly what the signature covers. */
function recordQuads(r: Omit<RegistryRecord, 'signature'>): Quad[] {
  const { namedNode: nn, literal: lit, quad } = DataFactory;
  if (!ID_OK.test(r.id)) throw new Error(`unusable record id ${JSON.stringify(r.id)}`);
  if (!ID_OK.test(r.registry)) throw new Error(`unusable registry id ${JSON.stringify(r.registry)}`);
  if (!Number.isSafeInteger(r.seq) || r.seq < 1) throw new Error(`unusable position ${r.seq}`);
  const s = nn(`${REC}${r.id}`);
  const out: Quad[] = [
    quad(s, nn(RDF_TYPE), nn(TYPE[r.kind])),
    quad(s, nn(P_AT), lit(r.at, nn(`${XSD}dateTime`))),
    quad(s, nn(P_SIGNER), lit(r.signer)),
    quad(s, nn(P_IN), lit(r.registry)),
    quad(s, nn(P_SEQ), lit(String(r.seq), nn(`${XSD}integer`))),
    quad(s, nn(P_PREV), lit(r.prev)),
  ];
  for (const field of FIELDS[r.kind]) {
    const v = (r as unknown as Record<string, string | string[]>)[field];
    if (v === undefined) continue;
    for (const one of Array.isArray(v) ? v : [v]) out.push(quad(s, nn(pred(field)), lit(String(one))));
  }
  return out;
}

const withSignature = (r: RegistryRecord): Quad[] => {
  const { namedNode: nn, literal: lit, quad } = DataFactory;
  return [...recordQuads(r), quad(nn(`${REC}${r.id}`), nn(P_SIGNATURE), lit(r.signature))];
};

const head = (reg: Registry) => reg.entries[reg.entries.length - 1];

/**
 * Sign a record for the NEXT position in this registry. The signer is the key's public half, and the
 * registry id, position and previous hash are taken from the registry: nothing else is trusted from
 * the caller. A record signed for one position can only be appended at that position.
 */
export async function signRecord(
  key: SigningKey, reg: Registry, body: RecordBody, now = new Date(), id: string = crypto.randomUUID(),
): Promise<RegistryRecord> {
  const last = head(reg);
  const unsigned = {
    ...body, id, at: now.toISOString(), signer: key.publicKey,
    registry: reg.id, seq: reg.entries.length + 1, prev: last ? last.hash : GENESIS,
  } as Omit<RegistryRecord, 'signature'>;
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

async function entryHash(r: RegistryRecord): Promise<string> {
  const lines = [...new Set(withSignature(r).map(canonicalLine))].sort().join('\n');
  return 'sha256:' + (await sha256Hex(new TextEncoder().encode(`reckons-registry-log-v2\n${lines}\n`)));
}

export function emptyRegistry(ownerKey: string, id: string = crypto.randomUUID()): Registry {
  if (!ID_OK.test(id)) throw new Error(`unusable registry id ${JSON.stringify(id)}`);
  return { id, ownerKey, entries: [] };
}

/** A new registry with the record appended. The input is not changed. Refuses a record signed for another place. */
export async function append(reg: Registry, record: RegistryRecord): Promise<Registry> {
  const last = head(reg);
  if (record.registry !== reg.id) throw new Error('this record was signed for another registry');
  if (record.seq !== reg.entries.length + 1 || record.prev !== (last ? last.hash : GENESIS)) {
    throw new Error('this record was signed for another position in the log');
  }
  return { ...reg, entries: [...reg.entries, { hash: await entryHash(record), record }] };
}

/** The current head, to pin elsewhere so a later cut-off shows. */
export function headOf(reg: Registry): PinnedHead {
  const last = head(reg);
  return last ? { seq: last.record.seq, hash: last.hash } : { seq: 0, hash: GENESIS };
}

export type LogProblem =
  | { kind: 'registry'; seq: number }
  | { kind: 'position'; seq: number }
  | { kind: 'link'; seq: number }
  | { kind: 'hash'; seq: number }
  | { kind: 'signature'; seq: number }
  | { kind: 'truncated'; seq: number };

/**
 * Every entry in its place, linked, hashed and signed as written. An empty list means the log is
 * whole AS FAR AS THE FILE CAN SHOW; pass a head pinned from outside to detect a cut-off end.
 */
export async function verifyLog(reg: Registry, pinned?: PinnedHead): Promise<LogProblem[]> {
  const problems: LogProblem[] = [];
  let prev = GENESIS;
  for (let i = 0; i < reg.entries.length; i++) {
    const { record: r, hash } = reg.entries[i];
    const seq = i + 1;
    if (r.registry !== reg.id) problems.push({ kind: 'registry', seq });
    if (r.seq !== seq) problems.push({ kind: 'position', seq });
    if (r.prev !== prev) problems.push({ kind: 'link', seq });
    if (hash !== (await entryHash(r))) problems.push({ kind: 'hash', seq });
    if (!(await verifyRecord(r))) problems.push({ kind: 'signature', seq });
    prev = hash;
  }
  if (pinned && pinned.seq > 0) {
    const at = reg.entries[pinned.seq - 1];
    if (!at || at.hash !== pinned.hash) problems.push({ kind: 'truncated', seq: pinned.seq });
  }
  return problems;
}

// ── Deciding a listing ────────────────────────────────────────────────────────────────────────

export type ListingState =
  /** Intact, co-signed 'listed' by an appointed reviewer who is not the publisher, and nothing holds it. */
  | 'listed'
  /** An appointed reviewer read it and refused it. */
  | 'refused'
  /** No co-signature that counts: not reviewed yet, or every review was discounted (see `discounted`). */
  | 'pending'
  /** A suspension holds it, whatever its review says, until the owner reinstates it. */
  | 'suspended'
  | 'taken-down'
  /** The publisher's key is refused by the registry. */
  | 'publisher-refused'
  /** The package fails F217.1, the log is not whole, or the registry is not the trusted one. */
  | 'invalid';

export type Discounted =
  | { kind: 'not-appointed'; seq: number }
  | { kind: 'revoked'; seq: number }
  | { kind: 'self-review'; seq: number }
  | { kind: 'publisher-mismatch'; seq: number }
  /** The package carries no sharer's attestation. */
  | { kind: 'sharer-not-attested'; seq: number }
  /** The reviewer did not attest, or attested to another version of the policy than the sharer. */
  | { kind: 'reviewer-not-attested'; seq: number }
  /** An action whose signer had no standing to take it at that point in the log. */
  | { kind: 'no-standing'; seq: number };

/** Someone who stands behind a listing. The name is what they gave or were appointed under; the key is what is proved (C13). */
export type Person = { role: 'sharer' | 'reviewer'; name: string; fingerprint: string; policy: string; verdict?: 'listed' | 'refused' };

export type ListingStatus = {
  state: ListingState;
  digest: string | null;
  /** The review that decided it, when one did. */
  review?: { seq: number; reviewerName: string; reviewerFingerprint: string; verdict: 'listed' | 'refused'; reason: string; policyVersion: string };
  /** The suspension, takedown or key refusal that holds it, when one does. */
  action?: { seq: number; what: string; reason: string };
  /** The sharer, then every reviewer whose review counted, in order. */
  people: Person[];
  /** Reviews and actions about this package that did not count, and why. */
  discounted: Discounted[];
  /** Why the package, the log or the registry is invalid, when it is. */
  invalidBecause?: string;
};

/**
 * What the verifier trusts, ALL OF IT FROM OUTSIDE THE REGISTRY FILE: the app's configuration or the
 * person checking. A registry file names its own owner and id, and a file is only bytes; trusting
 * those would let anyone write a registry that appoints themselves, or pass off one registry as
 * another with the same owner key.
 */
export type Trusted = { ownerKey: string; registryId?: string; head?: PinnedHead };

/**
 * Whether a package is listed in this registry, and why. Never throws on bad input; it reports it.
 * `files` are the package's files as extracted from its zip.
 */
export async function listingStatus(reg: Registry, files: Record<string, Uint8Array>, trusted: Trusted): Promise<ListingStatus> {
  const invalid = (why: string): ListingStatus => ({ state: 'invalid', digest: null, people: [], discounted: [], invalidBecause: why });
  if (reg.ownerKey !== trusted.ownerKey) return invalid('the registry names a different owner key than the one trusted');
  if (trusted.registryId !== undefined && reg.id !== trusted.registryId) return invalid('this is not the registry that is trusted');
  const logProblems = await verifyLog(reg, trusted.head);
  if (logProblems.length > 0) return invalid(`the registry log is not whole (${logProblems.map((p) => `${p.kind} at entry ${p.seq}`).join(', ')})`);
  const pkg = await verifyPackage(files);
  if (pkg.state !== 'intact') return invalid(`the package is ${pkg.state}`);
  const digest = await packageDigest(files);
  if (!digest) return invalid('the package has no readable manifest');

  const ownerFp = await keyFingerprint(reg.ownerKey);
  const fp = (k: string) => keyFingerprint(k).catch(() => '');
  const publisherFps = new Set([pkg.fingerprint!, ...pkg.earlierKeys.map((k) => k.fingerprint)].filter(Boolean));

  // Appointments by reviewer fingerprint: where each took effect, and where (if ever) it was revoked.
  const appointed = new Map<string, { seq: number; name: string; declared: Set<string>; revokedAt?: number }>();
  for (const { record: r } of reg.entries) {
    if ((r.kind === 'appointment' || r.kind === 'revocation') && (await fp(r.signer)) !== ownerFp) continue; // only the owner appoints or revokes
    if (r.kind === 'appointment') {
      const key = await fp(r.reviewerKey);
      if (!appointed.has(key)) appointed.set(key, { seq: r.seq, name: r.reviewerName, declared: new Set(await Promise.all(r.alsoPublishesWith.map(fp))) });
    } else if (r.kind === 'revocation') {
      const a = appointed.get(await fp(r.reviewerKey));
      if (a && a.revokedAt === undefined && a.seq < r.seq) a.revokedAt = r.seq;
    }
  }
  /** Owner, or a reviewer appointed before `seq` and not yet revoked at `seq`. */
  const standing = async (signer: string, seq: number): Promise<boolean> => {
    const s = await fp(signer);
    if (s === ownerFp) return true;
    const a = appointed.get(s);
    return !!a && a.seq < seq && (a.revokedAt === undefined || a.revokedAt > seq);
  };

  const discounted: Discounted[] = [];
  const people: Person[] = pkg.attested ? [{ role: 'sharer', name: pkg.attested.name, fingerprint: pkg.fingerprint!, policy: pkg.attested.policy }] : [];
  let review: ListingStatus['review'];
  let suspension: ListingStatus['action'];
  let takedown: ListingStatus['action'];
  let refusal: ListingStatus['action'];

  for (const { record: r } of reg.entries) {
    if (r.kind === 'key-refusal' && publisherFps.has(await fp(r.publisherKey))) {
      if (await standing(r.signer, r.seq)) refusal ??= { seq: r.seq, what: 'publisher key refused', reason: r.reason };
      else discounted.push({ kind: 'no-standing', seq: r.seq });
    } else if (r.kind === 'review' && r.packageDigest === digest) {
      const reviewer = await fp(r.signer);
      const a = appointed.get(reviewer);
      if (!a || a.seq > r.seq) { discounted.push({ kind: 'not-appointed', seq: r.seq }); continue; }
      if (a.revokedAt !== undefined) { discounted.push({ kind: 'revoked', seq: r.seq }); continue; }
      if (!publisherFps.has(await fp(r.publisherKey))) { discounted.push({ kind: 'publisher-mismatch', seq: r.seq }); continue; }
      if (publisherFps.has(reviewer) || [...publisherFps].some((p) => a.declared.has(p))) { discounted.push({ kind: 'self-review', seq: r.seq }); continue; }
      if (!pkg.attested) { discounted.push({ kind: 'sharer-not-attested', seq: r.seq }); continue; }
      if (r.policyVersion !== pkg.attested.policy || r.attestation !== attestation('reviewer', r.policyVersion)) { discounted.push({ kind: 'reviewer-not-attested', seq: r.seq }); continue; }
      const again = people.findIndex((p) => p.role === 'reviewer' && p.fingerprint === reviewer), person: Person = { role: 'reviewer', name: a.name, fingerprint: reviewer, policy: r.policyVersion, verdict: r.verdict };
      if (again < 0) people.push(person); else people[again] = person;
      review = { seq: r.seq, reviewerName: a.name, reviewerFingerprint: reviewer, verdict: r.verdict, reason: r.reason, policyVersion: r.policyVersion };
    } else if (r.kind === 'action' && r.packageDigest === digest) {
      const owner = (await fp(r.signer)) === ownerFp;
      if (r.action === 'reinstate' ? !owner : !(await standing(r.signer, r.seq))) { discounted.push({ kind: 'no-standing', seq: r.seq }); continue; }
      if (r.action === 'takedown') takedown ??= { seq: r.seq, what: 'taken down', reason: r.reason };
      else if (r.action === 'suspend') suspension = { seq: r.seq, what: 'suspended', reason: r.reason };
      else suspension = undefined; // the owner's reinstatement lifts a suspension, and only that
    }
  }

  const state: ListingState =
    takedown ? 'taken-down'
    : refusal ? 'publisher-refused'
    : suspension ? 'suspended'
    : review ? (review.verdict === 'listed' ? 'listed' : 'refused')
    : 'pending';
  return { state, digest, review, action: takedown ?? refusal ?? suspension, people, discounted };
}

// ── Turtle ────────────────────────────────────────────────────────────────────────────────────

const P_OWNER = `${KPRED}registry-owner-key`;
const P_ID = `${KPRED}registry-id`;
const P_HASH = `${KPRED}registry-entry-hash`;
const P_RECORD = `${KPRED}registry-record`;
const T_ENTRY = `${KTYPE}RegistryLogEntry`;
const T_REGISTRY = `${KTYPE}Registry`;

export function registryToTurtle(reg: Registry): Promise<string> {
  const { namedNode: nn, literal: lit, quad } = DataFactory;
  const quads: Quad[] = [
    quad(nn(REGISTRY), nn(RDF_TYPE), nn(T_REGISTRY)),
    quad(nn(REGISTRY), nn(P_ID), lit(reg.id)),
    quad(nn(REGISTRY), nn(P_OWNER), lit(reg.ownerKey)),
  ];
  reg.entries.forEach((e, i) => {
    const s = nn(`${ENTRY}${i + 1}`);
    quads.push(
      quad(s, nn(RDF_TYPE), nn(T_ENTRY)),
      quad(s, nn(P_HASH), lit(e.hash)),
      quad(s, nn(P_RECORD), nn(`${REC}${e.record.id}`)),
      ...withSignature(e.record),
    );
  });
  const writer = new Writer({ prefixes: { kpred: KPRED, ktype: KTYPE, xsd: XSD } });
  writer.addQuads(quads);
  return new Promise((resolve, reject) => writer.end((err: Error | null, out: string) => err ? reject(err) : resolve(
    '# Reckons.AI registry decisions (F217.2): signed records in a hash-chained log. Each record signs its\n' +
    '# registry, its position and the previous hash; only the registry owner appoints and revokes reviewers.\n' + out,
  )));
}

/** Read a registry back. Throws on a file that is not one; verifyLog then says whether it is whole. */
export function registryFromTurtle(text: string): Registry {
  const quads: Quad[] = new Parser({ format: 'text/turtle' }).parse(text);
  const val = (s: string, p: string): string[] =>
    quads.filter((q) => q.subject.value === s && q.predicate.value === p).map((q) => q.object.value);
  const ownerKey = val(REGISTRY, P_OWNER)[0];
  const id = val(REGISTRY, P_ID)[0];
  if (!ownerKey || !id) throw new Error('not a registry: no owner key or id');
  const kindOf = new Map(Object.entries(TYPE).map(([k, t]) => [t, k as RecordKind]));
  const entries: LogEntry[] = [];
  for (const s of new Set(quads.filter((q) => q.predicate.value === RDF_TYPE && q.object.value === T_ENTRY).map((q) => q.subject.value))) {
    const recIri = val(s, P_RECORD)[0];
    const kind = kindOf.get(val(recIri, RDF_TYPE)[0] ?? '');
    if (!recIri || !kind) throw new Error(`registry entry ${s} has no readable record`);
    const rec: Record<string, unknown> = {
      kind, id: recIri.slice(REC.length), at: val(recIri, P_AT)[0], signer: val(recIri, P_SIGNER)[0],
      registry: val(recIri, P_IN)[0], seq: Number(val(recIri, P_SEQ)[0]), prev: val(recIri, P_PREV)[0],
      signature: val(recIri, P_SIGNATURE)[0],
    };
    for (const field of FIELDS[kind]) {
      const vs = val(recIri, pred(field));
      if (field === 'attestation' && vs.length === 0) continue;
      rec[field] = field === 'alsoPublishesWith' ? vs.sort() : vs[0];
    }
    entries.push({ hash: val(s, P_HASH)[0], record: rec as RegistryRecord });
  }
  // The file's own order means nothing: entries are placed by the position their record SIGNED.
  entries.sort((a, b) => a.record.seq - b.record.seq);
  return { id, ownerKey, entries };
}
