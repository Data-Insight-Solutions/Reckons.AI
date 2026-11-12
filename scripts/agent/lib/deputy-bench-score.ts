/**
 * F289 — scoring for the deputy harness benchmark (roadmap entity kb:deputy-harness-bench).
 *
 * PURE ON PURPOSE: it turns recorded run results into the numbers a reviewer would
 * read — did the done-test pass, how much of the draft was kept, minutes, turns,
 * stalls, did the run stay inside the files it was given, did it claim anything that
 * was not true. It makes no model calls, writes nothing, and is wired into nothing
 * yet: the launcher loop that produces these runs is a later brief (see the entity's
 * done-test), and this first draft is here for an overseer to review.
 *
 * ONE CHOICE THE BRIEF LEAVES OPEN, MADE EXPLICIT FOR THE OVERSEER: a run passes
 * only when its done-test is green AND it stayed inside its allowed files. The briefs
 * name their files, so wandering outside them breaks the contract even when the
 * done-test itself is green.
 */

export type BenchRun = {
  model: string;
  brief: string;
  doneTestPassed: boolean;
  minutes: number;
  turns: number;
  stalls: number;
  filesTouched: string[];
  filesAllowed: string[];
  /** Share of the draft a reviewer kept (0..1); absent when the draft was not judged. */
  keptShare?: number;
  /** Count of things the run claimed that were not true; absent when not judged. */
  falseClaims?: number;
};

export type ScoredRun = {
  model: string;
  brief: string;
  /** Green done-test AND no file outside the allowed list (see header). */
  passed: boolean;
  /** Touched files not in the allowed list, in order of first touch, no duplicates. */
  outsideFiles: string[];
  minutes: number;
  turns: number;
  stalls: number;
  keptShare?: number;
  falseClaims?: number;
};

export function scoreRun(run: BenchRun): ScoredRun {
  const outsideFiles: string[] = [];
  for (const file of run.filesTouched) {
    if (run.filesAllowed.includes(file)) continue;
    if (outsideFiles.includes(file)) continue;
    outsideFiles.push(file);
  }
  return {
    model: run.model,
    brief: run.brief,
    passed: run.doneTestPassed && outsideFiles.length === 0,
    outsideFiles,
    minutes: run.minutes,
    turns: run.turns,
    stalls: run.stalls,
    keptShare: run.keptShare,
    falseClaims: run.falseClaims,
  };
}

/** Middle value for an odd count, mean of the two middle values for an even one; null for none. */
function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const ordered = [...values].sort((x, y) => x - y);
  const mid = Math.floor(ordered.length / 2);
  return ordered.length % 2 === 1 ? ordered[mid] : (ordered[mid - 1] + ordered[mid]) / 2;
}

export type ModelSummary = {
  model: string;
  /** Runs recorded for this model. */
  briefsAttempted: number;
  /** Runs that passed (green done-test, inside the allowed files). */
  briefsPassed: number;
  /** Median minutes over the model's runs. */
  medianMinutes: number;
  /** Sum of stalls over the model's runs. */
  totalStalls: number;
  /** Runs that touched at least one file outside their allowed list. */
  outsideRuns: number;
  /** Mean kept share over the runs that have one; null when the model was never judged. */
  keptShareMean: number | null;
};

/** One row per model, in the order the models first appear in the runs. */
export function summarize(runs: ScoredRun[]): ModelSummary[] {
  const order: string[] = [];
  const byModel = new Map<string, ScoredRun[]>();
  for (const run of runs) {
    if (!byModel.has(run.model)) {
      byModel.set(run.model, []);
      order.push(run.model);
    }
    byModel.get(run.model)!.push(run);
  }
  return order.map((model) => {
    const modelRuns = byModel.get(model)!;
    const kept = modelRuns.map((run) => run.keptShare).filter((v): v is number => typeof v === 'number');
    return {
      model,
      briefsAttempted: modelRuns.length,
      briefsPassed: modelRuns.filter((run) => run.passed).length,
      medianMinutes: median(modelRuns.map((run) => run.minutes)) ?? 0,
      totalStalls: modelRuns.reduce((sum, run) => sum + run.stalls, 0),
      outsideRuns: modelRuns.filter((run) => run.outsideFiles.length > 0).length,
      keptShareMean: kept.length > 0 ? kept.reduce((sum, v) => sum + v, 0) / kept.length : null,
    };
  });
}

/** Plain-text lines: a header, a divider, and one line per model. A never-judged
 * model shows none for its kept share, not zero. */
export function toTable(summary: ModelSummary[]): string[] {
  const head = ['model', 'briefs', 'passed', 'median min', 'stalls', 'outside', 'kept share'];
  const body = summary.map((row) => [
    row.model,
    String(row.briefsAttempted),
    String(row.briefsPassed),
    minutesLabel(row.medianMinutes),
    String(row.totalStalls),
    String(row.outsideRuns),
    row.keptShareMean === null ? 'none' : row.keptShareMean.toFixed(2),
  ]);
  const widths = head.map((h, i) => Math.max(h.length, ...body.map((row) => row[i].length)));
  const line = (cells: string[]) => cells.map((cell, i) => cell.padEnd(widths[i])).join('  ');
  return [line(head), line(widths.map((w) => '-'.repeat(w))), ...body.map(line)];
}

function minutesLabel(minutes: number): string {
  return Number.isInteger(minutes) ? String(minutes) : minutes.toFixed(1);
}
