#!/usr/bin/env npx tsx
/**
 * The registry tool (F217.2) — how the owner appoints reviewers and how a reviewer co-signs.
 *
 *   npx tsx scripts/registry/registry.ts <command> --registry=<file.ttl> [options]
 *
 *   init        --owner-backup=<key backup>                        start a registry owned by that key
 *   appoint     --owner-backup=… --reviewer-key=<public key> --name="…" [--also=<public key> …]
 *   revoke      --owner-backup=… --reviewer-key=… --reason="…"
 *   review      --reviewer-backup=… --package=<zip> --verdict=listed|refused --reason="…" --policy-version="…"
 *   action      --backup=… --package=<zip> --action=suspend|reinstate|takedown --reason="…"
 *   refuse-key  --backup=… --publisher-key=… --reason="…"
 *   status      --package=<zip> --owner-key=<the TRUSTED owner public key>
 *   verify                                                         check the log is whole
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
 * The tool also refuses to sign a co-signature when the reviewer's key made the package (Matt: "two
 * seperate people"); listingStatus would discount it anyway, and failing early says so plainly.
 */
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { unzipSync } from 'fflate';
import { gatePublish } from '../../src/lib/publish/publish-gate';
import { keyFingerprint, packageDigest, shortFingerprint, verifyPackage } from '../../src/lib/publish/package-manifest';
import { openBackup } from '../../src/lib/publish/signing-key';
import {
  append, emptyRegistry, listingStatus, registryFromTurtle, registryToTurtle, signRecord, verifyLog,
  type Registry, type RecordBody,
} from '../../src/lib/publish/registry-records';

export type Io = {
  readText(path: string): string;
  readBytes(path: string): Uint8Array;
  /** Replace a file whole: written beside it, then renamed over it. */
  writeText(path: string, text: string): void;
  passphrase(forWhat: string): Promise<string>;
  log(line: string): void;
};

/** The text files the gate reads; everything else in a package (images, models) is not prose. */
const TEXT = /\.(ttl|md|markdown|txt|json|html?|csv|nt|jsonld)$/i;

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
  const sign = async (opt: string, body: RecordBody) => {
    const reg = load();
    if ((await verifyLog(reg)).length > 0) throw new Error('the registry log is not whole; nothing is appended to a damaged log');
    const record = await signRecord(await key(opt), body, now());
    const next = await append(reg, record);
    await save(next);
    io.log(`appended entry ${next.entries.length}: ${body.kind}`);
    return 0;
  };

  switch (command) {
    case 'init': {
      const owner = await key('owner-backup');
      await save(emptyRegistry(owner.publicKey));
      io.log(`registry started; owner key ${shortFingerprint(await keyFingerprint(owner.publicKey))}`);
      return 0;
    }
    case 'appoint':
      return sign('owner-backup', { kind: 'appointment', reviewerKey: one('reviewer-key'), reviewerName: one('name'), alsoPublishesWith: opts.get('also') ?? [] });
    case 'revoke':
      return sign('owner-backup', { kind: 'revocation', reviewerKey: one('reviewer-key'), reason: one('reason') });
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
      const texts: Record<string, string> = {};
      for (const [path, bytes] of Object.entries(files)) if (TEXT.test(path)) texts[path] = new TextDecoder().decode(bytes);
      const gate = gatePublish([], texts);
      const autoChecks = `publish gate: ${gate.verdict} (${gate.refusals.length} refused, ${gate.declines.length} declined) over ${Object.keys(texts).length} text file(s)`;
      io.log(autoChecks);
      if (verdict === 'listed' && gate.verdict !== 'allow') {
        io.log(`not signed: the automatic gate ${gate.verdict === 'refuse' ? 'refuses' : 'declines'} this package. ${gate.message}`);
        return 2;
      }
      const reviewer = await key('reviewer-backup');
      const reviewerFp = await keyFingerprint(reviewer.publicKey);
      if (reviewerFp === v.fingerprint || v.earlierKeys.some((k) => k.fingerprint === reviewerFp)) {
        io.log('not signed: this package was made with the reviewer\'s own key; a second person must review it');
        return 2;
      }
      const reg = load();
      if ((await verifyLog(reg)).length > 0) throw new Error('the registry log is not whole; nothing is appended to a damaged log');
      const body: RecordBody = {
        kind: 'review', packageDigest: (await packageDigest(files))!, publisherKey: v.publicKey!, verdict,
        reason: one('reason'), policyVersion: one('policy-version'), autoChecks,
      };
      const next = await append(reg, await signRecord(reviewer, body, now()));
      await save(next);
      io.log(`appended entry ${next.entries.length}: review, ${verdict}`);
      return 0;
    }
    case 'status': {
      const s = await listingStatus(load(), pkg(), one('owner-key'));
      io.log(`state: ${s.state}`);
      if (s.invalidBecause) io.log(`because ${s.invalidBecause}`);
      if (s.review) io.log(`review: ${s.review.verdict} by ${s.review.reviewerName} (key ${shortFingerprint(s.review.reviewerFingerprint)}), policy ${s.review.policyVersion}: ${s.review.reason}`);
      if (s.action) io.log(`${s.action.what}: ${s.action.reason}`);
      for (const d of s.discounted) io.log(`discounted entry ${d.seq}: ${d.kind}`);
      return s.state === 'listed' ? 0 : 1;
    }
    case 'verify': {
      const problems = await verifyLog(load());
      for (const p of problems) io.log(`entry ${p.seq}: ${p.kind}`);
      io.log(problems.length ? `${problems.length} problem(s): the log is not whole` : 'the log is whole');
      return problems.length ? 1 : 0;
    }
    default:
      throw new Error('commands: init, appoint, revoke, review, action, refuse-key, status, verify');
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
  writeText: (p, text) => { writeFileSync(`${p}.tmp`, text); renameSync(`${p}.tmp`, p); },
  passphrase: askPassphrase,
  log: (line) => console.log(line),
};

if (import.meta.url === `file://${process.argv[1]}`) {
  runRegistry(process.argv.slice(2), nodeIo).then(
    (code) => process.exit(code),
    (e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); },
  );
}
