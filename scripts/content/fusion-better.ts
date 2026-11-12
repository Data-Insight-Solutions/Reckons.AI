#!/usr/bin/env npx tsx
/**
 * F58.9.19.5 — what is measured to call fusion better than one scan at a time (the script of the done-test).
 *
 * Entity: kb:fusion-better-test in static/reckons-roadmap.ttl.
 *
 * Reads the fused receipt and the single-scan receipts as JSON, prints the five results with their numbers,
 * and exits 1 when any result fails. A result with no verdict (its input was not measured) does not fail the
 * run; it is printed as NO VERDICT, because a missing measurement is neither a pass nor a fail.
 *
 * Usage:
 *   npx tsx scripts/content/fusion-better.ts --fused=<fused receipt JSON> --singles=<single-scan receipts JSON>
 *
 * Both arguments are required. Exit codes:
 *   0  every measured result passes
 *   1  at least one result fails
 *   2  a required argument is missing or its JSON does not parse
 *
 * The pure rule lives in scripts/content/lib/fusion-better.ts; this file only reads the two JSON inputs,
 * calls judgeFusion and prints the verdicts. It is not wired into the pipeline yet: the fused and
 * single-scan receipts are still read by hand until the trial run is recorded on kb:multi-scan-reconstruction.
 *
 * The bars printed here are the proposed starting values (5 points, 2 percent, 5 centimeters), not
 * measurements — the first real run records what it finds, and the bars are then chosen from it.
 */
import {
  DEFAULT_BARS,
  judgeFusion,
  type FusedReceipt,
  type FusionVerdict,
  type SinglesReceipt,
} from './lib/fusion-better.js';

const LABELS: [keyof FusionVerdict, string][] = [
  ['joined', 'JOINED'],
  ['nothingLost', 'NOTHING LOST'],
  ['seesAsWell', 'SEES AT LEAST AS WELL'],
  ['seesFurther', 'SEES FURTHER'],
  ['oneScale', 'ONE SCALE'],
];

/** The value for --name=<json> or --name <json>; the JSON keeps any '=' of its own. */
function argValue(argv: string[], name: string): string | undefined {
  const i = argv.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (i < 0) return undefined;
  return argv[i].includes('=') ? argv[i].split('=').slice(1).join('=') : argv[i + 1];
}

function printVerdict(verdict: FusionVerdict): void {
  console.log('Fusion better-test (F58.9.19.5) — the five facts, judged against the proposed starting bars');
  console.log(`Bars: ${JSON.stringify(DEFAULT_BARS)} (points, percent, centimeters — not measurements)`);
  for (const [key, label] of LABELS) {
    const r = verdict[key];
    const tag = r.pass === true ? 'PASS' : r.pass === false ? 'FAIL' : 'NO VERDICT';
    console.log(`  ${label.padEnd(20)} ${tag.padEnd(11)} ${r.note}`);
  }
  const results = LABELS.map(([key]) => verdict[key]);
  const failed = results.filter((r) => r.pass === false).length;
  const open = results.filter((r) => r.pass === null).length;
  if (failed > 0) {
    console.log(`Result: ${failed} of ${results.length} results fail, so this run does not call fusion better.`);
  } else if (open > 0) {
    console.log(`Result: no measured result fails, but ${open} result${open === 1 ? '' : 's'} has no verdict (its input was not measured).`);
  } else {
    console.log('Result: all five measured results pass.');
  }
}

/** Run the check; returns the process exit code. */
export function main(argv: string[]): number {
  const fusedRaw = argValue(argv, 'fused');
  const singlesRaw = argValue(argv, 'singles');
  if (!fusedRaw || !singlesRaw) {
    console.error('usage: npx tsx scripts/content/fusion-better.ts --fused=<fused receipt JSON> --singles=<single-scan receipts JSON>');
    console.error('both --fused and --singles are required');
    return 2;
  }

  let fused: FusedReceipt;
  let singles: SinglesReceipt;
  try {
    fused = JSON.parse(fusedRaw) as FusedReceipt;
    singles = JSON.parse(singlesRaw) as SinglesReceipt;
  } catch (e) {
    console.error(`the JSON did not parse: ${e instanceof Error ? e.message : String(e)}`);
    return 2;
  }

  const verdict = judgeFusion(fused, singles);
  printVerdict(verdict);
  return (Object.values(verdict) as { pass: boolean | null }[]).some((r) => r.pass === false) ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exitCode = main(process.argv.slice(2));
}
