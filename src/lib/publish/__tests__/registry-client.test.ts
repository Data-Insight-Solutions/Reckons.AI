import { describe, it, expect } from 'vitest';
import { zipSync } from 'fflate';
import { generateSigningKey, signPackage } from '../package-manifest';
import { parseIndex, checkLocalPackage, fetchIndex, type RegistryIndex } from '../registry-client';

/**
 * F217.4 — the in-app registry client. Synthetic fixtures only: keys generated here, packages
 * zipped here, fetch faked here. No personal data, no network.
 */
const enc = (s: string) => new TextEncoder().encode(s);
const SNAPSHOT = '<urn:x:orchard> <urn:x:grows> "pears" .\n';

const INDEX_JSON = JSON.stringify({
  generatedBy: 'scripts/registry/build-index.ts',
  registry: { id: 'reg-1', ownerKey: 'owner-key-b64', ownerFingerprint: 'ab'.repeat(32), head: '3:sha256:' + 'cd'.repeat(32) },
  counts: { listed: 1, pending: 0 },
  publications: [
    { packageDigest: 'de'.repeat(32), state: 'listed', source: 'a.zip', publisherFingerprint: 'ef'.repeat(32), publisherShort: 'efef efef efef efef' },
    { packageDigest: null, state: 'invalid', source: 'b.zip', publisherFingerprint: null, publisherShort: null, invalidBecause: 'the package is unsigned' },
  ],
  publishers: [{ fingerprint: 'ef'.repeat(32), short: 'efef efef efef efef', digests: ['de'.repeat(32)], states: { listed: 1 } }],
});

describe('registry-client', () => {
  describe('parseIndex', () => {
    it('accepts the shape the generator writes', () => {
      const index = parseIndex(INDEX_JSON);
      expect(index.registry.id).toBe('reg-1');
      expect(index.publications).toHaveLength(2);
      expect(index.counts.listed).toBe(1);
    });

    it('rejects text that is not JSON', () => {
      expect(() => parseIndex('not json {')).toThrow('not valid JSON');
    });

    it('rejects an index missing required parts, naming them', () => {
      expect(() => parseIndex(JSON.stringify({ generatedBy: 'x' }))).toThrow(/publications is missing/);
      expect(() => parseIndex(JSON.stringify({ generatedBy: 'x', registry: {}, counts: {}, publications: [], publishers: [] }))).toThrow(/registry meta/);
    });

    it('rejects a state this app does not know rather than rendering it', () => {
      const raw = JSON.parse(INDEX_JSON) as { publications: { state: string }[] };
      raw.publications[0].state = 'listed-by-royal-decree';
      expect(() => parseIndex(JSON.stringify(raw))).toThrow(/does not know: listed-by-royal-decree/);
    });
  });

  describe('checkLocalPackage', () => {
    it('says listed when the bytes in hand match a listed digest', async () => {
      const key = await generateSigningKey();
      const files = await signPackage({ 'kb-snapshot.ttl': enc(SNAPSHOT) }, key);
      // Build the index entry FROM the bytes, the way the generator would: the digest is real.
      const { packageDigest } = await import('../package-manifest');
      const digest = await packageDigest(files);
      expect(digest).not.toBeNull();
      const index: RegistryIndex = {
        ...JSON.parse(INDEX_JSON),
        publications: [{ packageDigest: digest, state: 'listed', source: 'a.zip', publisherFingerprint: null, publisherShort: null }],
      };
      const check = await checkLocalPackage(index, files);
      expect(check.verdict).toBe('listed');
      expect(check.packageState).toBe('intact');
      expect(check.entry?.packageDigest).toBe(digest);
    });

    it('says not-listed when the digest is absent from the index', async () => {
      const key = await generateSigningKey();
      const files = await signPackage({ 'kb-snapshot.ttl': enc(SNAPSHOT) }, key);
      const check = await checkLocalPackage(JSON.parse(INDEX_JSON) as RegistryIndex, files);
      // The fixture index lists de*de, not whatever this key's package digests to.
      expect(check.verdict).toBe('not-listed');
      expect(check.entry).toBeNull();
      expect(check.digest).toMatch(/^[0-9a-f]{64}$/);
      expect(check.packageState).toBe('intact');
    });

    it('says unsigned when the package has no readable manifest — the index cannot vouch for it', async () => {
      const check = await checkLocalPackage(JSON.parse(INDEX_JSON) as RegistryIndex, { 'kb-snapshot.ttl': enc(SNAPSHOT) });
      expect(check.verdict).toBe('unsigned');
      expect(check.packageState).toBe('unsigned');
      expect(check.digest).toBeNull();
    });

    it('an altered package keeps its digest verdict but is reported altered on the evidence layer', async () => {
      // Two layers, both honest: the digest hashes the manifest's CLAIMS, which editing content
      // does not touch — so the verdict still says 'listed'. The bytes are the evidence: the
      // tampered file fails its own manifest's per-file hash, and that is reported as 'altered'.
      const key = await generateSigningKey();
      const files = await signPackage({ 'kb-snapshot.ttl': enc(SNAPSHOT) }, key);
      const { packageDigest } = await import('../package-manifest');
      const digest = await packageDigest(files);
      const index: RegistryIndex = {
        ...JSON.parse(INDEX_JSON),
        publications: [{ packageDigest: digest, state: 'listed', source: 'a.zip', publisherFingerprint: null, publisherShort: null }],
      };
      const altered = { ...files, 'kb-snapshot.ttl': enc('<urn:x:orchard> <urn:x:grows> "apples" .\n') };
      const check = await checkLocalPackage(index, altered);
      expect(check.verdict).toBe('listed');
      expect(check.packageState).toBe('altered');
    });
  });

  describe('fetchIndex', () => {
    it('joins the root URL and parses what comes back', async () => {
      const seen: string[] = [];
      const fakeFetch = (async (url: string | URL | Request) => {
        seen.push(String(url));
        return new Response(INDEX_JSON, { status: 200 });
      }) as unknown as typeof fetch;
      const index = await fetchIndex('https://registry.example.test/', fakeFetch);
      expect(seen).toEqual(['https://registry.example.test/index.json']);
      expect(index.registry.id).toBe('reg-1');
    });

    it('fails loudly on an HTTP error, with the status', async () => {
      const fakeFetch = (async () => new Response('nope', { status: 404 })) as unknown as typeof fetch;
      await expect(fetchIndex('https://registry.example.test', fakeFetch)).rejects.toThrow('answered 404');
    });

    it('fails loudly when the fetch itself fails (offline)', async () => {
      const fakeFetch = (async () => { throw new Error('network down'); }) as unknown as typeof fetch;
      await expect(fetchIndex('https://registry.example.test', fakeFetch)).rejects.toThrow('could not reach the registry root');
    });
  });
});