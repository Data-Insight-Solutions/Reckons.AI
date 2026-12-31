/**
 * F80.9 part 2 — the PURE job-selection filter, extracted from scripts/offline/run-all.ts so it can
 * be tested without running the script. One rule the chain in run-all.ts used not to have:
 *
 *   a job marked kpred:job-sweep "false" is NEVER run by a sweep. A sweep runs jobs with no
 *   arguments; deputy-build needs --slug and --brief, so an argument-less sweep would start it and
 *   record a failure every time. kpred:job-enabled "false" could not express that (mcp-server's
 *   loadJobDefs refuses disabled jobs, and kb_job_enqueue must keep accepting deputy-build), so
 *   "never swept, but runnable when NAMED" got its own predicate. A job named with --only is a
 *   person's explicit request: selected regardless of enabled and sweep.
 */

/** The minimal shape a job needs to be selected. Structural — run-all's local Job and the reader's Job both fit. */
export interface SelectableJob {
  name: string;
  enabled?: boolean;
  /** false = kpred:job-sweep "false": excluded from a sweep, selected only when named. */
  sweep?: boolean;
  tier?: string;
  blocking?: boolean;
}

export interface SelectOpts {
  /** --only=<names>: a person named these jobs; they run whatever their flags say. */
  only?: string[];
  /** --tier=script|agent */
  tier?: string;
  /** --blocking: only jobs marked blocking (the pre-push hook). */
  blockingOnly?: boolean;
}

export function selectJobs<T extends SelectableJob>(all: readonly T[], o: SelectOpts): T[] {
  return all
    .filter((j) => (o.only ? o.only.includes(j.name) : (j.enabled ?? true) && j.sweep !== false))
    .filter((j) => (o.tier ? (j.tier ?? 'agent') === o.tier : true))
    .filter((j) => (o.blockingOnly ? j.blocking === true : true));
}