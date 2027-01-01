import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildRecords, buildSpaceText, navFacts, type JobRecord } from '../queue-to-space.js';
import { importTurtleFull } from '../../../src/lib/rdf/import-ttl.js';

/**
 * The job-plan space, end to end: synthetic queue files in a TEMP dir (never the live queue),
 * the pure writer, and a round-trip through the app's real importer to prove the app renders
 * every job with its status, the type declaration, the source, and the after-edges.
 */

const NOW = Date.parse('2026-11-04T12:00:00.000Z');
const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const RDFS_LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';
const JOB_TYPE = 'urn:kbase:type/Job';
const ENTITY_TYPE = 'urn:kbase:type/EntityType';
const P = 'urn:kbase:predicate/';
const SKOS_BROADER = 'http://www.w3.org/2004/02/skos/core#broader';
const NAV_ORDER = 'urn:reckons:nav/order';
const CONCEPT_TYPE = 'urn:kbase:type/Concept';

let dir: string;
let logPath: string;

// The git stub keeps branch/head deterministic and hermetic (the temp dir is not a repo).
const git = (cwd: string, args: string[]): string =>
  args.includes('--show-current') ? 'agent/test' : args.includes('HEAD') ? 'abc1234' : '';
// Only this pid is "alive": the beta job is running, the zeta job is a stale entry.
const alive = (pid: number): boolean => pid === 424242;

beforeAll(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'queue-to-space-'));
  logPath = path.join(dir, 'beta-2026-11-04T11-00-00-000Z.log');

  writeFileSync(path.join(dir, 'queue.jsonl'), [
    `{"id":"aaa111","name":"alpha","cwd":"/tmp/proj","addedAt":"2026-11-04T10:00:00.000Z","priority":2,"after":["beta"]}`,
    `{"id":"bbb222","name":"beta","cwd":"/tmp/proj","addedAt":"2026-11-04T10:05:00.000Z"}`,
    '',
  ].join('\n'));

  writeFileSync(path.join(dir, 'current.json'), JSON.stringify([
    { name: 'beta', pid: 424242, started: '2026-11-04T11:00:00.000Z', attempt: 1, maxAttempts: 3 },
    { name: 'zeta', pid: 1, started: '2026-11-04T11:00:00.000Z', attempt: 1, maxAttempts: 3 },
  ]));

  writeFileSync(path.join(dir, 'queue.done.jsonl'), [
    `{"id":"ccc333","name":"gamma","cwd":"/tmp/proj","addedAt":"2026-11-04T09:00:00.000Z","finishedAt":"2026-11-04T09:30:00.000Z","outcome":"passed","exitCode":0}`,
    `{"id":"ddd444","name":"delta","cwd":"/tmp/proj","addedAt":"2026-11-04T08:00:00.000Z","finishedAt":"2026-11-04T08:30:00.000Z","outcome":"refused","exitCode":3}`,
    `{"id":"eee555","name":"epsilon","cwd":"/tmp/proj","finishedAt":"2026-11-01T00:00:00.000Z","outcome":"passed"}`,
  ].join('\n'));

  writeFileSync(logPath, 'beta ran\n');
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

const records = (): JobRecord[] => buildRecords(dir, NOW, { git, alive });

const strip = (t: string): string => t.split('\n').filter((l) => !l.startsWith('# generated')).join('\n');

describe('buildRecords (the three queue files)', () => {
  it('reads queued, running and the last-48h finished, and drops a stale running pid', () => {
    const recs = records().sort((a, b) => a.name.localeCompare(b.name));
    expect(recs.map((r) => r.name)).toEqual(['alpha', 'beta', 'delta', 'gamma']);
    const by = new Map(recs.map((r) => [r.name, r]));
    expect(by.get('alpha')?.status).toBe('queued');
    expect(by.get('beta')?.status).toBe('running');
    expect(by.get('beta')?.started).toBe('2026-11-04T11:00:00.000Z');
    expect(by.get('gamma')?.status).toBe('passed');
    expect(by.get('delta')?.status).toBe('blocked'); // refused maps to the app's 'blocked'
    expect(by.get('alpha')?.after).toEqual(['beta']);
    // branch/head come from git in the job's cwd; log is the newest matching file.
    expect(by.get('alpha')?.branch).toBe('agent/test');
    expect(by.get('alpha')?.head).toBe('abc1234');
    expect(by.get('beta')?.log).toBe(logPath);
  });
});

describe('the space, through the app importer', () => {
  it('imports every job with its status, the type, the source, and the after-edge', async () => {
    const text = buildSpaceText(records(), NOW);
    const result = await importTurtleFull(text);

    const has = (s: string, p: string, o: string): boolean =>
      result.statements.some((st) => st.s.value === s && st.p.value === p && (st.o as { value: string }).value === o);

    // Every job, with its status.
    expect(has('urn:kbase:concept/job-aaa111', `${P}status`, 'queued')).toBe(true);
    expect(has('urn:kbase:concept/job-bbb222', `${P}status`, 'running')).toBe(true);
    expect(has('urn:kbase:concept/job-ccc333', `${P}status`, 'passed')).toBe(true);
    expect(has('urn:kbase:concept/job-ddd444', `${P}status`, 'blocked')).toBe(true);

    // Typed as the Job entity type, labelled, and the Job type is declared as an EntityType.
    expect(has('urn:kbase:concept/job-aaa111', RDF_TYPE, JOB_TYPE)).toBe(true);
    expect(has('urn:kbase:concept/job-aaa111', RDFS_LABEL, 'alpha')).toBe(true);
    expect(has(JOB_TYPE, RDF_TYPE, ENTITY_TYPE)).toBe(true);
    expect(has(JOB_TYPE, RDFS_LABEL, 'Job')).toBe(true);

    // An 'after' field becomes a job-after edge to the resolved job node.
    expect(has('urn:kbase:concept/job-aaa111', `${P}job-after`, 'urn:kbase:concept/job-bbb222')).toBe(true);

    // The Job type carries a shape and a colour.
    expect(has(JOB_TYPE, `${P}icon`, 'box')).toBe(true);
    expect(has(JOB_TYPE, `${P}color`, '#5b2a86')).toBe(true);

    // The source is declared and imported by title.
    expect(result.sources.some((src) => src.id === 'local-job-queue' && src.title === 'Local job queue')).toBe(true);

    // Every imported fact is confirmed, full-confidence, and derived from the source.
    expect(result.statements.length).toBeGreaterThan(0);
    for (const st of result.statements) {
      expect(st.status).toBe('confirmed');
      expect(st.confidence).toBe(1);
      expect((st.g as { value: string }).value).toBe('urn:kbase:source/local-job-queue');
    }

    // The header's statement count agrees with what actually imported.
    const n = Number(text.match(/# (\d+) statements/)?.[1]);
    expect(result.statements.length).toBe(n);
  });

  it('imports the nav layer: one group per non-empty status, jobs filed under it, empty groups absent', async () => {
    const text = buildSpaceText(records(), NOW);
    const result = await importTurtleFull(text);

    const factsOf = (s: string): [string, string][] =>
      result.statements.filter((st) => st.s.value === s).map((st) => [st.p.value, (st.o as { value: string }).value]);
    const has = (s: string, p: string, o: string): boolean => factsOf(s).some(([pp, oo]) => pp === p && oo === o);

    // The fixture's four jobs span four statuses: running, queued, passed, blocked.
    // Groups appear in the STATUS_GROUPS order (running first), and each is a labelled Concept.
    expect(has('urn:kbase:concept/job-group/running', RDF_TYPE, CONCEPT_TYPE)).toBe(true);
    expect(has('urn:kbase:concept/job-group/running', RDFS_LABEL, 'Running')).toBe(true);
    expect(has('urn:kbase:concept/job-group/running', `${P}icon2d`, '▶️')).toBe(true);
    expect(has('urn:kbase:concept/job-group/running', NAV_ORDER, '1')).toBe(true);
    expect(has('urn:kbase:concept/job-group/queued', NAV_ORDER, '2')).toBe(true);
    expect(has('urn:kbase:concept/job-group/passed', NAV_ORDER, '3')).toBe(true);
    expect(has('urn:kbase:concept/job-group/blocked', NAV_ORDER, '4')).toBe(true);

    // Empty groups are not advertised: no fact in the file mentions them.
    expect(text).not.toContain('job-group/no-commit');
    expect(text).not.toContain('job-group/dropped');

    // Every job belongs to its status group, with a within-group order.
    expect(has('urn:kbase:concept/job-bbb222', SKOS_BROADER, 'urn:kbase:concept/job-group/running')).toBe(true);
    expect(has('urn:kbase:concept/job-aaa111', SKOS_BROADER, 'urn:kbase:concept/job-group/queued')).toBe(true);
    expect(has('urn:kbase:concept/job-ccc333', SKOS_BROADER, 'urn:kbase:concept/job-group/passed')).toBe(true);
    expect(has('urn:kbase:concept/job-ddd444', SKOS_BROADER, 'urn:kbase:concept/job-group/blocked')).toBe(true);
    expect(has('urn:kbase:concept/job-aaa111', NAV_ORDER, '1')).toBe(true);

    // The nav facts are confirmed like every other fact: nothing new lands in the review queue.
    for (const st of result.statements) {
      expect(st.status).toBe('confirmed');
      expect(st.confidence).toBe(1);
    }

    // The header count still agrees with what imported.
    const n = Number(text.match(/# (\d+) statements/)?.[1]);
    expect(result.statements.length).toBe(n);
  });

  it('navFacts orders members within a group the way a person would read them', () => {
    const recs: JobRecord[] = [
      { key: 'k1', name: 'low', status: 'queued', cwd: '/x', priority: 5, addedAt: '2026-11-04T10:00:00.000Z' },
      { key: 'k2', name: 'no-priority', status: 'queued', cwd: '/x', addedAt: '2026-11-04T09:00:00.000Z' },
      { key: 'k3', name: 'high', status: 'queued', cwd: '/x', priority: 1, addedAt: '2026-11-04T11:00:00.000Z' },
      { key: 'k4', name: 'old-run', status: 'running', cwd: '/x', started: '2026-11-04T08:00:00.000Z' },
      { key: 'k5', name: 'new-run', status: 'running', cwd: '/x', started: '2026-11-04T09:00:00.000Z' },
      { key: 'k6', name: 'early-done', status: 'passed', cwd: '/x', finished: '2026-11-04T08:00:00.000Z' },
      { key: 'k7', name: 'late-done', status: 'passed', cwd: '/x', finished: '2026-11-04T10:00:00.000Z' },
    ];
    const facts = navFacts(recs);
    const orderOf = (iri: string): string => facts.find((f) => f.s === iri && f.p === NAV_ORDER)!.o;
    // Queued: priority ascending first (high=1, low=5), then the one without a priority.
    expect(orderOf('urn:kbase:concept/job-k3')).toBe('1');
    expect(orderOf('urn:kbase:concept/job-k1')).toBe('2');
    expect(orderOf('urn:kbase:concept/job-k2')).toBe('3');
    // Running: started ascending. Passed: finished descending (newest first).
    expect(orderOf('urn:kbase:concept/job-k4')).toBe('1');
    expect(orderOf('urn:kbase:concept/job-k5')).toBe('2');
    expect(orderOf('urn:kbase:concept/job-k7')).toBe('1');
    expect(orderOf('urn:kbase:concept/job-k6')).toBe('2');
  });

  it('is deterministic: two runs over the same input differ only in the generated-at line', () => {
    const recs = records();
    const t1 = buildSpaceText(recs, NOW);
    const t2 = buildSpaceText(recs, NOW + 60_000);
    expect(t1.split('\n')[0]).not.toBe(t2.split('\n')[0]); // the only variable line moves
    expect(strip(t1)).toBe(strip(t2)); // everything else is byte-identical
  });
});

describe('CLI flags', () => {
  it('accepts both `--out value` and `--out=value` (and --dir), writing only to the given path', () => {
    const script = path.resolve(__dirname, '../queue-to-space.ts');
    const env = { ...process.env, XDG_DATA_HOME: path.join(dir, 'no-default-here') };
    const spaced = path.join(dir, 'spaced.ttl');
    const eq = path.join(dir, 'eq.ttl');
    execFileSync('npx', ['tsx', script, '--dir', dir, '--out', spaced], { env, stdio: 'ignore' });
    execFileSync('npx', ['tsx', script, `--dir=${dir}`, `--out=${eq}`], { env, stdio: 'ignore' });
    expect(existsSync(spaced)).toBe(true);
    expect(existsSync(eq)).toBe(true);
    expect(existsSync(path.join(dir, 'no-default-here'))).toBe(false); // the default path was not touched
  }, 60_000);
});
