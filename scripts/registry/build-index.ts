#!/usr/bin/env npx tsx
/**
 * The registry root builder (F217.3) — a deterministic, script-tier generator for the static index.
 * Zero LLM: the same inputs always produce byte-identical outputs, and bad input fails loudly.
 *
 *   npx tsx scripts/registry/build-index.ts --registry=<file.ttl> --packages=<dir> --owner-key=<base64url>
 *                                           [--head=<seq>:<hash>] [--registry-id=<id>] [--out=<dir>]
 *
 * Inputs:
 *   --registry     the registry log file (what scripts/registry/registry.ts maintains)
 *   --packages     a directory of signed package zips (*.zip), sorted by name for determinism
 *   --owner-key    the TRUSTED registry owner's public key, base64url raw Ed25519 — from OUTSIDE the
 *                  registry file (Matt's configuration, a commit, a pinned note), never read from it
 *   --head          the pinned log head <seq>:sha256:<64 hex>, so a cut-off end is caught here too
 *   --registry-id   pin the trusted registry id, so another registry of the same owner is refused
 *   --out           output directory (default dist/registry, which is gitignored build output)
 *
 * Outputs (both deterministic — no timestamps, no environment, no map iteration order):
 *   <out>/index.json   the machine-readable index: registry meta, every publication with its decided
 *                      state, publishers grouped by the key that signed their packages, state counts
 *   <out>/index.html   a static, self-contained, no-JavaScript page over the same data
 *
 * What the index does NOT claim (honest status, policy C13): a signature proves a key, not a person.
 * Publishers are identified by key fingerprint. There is no verified-identity column until the
 * identity binding exists, and the page says so.
 *
 * This generator does not deploy anything. Where the index is served (reckons.space on Cloudflare,
 * or elsewhere) is Matt's open product-shape decision; see the F217.3 open question in the roadmap.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import { keyFingerprint, packageDigest, shortFingerprint, verifyPackage } from '../../src/lib/publish/package-manifest';
import {
  headOf, listingStatus, registryFromTurtle, verifyLog,
  type ListingStatus, type PinnedHead, type Registry,
} from '../../src/lib/publish/registry-records';

export type IndexIo = {
  readText(path: string): string;
  readBytes(path: string): Uint8Array;
  /** Names directly inside a directory, unsorted; the builder sorts what it uses. */
  listFiles(dir: string): string[];
  writeText(path: string, text: string): void;
  log(line: string): void;
};

export type PublicationEntry = {
  /** SHA-256 of the canonical signed manifest lines; null when the package has no readable manifest. */
  packageDigest: string | null;
  /** The decided state from listingStatus: listed | refused | pending | suspended | taken-down | publisher-refused | invalid. */
  state: string;
  source: string;
  publisherFingerprint: string | null;
  publisherShort: string | null;
  invalidBecause?: string;
  /** The sharer and every reviewer, by name and key (Matt, 2026-12-30: all of them are listed, for provenance). */
  people: ListingStatus['people'];
  review?: ListingStatus['review'];
  action?: ListingStatus['action'];
  discounted?: ListingStatus['discounted'];
};

export type PublisherEntry = {
  fingerprint: string;
  short: string;
  /** Package digests in every state, sorted; a publisher's packages, not just listed ones. */
  digests: string[];
  states: Record<string, number>;
};

export type RegistryIndex = {
  generatedBy: 'scripts/registry/build-index.ts';
  registry: { id: string; ownerKey: string; ownerFingerprint: string; head: string };
  counts: Record<string, number>;
  publications: PublicationEntry[];
  publishers: PublisherEntry[];
};

const STATES = ['listed', 'refused', 'pending', 'suspended', 'taken-down', 'publisher-refused', 'invalid'] as const;

function parseHead(v: string | undefined): PinnedHead | undefined {
  if (v === undefined) return undefined;
  const m = /^(\d+):(sha256:[0-9a-f]{64})$/.exec(v);
  if (!m) throw new Error('--head is <seq>:sha256:<64 hex>, as the head command prints it');
  return { seq: Number(m[1]), hash: m[2] };
}

function parseArgs(argv: string[]): { opts: Map<string, string[]> } {
  const opts = new Map<string, string[]>();
  for (const a of argv) {
    const m = /^--([a-z-]+)=(.*)$/s.exec(a);
    if (!m) throw new Error(`not an option: ${a}`);
    opts.set(m[1], [...(opts.get(m[1]) ?? []), m[2]]);
  }
  return { opts };
}

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** The deterministic index object: publications sorted by digest, publishers by fingerprint. */
export async function buildIndexObject(reg: Registry, packages: { name: string; files: Record<string, Uint8Array> }[], trusted: { ownerKey: string; registryId?: string; head?: PinnedHead }): Promise<RegistryIndex> {
  const ownerFingerprint = await keyFingerprint(trusted.ownerKey);
  const head = headOf(reg);
  const publications: PublicationEntry[] = [];
  for (const p of packages) {
    const s = await listingStatus(reg, p.files, trusted);
    const v = await verifyPackage(p.files);
    const fp = v.fingerprint ?? null;
    publications.push({
      packageDigest: s.digest,
      state: s.state,
      source: p.name,
      publisherFingerprint: fp,
      publisherShort: fp ? shortFingerprint(fp) : null,
      people: s.people,
      ...(s.invalidBecause ? { invalidBecause: s.invalidBecause } : {}),
      ...(s.review ? { review: s.review } : {}),
      ...(s.action ? { action: s.action } : {}),
      ...(s.discounted.length ? { discounted: s.discounted } : {}),
    });
  }
  publications.sort((a, b) => (a.packageDigest ?? a.source).localeCompare(b.packageDigest ?? b.source));

  const byPublisher = new Map<string, PublisherEntry>();
  const counts: Record<string, number> = Object.fromEntries(STATES.map((s) => [s, 0]));
  for (const p of publications) {
    counts[p.state] = (counts[p.state] ?? 0) + 1;
    if (!p.publisherFingerprint) continue;
    let e = byPublisher.get(p.publisherFingerprint);
    if (!e) { e = { fingerprint: p.publisherFingerprint, short: p.publisherShort!, digests: [], states: {} }; byPublisher.set(p.publisherFingerprint, e); }
    if (p.packageDigest) e.digests.push(p.packageDigest);
    e.states[p.state] = (e.states[p.state] ?? 0) + 1;
  }
  const publishers = [...byPublisher.values()].sort((a, b) => a.fingerprint.localeCompare(b.fingerprint));
  for (const e of publishers) {
    e.digests.sort();
    e.states = Object.fromEntries(Object.keys(e.states).sort().map((k) => [k, e.states[k]]));
  }

  return {
    generatedBy: 'scripts/registry/build-index.ts',
    registry: { id: reg.id, ownerKey: trusted.ownerKey, ownerFingerprint, head: `${head.seq}:${head.hash}` },
    counts,
    publications,
    publishers,
  };
}

/** The static page: self-contained, no JavaScript, honest about what a key proves. */
export function indexToHtml(index: RegistryIndex): string {
  const { registry, counts, publications, publishers } = index;
  const stateCell = (p: PublicationEntry) => {
    const why = p.review ? `${esc(p.review.verdict)} — ${esc(p.review.reason)} (policy ${esc(p.review.policyVersion)})`
      : p.action ? `${esc(p.action.what)}: ${esc(p.action.reason)}`
      : p.invalidBecause ? esc(p.invalidBecause)
      : 'awaiting review';
    return `<tr><td class="state-${esc(p.state)}">${esc(p.state)}</td><td><code>${esc(p.publisherShort ?? '—')}</code></td><td>${p.people.map((w) => `${w.role === 'sharer' ? 'Shared' : 'Reviewed'} by ${esc(w.name)} <code>${esc(shortFingerprint(w.fingerprint))}</code>`).join('<br>') || '—'}</td><td><code>${esc(p.packageDigest ?? '—')}</code></td><td>${esc(p.source)}</td><td>${why}</td></tr>`;
  };
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Reckons.AI space registry</title>
<style>
  :root { --accent: #6d5dfc; --surface: #14141c; --ink: #e8e8f0; --muted: #9a9aa8; --line: #2a2a38; }
  @media (prefers-color-scheme: light) { :root { --surface: #fafafc; --ink: #1a1a24; --muted: #62626e; --line: #e2e2ea; } }
  body { font-family: ui-sans-serif, system-ui, sans-serif; background: var(--surface); color: var(--ink); margin: 0 auto; max-width: 60rem; padding: 2rem 1.5rem 4rem; line-height: 1.5; }
  h1 { font-size: 1.5rem; margin-bottom: 0.25rem; }
  h2 { font-size: 1.1rem; margin-top: 2.5rem; border-bottom: 1px solid var(--line); padding-bottom: 0.25rem; }
  code, .mono { font-family: ui-monospace, monospace; font-size: 0.85em; }
  .muted { color: var(--muted); }
  table { border-collapse: collapse; width: 100%; margin-top: 0.75rem; }
  th, td { text-align: left; padding: 0.35rem 0.6rem 0.35rem 0; border-bottom: 1px solid var(--line); vertical-align: top; }
  th { color: var(--muted); font-weight: 600; font-size: 0.85rem; text-transform: uppercase; letter-spacing: 0.04em; }
  .state-listed { color: #3fa66c; } .state-refused, .state-taken-down, .state-publisher-refused { color: #d05c5c; }
  .state-suspended { color: #d0a05c; } .state-invalid { color: var(--muted); }
  footer { margin-top: 3rem; border-top: 1px solid var(--line); padding-top: 1rem; color: var(--muted); font-size: 0.85rem; }
</style>
</head>
<body>
<h1>Reckons.AI space registry</h1>
<p class="muted">Registry <code>${esc(registry.id)}</code> · owner key <code>${esc(shortFingerprint(registry.ownerFingerprint))}</code> · log head <code>${esc(registry.head)}</code></p>
<p>
${STATES.map((s) => `${counts[s] ?? 0} ${s.replace(/-/g, ' ')}`).join(' · ')}
</p>
<h2>Listings</h2>
${publications.length ? `<table>
<thead><tr><th>State</th><th>Publisher key</th><th>People</th><th>Package digest</th><th>Source</th><th>Why</th></tr></thead>
<tbody>
${publications.map(stateCell).join('\n')}
</tbody>
</table>` : '<p class="muted">Nothing submitted yet.</p>'}
<h2>Publishers</h2>
${publishers.length ? `<table>
<thead><tr><th>Key</th><th>Packages</th><th>States</th></tr></thead>
<tbody>
${publishers.map((p) => `<tr><td><code>${esc(p.short)}</code></td><td>${p.digests.length}</td><td>${esc(Object.entries(p.states).map(([s, n]) => `${n} ${s.replace(/-/g, ' ')}`).join(', '))}</td></tr>`).join('\n')}
</tbody>
</table>` : '<p class="muted">No publishers yet.</p>'}
<footer>
<p>A signature proves a key, not a person (listing policy C13). Publishers are identified by key fingerprint until the registry verifies an identity binding. A sharer's name is the one they gave; a reviewer's is the one the registry owner appointed them under. Each of them attested to the content policy, and their sentence is in the signed record.</p>
<p>Generated by <code>scripts/registry/build-index.ts</code> from the registry log at head <code>${esc(registry.head)}</code>. The same inputs always produce the same bytes; this page carries no timestamp for that reason. Status shown is what the log says — it is not a claim that the bytes at a publisher's pointer still match.</p>
</footer>
</body>
</html>
`;
}

export async function runBuild(argv: string[], io: IndexIo, outDefault = 'dist/registry'): Promise<number> {
  const { opts } = parseArgs(argv);
  const one = (name: string): string => {
    const v = opts.get(name);
    if (!v || v.length !== 1 || !v[0]) throw new Error(`--${name} is needed, once`);
    return v[0];
  };
  const regPath = one('registry');
  const packagesDir = one('packages');
  const ownerKey = one('owner-key');
  const head = parseHead(opts.get('head')?.[0]);
  const registryId = opts.get('registry-id')?.[0];
  const outDir = opts.get('out')?.[0] ?? outDefault;

  // Bad input fails loudly, before anything is written.
  if (!/^[A-Za-z0-9_-]+$/.test(ownerKey)) throw new Error('--owner-key is not base64url; use the public key the registry tool prints');
  let reg: Registry;
  try {
    reg = registryFromTurtle(io.readText(regPath));
  } catch (e) {
    throw new Error(`the registry file does not parse: ${e instanceof Error ? e.message : e}`);
  }
  if (registryId !== undefined && reg.id !== registryId) throw new Error(`--registry-id=${registryId} is pinned but this registry is ${reg.id}`);
  const problems = await verifyLog(reg, head);
  if (problems.length > 0) throw new Error(`the registry log is not whole: ${problems.map((p) => `${p.kind} at entry ${p.seq}`).join(', ')}`);

  const names = io.listFiles(packagesDir).filter((n) => n.endsWith('.zip')).sort();
  if (names.length === 0) throw new Error(`no .zip packages found in ${packagesDir}`);
  const packages: { name: string; files: Record<string, Uint8Array> }[] = [];
  for (const name of names) {
    try {
      packages.push({ name, files: unzipSync(io.readBytes(join(packagesDir, name))) });
    } catch (e) {
      throw new Error(`the package ${packagesDir}/${name} does not unzip: ${e instanceof Error ? e.message : e}`);
    }
  }

  const index = await buildIndexObject(reg, packages, { ownerKey, registryId, head });
  const json = JSON.stringify(index, null, 2) + '\n';
  io.writeText(join(outDir, 'index.json'), json);
  io.writeText(join(outDir, 'index.html'), indexToHtml(index));
  const listed = index.counts['listed'] ?? 0;
  io.log(`wrote ${join(outDir, 'index.json')} and index.html: ${packages.length} package(s), ${listed} listed, head ${index.registry.head}`);
  return 0;
}

const nodeIo: IndexIo = {
  readText: (p) => readFileSync(p, 'utf8'),
  readBytes: (p) => new Uint8Array(readFileSync(p)),
  listFiles: (dir) => readdirSync(dir),
  writeText: (p, text) => {
    mkdirSync(join(p, '..'), { recursive: true });
    writeFileSync(p, text);
  },
  log: (line) => console.log(line),
};

if (import.meta.url === `file://${process.argv[1]}`) {
  runBuild(process.argv.slice(2), nodeIo).then(
    (code) => process.exit(code),
    (e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); },
  );
}