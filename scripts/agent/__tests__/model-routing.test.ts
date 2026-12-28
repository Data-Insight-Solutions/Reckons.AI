import { describe, expect, it } from 'vitest';
import { readFileSync, mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_FLOOR_MIB, chooseRoute, climbingKinds, fetchModelSizes, modelStartVerdict, normalizeModel, parseFreeVramMiB, parseRoutingTable, readRouteLedger, recordRouteAttempt } from '../model-routing.js';
import { parseJobs } from '../../lib/jobs-graph-read.js';
import { newJob, parseQueue } from '../session-queue.js';

const GB = 1e9;
// Fake Ollama sizes (bytes): the install on 2026-12-28, gemma3:27b back (no small general model, and
// qwen4 at 37 GB exceeds this host's 31 GiB of system RAM).
const SIZES = new Map<string, number>([
  ['qwen3-coder:latest', 18.6 * GB], ['qwen3-coder-160k:latest', 18.6 * GB], ['muse-glimmer:30b-q8_0', 31.0 * GB],
  ['qwen4:latest', 37.0 * GB], ['gemma3:27b', 17.4 * GB], ['qwen2.5vl:7b', 6.0 * GB],
]);
const ttl = readFileSync(path.join(__dirname, '../../../static/reckons-jobs.ttl'), 'utf8');
const table = parseRoutingTable(ttl);
const mib = (gb: number) => Math.round(gb * 1000000000 / 1048576);

describe('the routing table in the jobs graph', () => {
  it('parses, every local kind has candidates in order, each with a grade and evidence', () => {
    expect(table.size).toBeGreaterThanOrEqual(8);
    for (const k of table.values()) {
      if (k.local) expect(k.candidates.length).toBeGreaterThan(0);
      for (const c of k.candidates) { expect(['measured', 'guess']).toContain(c.grade); expect(c.evidence.length).toBeGreaterThan(20); }
    }
  });
  it('code review has NO local route (retired 2026-10-13)', () => {
    expect(table.get('code-review')).toMatchObject({ local: false, candidates: [] });
  });
  it('extraction leads with the one installed model that has been measured', () => {
    const c = table.get('extraction')!.candidates;
    expect(c[0]).toMatchObject({ model: 'gemma3:27b', grade: 'measured' });
    expect(c.slice(1).every((x) => x.grade === 'guess')).toBe(true);
    // Matt, 2026-12-28: 39% recall is too weak for the part of the app that most needs work.
    expect(c.some((x) => x.model.startsWith('qwen3-coder'))).toBe(false);
  });
  it('no routed candidate is a model that was uninstalled (2026-11-13, 2026-12-06, 2026-12-22)', () => {
    const names = [...table.values()].flatMap((k) => k.candidates.map((c) => c.model));
    for (const gone of ['devstral', 'phi4', 'lfm2', 'llama3.2', 'command-r', 'qwen3.6', 'qwen3.8', 'mistral-small3.2', 'nuextract']) expect(names.some((n) => n.startsWith(gone))).toBe(false);
  });
  it('the jobs reader still parses the same graph', () => { expect(parseJobs(ttl).length).toBeGreaterThan(50); });
  it('rejects a route with an unknown kind or no grade', () => {
    const bad = `@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> . @prefix ktype: <urn:kbase:type/> . @prefix kpred: <urn:kbase:predicate/> .
      <urn:r:1> rdf:type ktype:ModelRoute ; kpred:route-kind <urn:k:none> ; kpred:model "x" .`;
    expect(() => parseRoutingTable(bad)).toThrow(/unknown job kind/);
  });
});

describe('modelStartVerdict (the per-model gate)', () => {
  it('needs model size + the 2 GiB floor', () => {
    expect(modelStartVerdict(mib(9.1) + DEFAULT_FLOOR_MIB - 1, 9.1 * GB)).toMatchObject({ ok: false });
    expect(modelStartVerdict(mib(9.1) + DEFAULT_FLOOR_MIB + 1, 9.1 * GB).ok).toBe(true);
  });
  it('9 GiB free: a 2 GB model runs, an 18 GB model waits (the 2026-11-13 desktop-open case)', () => {
    expect(modelStartVerdict(9251, 2.2 * GB).ok).toBe(true);
    const v = modelStartVerdict(9251, 18.6 * GB);
    expect(v.ok).toBe(false);
    expect(!v.ok && v.reason).toMatch(/model 17\.\d GiB \+ floor 2\.0 GiB/);
  });
  it('a resident model needs no new room; unknown RAM passes', () => {
    expect(modelStartVerdict(500, 17 * GB, DEFAULT_FLOOR_MIB, true).ok).toBe(true);
    expect(modelStartVerdict(null, 17 * GB).ok).toBe(true);
  });
  it('free VRAM counts: the 37 GB deputy enters only through it (Matt, 2026-12-06)', () => {
    const need = modelStartVerdict(500, 37.0 * GB).needMiB; // system-RAM path can never pass for qwen4 on a 31 GiB host
    expect(modelStartVerdict(500, 37.0 * GB, DEFAULT_FLOOR_MIB, false, need).ok).toBe(true);
    const v = modelStartVerdict(500, 37.0 * GB, DEFAULT_FLOOR_MIB, false, need - 1);
    expect(v.ok).toBe(false);
    expect(!v.ok && v.reason).toMatch(/free VRAM .* < /);
    // unknown VRAM keeps the old behaviour exactly
    expect(modelStartVerdict(need, 37.0 * GB, DEFAULT_FLOOR_MIB, false, null).ok).toBe(true);
    expect(modelStartVerdict(500, 37.0 * GB, DEFAULT_FLOOR_MIB, false, null).ok).toBe(false);
  });
});

describe('parseFreeVramMiB / fetchFreeVramMiB', () => {
  it('sums the per-GPU free rows; empty or malformed is null (fail closed, like parseGpus)', () => {
    expect(parseFreeVramMiB('9836\n10342\n')).toBe(20178);
    expect(parseFreeVramMiB('24576')).toBe(24576);
    expect(parseFreeVramMiB('')).toBeNull();
    expect(parseFreeVramMiB('[N/A]\n100')).toBeNull();
    expect(parseFreeVramMiB('-5')).toBeNull();
  });
});

describe('chooseRoute', () => {
  const base = { table, sizes: SIZES };
  it('code-draft with room takes qwen3-coder; with 9 GiB free it waits (devstral is gone)', () => {
    expect(chooseRoute({ ...base, kind: 'code-draft', availMiB: 30000 })).toMatchObject({ ok: true, model: 'qwen3-coder:latest', rung: 1, grade: 'measured' });
    expect(chooseRoute({ ...base, kind: 'code-draft', availMiB: 9000 })).toMatchObject({ ok: false, code: 'wait' });
  });
  // The ladder rules, on a fixture table: the live table's rungs change with every install.
  const route = (n: number, model: string) => `<urn:r:${n}> rdf:type ktype:ModelRoute ; kpred:route-kind <urn:k:x> ; kpred:model "${model}" ; kpred:evidence-grade "guess" ; kpred:evidence "a fixture rung" ; hnav:order ${n} .`;
  const ladder = {
    table: parseRoutingTable(`@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> . @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> . @prefix ktype: <urn:kbase:type/> . @prefix kpred: <urn:kbase:predicate/> . @prefix hnav: <urn:reckons:nav/> .
      <urn:k:x> rdf:type ktype:JobKind ; rdfs:label "x" ; kpred:route-local "true" . ${route(1, 'big:1')} ${route(2, 'mid:1')} ${route(3, 'small:1')}`),
    sizes: new Map([['big:1', 17.4 * GB], ['mid:1', 15.2 * GB], ['small:1', 2.2 * GB]]), kind: 'x',
  };
  it('takes the first rung that fits, and says why it skipped the ones above', () => {
    expect(chooseRoute({ ...ladder, availMiB: mib(20) })).toMatchObject({ model: 'big:1', rung: 1 });
    const r = chooseRoute({ ...ladder, availMiB: mib(17.5) });
    expect(r).toMatchObject({ ok: true, model: 'mid:1', rung: 2 });
    expect(r.skipped[0]).toMatch(/big:1: system RAM available/);
    expect(chooseRoute({ ...ladder, availMiB: mib(4.5) })).toMatchObject({ ok: true, model: 'small:1', rung: 3 });
  });
  it('with 1 GiB free nothing starts: it waits and names every model', () => {
    const r = chooseRoute({ ...ladder, availMiB: 1024 });
    expect(r).toMatchObject({ ok: false, code: 'wait' });
    expect(!r.ok && r.reason).toMatch(/big:1.*mid:1.*small:1/);
  });
  it('a not-installed rung is skipped, not fatal, and is never described as waiting for room (2026-12-28)', () => {
    const sizes = new Map(ladder.sizes); sizes.delete('big:1');
    expect(chooseRoute({ ...ladder, sizes, availMiB: 30000 })).toMatchObject({ ok: true, model: 'mid:1', rung: 2 });
    const r = chooseRoute({ ...ladder, sizes, availMiB: 1024 });
    expect(!r.ok && r.reason).toMatch(/^waiting for room: mid:1: .*\(not installed, never will fit: big:1\)$/);
  });
  it('an override is never substituted', () => {
    expect(chooseRoute({ ...base, override: 'qwen3-coder:latest', availMiB: mib(10) })).toMatchObject({ ok: false, code: 'wait' });
    expect(chooseRoute({ ...base, override: 'qwen3-coder:latest', availMiB: mib(30) })).toMatchObject({ ok: true, model: 'qwen3-coder:latest', grade: 'override' });
    expect(chooseRoute({ ...base, override: 'ghost:1b', availMiB: mib(30) })).toMatchObject({ ok: false, code: 'not-installed' });
  });
  it('code-review has no local route, an unknown kind fails, unknown sizes defer to the flat gate', () => {
    expect(chooseRoute({ ...base, kind: 'code-review', availMiB: 30000 })).toMatchObject({ ok: false, code: 'no-local-route' });
    expect(chooseRoute({ ...base, kind: 'nope', availMiB: 30000 })).toMatchObject({ ok: false, code: 'unknown-kind' });
    expect(chooseRoute({ table, sizes: null, kind: 'visual', availMiB: 30000 })).toMatchObject({ ok: false, code: 'sizes-unknown' });
  });
  it('visual runs while the desktop is open (6 GB model, 9 GiB free)', () => {
    expect(chooseRoute({ ...base, kind: 'visual', availMiB: 9251 })).toMatchObject({ ok: true, model: 'qwen2.5vl:7b' });
  });
  it('a resident big model needs no room', () => {
    expect(chooseRoute({ ...base, kind: 'classification-judgment', availMiB: 300, resident: new Set(['qwen4:latest']) })).toMatchObject({ ok: true, model: 'qwen4:latest' });
  });
  it('the deputy cold-starts on free VRAM when system RAM cannot hold it; short VRAM falls down the rungs, then waits (Matt, 2026-12-06)', () => {
    const need = (gb: number) => Math.ceil(gb * GB / 1048576) + DEFAULT_FLOOR_MIB; // size + floor
    expect(chooseRoute({ ...base, kind: 'classification-judgment', availMiB: 500, vramFreeMiB: need(37.0) })).toMatchObject({ ok: true, model: 'qwen4:latest', rung: 1 });
    // one MiB short of the deputy: rung 1 waits, and the job lands on the next rung that fits (gemma3, 17.4 GB)
    expect(chooseRoute({ ...base, kind: 'classification-judgment', availMiB: 500, vramFreeMiB: need(37.0) - 1 })).toMatchObject({ ok: true, model: 'gemma3:27b', rung: 2 });
    // less VRAM than any candidate needs, and no system RAM: the job waits
    expect(chooseRoute({ ...base, kind: 'classification-judgment', availMiB: 500, vramFreeMiB: need(15.2) - 1 })).toMatchObject({ ok: false, code: 'wait' });
  });
});

describe('fetchModelSizes / names', () => {
  it('reads /api/tags and normalizes bare names', async () => {
    const f = (async () => ({ ok: true, json: async () => ({ models: [{ name: 'nuextract', size: 5 }, { name: 'phi4:14b', size: 9 }] }) })) as unknown as typeof fetch;
    const m = await fetchModelSizes('http://x/', f);
    expect(m?.get('nuextract:latest')).toBe(5);
    expect(normalizeModel('phi4:14b')).toBe('phi4:14b');
  });
  it('null when Ollama is unreachable', async () => {
    expect(await fetchModelSizes('http://x', (async () => { throw new Error('down'); }) as unknown as typeof fetch)).toBeNull();
  });
});

describe('queue plumbing and the ledger', () => {
  it('a job keeps its kind and model through the queue file', () => {
    const j = newJob('sched:x', '/r', ['a'], 5, true, undefined, undefined, undefined, undefined, 'extraction', 'phi4:14b');
    expect(parseQueue(JSON.stringify(j))[0]).toMatchObject({ kind: 'extraction', model: 'phi4:14b' });
    expect(parseQueue(JSON.stringify(newJob('y', '/r', ['a'])))[0].kind).toBeUndefined();
  });
  it('records attempts and flags a kind that keeps failing or climbing', () => {
    const f = path.join(mkdtempSync(path.join(os.tmpdir(), 'route-')), 'l.jsonl');
    for (const [rung, outcome] of [[2, 'failed'], [3, 'failed'], [2, 'passed']] as const) recordRouteAttempt({ at: 'now', job: 'j', kind: 'extraction', model: 'm', rung, grade: 'measured', outcome }, f);
    recordRouteAttempt({ at: 'now', job: 'k', kind: 'visual', model: 'v', rung: 1, grade: 'measured', outcome: 'passed' }, f);
    const l = readRouteLedger(f);
    expect(l).toHaveLength(4);
    expect(climbingKinds(l)).toEqual([{ kind: 'extraction', attempts: 3, failed: 2, meanRung: 2.3 }]);
  });
});
