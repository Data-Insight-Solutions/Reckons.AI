/**
 * F80.9 part 2 — the PURE half of deputy-build: turn a brief into a plan for one deputy branch.
 *
 * WHY THIS FILE EXISTS SEPARATELY: the brief arrives from a cloud model (Claude writes it, the
 * deputy builds it — Matt, 2026-12-08, kb:ask-anywhere-build-here). Nothing the brief says may
 * become a shell command. So the only free-form value is the brief itself (a string that is passed
 * to the deputy as PROMPT TEXT, never as a command), and the done-tests are an ALLOWLIST of fixed
 * shapes: `check`, `graph-lint`, `vitest:<repo-relative *.test.ts path>`. Every command the runner
 * executes comes out of `doneTestArgv` as an argv ARRAY that this file builds; there is no code
 * path from request text to a command string.
 *
 * This module reads no files, spawns nothing and touches no clock. The runner
 * (scripts/agent/deputy-build.ts) is the thin host around it.
 *
 * WEAKNESS, said here: the vitest path allowlist (^[A-Za-z0-9_./-]+\.test\.ts$, no `..`, no
 * leading `/`) permits a path that exists but is not a test, or does not exist — spawning it fails
 * loudly at test time, which is the honest outcome. It also permits `a..b.test.ts`-shaped oddities
 * only when they contain no `..` segment; the check is a substring check, deliberately blunt.
 */

/** One allowed done-test. An ALLOWLIST entry, never a command string. */
export type DoneTest = { kind: 'check' } | { kind: 'graph-lint' } | { kind: 'vitest'; path: string };

/** The parsed deputy-build request. */
export type DeputyBuildArgs = {
  /** kebab-case slug; also the branch suffix (agent/<slug>) and the worktree suffix. */
  slug: string;
  /** The brief: 20–20000 characters of prompt text for the deputy. Never a command. */
  brief: string;
  /** Optional roadmap entity id, e.g. `kb:ask-anywhere-build-here`. */
  entity?: string;
  /** The done-tests, in the order given. Duplicates are refused. */
  doneTests: DoneTest[];
};

const SLUG_RE = /^[a-z0-9][a-z0-9-]{2,47}$/;
const VITEST_PATH_RE = /^[A-Za-z0-9_./-]+\.test\.ts$/;
const BRIEF_MIN = 20;
const BRIEF_MAX = 20000;

/** The default deputy time limit, in minutes (RECKONS_DEPUTY_BUILD_TIMEOUT_MIN). */
export const DEPUTY_BUILD_TIMEOUT_MIN_DEFAULT = 120;

/**
 * Parse the RECKONS_DEPUTY_BUILD_TIMEOUT_MIN env value. A missing, empty, non-numeric, zero or
 * negative value falls back to the default (120) — the limit exists so a hung deputy cannot hold the
 * queue forever, so a bad value must not disable it.
 */
export function parseTimeoutMin(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === '') return DEPUTY_BUILD_TIMEOUT_MIN_DEFAULT;
  const n = Number(raw.trim());
  return Number.isFinite(n) && n > 0 ? n : DEPUTY_BUILD_TIMEOUT_MIN_DEFAULT;
}

/**
 * Parse one `--done=<id>` value. Throws on anything not on the allowlist.
 * Accepted: `check`, `graph-lint`, `vitest:<repo-relative path ending in .test.ts>`.
 */
export function parseDoneTest(value: string): DoneTest {
  if (value === 'check') return { kind: 'check' };
  if (value === 'graph-lint') return { kind: 'graph-lint' };
  if (value.startsWith('vitest:')) {
    const p = value.slice('vitest:'.length);
    if (!VITEST_PATH_RE.test(p)) {
      throw new Error(`--done=${value}: a vitest done-test must be vitest:<repo-relative path> ending in .test.ts (letters, digits, _ . / - only)`);
    }
    if (p.includes('..')) throw new Error(`--done=${value}: a vitest done-test path must not contain ".." — it stays inside the repository`);
    if (p.startsWith('/')) throw new Error(`--done=${value}: a vitest done-test path must be repo-relative, not absolute`);
    return { kind: 'vitest', path: p };
  }
  throw new Error(`--done=${value}: unknown done-test. The allowlist is: check, graph-lint, vitest:<repo-relative *.test.ts path>. A done-test is never a command.`);
}

/**
 * Parse the full argument list. Throws an Error with a clear message on anything missing or invalid.
 * Flags: `--slug=<kebab>` (required), `--brief=<text>` (required), `--entity=<kb id>` (optional),
 * `--done=<id>` (repeatable, allowlisted, duplicates refused). Unknown flags throw.
 */
export function parseDeputyBuildArgs(argv: string[]): DeputyBuildArgs {
  let slug = '';
  let brief = '';
  let entity: string | undefined;
  const doneTests: DoneTest[] = [];
  const seenDone = new Set<string>();
  const seenFlag = new Set<string>();
  for (const a of argv) {
    const eq = a.indexOf('=');
    const flag = eq === -1 ? a : a.slice(0, eq);
    const value = eq === -1 ? '' : a.slice(eq + 1);
    switch (flag) {
      case '--slug':
      case '--brief':
      case '--entity': {
        if (seenFlag.has(flag)) throw new Error(`${flag} given more than once`);
        seenFlag.add(flag);
        if (!value.trim()) throw new Error(`${flag} needs a value: use ${flag}=<value>`);
        if (flag === '--slug') slug = value;
        else if (flag === '--brief') brief = value;
        else entity = value;
        break;
      }
      case '--done': {
        if (!value) throw new Error('--done needs a value: use --done=check | --done=graph-lint | --done=vitest:<repo-relative *.test.ts path>');
        const t = parseDoneTest(value);
        const key = t.kind === 'vitest' ? `vitest:${t.path}` : t.kind;
        if (seenDone.has(key)) throw new Error(`--done value given twice: ${value}. One done-test per check is enough.`);
        seenDone.add(key);
        doneTests.push(t);
        break;
      }
      default:
        throw new Error(`unknown argument: ${JSON.stringify(a)}. deputy-build takes --slug=<kebab>, --brief=<text>, --entity=<kb id> (optional) and --done=<id> (repeatable). The brief is prompt text, never a command.`);
    }
  }
  if (!slug) throw new Error('--slug=<kebab> is required (e.g. --slug=review-overhaul)');
  if (!SLUG_RE.test(slug)) {
    throw new Error(`--slug=${JSON.stringify(slug)} is not a valid slug: lowercase letters, digits and dashes, starting alphanumeric, 3–48 characters (^[a-z0-9][a-z0-9-]{2,47}$)`);
  }
  if (brief.length < BRIEF_MIN) throw new Error(`--brief is too short: ${brief.length} characters, minimum ${BRIEF_MIN}. A brief says what to build, why, which files, and the done-test.`);
  if (brief.length > BRIEF_MAX) throw new Error(`--brief is too long: ${brief.length} characters, maximum ${BRIEF_MAX}. Put the detail in a roadmap entity and name it with --entity.`);
  if (entity !== undefined && !entity.trim()) throw new Error('--entity needs a value, e.g. --entity=kb:ask-anywhere-build-here');
  return entity === undefined ? { slug, brief, doneTests } : { slug, brief, entity, doneTests };
}

/**
 * The argv for one done-test. ALWAYS an array, never a shell string: the runner spawns it without a
 * shell, so no element can be re-parsed into multiple commands.
 */
export function doneTestArgv(t: DoneTest): string[] {
  switch (t.kind) {
    case 'check':
      return ['npm', 'run', 'check'];
    case 'graph-lint':
      return ['npx', 'tsx', 'scripts/offline/graph-lint.ts'];
    case 'vitest':
      return ['npx', 'vitest', 'run', t.path];
  }
}

/**
 * Every descendant pid of `rootPid`, parsed from a `ps -eo pid=,ppid=` table ("pid ppid" lines with
 * leading/trailing whitespace and blank lines allowed). Children, grandchildren, …; `rootPid` itself
 * is NOT included. Malformed lines are skipped; a cycle in the table (a pid whose parent chain loops
 * back to itself) terminates because each pid is visited at most once. Unknown root → [].
 *
 * WHY: on timeout the deputy's PROCESS TREE must be killed even though the child is no longer detached
 * (it stays in the job's process group so the queue worker's group kill reaches it — council round 2,
 * 2026-12-08). Pure so it is tested: the host spawns `ps` with an argv array and feeds the output here.
 */
/**
 * The exact `ps` argv the runner uses to read the process table: ONE `-o` value, `pid=,ppid=`.
 * Split into two arguments (`pid=` `ppid=`) procps rejects it ("process ID list syntax error"),
 * the table comes back empty, and the timeout kills only the deputy's top process while its
 * children live on. That happened on 2026-12-08 and only an end-to-end run caught it, so a test
 * runs this argv against the real `ps`.
 */
export const PS_TREE_ARGV: readonly string[] = ['-eo', 'pid=,ppid='];

export function descendantPids(rootPid: number, psOutput: string): number[] {
  const childrenOf = new Map<number, number[]>();
  for (const line of psOutput.split('\n')) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 2) continue;
    const pid = Number(parts[0]);
    const ppid = Number(parts[1]);
    if (!Number.isInteger(pid) || pid <= 0 || !Number.isInteger(ppid) || ppid <= 0) continue;
    const kids = childrenOf.get(ppid);
    if (kids) kids.push(pid);
    else childrenOf.set(ppid, [pid]);
  }
  const out: number[] = [];
  const seen = new Set<number>([rootPid]); // also guards cycles: each pid is queued at most once
  const queue: number[] = [rootPid];
  while (queue.length > 0) {
    for (const pid of childrenOf.get(queue.shift()!) ?? []) {
      if (seen.has(pid)) continue;
      seen.add(pid);
      out.push(pid);
      queue.push(pid);
    }
  }
  return out;
}

/** Expand a `kb:x` entity id to its concept IRI; anything else is taken as-is. */
export function expandEntityIri(entity: string): string {
  const m = /^kb:([^\s/]+)$/.exec(entity);
  return m ? `urn:kbase:concept/${m[1]}` : entity;
}

/**
 * The prompt handed to the deputy. The brief appears VERBATIM (a test proves it); everything else
 * here is a fixed instruction the cloud model cannot alter — the brief is data inside it.
 */
export function deputyPrompt(p: { worktree: string; branch: string; brief: string; entity?: string }): string {
  const lines: string[] = [
    `You are building ONE feature branch for Reckons.AI.`,
    ``,
    `- Work ONLY in the git worktree ${p.worktree}. Never edit any other checkout, and never touch dev, staging or main.`,
    `- Read AGENTS.md at the root of that worktree FIRST. It governs every coding agent in this repository.`,
  ];
  if (p.entity) {
    lines.push(`- Then read the roadmap entity ${p.entity} in static/reckons-roadmap.ttl (kb_get_entity or grep); it is the plan your work implements.`);
  }
  lines.push(
    `- Your branch is ${p.branch}; it already exists, created from origin/dev. Commit to it.`,
    ``,
    `Build exactly this, and nothing else:`,
    ``,
    p.brief,
    ``,
    `When done: run the done-test the brief names (if any) and report its result honestly — failures reported as loudly as successes.`,
    `Commit with trailers "Model:" and "Intent:" in ONE final paragraph together with Co-Authored-By (no blank line between them).`,
    `Do NOT push — the runner pushes the branch only if every done-test passed, and never pushes any branch other than yours.`,
  );
  return lines.join('\n');
}

/** One pending-queue row describing a deputy-build run. */
export type DeputyBuildReviewNote = {
  subject: string;
  predicate: string;
  object: string;
  note: string;
  type: 'status-update';
  agent: 'deputy-build';
  priority: 'high' | 'normal';
};

/**
 * The review note for the council. One JSON line for reckons-workspace/knowledge.pending.jsonl.
 * Subject is the roadmap entity the build serves when one was named, else a per-slug concept IRI.
 */
export function reviewNote(r: {
  slug: string;
  entity?: string;
  branch: string;
  passed: boolean;
  results: { name: string; ok: boolean; tail: string }[];
  /** Set when the deputy run was killed for exceeding RECKONS_DEPUTY_BUILD_TIMEOUT_MIN minutes. */
  timedOutMin?: number;
}): DeputyBuildReviewNote {
  const subject = r.entity !== undefined ? expandEntityIri(r.entity) : `urn:kbase:concept/deputy-build-${r.slug}`;
  const tally = r.results.map((x) => `${x.name}:${x.ok ? 'ok' : 'FAILED'}`).join(', ') || 'none';
  const timeout = r.timedOutMin !== undefined ? ` The deputy timed out after ${r.timedOutMin} min.` : '';
  return {
    subject,
    predicate: 'urn:kbase:predicate/progress',
    object: `deputy-build ${r.slug}: branch ${r.branch} ${r.passed ? 'passed' : 'failed'} its done-test (${tally})${r.timedOutMin !== undefined ? ' — timed out' : ''}`,
    note: `deputy-build ran ${r.results.length} done-test(s): ${tally}. Branch ${r.branch}; pushed only when passed.${timeout}`,
    type: 'status-update',
    agent: 'deputy-build',
    priority: r.passed ? 'normal' : 'high',
  };
}