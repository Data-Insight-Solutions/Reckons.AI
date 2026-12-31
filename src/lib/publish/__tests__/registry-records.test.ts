import { describe, it, expect, beforeAll } from 'vitest';
import { attestation, generateSigningKey, signPackage, createHandover, packageDigest, sha256Hex, type SigningKey } from '../package-manifest';
import {
  append, emptyRegistry, headOf, listingStatus, registryFromTurtle, registryToTurtle, signRecord, verifyLog, verifyRecord,
  GENESIS, type Registry, type RegistryRecord, type RecordBody,
} from '../registry-records';

/**
 * F217.2 — every registry control, driven with synthetic keys and packages. Matt, 2026-12-02: a
 * trusted person reviews each listing and co-signs it; it gates only the registry; the reviewer and
 * the publisher are two separate people. The later cases cover the holes a security review found on
 * 2026-12-02 (log entries deleted and re-chained, reviews lifting suspensions, reinstatement by a
 * reviewer, actions by a revoked key, records carried between registries).
 */
const enc = (s: string) => new TextEncoder().encode(s);
const PACKAGE = { 'kb-snapshot.ttl': enc('<urn:x:orchard> <urn:x:grows> "pears" .\n') };
const POLICY = 'listing-policy draft 2026-12-02 (not yet legally reviewed)';

const attest = { name: 'P. Sharer', policy: POLICY };

let owner: SigningKey, reviewer: SigningKey, second: SigningKey, publisher: SigningKey, stranger: SigningKey;
let pkg: Record<string, Uint8Array>;
let digest: string;
const trusted = { ownerKey: '' };

beforeAll(async () => {
  [owner, reviewer, second, publisher, stranger] = await Promise.all(Array.from({ length: 5 }, () => generateSigningKey()));
  pkg = await signPackage(PACKAGE, publisher, { attest });
  digest = (await packageDigest(pkg))!;
  trusted.ownerKey = owner.publicKey;
});

let clock = Date.parse('2026-12-02T12:00:00Z');
const tick = () => new Date((clock += 60_000));

/** A record maker: signs for whatever position the registry is at when it runs. */
type Make = (reg: Registry) => Promise<RegistryRecord>;
const by = (key: SigningKey, body: () => RecordBody): Make => (reg) => signRecord(key, reg, body(), tick());

async function log(...makers: Make[]): Promise<Registry> {
  let reg = emptyRegistry(owner.publicKey, 'test-registry');
  for (const make of makers) reg = await append(reg, await make(reg));
  return reg;
}

const appoint = (who: SigningKey, name: string, alsoPublishesWith: string[] = [], signer = owner) =>
  by(signer, () => ({ kind: 'appointment', reviewerKey: who.publicKey, reviewerName: name, alsoPublishesWith }));
const revoke = (who: SigningKey) => by(owner, () => ({ kind: 'revocation', reviewerKey: who.publicKey, reason: 'key no longer trusted' }));
const review = (signer: SigningKey, verdict: 'listed' | 'refused' = 'listed', d?: string, publisherKey?: string) =>
  by(signer, () => ({
    kind: 'review', packageDigest: d ?? digest, publisherKey: publisherKey ?? publisher.publicKey, verdict,
    reason: verdict === 'listed' ? 'synthetic orchard notes, nothing the policy refuses' : 'refused for the test',
    policyVersion: POLICY, autoChecks: 'publish gate: allow', attestation: attestation('reviewer', POLICY),
  }));
const act = (signer: SigningKey, action: 'suspend' | 'reinstate' | 'takedown') =>
  by(signer, () => ({ kind: 'action', packageDigest: digest, action, reason: `${action} for the test` }));
const refuseKey = () => by(owner, () => ({ kind: 'key-refusal', publisherKey: publisher.publicKey, reason: 'repeated policy breaches' }));
const status = (reg: Registry, files = pkg, t: Parameters<typeof listingStatus>[2] = trusted) => listingStatus(reg, files, t);

describe('both sides attest, and everyone is named (Matt, 2026-12-30)', () => {
  const plain = (extra: Partial<Extract<RecordBody, { kind: 'review' }>>, d?: string) => by(reviewer, () => ({ kind: 'review', packageDigest: d ?? digest, publisherKey: publisher.publicKey, verdict: 'listed', reason: 'fine', policyVersion: POLICY, autoChecks: 'allow', ...extra }));
  it('names the sharer and every reviewer, with their keys and the policy', async () => {
    const s = await status(await log(appoint(reviewer, 'A. Reviewer'), appoint(second, 'B. Reviewer'), review(reviewer), review(second)));
    expect(s.state).toBe('listed'); expect(s.people.map((p) => [p.role, p.name, p.policy])).toEqual([['sharer', 'P. Sharer', POLICY], ['reviewer', 'A. Reviewer', POLICY], ['reviewer', 'B. Reviewer', POLICY]]); expect(new Set(s.people.map((p) => p.fingerprint)).size).toBe(3);
  });
  it('does not count a review without the sentence, with other words, or for another version of the policy', async () => {
    for (const extra of [{}, { attestation: 'looks fine' }, { policyVersion: 'older', attestation: attestation('reviewer', 'older') }]) { const s = await status(await log(appoint(reviewer, 'A. Reviewer'), plain(extra))); expect(s.state).toBe('pending'); expect(s.discounted).toEqual([{ kind: 'reviewer-not-attested', seq: 2 }]); expect(s.people.map((p) => p.role)).toEqual(['sharer']); }
  });
  it('is not listed when the sharer attested to nothing', async () => {
    const bare = await signPackage(PACKAGE, publisher, {}), d = (await packageDigest(bare))!, s = await status(await log(appoint(reviewer, 'A. Reviewer'), review(reviewer, 'listed', d)), bare);
    expect(s.state).toBe('pending'); expect(s.discounted).toEqual([{ kind: 'sharer-not-attested', seq: 2 }]); expect(s.people).toEqual([]);
  });
  it('a name changed after signing breaks the package, and one without a first and last name is never signed', async () => {
    const text = new TextDecoder().decode(pkg['manifest.ttl']); expect(text).toContain('P. Sharer');
    expect(await status(await log(appoint(reviewer, 'A. Reviewer'), review(reviewer)), { ...pkg, 'manifest.ttl': enc(text.replace('P. Sharer', 'Q. Other')) })).toMatchObject({ state: 'invalid', people: [] });
    for (const name of ['  ', 'Sharer', 'Sharer 99']) await expect(signPackage(PACKAGE, publisher, { attest: { name, policy: POLICY } })).rejects.toThrow('first and last name');
  });
  it('an attested review survives being written to Turtle and read back', async () => { const reg = await log(appoint(reviewer, 'A. Reviewer'), review(reviewer)); expect(await status(registryFromTurtle(await registryToTurtle(reg)))).toMatchObject({ state: 'listed' }); });
});

describe('a listing', () => {
  it('is listed when an appointed reviewer, who is not the publisher, co-signs it', async () => {
    const s = await status(await log(appoint(reviewer, 'A. Reviewer'), review(reviewer)));
    expect(s.state).toBe('listed');
    expect(s.review).toMatchObject({ reviewerName: 'A. Reviewer', verdict: 'listed', policyVersion: POLICY });
    expect(s.discounted).toEqual([]);
  });

  it('is pending with no review, and refused when the reviewer refuses it', async () => {
    expect((await status(await log(appoint(reviewer, 'A. Reviewer')))).state).toBe('pending');
    expect((await status(await log(appoint(reviewer, 'A. Reviewer'), review(reviewer, 'refused')))).state).toBe('refused');
  });

  it('is invalid when one byte of the package changed after the co-signature', async () => {
    const altered = { ...pkg, 'kb-snapshot.ttl': enc('<urn:x:orchard> <urn:x:grows> "plums" .\n') };
    const s = await status(await log(appoint(reviewer, 'A. Reviewer'), review(reviewer)), altered);
    expect(s).toMatchObject({ state: 'invalid', invalidBecause: 'the package is altered' });
  });

  it('a co-signature for another package does not list this one', async () => {
    const other = await signPackage({ 'kb-snapshot.ttl': enc('<urn:x:a> <urn:x:b> "c" .\n') }, publisher);
    const d = (await packageDigest(other))!;
    expect((await status(await log(appoint(reviewer, 'A. Reviewer'), review(reviewer, 'listed', d)))).state).toBe('pending');
  });
});

describe('who may co-sign', () => {
  it('a reviewer the owner never appointed does not count', async () => {
    const s = await status(await log(review(stranger)));
    expect(s.state).toBe('pending');
    expect(s.discounted).toEqual([{ kind: 'not-appointed', seq: 1 }]);
  });

  it('an appointment signed by anyone but the owner does not count', async () => {
    expect((await status(await log(appoint(reviewer, 'A. Reviewer', [], stranger), review(reviewer)))).state).toBe('pending');
  });

  it('a co-signature made before the appointment does not count', async () => {
    expect((await status(await log(review(reviewer), appoint(reviewer, 'A. Reviewer')))).discounted[0].kind).toBe('not-appointed');
  });

  it('a revoked reviewer\'s co-signatures stop counting, earlier ones too', async () => {
    const s = await status(await log(appoint(reviewer, 'A. Reviewer'), review(reviewer), revoke(reviewer)));
    expect(s.state).toBe('pending');
    expect(s.discounted).toEqual([{ kind: 'revoked', seq: 2 }]);
  });

  it('a co-signature naming a different publisher than the package does not count', async () => {
    const s = await status(await log(appoint(reviewer, 'A. Reviewer'), review(reviewer, 'listed', undefined, stranger.publicKey)));
    expect(s.discounted[0].kind).toBe('publisher-mismatch');
  });
});

describe('two separate people (Matt, 2026-12-02)', () => {
  it('refuses a reviewer co-signing a package made with their own key', async () => {
    const mine = await signPackage(PACKAGE, reviewer, { attest });
    const d = (await packageDigest(mine))!;
    const s = await status(await log(appoint(reviewer, 'A. Reviewer'), review(reviewer, 'listed', d, reviewer.publicKey)), mine);
    expect(s.discounted).toEqual([{ kind: 'self-review', seq: 2 }]);
  });

  it('refuses a reviewer whose appointment declares the publisher key as theirs', async () => {
    expect((await status(await log(appoint(reviewer, 'A. Reviewer', [publisher.publicKey]), review(reviewer)))).discounted[0].kind).toBe('self-review');
  });

  it('refuses a reviewer whose key handed over to the publisher key (the same person, rotated)', async () => {
    const rotated = await signPackage(PACKAGE, publisher, { attest, handovers: [await createHandover(reviewer, publisher.publicKey)] });
    const d = (await packageDigest(rotated))!;
    expect((await status(await log(appoint(reviewer, 'A. Reviewer'), review(reviewer, 'listed', d)), rotated)).discounted[0].kind).toBe('self-review');
  });

  it('the owner\'s own package is listed by a second, separate reviewer', async () => {
    const ownersPkg = await signPackage(PACKAGE, owner, { attest });
    const d = (await packageDigest(ownersPkg))!;
    const s = await status(await log(
      appoint(owner, 'The Owner'), appoint(second, 'B. Reviewer'),
      review(owner, 'listed', d, owner.publicKey), review(second, 'listed', d, owner.publicKey),
    ), ownersPkg);
    expect(s.state).toBe('listed');
    expect(s.review?.reviewerName).toBe('B. Reviewer');
    expect(s.discounted).toEqual([{ kind: 'self-review', seq: 3 }]);
  });
});

describe('suspend, reinstate, take down, refuse a key', () => {
  it('a suspension holds a listing, and only the owner\'s reinstatement lifts it (review finding 4)', async () => {
    const reg = await log(appoint(reviewer, 'A. Reviewer'), review(reviewer), act(reviewer, 'suspend'));
    expect((await status(reg)).state).toBe('suspended');
    const byReviewer = await append(reg, await act(reviewer, 'reinstate')(reg));
    expect(await status(byReviewer)).toMatchObject({ state: 'suspended', discounted: [{ kind: 'no-standing', seq: 4 }] });
    expect((await status(await append(reg, await act(owner, 'reinstate')(reg)))).state).toBe('listed');
  });

  it('a later review does not lift a suspension (review finding 2)', async () => {
    const s = await status(await log(appoint(reviewer, 'A. Reviewer'), appoint(second, 'B. Reviewer'), review(reviewer), act(owner, 'suspend'), review(second)));
    expect(s.state).toBe('suspended');
  });

  it('a suspension made before any review still holds once a review lists it (review finding 3)', async () => {
    expect((await status(await log(appoint(reviewer, 'A. Reviewer'), act(owner, 'suspend'), review(reviewer)))).state).toBe('suspended');
  });

  it('a takedown is final; a later reinstatement or review does not undo it', async () => {
    const s = await status(await log(appoint(reviewer, 'A. Reviewer'), review(reviewer), act(reviewer, 'takedown'), act(owner, 'reinstate'), review(reviewer)));
    expect(s.state).toBe('taken-down');
  });

  it('a stranger cannot suspend', async () => {
    const s = await status(await log(appoint(reviewer, 'A. Reviewer'), review(reviewer), act(stranger, 'suspend')));
    expect(s).toMatchObject({ state: 'listed', discounted: [{ kind: 'no-standing', seq: 3 }] });
  });

  it('a suspension made before a revocation holds; one made after it does not count (review finding 5)', async () => {
    const before = await log(appoint(reviewer, 'A. Reviewer'), appoint(second, 'B. Reviewer'), review(second), act(reviewer, 'suspend'), revoke(reviewer));
    expect((await status(before)).state).toBe('suspended');
    const after = await log(appoint(reviewer, 'A. Reviewer'), appoint(second, 'B. Reviewer'), review(second), revoke(reviewer), act(reviewer, 'suspend'));
    expect(await status(after)).toMatchObject({ state: 'listed', discounted: [{ kind: 'no-standing', seq: 5 }] });
  });

  it('a refused publisher key un-lists every package it made, before or after review', async () => {
    expect((await status(await log(appoint(reviewer, 'A. Reviewer'), review(reviewer), refuseKey()))).state).toBe('publisher-refused');
    expect((await status(await log(refuseKey(), appoint(reviewer, 'A. Reviewer'), review(reviewer)))).state).toBe('publisher-refused');
  });
});

describe('the trusted registry', () => {
  it('a registry naming another owner is invalid, however well its own records verify', async () => {
    let forged = emptyRegistry(stranger.publicKey, 'forged');
    forged = await append(forged, await appoint(reviewer, 'A. Reviewer', [], stranger)(forged));
    forged = await append(forged, await review(reviewer)(forged));
    expect(await verifyLog(forged)).toEqual([]);
    expect((await listingStatus(forged, pkg, { ownerKey: stranger.publicKey })).state).toBe('listed'); // only under its own claim
    expect((await status(forged)).invalidBecause).toContain('different owner key');
  });

  it('another registry of the same owner is refused when the trusted id is pinned', async () => {
    const reg = await log(appoint(reviewer, 'A. Reviewer'), review(reviewer));
    expect((await status(reg, pkg, { ownerKey: owner.publicKey, registryId: 'production' })).invalidBecause).toBe('this is not the registry that is trusted');
  });

  it('a record signed for one registry cannot be appended to, or smuggled into, another (review finding 6)', async () => {
    const staging = await log(appoint(reviewer, 'A. Reviewer'));
    const production = emptyRegistry(owner.publicKey, 'production');
    await expect(append(production, staging.entries[0].record)).rejects.toThrow('another registry');
    const smuggled: Registry = { ...production, entries: [staging.entries[0]] };
    expect((await verifyLog(smuggled)).map((p) => p.kind)).toContain('registry');
  });
});

describe('the log', () => {
  it('a whole log verifies', async () => {
    expect(await verifyLog(await log(appoint(reviewer, 'A. Reviewer'), review(reviewer), act(owner, 'suspend')))).toEqual([]);
  });

  it('an edited record breaks its signature and its hash, and the listing is invalid', async () => {
    const reg = await log(appoint(reviewer, 'A. Reviewer'), review(reviewer, 'refused'));
    const r = reg.entries[1].record as RegistryRecord & { verdict: string };
    const edited: Registry = { ...reg, entries: [reg.entries[0], { ...reg.entries[1], record: { ...r, verdict: 'listed' } as RegistryRecord }] };
    expect((await verifyLog(edited)).map((p) => p.kind).sort()).toEqual(['hash', 'signature']);
    expect((await status(edited)).state).toBe('invalid');
  });

  it('deleting a takedown and re-chaining every hash is still detected (review finding 1)', async () => {
    const reg = await log(appoint(reviewer, 'A. Reviewer'), review(reviewer), act(owner, 'takedown'), appoint(second, 'B. Reviewer'));
    // The attacker drops entry 3 and recomputes every entry hash. They cannot re-sign entry 4, which
    // signed its own position and entry 3's hash, so the gap shows however the hashes are rebuilt.
    const kept = [reg.entries[0], reg.entries[1], reg.entries[3]];
    const rechained: Registry = { ...reg, entries: await Promise.all(kept.map(async (e) => ({ ...e, hash: 'sha256:' + (await sha256Hex(enc(JSON.stringify(e.record)))) }))) };
    const problems = (await verifyLog(rechained)).map((p) => p.kind);
    expect(problems).toContain('position');
    expect(problems).toContain('link');
    expect((await status(rechained)).state).toBe('invalid');
  });

  it('a reordered pair is detected', async () => {
    const reg = await log(appoint(reviewer, 'A. Reviewer'), appoint(second, 'B. Reviewer'));
    expect((await verifyLog({ ...reg, entries: [reg.entries[1], reg.entries[0]] })).length).toBeGreaterThan(0);
  });

  it('a cut-off end shows ONLY against a head pinned from outside (said plainly in the module)', async () => {
    const reg = await log(appoint(reviewer, 'A. Reviewer'), review(reviewer), act(owner, 'takedown'));
    const pinned = headOf(reg);
    const cut: Registry = { ...reg, entries: reg.entries.slice(0, 2) };
    expect(await verifyLog(cut)).toEqual([]); // the file alone cannot tell
    expect((await status(cut)).state).toBe('listed');
    expect(await verifyLog(cut, pinned)).toEqual([{ kind: 'truncated', seq: 3 }]);
    expect((await status(cut, pkg, { ...trusted, head: pinned })).state).toBe('invalid');
    expect(headOf(emptyRegistry(owner.publicKey, 'x'))).toEqual({ seq: 0, hash: GENESIS });
  });

  it('a record signed for one position cannot be appended at another', async () => {
    const reg = await log(appoint(reviewer, 'A. Reviewer'));
    const early = await appoint(second, 'B. Reviewer')(emptyRegistry(owner.publicKey, 'test-registry'));
    await expect(append(reg, early)).rejects.toThrow('another position');
  });

  it('a signature for one kind of record cannot be replayed as another kind', async () => {
    const a = await appoint(reviewer, 'A. Reviewer')(emptyRegistry(owner.publicKey, 'test-registry'));
    expect(await verifyRecord(a)).toBe(true);
    expect(await verifyRecord({ ...a, kind: 'revocation', reason: 'forged' } as unknown as RegistryRecord)).toBe(false);
  });
});

describe('Turtle', () => {
  it('round-trips: the same log verifies and decides the same way after writing and reading', async () => {
    const reg = await log(appoint(reviewer, 'A. Reviewer', [stranger.publicKey, second.publicKey]), review(reviewer), act(owner, 'suspend'));
    const text = await registryToTurtle(reg);
    expect(text).toContain('kpred:registry-signature');
    const back = registryFromTurtle(text);
    expect(back.id).toBe('test-registry');
    expect(await verifyLog(back)).toEqual([]);
    expect((await status(back)).state).toBe('suspended');
    expect(back.entries.map((e) => e.hash)).toEqual(reg.entries.map((e) => e.hash));
  });

  it('refuses a file that is not a registry', () => {
    expect(() => registryFromTurtle('<urn:x:a> <urn:x:b> "c" .')).toThrow('not a registry');
  });
});
