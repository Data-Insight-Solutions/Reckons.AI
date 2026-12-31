/**
 * F217.1 — the signed package manifest: who made this package,
 * when, and exactly which bytes.
 *
 * A package (the zip made on /kb) carries one extra file, `manifest.ttl`.
 * It states the publisher's public key, the time, and a SHA-256 for every other file in the package,
 * and one more fact, the Ed25519 signature over all the others. Everything runs in the browser
 * through WebCrypto; nothing is sent anywhere.
 *
 * WHY TURTLE AND NOT JSON. Matt, 2026-12-01: "why not hash / sign within a .ttl, whats special about
 * a manifest.json?" Nothing is, so the manifest is Turtle like everything else the app writes. A
 * separate file is still needed because the binary files (images, models) cannot carry a signature
 * inside themselves.
 *
 * WHAT IS SIGNED. The manifest's facts, each written as one canonical N-Triples line, sorted, with
 * the signature fact itself left out. Because the verifier parses the manifest and rebuilds those
 * lines, re-indenting or reordering manifest.ttl does not break the signature; changing a fact does.
 * Every resource in the manifest has an IRI (none is anonymous), so this fixed form needs no
 * canonicalization library. The data files are hashed byte for byte: a .ttl file re-saved after
 * signing shows as altered, even if it means the same thing. That is the strict reading of
 * "exactly which bytes".
 *
 * WHAT A SIGNATURE PROVES, said where it is used: that whoever holds this key made the package. It
 * does not prove who that is. Until a key is bound to a person (F217.2 onward), the app says
 * "signed by key ab12 cd34 …", never a name (the F217 constraint in the roadmap).
 *
 * KEY HANDOVER. Matt, 2026-12-01 ("Backup file + handover"): to move to a new key, the old key signs
 * a handover naming the new one. A manifest carries the handovers that lead to its key, so a person
 * who knew the old key can see the new one was endorsed by it.
 */
import { DataFactory, Parser, Util, Writer } from 'n3';
import type { Quad, Term } from '@rdfjs/types';

export const MANIFEST_PATH = 'manifest.ttl';

const KPRED = 'urn:kbase:predicate/';
const KTYPE = 'urn:kbase:type/';
const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const XSD = 'http://www.w3.org/2001/XMLSchema#';
const XSD_STRING = `${XSD}string`;

export const P = {
  publisherKey: `${KPRED}publisher-key`,
  signedAt: `${KPRED}signed-at`,
  hasFile: `${KPRED}has-file`,
  filePath: `${KPRED}file-path`,
  contentHash: `${KPRED}content-hash`,
  byteSize: `${KPRED}byte-size`,
  manifestVersion: `${KPRED}manifest-version`,
  signature: `${KPRED}signature`,
  handedOverTo: `${KPRED}handed-over-to`,
  handoverSignature: `${KPRED}handover-signature`,
  sharerName: `${KPRED}sharer-name`,
  attestation: `${KPRED}policy-attestation`,
  attestedPolicy: `${KPRED}attested-policy`,
} as const;

export const T = {
  manifest: `${KTYPE}PackageManifest`,
  file: `${KTYPE}PackageFile`,
  handover: `${KTYPE}KeyHandover`,
} as const;

/** Separate prefixes, so a handover signature can never be replayed as a manifest signature. */
const MANIFEST_DOMAIN = 'reckons-package-manifest-v1';
const HANDOVER_DOMAIN = 'reckons-key-handover-v1';
const ED25519 = { name: 'Ed25519' } as const;
/** The content policy people attest to today. It is a draft until its legal review (policy clause C14). */
export const CONTENT_POLICY = 'content policy draft 2026-12-30';
/**
 * What a person puts their name to, word for word, so the signed record holds the sentence itself.
 * MATT, 2026-12-30: "at minimum one other person needs to review and both sharer, and reviewers need to attest to content policy."
 */
/** First and last name at least, so a sharer can be traced (Matt, 2026-12-30). It cannot tell a true name from an invented one. */
export const isFullName = (name: string): boolean => name.trim().length <= 120 && name.trim().split(/\s+/).filter((w) => /\p{L}/u.test(w)).length >= 2;
export const attestation = (role: 'sharer' | 'reviewer', policy: string): string => role === 'sharer'
  ? `I have read the ${policy}. What I publish here keeps to it, and I have the right to publish it.`
  : `I have read this package and the ${policy}. My verdict follows that policy, and I did not make or publish this package.`;

/** A handover chain longer than this is refused rather than walked. */
const MAX_HANDOVERS = 32;

// ── Encoding helpers ──────────────────────────────────────────────────────────────────────────

export function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(s: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new Error('not base64url');
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');

/** WebCrypto wants a plain ArrayBuffer-backed view; fflate and TextEncoder hand back Uint8Array. */
const buf = (bytes: Uint8Array): Uint8Array<ArrayBuffer> => new Uint8Array(bytes);

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', buf(bytes))));
}

/** The full fingerprint of a public key: SHA-256 of its 32 raw bytes, in hex. */
export async function keyFingerprint(publicKey: string): Promise<string> {
  return sha256Hex(fromBase64Url(publicKey));
}

/** The short form people read and compare: the first 16 hex digits in groups of four. */
export function shortFingerprint(fingerprint: string): string {
  return (fingerprint.slice(0, 16).match(/.{1,4}/g) ?? []).join(' ');
}

/** Whether this browser can sign and verify Ed25519 (Chrome 137+, Firefox 129+, Safari 17+). */
export async function ed25519Supported(): Promise<boolean> {
  try {
    if (!globalThis.crypto?.subtle) return false;
    await crypto.subtle.importKey('raw', new Uint8Array(32), ED25519, true, ['verify']);
    return true;
  } catch {
    return false;
  }
}

// ── Canonical lines ───────────────────────────────────────────────────────────────────────────

function escapeLiteral(v: string): string {
  return v.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r');
}

function termLine(t: Term): string {
  if (Util.isNamedNode(t)) {
    if (/[\s<>"{}|^`\\]/.test(t.value)) throw new Error(`unusable IRI in manifest: ${t.value}`);
    return `<${t.value}>`;
  }
  if (Util.isLiteral(t)) {
    const lit = t as Term & { language: string; datatype: { value: string } };
    const base = `"${escapeLiteral(lit.value)}"`;
    if (lit.language) return `${base}@${lit.language.toLowerCase()}`;
    return lit.datatype.value === XSD_STRING ? base : `${base}^^<${lit.datatype.value}>`;
  }
  throw new Error(`a manifest has no ${t.termType}`);
}

/** One fact as one canonical N-Triples line. */
export function canonicalLine(q: Quad): string {
  return `${termLine(q.subject)} ${termLine(q.predicate)} ${termLine(q.object)} .`;
}

/** The bytes a signature covers: a domain line, then the facts' lines, sorted and de-duplicated. */
export function signedBytes(domain: string, quads: Quad[]): Uint8Array {
  const lines = [...new Set(quads.map(canonicalLine))].sort();
  return new TextEncoder().encode(`${domain}\n${lines.join('\n')}\n`);
}

// ── Keys ──────────────────────────────────────────────────────────────────────────────────────

/** A signing key the caller holds: the private half as a CryptoKey, the public half as base64url raw. */
export type SigningKey = { privateKey: CryptoKey; publicKey: string };

export async function generateSigningKey(): Promise<SigningKey & { privateJwk: JsonWebKey }> {
  const pair = (await crypto.subtle.generateKey(ED25519, true, ['sign', 'verify'])) as CryptoKeyPair;
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const privateJwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  return { privateKey: pair.privateKey, publicKey: toBase64Url(raw), privateJwk };
}

export async function importSigningKey(privateJwk: JsonWebKey): Promise<SigningKey> {
  if (privateJwk.kty !== 'OKP' || privateJwk.crv !== 'Ed25519' || !privateJwk.d || !privateJwk.x) {
    throw new Error('not an Ed25519 private key');
  }
  const privateKey = await crypto.subtle.importKey('jwk', privateJwk, ED25519, true, ['sign']);
  return { privateKey, publicKey: privateJwk.x };
}

async function sign(key: CryptoKey, bytes: Uint8Array): Promise<string> {
  return toBase64Url(new Uint8Array(await crypto.subtle.sign(ED25519, key, buf(bytes))));
}

async function verifySig(publicKey: string, signature: string, bytes: Uint8Array): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey('raw', buf(fromBase64Url(publicKey)), ED25519, false, ['verify']);
    return await crypto.subtle.verify(ED25519, key, buf(fromBase64Url(signature)), buf(bytes));
  } catch {
    return false;
  }
}

/** Sign bytes with a held key (the F217.2 registry records sign with this, under their own domains). */
export function signBytes(key: SigningKey, bytes: Uint8Array): Promise<string> {
  return sign(key.privateKey, bytes);
}

/** Verify a signature over bytes; false for any malformed key or signature, never a throw. */
export function verifyBytes(publicKey: string, signature: string, bytes: Uint8Array): Promise<boolean> {
  return verifySig(publicKey, signature, bytes);
}

// ── Handovers ─────────────────────────────────────────────────────────────────────────────────

/** The old key's signed statement that the new key now speaks for the same publisher. */
export type Handover = { from: string; to: string; at: string; signature: string };

async function handoverQuads(h: Omit<Handover, 'signature'>): Promise<Quad[]> {
  const { namedNode: nn, literal: lit, quad } = DataFactory;
  const s = nn(`urn:reckons:key/${await keyFingerprint(h.from)}`);
  return [
    quad(s, nn(RDF_TYPE), nn(T.handover)),
    quad(s, nn(P.publisherKey), lit(h.from)),
    quad(s, nn(P.handedOverTo), lit(h.to)),
    quad(s, nn(P.signedAt), lit(h.at, nn(`${XSD}dateTime`))),
  ];
}

/** The old key signs that the new key replaces it. */
export async function createHandover(oldKey: SigningKey, newPublicKey: string, now = new Date()): Promise<Handover> {
  const body = { from: oldKey.publicKey, to: newPublicKey, at: now.toISOString() };
  return { ...body, signature: await sign(oldKey.privateKey, signedBytes(HANDOVER_DOMAIN, await handoverQuads(body))) };
}

export async function verifyHandover(h: Handover): Promise<boolean> {
  return verifySig(h.from, h.signature, signedBytes(HANDOVER_DOMAIN, await handoverQuads(h)));
}

// ── Signing ───────────────────────────────────────────────────────────────────────────────────

export type SignOptions = {
  now?: Date;
  /** The manifest's own id; random when omitted. */
  id?: string;
  /** Handovers that lead to the signing key, oldest first. */
  handovers?: Handover[];
  /** The sharer's name as they give it, and the policy they attest to. A registry needs both; a package sent straight to a person does not. */
  attest?: { name: string; policy: string };
};

/** Paths a package may hold: relative, forward slashes, no "." or ".." segments. */
function usablePath(path: string): boolean {
  return path.length > 0 && !path.startsWith('/') && !path.includes('\\') &&
    path.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..');
}

/** The package's data files: everything but the manifest, and no folder entries. */
function dataFiles(files: Record<string, Uint8Array>): [string, Uint8Array][] {
  return Object.entries(files).filter(([path]) => path !== MANIFEST_PATH && !path.endsWith('/'));
}

/**
 * Sign a package: return its files with `manifest.ttl` added. The input is not changed.
 * Refuses a package that already has a manifest (sign once, when the package is made).
 */
export async function signPackage(
  files: Record<string, Uint8Array>,
  key: SigningKey,
  opts: SignOptions = {},
): Promise<Record<string, Uint8Array>> {
  if (MANIFEST_PATH in files) throw new Error('this package already has a manifest');
  const { namedNode: nn, literal: lit, quad } = DataFactory;
  const id = opts.id ?? crypto.randomUUID();
  const m = nn(`urn:reckons:package/${id}`);
  const quads: Quad[] = [
    quad(m, nn(RDF_TYPE), nn(T.manifest)),
    quad(m, nn(P.manifestVersion), lit('1')),
    quad(m, nn(P.publisherKey), lit(key.publicKey)),
    quad(m, nn(P.signedAt), lit((opts.now ?? new Date()).toISOString(), nn(`${XSD}dateTime`))),
  ];
  if (opts.attest) {
    const name = opts.attest.name.trim();
    if (!isFullName(name)) throw new Error('an attestation needs the first and last name of the person who gives it');
    quads.push(quad(m, nn(P.sharerName), lit(name)), quad(m, nn(P.attestedPolicy), lit(opts.attest.policy)), quad(m, nn(P.attestation), lit(attestation('sharer', opts.attest.policy))));
  }
  for (const [path, bytes] of dataFiles(files).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (!usablePath(path)) throw new Error(`a package cannot hold the path ${JSON.stringify(path)}`);
    const f = nn(`urn:reckons:package/${id}/file/${encodeURIComponent(path)}`);
    quads.push(
      quad(m, nn(P.hasFile), f),
      quad(f, nn(RDF_TYPE), nn(T.file)),
      quad(f, nn(P.filePath), lit(path)),
      quad(f, nn(P.contentHash), lit(`sha256:${await sha256Hex(bytes)}`)),
      quad(f, nn(P.byteSize), lit(String(bytes.byteLength), nn(`${XSD}integer`))),
    );
  }
  for (const h of opts.handovers ?? []) {
    const hq = await handoverQuads(h);
    quads.push(...hq, quad(hq[0].subject, nn(P.handoverSignature), lit(h.signature)));
  }
  const signature = await sign(key.privateKey, signedBytes(MANIFEST_DOMAIN, quads));
  quads.push(quad(m, nn(P.signature), lit(signature)));
  return { ...files, [MANIFEST_PATH]: new TextEncoder().encode(await writeTurtle(quads)) };
}

function writeTurtle(quads: Quad[]): Promise<string> {
  const writer = new Writer({ prefixes: { kpred: KPRED, ktype: KTYPE, xsd: XSD } });
  writer.addQuads(quads);
  return new Promise((resolve, reject) =>
    writer.end((err: Error | null, out: string) =>
      err ? reject(err) : resolve(
        '# Signed package manifest (Reckons.AI, F217.1). Every other file in this package is listed with its\n' +
        '# SHA-256; kpred:signature is an Ed25519 signature over the other facts. Editing a fact breaks it.\n' + out,
      ),
    ),
  );
}

// ── Verifying ─────────────────────────────────────────────────────────────────────────────────

export type ManifestProblem =
  /** The manifest's facts were changed after signing, or the signature is not this key's. */
  | { kind: 'signature' }
  | { kind: 'changed'; path: string }
  | { kind: 'missing'; path: string }
  | { kind: 'added'; path: string }
  /** A handover in the manifest does not carry a valid signature from the key it names. */
  | { kind: 'handover'; fingerprint: string }
  /** The manifest cannot be read as one. */
  | { kind: 'unreadable'; detail: string };

export type Verification =
  | { state: 'unsigned'; files: number }
  | {
      /**
       * intact — signature valid and every file matches;
       * altered — anything differs from what was signed (problems say what);
       * unverifiable — every file matches its hash, but this browser cannot check Ed25519 signatures.
       */
      state: 'intact' | 'altered' | 'unverifiable';
      publicKey?: string;
      fingerprint?: string;
      signedAt?: string;
      files: number;
      problems: ManifestProblem[];
      /** Keys that handed over, newest first, ending at the oldest; each checked. */
      earlierKeys: { fingerprint: string; verified: boolean }[];
      /** Who shared it, by the name they gave, and the policy they attested to. Missing when they attested to none. */
      attested?: { name: string; policy: string };
    };

function parseManifest(bytes: Uint8Array): Quad[] {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  return new Parser({ format: 'text/turtle' }).parse(text);
}

const one = (quads: Quad[], s: string, p: string) => quads.filter((q) => q.subject.value === s && q.predicate.value === p);

/** Verify a package's files (as extracted from its zip). Never throws on bad input; it reports it. */
export async function verifyPackage(files: Record<string, Uint8Array>): Promise<Verification> {
  const data = dataFiles(files);
  const manifestBytes = files[MANIFEST_PATH];
  if (!manifestBytes) return { state: 'unsigned', files: data.length };
  const altered = (detail: string): Verification =>
    ({ state: 'altered', files: data.length, problems: [{ kind: 'unreadable', detail }], earlierKeys: [] });

  let quads: Quad[];
  try {
    quads = parseManifest(manifestBytes);
  } catch (e) {
    return altered(`manifest.ttl does not parse: ${(e as Error).message}`);
  }
  if (quads.some((q) => !Util.isNamedNode(q.subject) || Util.isBlankNode(q.object) || !Util.isDefaultGraph(q.graph))) {
    return altered('manifest.ttl holds anonymous resources or named graphs, which a signed manifest never does');
  }
  const manifests = [...new Set(quads.filter((q) => q.predicate.value === RDF_TYPE && q.object.value === T.manifest).map((q) => q.subject.value))];
  if (manifests.length !== 1) return altered(`manifest.ttl names ${manifests.length} manifests, not one`);
  const m = manifests[0];
  const keys = one(quads, m, P.publisherKey);
  const sigs = one(quads, m, P.signature);
  if (keys.length !== 1 || sigs.length !== 1) return altered('manifest.ttl must state exactly one publisher key and one signature');
  const publicKey = keys[0].object.value;
  let fingerprint: string;
  try {
    fingerprint = await keyFingerprint(publicKey);
  } catch {
    return altered('the publisher key is not a key');
  }
  const signedAt = one(quads, m, P.signedAt)[0]?.object.value;

  const said = (p: string) => one(quads, m, p).map((q) => q.object.value), [names, policies, sentences] = [said(P.sharerName), said(P.attestedPolicy), said(P.attestation)];
  const attested = names.length === 1 && policies.length === 1 && sentences.length === 1 && sentences[0] === attestation('sharer', policies[0]) ? { name: names[0], policy: policies[0] } : undefined;

  const problems: ManifestProblem[] = [];
  const canCheck = await ed25519Supported();
  let lines: Uint8Array;
  try {
    lines = signedBytes(MANIFEST_DOMAIN, quads.filter((q) => !(q.subject.value === m && q.predicate.value === P.signature)));
  } catch (e) {
    return altered((e as Error).message);
  }
  if (canCheck && !(await verifySig(publicKey, sigs[0].object.value, lines))) problems.push({ kind: 'signature' });

  // The files the manifest lists, against the files the package holds.
  const listed = new Map<string, { hash: string; size: string }>();
  for (const fq of one(quads, m, P.hasFile)) {
    const f = fq.object.value;
    const path = one(quads, f, P.filePath)[0]?.object.value;
    const hash = one(quads, f, P.contentHash)[0]?.object.value;
    if (!path || !hash) return altered('a listed file has no path or no hash');
    listed.set(path, { hash, size: one(quads, f, P.byteSize)[0]?.object.value ?? '' });
  }
  const present = new Map(data);
  for (const [path, want] of listed) {
    const bytes = present.get(path);
    if (!bytes) problems.push({ kind: 'missing', path });
    else if (`sha256:${await sha256Hex(bytes)}` !== want.hash) problems.push({ kind: 'changed', path });
  }
  for (const [path] of data) if (!listed.has(path)) problems.push({ kind: 'added', path });

  // Handovers that lead to this key, newest first.
  const handovers = new Map<string, Handover>();
  for (const hs of new Set(quads.filter((q) => q.predicate.value === RDF_TYPE && q.object.value === T.handover).map((q) => q.subject.value))) {
    const get = (p: string) => one(quads, hs, p)[0]?.object.value;
    const [from, to, at, signature] = [get(P.publisherKey), get(P.handedOverTo), get(P.signedAt), get(P.handoverSignature)];
    if (from && to && at && signature) handovers.set(to, { from, to, at, signature });
  }
  const earlierKeys: { fingerprint: string; verified: boolean }[] = [];
  const seen = new Set([publicKey]);
  let h = handovers.get(publicKey);
  while (h && !seen.has(h.from) && earlierKeys.length < MAX_HANDOVERS) {
    seen.add(h.from);
    const fp = await keyFingerprint(h.from).catch(() => '');
    const verified = canCheck && !!fp && (await verifyHandover(h));
    earlierKeys.push({ fingerprint: fp, verified });
    if (canCheck && !verified) problems.push({ kind: 'handover', fingerprint: fp });
    h = handovers.get(h.from);
  }

  const state = problems.length > 0 ? 'altered' : canCheck ? 'intact' : 'unverifiable';
  return { state, publicKey, fingerprint, signedAt, files: data.length, problems, earlierKeys, ...(attested ? { attested } : {}) };
}

/**
 * The package's DIGEST (F217.2): the SHA-256 of exactly the bytes its publisher signed, the manifest's
 * canonical lines without the signature. Those lines carry every file's SHA-256, so the digest pins
 * every byte of the package, and it survives re-indenting manifest.ttl just as the signature does.
 * A reviewer's co-signature covers this digest. Null when the package is unsigned or unreadable;
 * callers check verifyPackage first, because a digest says nothing about whether the files match.
 */
export async function packageDigest(files: Record<string, Uint8Array>): Promise<string | null> {
  const bytes = files[MANIFEST_PATH];
  if (!bytes) return null;
  try {
    const quads = parseManifest(bytes);
    const m = quads.find((q) => q.predicate.value === RDF_TYPE && q.object.value === T.manifest)?.subject.value;
    if (!m) return null;
    return await sha256Hex(signedBytes(MANIFEST_DOMAIN, quads.filter((q) => !(q.subject.value === m && q.predicate.value === P.signature))));
  } catch {
    return null;
  }
}

/** One sentence for each problem, for the place the import is reviewed. */
export function describeProblem(p: ManifestProblem): string {
  switch (p.kind) {
    case 'signature': return 'the manifest was changed after it was signed';
    case 'changed': return `${p.path} is not the file that was signed`;
    case 'missing': return `${p.path} was signed but is not in the package`;
    case 'added': return `${p.path} is in the package but was not signed`;
    case 'handover': return `the handover from key ${shortFingerprint(p.fingerprint)} does not verify`;
    case 'unreadable': return p.detail;
  }
}
