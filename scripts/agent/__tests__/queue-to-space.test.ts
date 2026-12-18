import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildRecords, buildSpaceText, groupOf, type JobRecord } from '../queue-to-space.js';
import { importTurtleFull } from '../../../src/lib/rdf/import-ttl.js';
import { Parser } from 'n3';
import { buildHierarchy } from '../../../src/lib/rdf/hierarchy.js';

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
const CONCEPT_TYPE = 'urn:kbase:type/Concept';
const P = 'urn:kbase:predicate/';
const SKOS_BROADER = 'http://www.w3.org/2004/02/skos/core#broader';
const NAV_ORDER = 'urn:reckons:nav/order';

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

  it('is deterministic: two runs over the same input differ only in the generated-at line', () => {
    const recs = records();
    const t1 = buildSpaceText(recs, NOW);
    const t2 = buildSpaceText(recs, NOW + 60_000);
    expect(t1.split('\n')[0]).not.toBe(t2.split('\n')[0]); // the only variable line moves
    expect(strip(t1)).toBe(strip(t2)); // everything else is byte-identical
  });
});

describe('the grouping layer (additive)', () => {
  const text = (): string => buildSpaceText(records(), NOW);

  it('declares the three status groups (labelled, ordered 10/20/30) and only those plus per-name sub-groups as Concepts', async () => {
    const result = await importTurtleFull(text());
    const triples = (s: string, p: string): string[] =>
      result.statements.filter((st) => st.s.value === s && st.p.value === p)
        .map((st) => (st.o as { value: string }).value);

    const groups: [string, string, string][] = [
      ['urn:kbase:concept/job-group-running', 'Running', '10'],
      ['urn:kbase:concept/job-group-queued', 'Queued', '20'],
      ['urn:kbase:concept/job-group-finished', 'Recently finished', '30'],
    ];
    for (const [iri, label, order] of groups) {
      expect(triples(iri, RDF_TYPE)).toEqual([CONCEPT_TYPE]);
      expect(triples(iri, RDFS_LABEL)).toEqual([label]);
      expect(triples(iri, NAV_ORDER)).toEqual([order]);
    }
    // The three status groups, plus round 2's per-name sub-groups under finished (gamma, delta here),
    // and no other Concept nodes: an empty group is still a branch of the tree.
    const groupNodes = new Set(
      result.statements.filter((st) => st.p.value === RDF_TYPE && (st.o as { value: string }).value === CONCEPT_TYPE)
        .map((st) => st.s.value),
    );
    expect([...groupNodes].sort()).toEqual([
      'urn:kbase:concept/job-group-finished',
      'urn:kbase:concept/job-group-finished-delta',
      'urn:kbase:concept/job-group-finished-gamma',
      'urn:kbase:concept/job-group-queued',
      'urn:kbase:concept/job-group-running',
    ].sort());
  });

  it('puts every job node under exactly one group, by its own status', async () => {
    const result = await importTurtleFull(text());
    const jobNodes = [...new Set(
      result.statements
        .filter((st) => st.p.value === RDF_TYPE && (st.o as { value: string }).value === JOB_TYPE)
        .map((st) => st.s.value),
    )].sort();
    expect(jobNodes).toEqual(['urn:kbase:concept/job-aaa111', 'urn:kbase:concept/job-bbb222', 'urn:kbase:concept/job-ccc333', 'urn:kbase:concept/job-ddd444']);

    const broaderOf = (iri: string): string[] =>
      result.statements.filter((st) => st.s.value === iri && st.p.value === SKOS_BROADER)
        .map((st) => (st.o as { value: string }).value);

    for (const iri of jobNodes) expect(broaderOf(iri)).toHaveLength(1); // exactly one, never two, never none
    // A running job is in Running; a queued job is in Queued. (Round 2 leaves these two untouched.)
    expect(broaderOf('urn:kbase:concept/job-bbb222')).toEqual(['urn:kbase:concept/job-group-running']);
    expect(broaderOf('urn:kbase:concept/job-aaa111')).toEqual(['urn:kbase:concept/job-group-queued']);
    // Round 2: a finished job's single broader is its OWN NAME's sub-group under Recently finished,
    // not the group directly. Every finished status (passed, blocked) still lands in Finished.
    expect(broaderOf('urn:kbase:concept/job-ccc333')).toEqual(['urn:kbase:concept/job-group-finished-gamma']);
    expect(broaderOf('urn:kbase:concept/job-ddd444')).toEqual(['urn:kbase:concept/job-group-finished-delta']);
    // groupOf is the one rule; the fixture agrees with it.
    for (const r of records()) expect(groupOf(r)).toBe(
      r.status === 'running' ? 'running' : r.status === 'queued' ? 'queued' : 'finished');
  });

  it('orders jobs within each group by the existing name sort', async () => {
    const result = await importTurtleFull(text());
    const orderOf = (iri: string): string | undefined =>
      result.statements.find((st) => st.s.value === iri && st.p.value === NAV_ORDER)
        && (result.statements.find((st) => st.s.value === iri && st.p.value === NAV_ORDER)!.o as { value: string }).value;
    // Finished group holds delta and gamma: the name sort gives 0 then 1. Queued holds alpha alone.
    expect(orderOf('urn:kbase:concept/job-ddd444')).toBe('0');
    expect(orderOf('urn:kbase:concept/job-ccc333')).toBe('1');
    expect(orderOf('urn:kbase:concept/job-aaa111')).toBe('0');
    expect(orderOf('urn:kbase:concept/job-bbb222')).toBe('0');
  });

  it('draws as a tree in the app: three branches, each holding its jobs', async () => {
    // The app's own tree builder, not a restatement of it: hierarchy.ts only follows skos:broader
    // when the object is an IRI, so a broader written as a literal would import and draw nothing.
    const result = await importTurtleFull(text());
    const tree = buildHierarchy(result.statements as never);
    // buildHierarchy returns a forest of ROOTS; flatten every node (sub-groups are children, not roots).
    const byIri = new Map();
    const walk = (n: { iri: string; children: unknown[] }): void => { byIri.set(n.iri, n); for (const c of n.children) walk(c as never); };
    for (const n of tree) walk(n);
    const labelOf = (iri: string): string | undefined => byIri.get(iri)?.label;
    const childrenOf = (iri: string): string[] => (byIri.get(iri)?.children ?? []).map((c) => c.iri).sort();

    expect(labelOf('urn:kbase:concept/job-group-running')).toBe('Running');
    expect(labelOf('urn:kbase:concept/job-group-queued')).toBe('Queued');
    expect(labelOf('urn:kbase:concept/job-group-finished')).toBe('Recently finished');
    // Running and Queued hold their jobs directly, as round 1 left them.
    expect(childrenOf('urn:kbase:concept/job-group-running')).toEqual(['urn:kbase:concept/job-bbb222']);
    expect(childrenOf('urn:kbase:concept/job-group-queued')).toEqual(['urn:kbase:concept/job-aaa111']);
    // Round 2: Finished's only children are the per-name sub-groups (delta and gamma, one run each,
    // ties on name), and each sub-group holds its own job — no finished job sits in Finished directly.
    expect(childrenOf('urn:kbase:concept/job-group-finished'))
      .toEqual(['urn:kbase:concept/job-group-finished-delta', 'urn:kbase:concept/job-group-finished-gamma']);
    expect(childrenOf('urn:kbase:concept/job-group-finished-delta')).toEqual(['urn:kbase:concept/job-ddd444']);
    expect(childrenOf('urn:kbase:concept/job-group-finished-gamma')).toEqual(['urn:kbase:concept/job-ccc333']);
    // Within a branch the children come back in nav/order: delta (0) before gamma (1).
    expect((byIri.get('urn:kbase:concept/job-group-finished')?.children ?? []).map((c) => [c.iri, c.order]))
      .toEqual([['urn:kbase:concept/job-group-finished-delta', 0], ['urn:kbase:concept/job-group-finished-gamma', 1]]);
    // A group node is not itself a child of anything: the three branches are the roots (the sub-groups
    // hang off Finished as children, so they are not in the roots array).
    expect(tree.filter((n) => n.iri.startsWith('urn:kbase:concept/job-group-'))).toHaveLength(3);
  });

  it('parses as N3, and the grouping is additive: every job keeps its own facts', async () => {
    const t = text();
    expect(() => new Parser({ format: 'turtle' }).parse(t)).not.toThrow();
    const result = await importTurtleFull(t);
    const has = (s: string, p: string, o: string): boolean =>
      result.statements.some((st) => st.s.value === s && st.p.value === p && (st.o as { value: string }).value === o);
    // Nothing the grouping added took a job's own status, cwd or after-edge with it.
    expect(has('urn:kbase:concept/job-aaa111', `${P}status`, 'queued')).toBe(true);
    expect(has('urn:kbase:concept/job-aaa111', `${P}cwd`, '/tmp/proj')).toBe(true);
    expect(has('urn:kbase:concept/job-aaa111', `${P}job-after`, 'urn:kbase:concept/job-bbb222')).toBe(true);
    expect(has('urn:kbase:type/Job', RDF_TYPE, ENTITY_TYPE)).toBe(true);
  });
});

describe('round 2: per-name sub-groups under finished (live-queue shape)', () => {
  // Shaped like the live queue on 2026-12-18: 265 jobs, ALL finished, 144 of them runs of ONE
  // recurring job (sched:job-plan), 29 distinct names. Scaled down to the same shape: 150 finished
  // runs across 12 names where sched:job-plan holds 84 (more than half), plus 1 running, 1 queued.
  const OTHER_NAMES = [
    'claim-audit', 'describe-entities', 'graph-lint', 'host-check', 'kb-align', 'offline-all',
    'proposal-yield', 'security-deps', 'session-tokens', 'term-senses', 'visual-diff',
  ];
  const counts = new Map<string, number>([['sched:job-plan', 84], ...OTHER_NAMES.map((n) => [n, 6] as const)]);

  // Restated here on purpose: the test must not pass by reusing the implementation's own IRI rule.
  const kebab = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const subIri = (name: string): string => `urn:kbase:concept/job-group-finished-${kebab(name)}`;

  const fixture: JobRecord[] = (() => {
    const out: JobRecord[] = [];
    let i = 0;
    for (const [name, count] of counts) {
      for (let k = 0; k < count; k++) {
        out.push({
          key: `run-${String(++i).padStart(4, '0')}`,
          name,
          status: k % 7 === 0 ? 'failed' : 'passed', // mixed finished statuses still land in Finished
          cwd: '/home/matt/Github/tripleNotes',
          finished: `2026-12-18T${String(k % 24).padStart(2, '0')}:00:00.000Z`,
        });
      }
    }
    out.push({ key: 'live-running', name: 'a-running-job', status: 'running', cwd: '/tmp', started: '2026-12-18T11:00:00.000Z' });
    out.push({ key: 'live-queued', name: 'a-queued-job', status: 'queued', cwd: '/tmp', addedAt: '2026-12-18T11:00:00.000Z' });
    return out;
  })();

  it('gives job-group-finished exactly the per-name sub-groups, ranked by run count', async () => {
    const text = buildSpaceText(fixture, NOW);
    expect(() => new Parser({ format: 'turtle' }).parse(text)).not.toThrow(); // parses as N3
    const result = await importTurtleFull(text); // the same importer path every other test uses
    const tree = buildHierarchy(result.statements as never);
    // Flatten the whole forest: sub-groups are children of the finished root, not roots themselves.
    const byIri = new Map();
    const walk = (n: { iri: string; children: unknown[] }): void => { byIri.set(n.iri, n); for (const c of n.children) walk(c as never); };
    for (const n of tree) walk(n);
    const childrenOf = (iri: string): string[] => (byIri.get(iri)?.children ?? []).map((c) => c.iri);
    const labelOf = (iri: string): string | undefined => byIri.get(iri)?.label;

    // Finished's only children are the sub-groups: one per distinct finished name, no more, no fewer.
    const expected = [...counts.keys()].map(subIri).sort();
    expect(childrenOf('urn:kbase:concept/job-group-finished').sort()).toEqual(expected);

    // The biggest sub-group's label carries its run count; every sub-group's does too.
    expect(labelOf(subIri('sched:job-plan'))).toBe('sched:job-plan (84 runs)');
    for (const name of OTHER_NAMES) expect(labelOf(subIri(name))).toBe(`${name} (6 runs)`);

    // Nav order ranks sub-groups by run count, most first; ties (the eleven 6-run names) on name.
    const orderOf = (iri: string): number | undefined => {
      const st = result.statements.find((s) => s.s.value === iri && s.p.value === NAV_ORDER);
      return st ? Number((st.o as { value: string }).value) : undefined;
    };
    expect(orderOf(subIri('sched:job-plan'))).toBe(0);
    const ties = [...OTHER_NAMES].sort((a, b) => a.localeCompare(b));
    ties.forEach((name, i) => expect(orderOf(subIri(name))).toBe(i + 1));

    // Running and queued are exactly what round 1 left them: their jobs sit directly in the group.
    expect(childrenOf('urn:kbase:concept/job-group-running')).toEqual(['urn:kbase:concept/job-live-running']);
    expect(childrenOf('urn:kbase:concept/job-group-queued')).toEqual(['urn:kbase:concept/job-live-queued']);
  });

  it('points every finished run\'s single skos:broader at its own name\'s sub-group', async () => {
    const result = await importTurtleFull(buildSpaceText(fixture, NOW));
    const broaderOf = (iri: string): string[] =>
      result.statements.filter((st) => st.s.value === iri && st.p.value === SKOS_BROADER)
        .map((st) => (st.o as { value: string }).value);

    for (const r of fixture) {
      const iri = `urn:kbase:concept/job-${r.key}`;
      if (r.status === 'running') { expect(broaderOf(iri)).toEqual(['urn:kbase:concept/job-group-running']); continue; }
      if (r.status === 'queued') { expect(broaderOf(iri)).toEqual(['urn:kbase:concept/job-group-queued']); continue; }
      expect(broaderOf(iri)).toEqual([subIri(r.name)]); // exactly one, its own name's sub-group
    }
    // And each sub-group has exactly one broader, up to the finished group.
    for (const name of counts.keys()) {
      expect(broaderOf(subIri(name))).toEqual(['urn:kbase:concept/job-group-finished']);
    }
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
