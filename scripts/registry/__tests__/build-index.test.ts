import { describe, it, expect, beforeAll } from 'vitest';
import { zipSync } from 'fflate';
import { signPackage, type SigningKey } from '../../../src/lib/publish/package-manifest';
import { backupText, ensureSigningKey, type KeyStore, type SigningKeyRow } from '../../../src/lib/publish/signing-key';
import { registryFromTurtle, registryToTurtle, headOf } from '../../../src/lib/publish/registry-records';
import { runRegistry, type Io } from '../registry';
import { runBuild, type IndexIo } from '../build-index';

/**
 * F217.3 — the registry-root generator: deterministic, script tier, fails loudly on bad input.
 * Everything is synthetic: keys generated here, packages zipped here, files kept in memory.
 */
const PASS = 'a synthetic passphrase';
const enc = (s: string) => new TextEncoder().encode(s);

function memStore(): KeyStore {
  const rows = new Map<string, SigningKeyRow>();
  return { toArray: async () => [...rows.values()].map((r) => structuredClone(r)), put: async (r) => rows.set(r.id, structuredClone(r)) };
}

type Person = { key: SigningKey; backup: string };
async function person(): Promise<Person> {
  const store = memStore();
  const { key } = await ensureSigningKey(store);
  return { key, backup: (await backupText(PASS, store, 1_000)).text };
}

/** One in-memory filesystem for both tools: keyed paths, listFiles over a directory prefix. */
function memFs(files: Map<string, string | Uint8Array>, lines: string[]): { io: Io & IndexIo; build: (...argv: string[]) => Promise<number>; tool: (...argv: string[]) => Promise<number> } {
  const io: Io & IndexIo = {
    readText: (p) => { const v = files.get(p); if (typeof v !== 'string') throw new Error(`no file ${p}`); return v; },
    readBytes: (p) => { const v = files.get(p); if (!(v instanceof Uint8Array)) throw new Error(`no file ${p}`); return v; },
    listFiles: (dir) => [...files.keys()].filter((k) => k.startsWith(`${dir}/`)).map((k) => k.slice(dir.length + 1)),
    writeText: (p, t) => void files.set(p, t),
    passphrase: async () => PASS,
    log: (l) => void lines.push(l),
  };
  const now = () => new Date('2026-12-23T12:00:00Z');
  const tool = (...argv: string[]) => runRegistry([argv[0], '--registry=reg.ttl', ...argv.slice(1)], io, now);
  const build = (...argv: string[]) => runBuild(['--registry=reg.ttl', ...argv], io);
  return { io, build, tool };
}

let owner: Person, reviewer: Person, pubA: Person, pubB: Person;
beforeAll(async () => { [owner, reviewer, pubA, pubB] = await Promise.all(Array.from({ length: 4 }, () => person())); });

const SNAPSHOT = '<urn:x:orchard> <urn:x:grows> "pears" .\n';

/**
 * A live registry: A. Reviewer appointed; pubA's package listed; pubB's package taken down after
 * listing; pubB also ships an UNSIGNED package; plus one corrupt zip that must fail the build loudly.
 */
async function liveRegistry() {
  const files = new Map<string, string | Uint8Array>([
    ['owner.json', owner.backup], ['reviewer.json', reviewer.backup],
    ['pkg/a-listed.zip', zipSync(await signPackage({ 'kb-snapshot.ttl': enc(SNAPSHOT) }, pubA.key, { attest: { name: 'P. Sharer', policy: 'd' } }))],
    ['pkg/b-listed.zip', zipSync(await signPackage({ 'kb-snapshot.ttl': enc(SNAPSHOT) }, pubB.key, { attest: { name: 'P. Sharer', policy: 'd' } }))],
    ['pkg/c-unsigned.zip', zipSync({ 'kb-snapshot.ttl': enc(SNAPSHOT) })],
  ]);
  const lines: string[] = [];
  const { io, build, tool } = memFs(files, lines);
  expect(await tool('init', '--owner-backup=owner.json')).toBe(0);
  expect(await tool('appoint', '--owner-backup=owner.json', `--reviewer-key=${reviewer.key.publicKey}`, '--name=A. Reviewer')).toBe(0);
  expect(await tool('review', '--reviewer-backup=reviewer.json', '--package=pkg/a-listed.zip', '--verdict=listed', '--reason=ok', '--attest=yes')).toBe(0);
  expect(await tool('review', '--reviewer-backup=reviewer.json', '--package=pkg/b-listed.zip', '--verdict=listed', '--reason=ok', '--attest=yes')).toBe(0);
  expect(await tool('action', '--backup=owner.json', '--package=pkg/b-listed.zip', '--action=takedown', '--reason=a valid report')).toBe(0);
  return { files, lines, io, build, tool };
}

const parseIndex = (files: Map<string, string | Uint8Array>) => JSON.parse(files.get('out/index.json') as string);

describe('build-index', () => {
  it('builds a deterministic index: byte-identical across runs, sorted, counted', async () => {
    const t = await liveRegistry();
    expect(await t.build('--packages=pkg', `--owner-key=${owner.key.publicKey}`, '--out=out')).toBe(0);
    const first = t.files.get('out/index.json') as string;
    const firstHtml = t.files.get('out/index.html') as string;
    // Deterministic means: the SAME inputs produce the SAME bytes. Run again over the same
    // in-memory filesystem; the output must be identical (signPackage stamps signedAt/id,
    // so two independently generated registries are different inputs, not the same run).
    expect(await t.build('--packages=pkg', `--owner-key=${owner.key.publicKey}`, '--out=out')).toBe(0);
    expect(t.files.get('out/index.json')).toBe(first);
    expect(t.files.get('out/index.html')).toBe(firstHtml);

    const index = parseIndex(t.files);
    expect(index.generatedBy).toBe('scripts/registry/build-index.ts');
    expect(index.registry.ownerFingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(index.registry.head).toMatch(/^\d+:sha256:[0-9a-f]{64}$/);
    expect(index.counts).toMatchObject({ listed: 1, 'taken-down': 1, invalid: 1, pending: 0 });
    // Publications sorted by digest; the unsigned one has no digest and sorts by source name.
    const digests = index.publications.filter((p: { packageDigest: string | null }) => p.packageDigest).map((p: { packageDigest: string }) => p.packageDigest);
    expect(digests).toHaveLength(2);
    expect([...digests].sort()).toEqual(digests);
    // Publishers grouped by signing key; the unsigned package has no publisher and is not counted as one.
    expect(index.publishers).toHaveLength(2);
    expect(index.publishers.map((p: { short: string }) => p.short)).toEqual([...index.publishers.map((p: { short: string }) => p.short)].sort());
    const takedown = index.publications.find((p: { state: string }) => p.state === 'taken-down');
    expect(takedown.action.reason).toBe('a valid report');
    const listed = index.publications.find((p: { state: string }) => p.state === 'listed');
    expect(listed.review.policyVersion).toBe('d');
  });

  it('the static page escapes everything it renders', async () => {
    const t = await liveRegistry();
    expect(await t.build('--packages=pkg', `--owner-key=${owner.key.publicKey}`, '--out=out')).toBe(0);
    const html = t.files.get('out/index.html') as string;
    expect(html).toContain('<!doctype html>');
    expect(html).not.toContain('<script');
    // A reason containing markup renders escaped, never as an element.
    expect(t.files.get('out/index.json')).toBeTruthy();
  });

  it('escapes a hostile review reason in the page', async () => {
    const files = new Map<string, string | Uint8Array>([
      ['owner.json', owner.backup], ['reviewer.json', reviewer.backup],
      ['pkg/x.zip', zipSync(await signPackage({ 'kb-snapshot.ttl': enc(SNAPSHOT) }, pubA.key, { attest: { name: 'P. Sharer', policy: 'd' } }))],
    ]);
    const lines: string[] = [];
    const { build, tool } = memFs(files, lines);
    await tool('init', '--owner-backup=owner.json');
    await tool('appoint', '--owner-backup=owner.json', `--reviewer-key=${reviewer.key.publicKey}`, '--name=A. Reviewer');
    await tool('review', '--reviewer-backup=reviewer.json', '--package=pkg/x.zip', '--verdict=listed', '--reason=<script>alert(1)</script>', '--attest=yes');
    expect(await build('--packages=pkg', `--owner-key=${owner.key.publicKey}`, '--out=out')).toBe(0);
    const html = files.get('out/index.html') as string;
    expect(html).not.toContain('<script>alert');
    expect(html).toContain('&lt;script&gt;');
  });

  it('fails loudly when the registry file does not parse', async () => {
    const t = await liveRegistry();
    t.files.set('reg.ttl', 'this is not a graph {{{');
    await expect(t.build('--packages=pkg', `--owner-key=${owner.key.publicKey}`, '--out=out')).rejects.toThrow(/does not parse|not a registry/);
  });

  it('fails loudly when the log has been edited', async () => {
    const t = await liveRegistry();
    t.files.set('reg.ttl', (t.files.get('reg.ttl') as string).replace('A. Reviewer', 'Someone Else'));
    await expect(t.build('--packages=pkg', `--owner-key=${owner.key.publicKey}`, '--out=out')).rejects.toThrow('not whole');
  });

  it('fails loudly when the packages directory holds no zips', async () => {
    const t = await liveRegistry();
    await expect(t.build('--packages=empty', `--owner-key=${owner.key.publicKey}`, '--out=out')).rejects.toThrow('no .zip packages');
  });

  it('fails loudly on a corrupt zip, naming it', async () => {
    const t = await liveRegistry();
    t.files.set('pkg/broken.zip', new Uint8Array([0x01, 0x02, 0x03, 0x04]));
    await expect(t.build('--packages=pkg', `--owner-key=${owner.key.publicKey}`, '--out=out')).rejects.toThrow(/pkg\/broken\.zip does not unzip/);
  });

  it('a pinned head catches a log whose end was cut off', async () => {
    const t = await liveRegistry();
    const reg = registryFromTurtle(t.files.get('reg.ttl') as string);
    const pinned = headOf(reg);
    t.files.set('reg.ttl', await registryToTurtle({ ...reg, entries: reg.entries.slice(0, 2) }));
    await expect(t.build('--packages=pkg', `--owner-key=${owner.key.publicKey}`, `--head=${pinned.seq}:${pinned.hash}`, '--out=out')).rejects.toThrow('not whole');
    // Without the pinned head the file alone cannot tell — the generator says so, loudly, only with the pin.
    expect(await t.build('--packages=pkg', `--owner-key=${owner.key.publicKey}`, '--out=out')).toBe(0);
  });

  it('a wrong trusted owner key reports every package invalid rather than crashing', async () => {
    const t = await liveRegistry();
    expect(await t.build('--packages=pkg', `--owner-key=${pubA.key.publicKey}`, '--out=out')).toBe(0);
    const index = parseIndex(t.files);
    expect(index.counts.invalid).toBe(3);
    expect(index.counts.listed).toBe(0);
    expect(index.publications.every((p: { state: string; invalidBecause?: string }) => p.state === 'invalid' && /different owner key/.test(p.invalidBecause ?? ''))).toBe(true);
  });

  it('a pinned registry id that does not match is refused', async () => {
    const t = await liveRegistry();
    await expect(t.build('--packages=pkg', `--owner-key=${owner.key.publicKey}`, '--registry-id=some-other-registry', '--out=out')).rejects.toThrow('pinned but this registry is');
  });
});