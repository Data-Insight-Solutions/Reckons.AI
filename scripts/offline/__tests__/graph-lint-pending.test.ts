/**
 * graph-lint's --pending step must not append a row the row contract would refuse.
 *
 * A finding whose file no workspace space links to carries no `kb`, and since the row contract
 * landed (2026-11-10, 57f75023) stampRow refuses a machine row without `kb` — the throw used to
 * kill graph-lint mid-run with "RowContractError: row refused: missing kb". The contract is right;
 * the producer was wrong to hand it a row it must refuse. An unscoped finding is now counted and
 * printed on stdout, never queued. Synthetic fixture only — nothing here reads real graphs.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const REPO = resolve(__dirname, '../../..');
const SKOS = 'http://www.w3.org/2004/02/skos/core#';

/** One generic skos:related edge, plus (only in the scoped file) a Feature missing everything, so the
 *  incomplete check produces a finding whose file resolves to a real graph — a SCOPED one. */
const ttl = (a: string, b: string, feature = false) =>
  `@prefix skos: <${SKOS}> .\n` +
  `<urn:kbase:concept/${a}> skos:related <urn:kbase:concept/${b}> .\n` +
  (feature ? `<urn:kbase:concept/feat-${a}> a <urn:kbase:type/Feature> .\n` : '');

const dir = mkdtempSync(join(tmpdir(), 'graph-lint-pending-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

mkdirSync(join(dir, 'static'));
// A workspace space that links exactly one of the two graphs: linked.ttl is scoped, orphan.ttl is not.
mkdirSync(join(dir, 'reckons-workspace', 'kbs', 'spacex'), { recursive: true });
writeFileSync(join(dir, 'static', 'linked.ttl'), ttl('alpha', 'beta', true));
writeFileSync(join(dir, 'static', 'orphan.ttl'), ttl('gamma', 'delta'));
symlinkSync(join(dir, 'static', 'linked.ttl'), join(dir, 'reckons-workspace', 'kbs', 'spacex', 'linked.ttl'));

const r = spawnSync(join(REPO, 'node_modules', '.bin', 'tsx'),
  [join(REPO, 'scripts', 'offline', 'graph-lint.ts'), '--pending'],
  { encoding: 'utf8', cwd: dir, timeout: 60_000 });

const queuePath = join(dir, 'reckons-workspace', 'knowledge.pending.jsonl');

describe('graph-lint --pending with an unscoped finding', () => {
  it('does not throw: the process exits on its own exit code, not a RowContractError', () => {
    // The fixture has warnings only (no errors), so the contract-correct exit code is 0.
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).not.toContain('RowContractError');
    expect(r.stdout).not.toContain('RowContractError');
  });

  it('queues exactly the scoped finding and prints the unscoped ones', () => {
    expect(r.stdout).toMatch(/1 finding\(s\) queued/);
    // The unscoped findings (predicate-economy files under "static/", mcp-invisible for the
    // unlinked orphan graph) are named on stdout, check — subject — file.
    expect(r.stdout).toMatch(/name a file no workspace space links to/);
    expect(r.stdout).toMatch(/predicate-economy — http:\/\/www\.w3\.org\/2004\/02\/skos\/core#related — static\//);
    expect(r.stdout).toMatch(/mcp-invisible — static\/orphan\.ttl — static\/orphan\.ttl/);
  });

  it('the queue holds one row, naming the space that owns its file', () => {
    const rows = readFileSync(queuePath, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    expect(rows).toHaveLength(1);
    expect(rows[0].kb).toBe('spacex');
    // The scoped finding is the incomplete-Feature one about linked.ttl.
    expect(rows[0].question).toContain('[graph-lint/incomplete]');
  });
});