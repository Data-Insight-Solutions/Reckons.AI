import { describe, it, expect } from 'vitest';
import {
  type KeyStore, type SigningKeyRow, ensureSigningKey, signWithMyKey, handOverToNewKey, backupText,
  restoreFromBackup, relationToMe, currentSigningKey, checkPackage, signatureHeadline,
} from '../signing-key';
import { verifyPackage, keyFingerprint } from '../package-manifest';

/** An in-memory stand-in for the app database's signingKeys table. */
function memStore(): KeyStore & { rows: Map<string, SigningKeyRow> } {
  const rows = new Map<string, SigningKeyRow>();
  return {
    rows,
    toArray: async () => [...rows.values()].map((r) => structuredClone(r)),
    put: async (r) => rows.set(r.id, structuredClone(r)),
  };
}

const files = () => ({ 'kb-snapshot.ttl': new TextEncoder().encode('<urn:x/a> <urn:x/p> "synthetic" .\n') });
const FAST = 1_000; // test-only iteration count; the real default is 600,000

describe('the device signing key (F217.1)', () => {
  it('is made once, on first use, and reused after', async () => {
    const s = memStore();
    const a = await ensureSigningKey(s);
    const b = await ensureSigningKey(s);
    expect(a.created).toBe(true);
    expect(b.created).toBe(false);
    expect(b.row.id).toBe(a.row.id);
    expect(a.row.id).toBe(await keyFingerprint(a.row.publicKey));
  });

  it('signs a package that verifies as intact under this key', async () => {
    const s = memStore();
    const { files: signed, row } = await signWithMyKey(files(), s);
    const v = await verifyPackage(signed);
    expect(v.state).toBe('intact');
    if (v.state !== 'unsigned') expect(v.fingerprint).toBe(row.id);
    expect(relationToMe(row.id, await s.toArray())).toBe('mine');
  });

  it('a handover makes a new current key; its packages carry the verified chain; old ones say earlier key', async () => {
    const s = memStore();
    const { files: before, row: first } = await signWithMyKey(files(), s);
    const second = await handOverToNewKey(s);
    expect(second.id).not.toBe(first.id);
    expect((await currentSigningKey(s))?.id).toBe(second.id);

    const after = await verifyPackage((await signWithMyKey(files(), s)).files);
    if (after.state === 'unsigned') throw new Error('unreachable');
    expect(after.state).toBe('intact');
    expect(after.earlierKeys).toEqual([{ fingerprint: first.id, verified: true }]);

    const old = await verifyPackage(before);
    expect(old.state).toBe('intact');
    if (old.state !== 'unsigned') expect(relationToMe(old.fingerprint, await s.toArray())).toBe('my-earlier');
  });

  it('backs up to a passphrase-protected file and restores on another device', async () => {
    const here = memStore();
    await ensureSigningKey(here);
    await handOverToNewKey(here);
    const { text, row } = await backupText('correct horse battery', here, FAST);
    expect(text).not.toContain(row.privateJwk!.d!); // the private half is not in the clear

    const there = memStore();
    const restored = await restoreFromBackup(text, 'correct horse battery', there);
    expect(restored.id).toBe(row.id);
    expect(restored.state).toBe('current');
    // The handover travelled with it, so packages signed on the new device still show the chain.
    const v = await verifyPackage((await signWithMyKey(files(), there)).files);
    if (v.state === 'unsigned') throw new Error('unreachable');
    expect(v.state).toBe('intact');
    expect(v.earlierKeys).toHaveLength(1);
    expect(v.earlierKeys[0].verified).toBe(true);
  });

  it('a wrong passphrase is refused and nothing is stored', async () => {
    const here = memStore();
    await ensureSigningKey(here);
    const { text } = await backupText('correct horse battery', here, FAST);
    const there = memStore();
    await expect(restoreFromBackup(text, 'wrong horse battery', there)).rejects.toThrow(/wrong passphrase/);
    expect(there.rows.size).toBe(0);
  });

  it('a file whose public key was swapped does not decrypt (the key is bound to the ciphertext)', async () => {
    const here = memStore();
    await ensureSigningKey(here);
    const { text } = await backupText('correct horse battery', here, FAST);
    const other = (await ensureSigningKey(memStore())).row.publicKey;
    const swapped = JSON.stringify({ ...JSON.parse(text), publicKey: other });
    await expect(restoreFromBackup(swapped, 'correct horse battery', memStore())).rejects.toThrow(/wrong passphrase|damaged/);
  });

  it('restoring over a different key keeps that key as an earlier one', async () => {
    const here = memStore();
    const { row: mine } = await ensureSigningKey(here);
    const { text } = await backupText('correct horse battery', here, FAST);
    const there = memStore();
    const { row: theirs } = await ensureSigningKey(there);
    await restoreFromBackup(text, 'correct horse battery', there);
    expect(relationToMe(mine.id, await there.toArray())).toBe('mine');
    expect(relationToMe(theirs.id, await there.toArray())).toBe('my-earlier');
  });

  it('refuses short passphrases, other files, and absurd iteration counts', async () => {
    const here = memStore();
    await ensureSigningKey(here);
    await expect(backupText('short', here, FAST)).rejects.toThrow(/at least 8/);
    await expect(restoreFromBackup('{"format":"something-else"}', 'whatever!', memStore())).rejects.toThrow(/not a signing-key backup/);
    const { text } = await backupText('correct horse battery', here, FAST);
    const f = JSON.parse(text);
    f.kdf.iterations = 1;
    await expect(restoreFromBackup(JSON.stringify(f), 'correct horse battery', memStore())).rejects.toThrow(/unusable/);
  });

  it('there is nothing to back up or hand over before a key exists', async () => {
    await expect(backupText('correct horse battery', memStore(), FAST)).rejects.toThrow(/no key/);
    await expect(handOverToNewKey(memStore())).rejects.toThrow(/no key/);
  });
});

describe('checking a package on import (F217.1)', () => {
  it('says intact and "your key" for this device\'s own package', async () => {
    const s = memStore();
    const { files: signed } = await signWithMyKey(files(), s);
    const c = await checkPackage(signed, s);
    expect(c.state).toBe('intact');
    expect(c.relation).toBe('mine');
    expect(signatureHeadline(c)).toMatch(/^signed and intact · key [0-9a-f]{4} [0-9a-f]{4} [0-9a-f]{4} [0-9a-f]{4} \(your key\) · \d{4}-\d{2}-\d{2}$/);
  });

  it('names a stranger\'s key without a name, and lists what was altered', async () => {
    const { files: signed } = await signWithMyKey(files(), memStore());
    const c = await checkPackage({ ...signed, 'kb-snapshot.ttl': new Uint8Array([1, 2]) }, memStore());
    expect(c.state).toBe('altered');
    expect(c.relation).toBe(null);
    expect(c.problems).toEqual(['kb-snapshot.ttl is not the file that was signed']);
    expect(signatureHeadline(c)).toMatch(/^signed but altered · key [0-9a-f ]{19} · /);
  });

  it('an unsigned package says so', async () => {
    const c = await checkPackage(files(), memStore());
    expect(c).toEqual({ state: 'unsigned', files: 1 });
    expect(signatureHeadline(c)).toMatch(/^unsigned/);
  });
});
