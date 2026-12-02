import { describe, it, expect } from 'vitest';
import {
  MANIFEST_PATH, signPackage, verifyPackage, generateSigningKey, createHandover, verifyHandover,
  keyFingerprint, shortFingerprint, toBase64Url, fromBase64Url, describeProblem,
} from '../package-manifest';

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);

function pkg(): Record<string, Uint8Array> {
  return {
    'kb-snapshot.ttl': enc('<urn:x/a> <urn:x/p> "a synthetic fact" .\n'),
    'media/lamp.png': new Uint8Array([137, 80, 78, 71, 1, 2, 3]),
    'models/door.glb': new Uint8Array([103, 108, 84, 70, 9, 9]),
  };
}

describe('signPackage / verifyPackage (F217.1)', () => {
  it('a package signed and left alone verifies as intact, with its key, time and file count', async () => {
    const key = await generateSigningKey();
    const signed = await signPackage(pkg(), key, { now: new Date('2026-12-02T10:00:00Z') });
    const v = await verifyPackage(signed);
    expect(v.state).toBe('intact');
    if (v.state === 'unsigned') throw new Error('unreachable');
    expect(v.publicKey).toBe(key.publicKey);
    expect(v.fingerprint).toBe(await keyFingerprint(key.publicKey));
    expect(v.signedAt).toBe('2026-12-02T10:00:00.000Z');
    expect(v.files).toBe(3);
    expect(v.problems).toEqual([]);
  });

  it('the manifest is Turtle that names every file with its SHA-256', async () => {
    const signed = await signPackage(pkg(), await generateSigningKey());
    const ttl = dec(signed[MANIFEST_PATH]);
    expect(ttl).toContain('ktype:PackageManifest');
    expect(ttl).toContain('"media/lamp.png"');
    expect(ttl.match(/"sha256:[0-9a-f]{64}"/g)).toHaveLength(3);
    expect(ttl).toContain('kpred:signature');
  });

  it('does not change the files it was given, and refuses a package that already has a manifest', async () => {
    const files = pkg();
    const signed = await signPackage(files, await generateSigningKey());
    expect(MANIFEST_PATH in files).toBe(false);
    await expect(signPackage(signed, await generateSigningKey())).rejects.toThrow(/already has a manifest/);
  });

  it('a package with no manifest is unsigned, and still counts its files', async () => {
    expect(await verifyPackage(pkg())).toEqual({ state: 'unsigned', files: 3 });
  });

  it('one changed byte in a data file is reported as that file changed', async () => {
    const signed = await signPackage(pkg(), await generateSigningKey());
    const bytes = signed['media/lamp.png'].slice();
    bytes[3] ^= 1;
    const v = await verifyPackage({ ...signed, 'media/lamp.png': bytes });
    expect(v.state).toBe('altered');
    if (v.state === 'unsigned') throw new Error('unreachable');
    expect(v.problems).toEqual([{ kind: 'changed', path: 'media/lamp.png' }]);
  });

  it('a snapshot re-saved after signing counts as altered even if it means the same (exactly which bytes)', async () => {
    const signed = await signPackage(pkg(), await generateSigningKey());
    const v = await verifyPackage({ ...signed, 'kb-snapshot.ttl': enc('<urn:x/a>  <urn:x/p> "a synthetic fact" .\n') });
    expect(v.state).toBe('altered');
  });

  it('a removed file and an added file are each named', async () => {
    const signed = await signPackage(pkg(), await generateSigningKey());
    const { ['models/door.glb']: _gone, ...rest } = signed;
    const v = await verifyPackage({ ...rest, 'media/extra.gif': new Uint8Array([1]) });
    if (v.state === 'unsigned') throw new Error('unreachable');
    expect(v.problems).toEqual([{ kind: 'missing', path: 'models/door.glb' }, { kind: 'added', path: 'media/extra.gif' }]);
  });

  it('an edited fact in the manifest (a hash swapped to match a substituted file) breaks the signature', async () => {
    const signed = await signPackage(pkg(), await generateSigningKey());
    const evil = enc('<urn:x/a> <urn:x/p> "a different fact" .\n');
    const { sha256Hex } = await import('../package-manifest');
    const ttl = dec(signed[MANIFEST_PATH]);
    const oldHash = `sha256:${await sha256Hex(signed['kb-snapshot.ttl'])}`;
    const forged = ttl.replace(oldHash, `sha256:${await sha256Hex(evil)}`);
    expect(forged).not.toBe(ttl);
    const v = await verifyPackage({ ...signed, 'kb-snapshot.ttl': evil, [MANIFEST_PATH]: enc(forged) });
    if (v.state === 'unsigned') throw new Error('unreachable');
    expect(v.state).toBe('altered');
    expect(v.problems).toEqual([{ kind: 'signature' }]);
  });

  it('re-signing with another key under the original key is caught', async () => {
    const real = await generateSigningKey();
    const other = await generateSigningKey();
    const signed = await signPackage(pkg(), real);
    const ttl = dec(signed[MANIFEST_PATH]).replace(real.publicKey, other.publicKey);
    const v = await verifyPackage({ ...signed, [MANIFEST_PATH]: enc(ttl) });
    expect(v.state).toBe('altered');
  });

  it('reformatting the manifest itself (order, spacing, full IRIs) does not break it', async () => {
    const signed = await signPackage(pkg(), await generateSigningKey());
    const { Parser, Writer } = await import('n3');
    const quads = new Parser().parse(dec(signed[MANIFEST_PATH])).reverse();
    const plain = await new Promise<string>((res, rej) => {
      const w = new Writer({ format: 'N-Triples' });
      w.addQuads(quads);
      w.end((e: Error | null, out: string) => (e ? rej(e) : res(out)));
    });
    const v = await verifyPackage({ ...signed, [MANIFEST_PATH]: enc(plain) });
    expect(v.state).toBe('intact');
  });

  it('a manifest that does not parse is reported, not thrown', async () => {
    const v = await verifyPackage({ ...pkg(), [MANIFEST_PATH]: enc('this is not turtle <<<') });
    if (v.state === 'unsigned') throw new Error('unreachable');
    expect(v.state).toBe('altered');
    expect(v.problems[0].kind).toBe('unreadable');
  });

  it('folder entries in a zip are not files', async () => {
    const signed = await signPackage(pkg(), await generateSigningKey());
    const v = await verifyPackage({ ...signed, 'media/': new Uint8Array() });
    expect(v.state).toBe('intact');
  });

  it('refuses to sign a path that climbs out of the package', async () => {
    await expect(signPackage({ '../evil.ttl': enc('x') }, await generateSigningKey())).rejects.toThrow(/cannot hold the path/);
  });
});

describe('key handover (Matt, 2026-12-01: "Backup file + handover")', () => {
  it('a handover verifies only with the old key it names', async () => {
    const oldKey = await generateSigningKey();
    const newKey = await generateSigningKey();
    const h = await createHandover(oldKey, newKey.publicKey);
    expect(await verifyHandover(h)).toBe(true);
    expect(await verifyHandover({ ...h, to: (await generateSigningKey()).publicKey })).toBe(false);
  });

  it('a package signed by the new key shows the chain back to the old one', async () => {
    const k1 = await generateSigningKey();
    const k2 = await generateSigningKey();
    const k3 = await generateSigningKey();
    const handovers = [await createHandover(k1, k2.publicKey), await createHandover(k2, k3.publicKey)];
    const v = await verifyPackage(await signPackage(pkg(), k3, { handovers }));
    if (v.state === 'unsigned') throw new Error('unreachable');
    expect(v.state).toBe('intact');
    expect(v.earlierKeys).toEqual([
      { fingerprint: await keyFingerprint(k2.publicKey), verified: true },
      { fingerprint: await keyFingerprint(k1.publicKey), verified: true },
    ]);
  });

  it('a handover the old key never signed makes the package altered, even when the manifest signature is good', async () => {
    const k1 = await generateSigningKey();
    const k2 = await generateSigningKey();
    const forged = { ...(await createHandover(k2, k2.publicKey)), from: k1.publicKey, to: k2.publicKey };
    const v = await verifyPackage(await signPackage(pkg(), k2, { handovers: [forged] }));
    if (v.state === 'unsigned') throw new Error('unreachable');
    expect(v.state).toBe('altered');
    expect(v.problems).toEqual([{ kind: 'handover', fingerprint: await keyFingerprint(k1.publicKey) }]);
  });
});

describe('helpers', () => {
  it('base64url round-trips and refuses other alphabets', () => {
    const b = new Uint8Array([0, 251, 255, 62, 63]);
    expect(fromBase64Url(toBase64Url(b))).toEqual(b);
    expect(() => fromBase64Url('a+b/')).toThrow();
  });

  it('the short fingerprint is 16 hex digits in fours', () => {
    expect(shortFingerprint('0123456789abcdef0123')).toBe('0123 4567 89ab cdef');
  });

  it('every problem has a sentence', () => {
    expect(describeProblem({ kind: 'changed', path: 'a.ttl' })).toBe('a.ttl is not the file that was signed');
    expect(describeProblem({ kind: 'signature' })).toMatch(/changed after it was signed/);
  });
});
