import { describe, it, expect, beforeAll } from 'vitest';
import { zipSync } from 'fflate';
import { signPackage, type SigningKey } from '../../../src/lib/publish/package-manifest';
import { backupText, ensureSigningKey, type KeyStore, type SigningKeyRow } from '../../../src/lib/publish/signing-key';
import { registryFromTurtle } from '../../../src/lib/publish/registry-records';
import { runRegistry, type Io } from '../registry';

/**
 * F217.2 — the written listing policy (DRAFT, pending Matt's legal review), proven enforced.
 *
 * Every clause below names the policy it proves. The clauses live in static/reckons-roadmap.ttl on
 * kb:registry-listing-policy as kpred:policy-clause lines; where a clause is already proven by
 * another suite this file says which, instead of repeating it:
 *
 *   C2 proof of listing ............ registry.test.ts "owner starts it, appoints …" (two-people half
 *                                    proven in registry-records.test.ts and registry.test.ts)
 *   C3 automatic checks first ...... registry.test.ts "will not sign listed when the gate declines"
 *   C5 two separate people ......... registry.test.ts "refuses to co-sign … own key"
 *   C6 owner-only powers ........... appoint: registry.test.ts; revoke: below
 *   C11 tamper-evident log ......... registry-records.test.ts "the log" + registry.test.ts pinned head
 *
 * What is proven HERE, for the first time at the tool level: C4 (every decision records a reason),
 * the policy-version requirement, C9 (key refusal, including a refusal by someone without standing),
 * C10 (revocation stops a reviewer's co-signs counting) and C7 (a takedown is final).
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

function memIo(files: Map<string, string | Uint8Array>, lines: string[], asked: string[]): Io {
  return {
    readText: (p) => { const v = files.get(p); if (typeof v !== 'string') throw new Error(`no file ${p}`); return v; },
    readBytes: (p) => { const v = files.get(p); if (!(v instanceof Uint8Array)) throw new Error(`no file ${p}`); return v; },
    writeText: (p, t) => void files.set(p, t),
    passphrase: async (forWhat) => { asked.push(forWhat); return PASS; },
    log: (l) => void lines.push(l),
  };
}

let owner: Person, reviewer: Person, second: Person, publisher: Person, stranger: Person;
beforeAll(async () => { [owner, reviewer, second, publisher, stranger] = await Promise.all(Array.from({ length: 5 }, () => person())); });

const SNAPSHOT = '<urn:x:orchard> <urn:x:grows> "pears" .\n';

async function setup(snapshot = SNAPSHOT, by: SigningKey = publisher.key) {
  const files = new Map<string, string | Uint8Array>([
    ['owner.json', owner.backup], ['reviewer.json', reviewer.backup], ['second.json', second.backup],
    ['publisher.json', publisher.backup], ['stranger.json', stranger.backup],
    ['pkg.zip', zipSync(await signPackage({ 'kb-snapshot.ttl': enc(snapshot) }, by))],
  ]);
  const lines: string[] = [];
  const asked: string[] = [];
  const io = memIo(files, lines, asked);
  const run = (...argv: string[]) => runRegistry([argv[0], '--registry=reg.ttl', ...argv.slice(1)], io, () => new Date('2026-12-02T12:00:00Z'));
  return { files, lines, asked, run };
}

/** init + appoint, so each test starts from a live registry with one trusted reviewer. */
async function live() {
  const t = await setup();
  expect(await t.run('init', '--owner-backup=owner.json')).toBe(0);
  expect(await t.run('appoint', '--owner-backup=owner.json', `--reviewer-key=${reviewer.key.publicKey}`, '--name=A. Reviewer')).toBe(0);
  return t;
}

describe('C4 — every decision records a reason', () => {
  it('review without --reason is refused, and an empty reason is refused too', async () => {
    const t = await live();
    await expect(t.run('review', '--reviewer-backup=reviewer.json', '--package=pkg.zip', '--verdict=listed', '--policy-version=d'))
      .rejects.toThrow('--reason is needed');
    await expect(t.run('review', '--reviewer-backup=reviewer.json', '--package=pkg.zip', '--verdict=listed', '--reason=', '--policy-version=d'))
      .rejects.toThrow('--reason is needed');
    expect(registryFromTurtle(t.files.get('reg.ttl') as string).entries).toHaveLength(1); // just the appointment
  });

  it('action and revoke and refuse-key all demand a reason', async () => {
    const t = await live();
    await expect(t.run('action', '--backup=owner.json', '--package=pkg.zip', '--action=suspend')).rejects.toThrow('--reason is needed');
    await expect(t.run('revoke', '--owner-backup=owner.json', `--reviewer-key=${reviewer.key.publicKey}`)).rejects.toThrow('--reason is needed');
    await expect(t.run('refuse-key', '--backup=owner.json', `--publisher-key=${publisher.key.publicKey}`)).rejects.toThrow('--reason is needed');
  });
});

describe('C2 — a listing records which policy version it was reviewed against', () => {
  it('review without --policy-version is refused; with it, status shows it', async () => {
    const t = await live();
    await expect(t.run('review', '--reviewer-backup=reviewer.json', '--package=pkg.zip', '--verdict=listed', '--reason=ok'))
      .rejects.toThrow('--policy-version is needed');
    expect(await t.run('review', '--reviewer-backup=reviewer.json', '--package=pkg.zip', '--verdict=listed',
      '--reason=ok', '--policy-version=listing-policy draft 2026-12-23')).toBe(0);
    t.lines.length = 0;
    expect(await t.run('status', '--package=pkg.zip', `--owner-key=${owner.key.publicKey}`)).toBe(0);
    expect(t.lines.join('\n')).toContain('policy listing-policy draft 2026-12-23');
  });
});

describe('C6 — only the owner revokes a reviewer', () => {
  it('a revocation signed by a non-owner key is refused by the tool', async () => {
    const t = await live();
    await expect(t.run('revoke', '--owner-backup=reviewer.json', `--reviewer-key=${reviewer.key.publicKey}`, '--reason=x'))
      .rejects.toThrow('only the registry owner');
    expect(registryFromTurtle(t.files.get('reg.ttl') as string).entries).toHaveLength(1);
  });
});

describe('C10 — a revoked reviewer\'s co-signs stop counting', () => {
  it('after the owner revokes, the revoked reviewer\'s listed review no longer lists', async () => {
    const t = await live();
    expect(await t.run('review', '--reviewer-backup=reviewer.json', '--package=pkg.zip', '--verdict=listed', '--reason=ok', '--policy-version=d')).toBe(0);
    expect(await t.run('revoke', '--owner-backup=owner.json', `--reviewer-key=${reviewer.key.publicKey}`, '--reason=no longer trusted')).toBe(0);
    t.lines.length = 0;
    expect(await t.run('status', '--package=pkg.zip', `--owner-key=${owner.key.publicKey}`)).toBe(1);
    expect(t.lines.join('\n')).toContain('state: pending');
    expect(t.lines.some((l) => l.includes('discounted entry 2: revoked'))).toBe(true);
  });
});

describe('C9 — refusing a publisher key un-lists every package it made', () => {
  it('the owner\'s refusal takes the status to publisher-refused', async () => {
    const t = await live();
    expect(await t.run('review', '--reviewer-backup=reviewer.json', '--package=pkg.zip', '--verdict=listed', '--reason=ok', '--policy-version=d')).toBe(0);
    expect(await t.run('refuse-key', '--backup=owner.json', `--publisher-key=${publisher.key.publicKey}`, '--reason=repeated policy breaches')).toBe(0);
    t.lines.length = 0;
    expect(await t.run('status', '--package=pkg.zip', `--owner-key=${owner.key.publicKey}`)).toBe(1);
    expect(t.lines.join('\n')).toContain('state: publisher-refused');
    expect(t.lines.join('\n')).toContain('repeated policy breaches');
  });

  it('a refusal by someone without standing is recorded but discounted, and the listing holds', async () => {
    const t = await live();
    expect(await t.run('review', '--reviewer-backup=reviewer.json', '--package=pkg.zip', '--verdict=listed', '--reason=ok', '--policy-version=d')).toBe(0);
    expect(await t.run('refuse-key', '--backup=stranger.json', `--publisher-key=${publisher.key.publicKey}`, '--reason=i object')).toBe(0);
    t.lines.length = 0;
    expect(await t.run('status', '--package=pkg.zip', `--owner-key=${owner.key.publicKey}`)).toBe(0);
    expect(t.lines.join('\n')).toContain('state: listed');
    expect(t.lines.some((l) => l.includes('discounted entry 3: no-standing'))).toBe(true);
  });
});

describe('C7 — a takedown is final', () => {
  it('a later listed review by another reviewer does not undo the owner\'s takedown', async () => {
    const t = await live();
    expect(await t.run('review', '--reviewer-backup=reviewer.json', '--package=pkg.zip', '--verdict=listed', '--reason=ok', '--policy-version=d')).toBe(0);
    expect(await t.run('action', '--backup=owner.json', '--package=pkg.zip', '--action=takedown', '--reason=a valid report')).toBe(0);
    expect(await t.run('review', '--reviewer-backup=second.json', '--package=pkg.zip', '--verdict=listed', '--reason=looks fine', '--policy-version=d')).toBe(0);
    t.lines.length = 0;
    expect(await t.run('status', '--package=pkg.zip', `--owner-key=${owner.key.publicKey}`)).toBe(1);
    expect(t.lines.join('\n')).toContain('state: taken-down');
    expect(t.lines.join('\n')).toContain('a valid report');
  });
});