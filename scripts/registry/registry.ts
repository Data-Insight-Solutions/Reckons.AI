#!/usr/bin/env npx tsx
/**
 * The registry tool (F217.2) — how the owner appoints reviewers and how a reviewer co-signs.
 *
 *   npx tsx scripts/registry/registry.ts <command> --registry=<file.ttl> [options]
 *
 *   init        --owner-backup=<key backup>                        start a registry owned by that key
 *   appoint     --owner-backup=… --reviewer-key=<public key> --name="…" [--also=<public key> …]
 *   revoke      --owner-backup=… --reviewer-key=… --reason="…"
 *   review      --reviewer-backup=… --package=<zip> --verdict=listed|refused --reason="…" --attest=yes [--looked=yes]
 *   action      --backup=… --package=<zip> --action=suspend|reinstate|takedown --reason="…"
 *   refuse-key  --backup=… --publisher-key=… --reason="…"
 *   status      --package=<zip> --owner-key=<the TRUSTED owner public key> [--registry-id=…] [--head=<seq>:<hash>]
 *   head                                                           print the head to pin elsewhere
 *   verify      [--head=<seq>:<hash>]                              check the log is whole
 *
 * Keys come from the passphrase-protected backup files Settings → signing key saves (F217.1). The
 * passphrase is read from REGISTRY_PASSPHRASE or asked for without echo; it is never printed, and
 * the opened key lives only in this process's memory.
 *
 * THE AUTOMATIC CHECKS COME FIRST AND CANNOT BE TALKED PAST. `review` runs the publish safety gate
 * (src/lib/publish/publish-gate.ts) over every text file in the package. If the gate refuses or
 * declines, the tool will not sign 'listed', whatever the reviewer says, because a gate that accepts
 * an explanation is a gate anyone can talk their way past. The reviewer can still record 'refused'.
 * The gate is a first pass, never the review: a package it allows still needs a person.
 *
 * The tool also refuses to sign a co-signature when the reviewer's key made the package (Matt: two
 * separate people), and refuses to appoint or revoke with a key that does not own the registry;
 * listingStatus would discount both anyway, and failing early says so plainly.
 *
 * PIN THE HEAD. A registry file cannot show on its own that its newest entries were cut off. After
 * each change, `head` prints the position and hash to keep somewhere else (a note, a commit, a
 * published page); `status` and `verify` take it back with --head and then detect a cut-off end.
 */
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { unzipSync } from 'fflate';
import { gatePublish } from '../../src/lib/publish/publish-gate';
import { describeHidden, findHidden, stopsListing } from '../../src/lib/publish/hidden-content';
import { attestation, isFullName, keyFingerprint, packageDigest, shortFingerprint, verifyPackage } from '../../src/lib/publish/package-manifest';
import { openBackup } from '../../src/lib/publish/signing-key';
import {
  append, emptyRegistry, headOf, listingStatus, registryFromTurtle, registryToTurtle, signRecord, verifyLog,
  type PinnedHead, type Registry, type RecordBody,
} from '../../src/lib/publish/registry-records';

export type Io = {
  readText(path: string): string;
  readBytes(path: string): Uint8Array;
  /** Replace a file whole: written beside it, then renamed over it. */
  writeText(path: string, text: string): void;
  passphrase(forWhat: string): Promise<string>;
  log(line: string): void;
};

/**
 * The files the gate reads: EVERY file that decodes as UTF-8, whatever its name, so prose cannot hide
 * in an .svg, .xml or .yaml. A file that does not decode (an image, a model) is not read; the count of
 * those goes into the automatic-checks line, so the reviewer sees what the gate did not look at.
 */
function textFiles(files: Record<string, Uint8Array>): { texts: Record<string, string>; unread: string[] } {
  const texts: Record<string, string> = {};
  const unread: string[] = [];
  for (const [path, bytes] of Object.entries(files)) {
    try { texts[path] = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { unread.push(path); }
  }
  return { texts, unread };
}

function parseHead(v: string | undefined): PinnedHead | undefined {
  if (v === undefined) return undefined;
  const m = /^(\d+):(sha256:[0-9a-f]{64})$/.exec(v);
  if (!m) throw new Error('--head is <seq>:sha256:<64 hex>, as the head command prints it');
  return { seq: Number(m[1]), hash: m[2] };
}

function parseArgs(argv: string[]): { command: string; opts: Map<string, string[]> } {
  const [command = '', ...rest] = argv;
  const opts = new Map<string, string[]>();
  for (const a of rest) {
    const m = /^--([a-z-]+)=(.*)$/s.exec(a);
    if (!m) throw new Error(`not an option: ${a}`);
    opts.set(m[1], [...(opts.get(m[1]) ?? []), m[2]]);
  }
  return { command, opts };
}

export async function runRegistry(argv: string[], io: Io, now: () => Date = () => new Date()): Promise<number> {
  const { command, opts } = parseArgs(argv);
  const one = (name: string): string => {
    const v = opts.get(name);
    if (!v || v.length !== 1 || !v[0]) throw new Error(`--${name} is needed, once`);
    return v[0];
  };
  const regPath = one('registry');
  const load = (): Registry => registryFromTurtle(io.readText(regPath));
  const save = async (reg: Registry) => io.writeText(regPath, await registryToTurtle(reg));
  const key = async (opt: string) => (await openBackup(io.readText(one(opt)), await io.passphrase(one(opt)))).key;
  const pkg = (): Record<string, Uint8Array> => unzipSync(io.readBytes(one('package')));
  const loadWhole = async (): Promise<Registry> => {
    const reg = load();
    if ((await verifyLog(reg)).length > 0) throw new Error('the registry log is not whole; nothing is appended to a damaged log');
    return reg;
  };
  const appendSigned = async (reg: Registry, signer: Awaited<ReturnType<typeof key>>, body: RecordBody) => {
    const next = await append(reg, await signRecord(signer, reg, body, now()));
    await save(next);
    const h = headOf(next);
    io.log(`appended entry ${h.seq}: ${body.kind}${'verdict' in body ? `, ${body.verdict}` : ''}`);
    io.log(`head ${h.seq}:${h.hash} (keep it somewhere else to detect a cut-off log later)`);
    return 0;
  };
  const sign = async (opt: string, body: RecordBody, ownerOnly = false) => {
    const reg = await loadWhole();
    const signer = await key(opt);
    if (ownerOnly && signer.publicKey !== reg.ownerKey) throw new Error('only the registry owner\'s key appoints or revokes; this backup holds another key');
    return appendSigned(reg, signer, body);
  };

  switch (command) {
    case 'init': {
      const owner = await key('owner-backup');
      const reg = emptyRegistry(owner.publicKey);
      await save(reg);
      io.log(`registry ${reg.id} started; owner key ${shortFingerprint(await keyFingerprint(owner.publicKey))}`);
      return 0;
    }
    case 'appoint':
      if (!isFullName(one('name'))) throw new Error('--name is the first and last name of the reviewer; it is shown with everything they review');
      return sign('owner-backup', { kind: 'appointment', reviewerKey: one('reviewer-key'), reviewerName: one('name'), alsoPublishesWith: opts.get('also') ?? [] }, true);
    case 'revoke':
      return sign('owner-backup', { kind: 'revocation', reviewerKey: one('reviewer-key'), reason: one('reason') }, true);
    case 'refuse-key':
      return sign('backup', { kind: 'key-refusal', publisherKey: one('publisher-key'), reason: one('reason') });
    case 'action': {
      const action = one('action');
      if (action !== 'suspend' && action !== 'reinstate' && action !== 'takedown') throw new Error('--action is suspend, reinstate or takedown');
      const digest = await packageDigest(pkg());
      if (!digest) throw new Error('the package has no readable manifest');
      return sign('backup', { kind: 'action', packageDigest: digest, action, reason: one('reason') });
    }
    case 'review': {
      const verdict = one('verdict');
      if (verdict !== 'listed' && verdict !== 'refused') throw new Error('--verdict is listed or refused');
      const files = pkg();
      const v = await verifyPackage(files);
      if (v.state !== 'intact') throw new Error(`the package is ${v.state}; only an intact signed package can be reviewed`);
      if (!v.attested) throw new Error('the sharer did not attest to the content policy; they have to sign the package again with it');
      const sentence = attestation('reviewer', v.attested.policy);
      if (opts.get('attest')?.[0] !== 'yes') { io.log(`not signed. To review is to say this, and to be named for it:\n  ${sentence}\nIf it is true, add --attest=yes`); return 2; }
      const { texts, unread } = textFiles(files);
      const gate = gatePublish([], texts);
      const hidden = findHidden(files);
      const autoChecks = `publish gate: ${gate.verdict} (${gate.refusals.length} refused, ${gate.declines.length} declined) over ${Object.keys(texts).length} text file(s)` +
        (unread.length ? `; ${unread.length} file(s) not text, not read by the gate: ${unread.join(', ')}` : '') +
        `; hidden-content check: ${hidden.length ? hidden.map(describeHidden).join(', ') : 'nothing found'}`;
      io.log(autoChecks);
      if (verdict === 'listed' && gate.verdict !== 'allow') {
        io.log(`not signed: the automatic gate ${gate.verdict === 'refuse' ? 'refuses' : 'declines'} this package. ${gate.message}`);
        return 2;
      }
      if (verdict === 'listed' && hidden.some(stopsListing)) {
        io.log('not signed: this package carries text or data that nobody can see. Refuse it, or ask the sharer to remove it.');
        return 2;
      }
      if (verdict === 'listed' && hidden.length && opts.get('looked')?.[0] !== 'yes') {
        io.log('not signed: look at every place named above first. If each has a good reason to be there, add --looked=yes');
        return 2;
      }
      const reviewer = await key('reviewer-backup');
      const reviewerFp = await keyFingerprint(reviewer.publicKey);
      if (reviewerFp === v.fingerprint || v.earlierKeys.some((k) => k.fingerprint === reviewerFp)) {
        io.log('not signed: this package was made with the reviewer\'s own key; a second person must review it');
        return 2;
      }
      return appendSigned(await loadWhole(), reviewer, {
        kind: 'review', packageDigest: (await packageDigest(files))!, publisherKey: v.publicKey!, verdict,
        reason: one('reason'), policyVersion: v.attested.policy, autoChecks, attestation: sentence,
      });
    }
    case 'status': {
      const s = await listingStatus(load(), pkg(), {
        ownerKey: one('owner-key'), registryId: opts.get('registry-id')?.[0], head: parseHead(opts.get('head')?.[0]),
      });
      io.log(`state: ${s.state}`);
      if (s.invalidBecause) io.log(`because ${s.invalidBecause}`);
      if (s.review) io.log(`review: ${s.review.verdict} by ${s.review.reviewerName} (key ${shortFingerprint(s.review.reviewerFingerprint)}), policy ${s.review.policyVersion}: ${s.review.reason}`);
      for (const p of s.people) io.log(`${p.role === 'sharer' ? 'shared' : 'reviewed'} by ${p.name} (key ${shortFingerprint(p.fingerprint)}), attested to the ${p.policy}`);
      if (s.action) io.log(`${s.action.what}: ${s.action.reason}`);
      for (const d of s.discounted) io.log(`discounted entry ${d.seq}: ${d.kind}`);
      return s.state === 'listed' ? 0 : 1;
    }
    case 'head': {
      const h = headOf(load());
      io.log(`${h.seq}:${h.hash}`);
      return 0;
    }
    case 'verify': {
      const problems = await verifyLog(load(), parseHead(opts.get('head')?.[0]));
      for (const p of problems) io.log(`entry ${p.seq}: ${p.kind}`);
      io.log(problems.length ? `${problems.length} problem(s): the log is not whole` : 'the log is whole');
      return problems.length ? 1 : 0;
    }
    default:
      throw new Error('commands: init, appoint, revoke, review, action, refuse-key, status, head, verify');
  }
}

/** Ask without echo on a terminal; REGISTRY_PASSPHRASE wins when it is present. */
async function askPassphrase(forWhat: string): Promise<string> {
  if (process.env.REGISTRY_PASSPHRASE) return process.env.REGISTRY_PASSPHRASE;
  if (!process.stdin.isTTY) throw new Error('no passphrase: set REGISTRY_PASSPHRASE or run in a terminal');
  process.stderr.write(`passphrase for ${forWhat}: `);
  process.stdin.setRawMode(true);
  process.stdin.resume();
  let out = '';
  return new Promise((resolve, reject) => {
    const onData = (chunk: Buffer) => {
      for (const ch of chunk.toString('utf8')) {
        if (ch === '\r' || ch === '\n') { done(); return resolve(out); }
        if (ch === '\u0003') { done(); return reject(new Error('cancelled')); }
        if (ch === '\u007f') out = out.slice(0, -1);
        else out += ch;
      }
    };
    const done = () => { process.stdin.setRawMode(false); process.stdin.pause(); process.stdin.off('data', onData); process.stderr.write('\n'); };
    process.stdin.on('data', onData);
  });
}

const nodeIo: Io = {
  readText: (p) => readFileSync(p, 'utf8'),
  readBytes: (p) => new Uint8Array(readFileSync(p)),
  // A fresh, unguessable temporary name, created exclusively ('wx'), so a planted file or link at a
  // predictable name cannot be written through.
  writeText: (p, text) => {
    const tmp = `${p}.${randomBytes(8).toString('hex')}.tmp`;
    writeFileSync(tmp, text, { flag: 'wx' });
    renameSync(tmp, p);
  },
  passphrase: askPassphrase,
  log: (line) => console.log(line),
};

if (import.meta.url === `file://${process.argv[1]}`) {
  runRegistry(process.argv.slice(2), nodeIo).then(
    (code) => process.exit(code),
    (e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); },
  );
}
