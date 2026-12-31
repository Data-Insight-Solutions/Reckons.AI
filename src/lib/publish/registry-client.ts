/**
 * F217.4 — the in-app side of the sharing registry: read a registry root's static index and
 * check a local package against it. Pure and testable; no fetching, no DOM, no storage.
 *
 * What the index IS (F217.3, scripts/registry/build-index.ts): a deterministic JSON file
 * generated from the registry log and the signed package zips — publications with their decided
 * state, publishers grouped by key, state counts. The app never writes it and never trusts it
 * blindly: a listing says "signed by key …", never "published by <name>" (policy C13), and
 * verifying a package here means recomputing its digest locally and comparing — the index entry
 * is a claim, the bytes in your hand are the evidence.
 *
 * What the index is NOT: a live service. Until the registry backend exists (F217.5, speculative),
 * requesting a listing is out of band — the honest note the UI must carry.
 */
import { packageDigest, verifyPackage } from './package-manifest';

/** One publication as the index states it. Mirrors scripts/registry/build-index.ts PublicationEntry. */
export type IndexPublication = {
  /** SHA-256 of the canonical signed manifest lines; null when the package has no readable manifest. */
  packageDigest: string | null;
  /** listingStatus state: listed | refused | pending | suspended | taken-down | publisher-refused | invalid. */
  state: string;
  /** The package file name the registry reviewed it under. */
  source: string;
  publisherFingerprint: string | null;
  publisherShort: string | null;
  invalidBecause?: string;
  /** The sharer and every reviewer. An index made before 2026-12-30 has none. */
  people?: { role: 'sharer' | 'reviewer'; name: string; fingerprint: string; policy: string; verdict?: string }[];
  review?: { verdict: string; reason: string; policyVersion: string };
  action?: { what: string; reason: string };
  discounted?: unknown[];
};

export type RegistryIndex = {
  generatedBy: string;
  registry: { id: string; ownerKey: string; ownerFingerprint: string; head: string };
  counts: Record<string, number>;
  publications: IndexPublication[];
  publishers: { fingerprint: string; short: string; digests: string[]; states: Record<string, number> }[];
};

const KNOWN_STATES = ['listed', 'refused', 'pending', 'suspended', 'taken-down', 'publisher-refused', 'invalid'];

/**
 * Parse and validate an index.json fetched from a registry root. Fails loudly on anything that
 * is not the shape the generator writes — a half-understood index must never render as if it
 * were understood.
 */
export function parseIndex(text: string): RegistryIndex {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('the registry index is not valid JSON');
  }
  const problems: string[] = [];
  const need = (cond: boolean, msg: string) => { if (!cond) problems.push(msg); };
  const o = raw as Record<string, unknown>;
  need(raw !== null && typeof raw === 'object' && !Array.isArray(raw), 'the index is not an object');
  need(typeof o.generatedBy === 'string', 'generatedBy is missing');
  const reg = o.registry as Record<string, unknown> | undefined;
  need(!!reg && typeof reg.id === 'string' && typeof reg.ownerFingerprint === 'string' && typeof reg.head === 'string',
    'registry meta (id, ownerFingerprint, head) is missing');
  need(!!o.counts && typeof o.counts === 'object', 'counts is missing');
  need(Array.isArray(o.publications), 'publications is missing');
  need(Array.isArray(o.publishers), 'publishers is missing');
  if (problems.length > 0) throw new Error(`the registry index is not the shape the generator writes: ${problems.join('; ')}`);

  const index = raw as RegistryIndex;
  // State vocabulary check: an unknown state means the index came from a different tool version.
  // Warn loudly rather than render a state the app has never heard of.
  const unknown = index.publications.map((p) => p.state).filter((s) => !KNOWN_STATES.includes(s));
  if (unknown.length > 0) {
    throw new Error(`the index lists state(s) this app does not know: ${[...new Set(unknown)].join(', ')} — the registry tool and the app are out of sync`);
  }
  return index;
}

export type LocalPackageCheck = {
  /** The digest this app computed from the bytes in hand; null when the package has no readable manifest. */
  digest: string | null;
  /** The index entry with this digest, if the registry lists it. */
  entry: IndexPublication | null;
  /**
   * listed | not-listed | unsigned — what the MANIFEST'S CLAIMS say against the index. The digest
   * hashes the signed manifest lines, not the content bytes, so this verdict answers only "did the
   * registry review a package signed like this one" — never "are these bytes the reviewed ones".
   */
  verdict: 'listed' | 'not-listed' | 'unsigned';
  /**
   * intact | altered | unverifiable | unsigned — whether the BYTES IN HAND match the manifest's
   * own per-file hashes and signature (verifyPackage). This is the evidence layer: an 'altered'
   * package can still carry a verdict of 'listed', because editing content does not change the
   * manifest it claims to satisfy. Both layers are reported; neither is dropped.
   */
  packageState: 'intact' | 'altered' | 'unverifiable' | 'unsigned';
};

/**
 * Verify a local package against an index on both layers: the digest (manifest claims vs the
 * registry's record) and verifyPackage (bytes vs the manifest's own hashes and signature).
 * `unsigned` verdict means the package this app holds has no readable manifest — the index cannot
 * vouch for it and neither can we.
 */
export async function checkLocalPackage(index: RegistryIndex, files: Record<string, Uint8Array>): Promise<LocalPackageCheck> {
  const [digest, verification] = await Promise.all([packageDigest(files), verifyPackage(files)]);
  if (digest === null) return { digest: null, entry: null, verdict: 'unsigned', packageState: verification.state === 'unsigned' ? 'unsigned' : 'altered' };
  const entry = index.publications.find((p) => p.packageDigest === digest) ?? null;
  return { digest, entry, verdict: entry ? 'listed' : 'not-listed', packageState: verification.state };
}

/** Fetch an index from a registry root URL and validate it. The root may carry a trailing slash or not. */
export async function fetchIndex(rootUrl: string, fetchImpl: typeof fetch = fetch): Promise<RegistryIndex> {
  const url = `${rootUrl.replace(/\/+$/, '')}/index.json`;
  let res: Response;
  try {
    res = await fetchImpl(url);
  } catch (e) {
    throw new Error(`could not reach the registry root ${url}: ${e instanceof Error ? e.message : e}`);
  }
  if (!res.ok) throw new Error(`the registry root answered ${res.status} for ${url}`);
  return parseIndex(await res.text());
}