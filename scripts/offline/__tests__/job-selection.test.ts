/**
 * F80.9 part 2 — the pure job-selection filter (scripts/offline/lib/job-selection.ts) and the
 * kpred:job-sweep predicate it enforces (parsed by scripts/lib/jobs-graph-read.ts).
 *
 * The bug this pins: run-all's sweep runs every enabled job WITH NO ARGUMENTS. deputy-build needs
 * --slug and --brief, so a sweep would start it and record a failure every time — but it cannot be
 * kpred:job-enabled "false", because mcp-server's loadJobDefs refuses disabled jobs and
 * kb_job_enqueue must keep accepting deputy-build. kpred:job-sweep "false" is the third state:
 * never swept, only run when NAMED.
 */
import { describe, expect, it } from 'vitest';
import { selectJobs, type SelectableJob } from '../lib/job-selection.js';
import { parseJobs, readJobs } from '../../lib/jobs-graph-read.js';

const job = (name: string, extra: Partial<SelectableJob> = {}): SelectableJob => ({ name, enabled: true, ...extra });

describe('selectJobs — the sweep rule (kpred:job-sweep)', () => {
  const jobs: SelectableJob[] = [
    job('sweepable', { tier: 'agent' }),
    job('needs-args', { tier: 'agent', sweep: false }),
    job('off', { tier: 'agent', enabled: false }),
    job('free-check', { tier: 'script' }),
    job('gate', { tier: 'script', blocking: true }),
  ];

  it('a sweep runs every enabled job EXCEPT the job-sweep "false" ones', () => {
    expect(selectJobs(jobs, {}).map((j) => j.name)).toEqual(['sweepable', 'free-check', 'gate']);
  });

  it('a named job (--only) runs whatever its flags say — including sweep "false" and disabled', () => {
    expect(selectJobs(jobs, { only: ['needs-args'] }).map((j) => j.name)).toEqual(['needs-args']);
    expect(selectJobs(jobs, { only: ['off'] }).map((j) => j.name)).toEqual(['off']);
  });

  it('the sweep and tier / blocking filters compose: --tier=script never selects an agent job even when named', () => {
    expect(selectJobs(jobs, { tier: 'script' }).map((j) => j.name)).toEqual(['free-check', 'gate']);
    expect(selectJobs(jobs, { only: ['needs-args', 'gate'], tier: 'script' }).map((j) => j.name)).toEqual(['gate']);
  });

  it('--blocking selects only blocking jobs, and a sweep-false blocking job is still skipped by a sweep', () => {
    expect(selectJobs(jobs, { blockingOnly: true }).map((j) => j.name)).toEqual(['gate']);
    expect(selectJobs(jobs, { blockingOnly: true, only: ['needs-args'] }).map((j) => j.name)).toEqual([]);
  });

  it('an empty selection stays empty (nothing silently added)', () => {
    expect(selectJobs(jobs, { only: ['no-such-job'] })).toEqual([]);
  });
});

describe('parseJobs maps kpred:job-sweep the same way it maps job-enabled / job-blocking', () => {
  const PRE = `@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix ktype: <urn:kbase:type/> .
@prefix kpred: <urn:kbase:predicate/> .
@prefix hnav: <urn:reckons:nav/> .
@prefix job: <urn:reckons:job/> .
`;

  it('job-sweep "false" reads as sweep:false; absent or "true" leaves it unset', () => {
    const jobs = parseJobs(`${PRE}
job:a a ktype:OfflineJob ; rdfs:label "a" ; kpred:job-tier "agent" ; kpred:emits "claim" ; kpred:command "echo a" ; kpred:job-sweep "false" ; hnav:order 1 .
job:b a ktype:OfflineJob ; rdfs:label "b" ; kpred:job-tier "agent" ; kpred:emits "claim" ; kpred:command "echo b" ; kpred:job-sweep "true" ; hnav:order 2 .
job:c a ktype:OfflineJob ; rdfs:label "c" ; kpred:job-tier "agent" ; kpred:emits "claim" ; kpred:command "echo c" ; hnav:order 3 .`);
    expect(jobs.find((j) => j.name === 'a')?.sweep).toBe(false);
    expect(jobs.find((j) => j.name === 'b')?.sweep).toBeUndefined();
    expect(jobs.find((j) => j.name === 'c')?.sweep).toBeUndefined();
  });

  it('the real jobs graph: deputy-build is the sweep-excluded job, and it stays enabled for kb_job_enqueue', () => {
    const deputy = readJobs().find((j) => j.name === 'deputy-build');
    expect(deputy).toBeDefined();
    expect(deputy?.sweep).toBe(false);
    expect(deputy?.enabled).toBe(true);
  });
});