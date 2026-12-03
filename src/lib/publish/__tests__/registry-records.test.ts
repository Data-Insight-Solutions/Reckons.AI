import { describe, it, expect, beforeAll } from 'vitest';
import { generateSigningKey, signPackage, createHandover, type SigningKey } from '../package-manifest';
import {
  append, emptyRegistry, listingStatus, registryFromTurtle, registryToTurtle, signRecord, verifyLog, verifyRecord,
  type Registry, type RegistryRecord,
} from '../registry-records';

/**
 * F217.2 — every registry control, driven with synthetic keys and packages. Matt, 2026-12-02: a
 * trusted person reviews each listing and co-signs it; it gates only the registry; the reviewer and
 * the publisher are two separate people.
 */
const enc = (s: string) => new TextEncoder().encode(s);
const PACKAGE = { 'kb-snapshot.ttl': enc('<urn:x:orchard> <urn:x:grows> "pears" .\n') };
const POLICY = 'listing-policy draft 2026-12-02 (not yet legally reviewed)';

let owner: SigningKey, reviewer: SigningKey, second: SigningKey, publisher: SigningKey, stranger: SigningKey;
let pkg: Record<string, Uint8Array>;

beforeAll(async () => {
  [owner, reviewer, second, publisher, stranger] = await Promise.all(Array.from({ length: 5 }, () => generateSigningKey()));
  pkg = await signPackage(PACKAGE, publisher);
});

let clock = Date.parse('2026-12-02T12:00:00Z');
const tick = () => new Date((clock += 60_000));

async function log(...recs: Promise<RegistryRecord>[]): Promise<Registry> {
  let reg = emptyRegistry(owner.publicKey);
  for (const r of recs) reg = await append(reg, await r);
  return reg;
}
const appoint = (who: SigningKey, name: string, alsoPublishesWith: string[] = [], by = owner) =>
  signRecord(by, { kind: 'appointment', reviewerKey: who.publicKey, reviewerName: name, alsoPublishesWith }, tick());
const review = async (by: SigningKey, verdict: 'listed' | 'refused' = 'listed', files = pkg, publisherKey = publisher.publicKey) => {
  const { packageDigest } = await import('../package-manifest');
  return signRecord(by, {
    kind: 'review', packageDigest: (await packageDigest(files))!, publisherKey, verdict,
    reason: verdict === 'listed' ? 'synthetic orchard notes, nothing the policy refuses' : 'refused for the test',
    policyVersion: POLICY, autoChecks: 'classifyStatement: 0 blocked, 0 mature',
  }, tick());
};
const act = async (by: SigningKey, action: 'suspend' | 'reinstate' | 'takedown') => {
  const { packageDigest } = await import('../package-manifest');
  return signRecord(by, { kind: 'action', packageDigest: (await packageDigest(pkg))!, action, reason: `${action} for the test` }, tick());
};

describe('a listing', () => {
  it('is listed when an appointed reviewer, who is not the publisher, co-signs it', async () => {
    const reg = await log(appoint(reviewer, 'A. Reviewer'), review(reviewer));
    const s = await listingStatus(reg, pkg, owner.publicKey);
    expect(s.state).toBe('listed');
    expect(s.review).toMatchObject({ reviewerName: 'A. Reviewer', verdict: 'listed', policyVersion: POLICY });
    expect(s.discounted).toEqual([]);
  });

  it('is pending with no review, and refused when the reviewer refuses it', async () => {
    expect((await listingStatus(await log(appoint(reviewer, 'A. Reviewer')), pkg, owner.publicKey)).state).toBe('pending');
    const s = await listingStatus(await log(appoint(reviewer, 'A. Reviewer'), review(reviewer, 'refused')), pkg, owner.publicKey);
    expect(s.state).toBe('refused');
    expect(s.review?.reason).toBe('refused for the test');
  });

  it('is invalid when one byte of the package changed after the co-signature', async () => {
    const reg = await log(appoint(reviewer, 'A. Reviewer'), review(reviewer));
    const altered = { ...pkg, 'kb-snapshot.ttl': enc('<urn:x:orchard> <urn:x:grows> "plums" .\n') };
    const s = await listingStatus(reg, altered, owner.publicKey);
    expect(s.state).toBe('invalid');
    expect(s.invalidBecause).toBe('the package is altered');
  });

  it('a co-signature for another package does not list this one', async () => {
    const other = await signPackage({ 'kb-snapshot.ttl': enc('<urn:x:a> <urn:x:b> "c" .\n') }, publisher);
    const reg = await log(appoint(reviewer, 'A. Reviewer'), review(reviewer, 'listed', other));
    expect((await listingStatus(reg, pkg, owner.publicKey)).state).toBe('pending');
  });
});

describe('who may co-sign', () => {
  it('a reviewer the owner never appointed does not count', async () => {
    const s = await listingStatus(await log(review(stranger)), pkg, owner.publicKey);
    expect(s.state).toBe('pending');
    expect(s.discounted).toEqual([{ kind: 'not-appointed', seq: 1 }]);
  });

  it('an appointment signed by anyone but the owner does not count', async () => {
    const s = await listingStatus(await log(appoint(reviewer, 'A. Reviewer', [], stranger), review(reviewer)), pkg, owner.publicKey);
    expect(s.state).toBe('pending');
  });

  it('a co-signature made before the appointment does not count', async () => {
    const s = await listingStatus(await log(review(reviewer), appoint(reviewer, 'A. Reviewer')), pkg, owner.publicKey);
    expect(s.state).toBe('pending');
    expect(s.discounted[0].kind).toBe('not-appointed');
  });

  it('a revoked reviewer\'s co-signatures stop counting, earlier ones too', async () => {
    const reg = await log(
      appoint(reviewer, 'A. Reviewer'), review(reviewer),
      signRecord(owner, { kind: 'revocation', reviewerKey: reviewer.publicKey, reason: 'key no longer trusted' }, tick()),
    );
    const s = await listingStatus(reg, pkg, owner.publicKey);
    expect(s.state).toBe('pending');
    expect(s.discounted).toEqual([{ kind: 'revoked', seq: 2 }]);
  });

  it('a co-signature naming a different publisher than the package does not count', async () => {
    const s = await listingStatus(await log(appoint(reviewer, 'A. Reviewer'), review(reviewer, 'listed', pkg, stranger.publicKey)), pkg, owner.publicKey);
    expect(s.discounted[0].kind).toBe('publisher-mismatch');
  });
});

describe('two separate people (Matt, 2026-12-02)', () => {
  it('refuses a reviewer co-signing a package made with their own key', async () => {
    const mine = await signPackage(PACKAGE, reviewer);
    const reg = await log(appoint(reviewer, 'A. Reviewer'), review(reviewer, 'listed', mine, reviewer.publicKey));
    const s = await listingStatus(reg, mine, owner.publicKey);
    expect(s.state).toBe('pending');
    expect(s.discounted).toEqual([{ kind: 'self-review', seq: 2 }]);
  });

  it('refuses a reviewer whose appointment declares the publisher key as theirs', async () => {
    const reg = await log(appoint(reviewer, 'A. Reviewer', [publisher.publicKey]), review(reviewer));
    expect((await listingStatus(reg, pkg, owner.publicKey)).discounted[0].kind).toBe('self-review');
  });

  it('refuses a reviewer whose key handed over to the publisher key (the same person, rotated)', async () => {
    const rotated = await signPackage(PACKAGE, publisher, { handovers: [await createHandover(reviewer, publisher.publicKey)] });
    const reg = await log(appoint(reviewer, 'A. Reviewer'), review(reviewer, 'listed', rotated));
    expect((await listingStatus(reg, rotated, owner.publicKey)).discounted[0].kind).toBe('self-review');
  });

  it('the owner\'s own package is listed by a second, separate reviewer', async () => {
    const ownersPkg = await signPackage(PACKAGE, owner);
    const reg = await log(
      appoint(owner, 'The Owner'), appoint(second, 'B. Reviewer'),
      review(owner, 'listed', ownersPkg, owner.publicKey), review(second, 'listed', ownersPkg, owner.publicKey),
    );
    const s = await listingStatus(reg, ownersPkg, owner.publicKey);
    expect(s.state).toBe('listed');
    expect(s.review?.reviewerName).toBe('B. Reviewer');
    expect(s.discounted).toEqual([{ kind: 'self-review', seq: 3 }]);
  });
});

describe('suspend, reinstate, take down, refuse a key', () => {
  it('a suspension holds a listing and a reinstatement lifts it', async () => {
    const reg = await log(appoint(reviewer, 'A. Reviewer'), review(reviewer), act(owner, 'suspend'));
    const s = await listingStatus(reg, pkg, owner.publicKey);
    expect(s.state).toBe('suspended');
    expect(s.action).toMatchObject({ what: 'suspended', reason: 'suspend for the test' });
    expect((await listingStatus(await append(reg, await act(reviewer, 'reinstate')), pkg, owner.publicKey)).state).toBe('listed');
  });

  it('a takedown is final for that package; a later reinstatement or review does not undo it', async () => {
    const reg = await log(appoint(reviewer, 'A. Reviewer'), review(reviewer), act(reviewer, 'takedown'), act(owner, 'reinstate'), review(reviewer));
    expect((await listingStatus(reg, pkg, owner.publicKey)).state).toBe('taken-down');
  });

  it('a stranger cannot suspend, and a revoked reviewer cannot reinstate', async () => {
    expect((await listingStatus(await log(appoint(reviewer, 'A. Reviewer'), review(reviewer), act(stranger, 'suspend')), pkg, owner.publicKey)).state).toBe('listed');
    const reg = await log(
      appoint(reviewer, 'A. Reviewer'), appoint(second, 'B. Reviewer'), review(second), act(reviewer, 'suspend'),
      signRecord(owner, { kind: 'revocation', reviewerKey: reviewer.publicKey, reason: 'left' }, tick()), act(reviewer, 'reinstate'),
    );
    // The suspension made while appointed still holds after the revocation; the revoked key's reinstatement does not count.
    expect((await listingStatus(reg, pkg, owner.publicKey)).state).toBe('suspended');
  });

  it('a refused publisher key un-lists every package it made, before or after review', async () => {
    const refuse = () => signRecord(owner, { kind: 'key-refusal', publisherKey: publisher.publicKey, reason: 'repeated policy breaches' }, tick());
    expect((await listingStatus(await log(appoint(reviewer, 'A. Reviewer'), review(reviewer), refuse()), pkg, owner.publicKey)).state).toBe('publisher-refused');
    expect((await listingStatus(await log(refuse(), appoint(reviewer, 'A. Reviewer'), review(reviewer)), pkg, owner.publicKey)).state).toBe('publisher-refused');
  });
});

describe('the trusted owner', () => {
  it('a registry naming another owner is invalid, however well its own records verify', async () => {
    let forged = emptyRegistry(stranger.publicKey);
    forged = await append(forged, await appoint(reviewer, 'A. Reviewer', [], stranger));
    forged = await append(forged, await review(reviewer));
    expect(await verifyLog(forged)).toEqual([]);
    expect((await listingStatus(forged, pkg, stranger.publicKey)).state).toBe('listed'); // listed only under its own claim
    const s = await listingStatus(forged, pkg, owner.publicKey);
    expect(s.state).toBe('invalid');
    expect(s.invalidBecause).toContain('different owner key');
  });
});

describe('the log is tamper-evident', () => {
  it('a whole log verifies', async () => {
    expect(await verifyLog(await log(appoint(reviewer, 'A. Reviewer'), review(reviewer), act(owner, 'suspend')))).toEqual([]);
  });

  it('an edited record breaks its signature and its hash, and the listing is invalid', async () => {
    const reg = await log(appoint(reviewer, 'A. Reviewer'), review(reviewer, 'refused'));
    const r = reg.entries[1].record as RegistryRecord & { verdict: string };
    const edited: Registry = { ...reg, entries: [reg.entries[0], { ...reg.entries[1], record: { ...r, verdict: 'listed' } as RegistryRecord }] };
    expect((await verifyLog(edited)).map((p) => p.kind).sort()).toEqual(['hash', 'signature']);
    expect((await listingStatus(edited, pkg, owner.publicKey)).state).toBe('invalid');
  });

  it('a deleted entry and a reordered pair are both detected', async () => {
    const reg = await log(appoint(reviewer, 'A. Reviewer'), review(reviewer), act(owner, 'suspend'));
    const deleted: Registry = { ...reg, entries: [reg.entries[0], reg.entries[2]] };
    expect((await verifyLog(deleted)).some((p) => p.kind === 'link' || p.kind === 'sequence')).toBe(true);
    const reordered: Registry = { ...reg, entries: [reg.entries[1], reg.entries[0], reg.entries[2]] };
    expect((await verifyLog(reordered)).length).toBeGreaterThan(0);
  });

  it('a signature for one kind of record cannot be replayed as another kind', async () => {
    const a = await appoint(reviewer, 'A. Reviewer');
    const forged = { ...a, kind: 'revocation', reason: 'forged' } as unknown as RegistryRecord;
    expect(await verifyRecord(a)).toBe(true);
    expect(await verifyRecord(forged)).toBe(false);
  });
});

describe('Turtle', () => {
  it('round-trips: the same log verifies and decides the same way after writing and reading', async () => {
    const reg = await log(appoint(reviewer, 'A. Reviewer', [stranger.publicKey, second.publicKey]), review(reviewer), act(owner, 'suspend'));
    const text = await registryToTurtle(reg);
    expect(text).toContain('kpred:registry-signature');
    const back = registryFromTurtle(text);
    expect(await verifyLog(back)).toEqual([]);
    expect((await listingStatus(back, pkg, owner.publicKey)).state).toBe('suspended');
    expect(back.entries.map((e) => e.hash)).toEqual(reg.entries.map((e) => e.hash));
  });

  it('refuses a file that is not a registry', () => {
    expect(() => registryFromTurtle('<urn:x:a> <urn:x:b> "c" .')).toThrow('not a registry');
  });
});
