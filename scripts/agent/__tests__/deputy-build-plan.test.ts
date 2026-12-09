/**
 * F80.9 part 2 — deputy-build's PURE half. The proof that matters: the brief arrives as prompt
 * text and the done-tests as an allowlist, so nothing a cloud model writes can reach a shell.
 * These tests pin the parse rules, the allowlist, the argv arrays and the review note.
 */
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { PS_TREE_ARGV, deputyPrompt, descendantPids, doneTestArgv, parseDeputyBuildArgs, parseDoneTest, parseTimeoutMin, reviewNote, DEPUTY_BUILD_TIMEOUT_MIN_DEFAULT } from '../lib/deputy-build-plan.js';

const BRIEF = 'Build the review-overhaul filter row: three files named in the brief, done-test is npm run check.';

describe('parseDeputyBuildArgs', () => {
  it('parses valid args: slug, brief, entity and repeatable done-tests', () => {
    const p = parseDeputyBuildArgs([
      '--slug=review-overhaul',
      `--brief=${BRIEF}`,
      '--entity=kb:ask-anywhere-build-here',
      '--done=check',
      '--done=graph-lint',
      '--done=vitest:src/lib/rdf/__tests__/diff.test.ts',
    ]);
    expect(p.slug).toBe('review-overhaul');
    expect(p.brief).toBe(BRIEF);
    expect(p.entity).toBe('kb:ask-anywhere-build-here');
    expect(p.doneTests).toEqual([{ kind: 'check' }, { kind: 'graph-lint' }, { kind: 'vitest', path: 'src/lib/rdf/__tests__/diff.test.ts' }]);
  });

  it('parses args with no entity and no done-tests', () => {
    const p = parseDeputyBuildArgs([`--slug=thing`, `--brief=${BRIEF}`]);
    expect(p).toEqual({ slug: 'thing', brief: BRIEF, doneTests: [] });
    expect('entity' in p).toBe(false);
  });

  it('throws when --slug is missing', () => {
    expect(() => parseDeputyBuildArgs([`--brief=${BRIEF}`])).toThrow(/--slug=<kebab> is required/);
  });

  it('throws on a bad slug: uppercase, too short, leading dash, spaces', () => {
    for (const slug of ['Review', 'ab', '-review', 'review overhaul', 'a'.repeat(49)]) {
      expect(() => parseDeputyBuildArgs([`--slug=${slug}`, `--brief=${BRIEF}`]), slug).toThrow(/not a valid slug/);
    }
  });

  it('throws when --brief is missing or too short', () => {
    expect(() => parseDeputyBuildArgs(['--slug=thing'])).toThrow(/--brief is too short/);
    expect(() => parseDeputyBuildArgs(['--slug=thing', '--brief=too short'])).toThrow(/--brief is too short/);
    expect(() => parseDeputyBuildArgs(['--slug=thing', `--brief=${'x'.repeat(20001)}`])).toThrow(/--brief is too long/);
  });

  it('throws on a repeated flag and on an unknown flag', () => {
    expect(() => parseDeputyBuildArgs(['--slug=a-b-c', '--slug=a-b-d', `--brief=${BRIEF}`])).toThrow(/--slug given more than once/);
    expect(() => parseDeputyBuildArgs(['--slug=a-b-c', `--brief=${BRIEF}`, '--shell=rm'])).toThrow(/unknown argument/);
  });

  it('throws on a repeated --done value', () => {
    expect(() =>
      parseDeputyBuildArgs(['--slug=a-b-c', `--brief=${BRIEF}`, '--done=check', '--done=check']),
    ).toThrow(/given twice/);
    // The same vitest path twice is the same done-test; two DIFFERENT paths are fine.
    expect(() =>
      parseDeputyBuildArgs(['--slug=a-b-c', `--brief=${BRIEF}`, '--done=vitest:src/a.test.ts', '--done=vitest:src/b.test.ts']),
    ).not.toThrow();
  });
});

describe('the done-test allowlist — nothing here is a command string', () => {
  it('accepts check, graph-lint and a repo-relative vitest path', () => {
    expect(parseDoneTest('check')).toEqual({ kind: 'check' });
    expect(parseDoneTest('graph-lint')).toEqual({ kind: 'graph-lint' });
    expect(parseDoneTest('vitest:src/a.test.ts')).toEqual({ kind: 'vitest', path: 'src/a.test.ts' });
    expect(parseDoneTest('vitest:src/lib/rdf/__tests__/diff.test.ts')).toEqual({ kind: 'vitest', path: 'src/lib/rdf/__tests__/diff.test.ts' });
  });

  it('refuses traversal, absolute paths, non-test files and anything shell-shaped', () => {
    for (const bad of ['vitest:../x.test.ts', 'vitest:/etc/x.test.ts', 'vitest:a.ts', 'rm -rf /', 'check; rm x', 'vitest:src/a spec.test.ts', 'vitest:', '', 'VITEST:src/a.test.ts']) {
      expect(() => parseDoneTest(bad), JSON.stringify(bad)).toThrow();
    }
    // A path with a .. segment anywhere is refused, even inside a longer name.
    expect(() => parseDoneTest('vitest:src/../etc/x.test.ts')).toThrow(/\.\./);
  });
});

describe('doneTestArgv', () => {
  it('returns argv arrays whose every element is a single token (no space-joined command)', () => {
    const cases = [
      { kind: 'check' } as const,
      { kind: 'graph-lint' } as const,
      { kind: 'vitest', path: 'src/a.test.ts' } as const,
    ];
    for (const t of cases) {
      const argv = doneTestArgv(t);
      expect(Array.isArray(argv)).toBe(true);
      for (const el of argv) {
        expect(el).not.toMatch(/\s/);
        expect(el).not.toMatch(/[;&|`$><\n]/);
      }
    }
    expect(doneTestArgv({ kind: 'check' })).toEqual(['npm', 'run', 'check']);
    expect(doneTestArgv({ kind: 'graph-lint' })).toEqual(['npx', 'tsx', 'scripts/offline/graph-lint.ts']);
    expect(doneTestArgv({ kind: 'vitest', path: 'src/a.test.ts' })).toEqual(['npx', 'vitest', 'run', 'src/a.test.ts']);
  });
});

describe('parseTimeoutMin (RECKONS_DEPUTY_BUILD_TIMEOUT_MIN)', () => {
  it('uses the value when it is a positive number', () => {
    expect(parseTimeoutMin('45')).toBe(45);
    expect(parseTimeoutMin('1')).toBe(1);
    expect(parseTimeoutMin('  90 ')).toBe(90);
  });

  it('falls back to the 120-minute default on missing, empty, non-numeric, zero or negative values', () => {
    expect(parseTimeoutMin(undefined)).toBe(DEPUTY_BUILD_TIMEOUT_MIN_DEFAULT);
    expect(DEPUTY_BUILD_TIMEOUT_MIN_DEFAULT).toBe(120);
    for (const bad of ['', '   ', 'abc', '0', '-5', 'NaN', 'Infinity', '12min']) {
      expect(parseTimeoutMin(bad), JSON.stringify(bad)).toBe(120);
    }
  });
});

describe('reviewNote', () => {
  const results = [
    { name: 'check', ok: true, tail: 'svelte-check: 0 errors' },
    { name: 'graph-lint', ok: false, tail: 'graph-lint: 2 error(s)' },
  ];

  it('expands a kb: entity id to the concept IRI and marks failure high priority', () => {
    const note = reviewNote({ slug: 'thing', entity: 'kb:ask-anywhere-build-here', branch: 'agent/thing', passed: false, results });
    expect(note.subject).toBe('urn:kbase:concept/ask-anywhere-build-here');
    expect(note.predicate).toBe('urn:kbase:predicate/progress');
    expect(note.type).toBe('status-update');
    expect(note.agent).toBe('deputy-build');
    expect(note.priority).toBe('high');
    expect(note.object).toContain('agent/thing');
    expect(note.object).toContain('failed');
  });

  it('falls back to a per-slug subject and marks a pass normal priority', () => {
    const note = reviewNote({ slug: 'thing', branch: 'agent/thing', passed: true, results: [{ name: 'check', ok: true, tail: '' }] });
    expect(note.subject).toBe('urn:kbase:concept/deputy-build-thing');
    expect(note.priority).toBe('normal');
    expect(note.object).toContain('passed');
  });

  it('takes a non-kb entity as-is', () => {
    const note = reviewNote({ slug: 'thing', entity: 'urn:kbase:concept/other', branch: 'agent/thing', passed: true, results: [] });
    expect(note.subject).toBe('urn:kbase:concept/other');
    expect(note.object).toContain('none');
  });

  it('says "timed out after N min" when the deputy run was killed for exceeding its limit', () => {
    const note = reviewNote({ slug: 'thing', branch: 'agent/thing', passed: false, results: [], timedOutMin: 120 });
    expect(note.note).toContain('timed out after 120 min');
    expect(note.object).toContain('timed out');
    expect(note.priority).toBe('high');
    // Without a timeout the wording is unchanged.
    const plain = reviewNote({ slug: 'thing', branch: 'agent/thing', passed: true, results: [] });
    expect(plain.note).not.toContain('timed out');
    expect(plain.object).not.toContain('timed out');
  });
});

describe('descendantPids (the timeout must reach the deputy tree)', () => {
  // The pure tests above feed descendantPids text; this one runs the argv the runner really uses,
  // because on 2026-12-08 a split argv made `ps` fail and every one of those tests still passed.
  it.skipIf(process.platform === 'win32')('the runner\'s ps argv works on this machine and finds this process under its parent', () => {
    const r = spawnSync('ps', [...PS_TREE_ARGV], { encoding: 'utf8' });
    expect(r.status).toBe(0);
    expect(descendantPids(process.ppid, r.stdout)).toContain(process.pid);
  });

  it('returns every descendant of a three-level tree, not the root itself', () => {
    // 100 (deputy-build.ts) → 200 (bash local-claude.sh) → 300 (claude) → 400 (model request)
    const table = [
      '  100     1',
      '  200   100',
      '  300   200',
      '  400   300',
    ].join('\n');
    expect(descendantPids(100, table).sort((a, b) => a - b)).toEqual([200, 300, 400]);
  });

  it('does not include a sibling subtree hanging off an ancestor', () => {
    const table = [
      '  100     1',
      '  200   100',
      '  300   200',
      '  500     1', // unrelated root's child
      '  600   500',
      '  610   300', // another branch under the deputy's grandchild — IS a descendant
      '  700   200', // a second child of the deputy itself
      '  800   100', // a second child of the root — IS a descendant
    ].join('\n');
    const out = descendantPids(100, table).sort((a, b) => a - b);
    expect(out).toEqual([200, 300, 610, 700, 800]);
    expect(out).not.toContain(500);
    expect(out).not.toContain(600);
  });

  it('tolerates blank lines, extra spaces and trailing whitespace', () => {
    const table = [
      '',
      '  200     100   ',
      '',
      '   300\t200',
      '     ',
      '400  300',
      '',
    ].join('\n');
    expect(descendantPids(100, table).sort((a, b) => a - b)).toEqual([200, 300, 400]);
  });

  it('terminates on a malformed table that contains a cycle', () => {
    // A pid that is its own parent, and a two-pid loop: the walk must not hang.
    const table = ['  200   200', '  300   400', '  400   300', '  500   200'].join('\n');
    expect(descendantPids(200, table)).toEqual([500]);
    expect(descendantPids(100, table)).toEqual([]); // 100 not in the table; 300/400 are not under it
  });

  it('returns [] for an unknown root and skips malformed rows', () => {
    expect(descendantPids(999, '  200   100\n  300   200')).toEqual([]);
    expect(descendantPids(100, 'not a process table')).toEqual([]);
    expect(descendantPids(100, '  200\n  abc def\n  300   xyz\n  -5   100')).toEqual([]);
  });
});

describe('deputyPrompt', () => {
  it('contains the brief verbatim, the worktree path, the branch and the do-not-push rule', () => {
    const brief = 'Build exactly this thing: a filter row, three files, done-test check.';
    const prompt = deputyPrompt({ worktree: '/home/matt/Github/tripleNotes-thing', branch: 'agent/thing', brief, entity: 'kb:foo' });
    expect(prompt).toContain(brief);
    expect(prompt).toContain('/home/matt/Github/tripleNotes-thing');
    expect(prompt).toContain('agent/thing');
    expect(prompt).toContain('AGENTS.md');
    expect(prompt).toContain('kb:foo');
    expect(prompt.toLowerCase()).toContain('do not push');
    // The trailer rule is stated: Model: and Intent: in ONE final paragraph with Co-Authored-By.
    expect(prompt).toMatch(/Model:.*Intent:/s);
    expect(prompt).toContain('Co-Authored-By');
  });
});