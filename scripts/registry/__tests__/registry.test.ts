import { describe, it, expect, beforeAll } from 'vitest';
import { zipSync } from 'fflate';
import { signPackage, type SigningKey } from '../../../src/lib/publish/package-manifest';
import { backupText, ensureSigningKey, type KeyStore, type SigningKeyRow } from '../../../src/lib/publish/signing-key';
import { registryFromTurtle, registryToTurtle } from '../../../src/lib/publish/registry-records';
import { runRegistry, type Io } from '../registry';

/**
 * F217.2 — the registry tool end to end, on synthetic keys and packages, with files kept in memory.
 * Backups are real passphrase-protected files (fewer key-derivation rounds, so the suite stays fast).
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

let owner: Person, reviewer: Person, publisher: Person;
beforeAll(async () => { [owner, reviewer, publisher] = await Promise.all([person(), person(), person()]); });

async function setup(snapshot = '<urn:x:orchard> <urn:x:grows> "pears" .\n', by: SigningKey = publisher.key, extra: Record<string, Uint8Array> = {}) {
  const files = new Map<string, string | Uint8Array>([
    ['owner.json', owner.backup], ['reviewer.json', reviewer.backup], ['publisher.json', publisher.backup],
    ['pkg.zip', zipSync(await signPackage({ 'kb-snapshot.ttl': enc(snapshot), ...extra }, by, { attest: { name: 'P. Sharer', policy: 'd' } }))],
  ]);
  const lines: string[] = [];
  const asked: string[] = [];
  const io = memIo(files, lines, asked);
  const run = (...argv: string[]) => runRegistry([argv[0], '--registry=reg.ttl', ...argv.slice(1)], io, () => new Date('2026-12-02T12:00:00Z'));
  return { files, lines, asked, run };
}

describe('registry tool', () => {
  it('owner starts it, appoints a reviewer, the reviewer co-signs, and status says listed', async () => {
    const t = await setup();
    expect(await t.run('init', '--owner-backup=owner.json')).toBe(0);
    expect(await t.run('appoint', '--owner-backup=owner.json', `--reviewer-key=${reviewer.key.publicKey}`, '--name=A. Reviewer')).toBe(0);
    expect(await t.run('review', '--reviewer-backup=reviewer.json', '--package=pkg.zip', '--verdict=listed',
      '--reason=synthetic orchard notes', '--attest=yes')).toBe(0);
    expect(t.lines).toContain('publish gate: allow (0 refused, 0 declined) over 2 text file(s); hidden-content check: nothing found');
    expect(await t.run('status', '--package=pkg.zip', `--owner-key=${owner.key.publicKey}`)).toBe(0);
    expect(t.lines).toContain('state: listed');
    expect(await t.run('verify')).toBe(0);
    expect(registryFromTurtle(t.files.get('reg.ttl') as string).entries).toHaveLength(2);
  });

  it('never prints the passphrase or the private key', async () => {
    const t = await setup();
    await t.run('init', '--owner-backup=owner.json');
    await t.run('appoint', '--owner-backup=owner.json', `--reviewer-key=${reviewer.key.publicKey}`, '--name=A. Reviewer');
    const out = t.lines.join('\n') + (t.files.get('reg.ttl') as string);
    expect(out).not.toContain(PASS);
    expect(out).not.toMatch(/"d"\s*:/);
    expect(t.asked).toEqual(['owner.json', 'owner.json']);
  });

  it('will not sign listed when the automatic gate declines, whatever the reviewer says; refused is still recorded', async () => {
    // The gate's own Tier 2 sample (publish-gate.test.ts): lawful adult fiction the registry declines to carry.
    const sample = 'An erotic story about two consenting adults on a rainy afternoon.';
    const { classifyForDistribution } = await import('../../../src/lib/safety/content-policy');
    expect(classifyForDistribution(sample).verdict).toBe('decline');
    const t = await setup(`<urn:x:a> <urn:x:says> "${sample}" .\n`);
    await t.run('init', '--owner-backup=owner.json');
    await t.run('appoint', '--owner-backup=owner.json', `--reviewer-key=${reviewer.key.publicKey}`, '--name=A. Reviewer');
    expect(await t.run('review', '--reviewer-backup=reviewer.json', '--package=pkg.zip', '--verdict=listed', '--reason=looks fine to me', '--attest=yes')).toBe(2);
    expect(t.lines.some((l) => l.startsWith('not signed: the automatic gate declines this package'))).toBe(true);
    expect(registryFromTurtle(t.files.get('reg.ttl') as string).entries).toHaveLength(1);
    expect(await t.run('review', '--reviewer-backup=reviewer.json', '--package=pkg.zip', '--verdict=refused', '--reason=the gate declines it', '--attest=yes')).toBe(0);
    expect(await t.run('status', '--package=pkg.zip', `--owner-key=${owner.key.publicKey}`)).toBe(1);
    expect(t.lines).toContain('state: refused');
  });

  it('text nobody can see stops a listing; contact details need the reviewer to say they looked, and are never printed', async () => {
    const start = async (words: string) => {
      const t = await setup();
      t.files.set('pkg.zip', zipSync(await signPackage({ 'kb-snapshot.ttl': enc(`<urn:x:a> <urn:x:p> "${words}" .`) }, publisher.key, { attest: { name: 'P. Sharer', policy: 'd' } })));
      await t.run('init', '--owner-backup=owner.json');
      await t.run('appoint', '--owner-backup=owner.json', `--reviewer-key=${reviewer.key.publicKey}`, '--name=A. Reviewer');
      const review = (verdict: string, ...more: string[]) => t.run('review', '--reviewer-backup=reviewer.json', '--package=pkg.zip', `--verdict=${verdict}`, '--reason=r', '--attest=yes', ...more);
      return { t, review };
    };
    const a = await start('a\u200Bb');
    expect(await a.review('listed', '--looked=yes')).toBe(2);
    expect(a.t.lines.join('\n')).toContain('that nobody can see');
    expect(await a.review('refused')).toBe(0);
    const b = await start('write to someone@example.com');
    expect(await b.review('listed')).toBe(2);
    expect(b.t.lines.join('\n')).toContain('kb-snapshot.ttl: 1 × e-mail address');
    expect(await b.review('listed', '--looked=yes')).toBe(0);
    expect(b.t.lines.join('\n') + b.t.files.get('reg.ttl')).not.toContain('someone@example.com');
  });

  it('refuses to co-sign a package made with the reviewer\'s own key', async () => {
    const t = await setup(undefined, reviewer.key);
    await t.run('init', '--owner-backup=owner.json');
    await t.run('appoint', '--owner-backup=owner.json', `--reviewer-key=${reviewer.key.publicKey}`, '--name=A. Reviewer');
    expect(await t.run('review', '--reviewer-backup=reviewer.json', '--package=pkg.zip', '--verdict=listed', '--reason=mine', '--attest=yes')).toBe(2);
    expect(t.lines).toContain('not signed: this package was made with the reviewer\'s own key; a second person must review it');
  });

  it('suspends through the action command, and only the owner reinstates', async () => {
    const t = await setup();
    await t.run('init', '--owner-backup=owner.json');
    await t.run('appoint', '--owner-backup=owner.json', `--reviewer-key=${reviewer.key.publicKey}`, '--name=A. Reviewer');
    await t.run('review', '--reviewer-backup=reviewer.json', '--package=pkg.zip', '--verdict=listed', '--reason=ok', '--attest=yes');
    await t.run('action', '--backup=owner.json', '--package=pkg.zip', '--action=suspend', '--reason=a report came in');
    expect(await t.run('status', '--package=pkg.zip', `--owner-key=${owner.key.publicKey}`)).toBe(1);
    expect(t.lines).toContain('suspended: a report came in');
    // Only the owner reinstates: a reviewer's reinstatement is recorded but does not count.
    await t.run('action', '--backup=reviewer.json', '--package=pkg.zip', '--action=reinstate', '--reason=report checked');
    expect(await t.run('status', '--package=pkg.zip', `--owner-key=${owner.key.publicKey}`)).toBe(1);
    expect(t.lines).toContain('discounted entry 4: no-standing');
    await t.run('action', '--backup=owner.json', '--package=pkg.zip', '--action=reinstate', '--reason=report checked');
    expect(await t.run('status', '--package=pkg.zip', `--owner-key=${owner.key.publicKey}`)).toBe(0);
  });

  it('status under a different trusted owner key says invalid', async () => {
    const t = await setup();
    await t.run('init', '--owner-backup=owner.json');
    expect(await t.run('status', '--package=pkg.zip', `--owner-key=${publisher.key.publicKey}`)).toBe(1);
    expect(t.lines).toContain('because the registry names a different owner key than the one trusted');
  });

  it('will not append to a log that has been edited', async () => {
    const t = await setup();
    await t.run('init', '--owner-backup=owner.json');
    await t.run('appoint', '--owner-backup=owner.json', `--reviewer-key=${reviewer.key.publicKey}`, '--name=A. Reviewer');
    t.files.set('reg.ttl', (t.files.get('reg.ttl') as string).replace('A. Reviewer', 'Someone Else'));
    expect(await t.run('verify')).toBe(1);
    await expect(t.run('revoke', '--owner-backup=owner.json', `--reviewer-key=${reviewer.key.publicKey}`, '--reason=x')).rejects.toThrow('not whole');
  });

  it('gates prose in any file that reads as text, an .svg included, and names what it could not read (review finding 7)', async () => {
    const sample = 'An erotic story about two consenting adults on a rainy afternoon.';
    const t = await setup(undefined, publisher.key, {
      'icon.svg': enc(`<svg xmlns="http://www.w3.org/2000/svg"><text>${sample}</text></svg>`),
      'model.bin': new Uint8Array([0xff, 0xfe, 0x00, 0x80]),
    });
    await t.run('init', '--owner-backup=owner.json');
    await t.run('appoint', '--owner-backup=owner.json', `--reviewer-key=${reviewer.key.publicKey}`, '--name=A. Reviewer');
    expect(await t.run('review', '--reviewer-backup=reviewer.json', '--package=pkg.zip', '--verdict=listed', '--reason=ok', '--attest=yes')).toBe(2);
    expect(t.lines.find((l) => l.startsWith('publish gate:'))).toBe('publish gate: decline (0 refused, 1 declined) over 3 text file(s); 1 file(s) not text, not read by the gate: model.bin; hidden-content check: nothing found');
  });

  it('only the registry owner\'s key appoints or revokes (review finding 8)', async () => {
    const t = await setup();
    await t.run('init', '--owner-backup=owner.json');
    await expect(t.run('appoint', '--owner-backup=reviewer.json', `--reviewer-key=${reviewer.key.publicKey}`, '--name=Self Appointed')).rejects.toThrow('only the registry owner');
    expect(registryFromTurtle(t.files.get('reg.ttl') as string).entries).toHaveLength(0);
  });

  it('a pinned head catches a log whose newest entries were cut off', async () => {
    const t = await setup();
    await t.run('init', '--owner-backup=owner.json');
    await t.run('appoint', '--owner-backup=owner.json', `--reviewer-key=${reviewer.key.publicKey}`, '--name=A. Reviewer');
    await t.run('review', '--reviewer-backup=reviewer.json', '--package=pkg.zip', '--verdict=listed', '--reason=ok', '--attest=yes');
    await t.run('action', '--backup=owner.json', '--package=pkg.zip', '--action=takedown', '--reason=a valid report');
    t.lines.length = 0;
    expect(await t.run('head')).toBe(0);
    const pinned = t.lines[0];
    expect(pinned).toMatch(/^3:sha256:[0-9a-f]{64}$/);
    const reg = registryFromTurtle(t.files.get('reg.ttl') as string);
    t.files.set('reg.ttl', await registryToTurtle({ ...reg, entries: reg.entries.slice(0, 2) })); // the takedown cut off
    expect(await t.run('verify')).toBe(0); // the file alone cannot tell
    expect(await t.run('verify', `--head=${pinned}`)).toBe(1);
    expect(await t.run('status', '--package=pkg.zip', `--owner-key=${owner.key.publicKey}`, `--head=${pinned}`)).toBe(1);
    expect(t.lines.some((l) => l.includes('truncated at entry 3'))).toBe(true);
  });
});
