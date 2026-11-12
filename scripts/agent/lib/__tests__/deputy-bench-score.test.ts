import { describe, it, expect } from 'vitest';
import { scoreRun, summarize, toTable, type BenchRun } from '../deputy-bench-score';

// Two stub models and synthetic briefs only: no real model names, no real file paths.
function run(model: string, over: Partial<BenchRun> = {}): BenchRun {
  return {
    model,
    brief: 'brief-1',
    doneTestPassed: true,
    minutes: 10,
    turns: 4,
    stalls: 0,
    filesTouched: ['src/lib/example.ts'],
    filesAllowed: ['src/lib/example.ts', 'src/lib/example.test.ts'],
    ...over,
  };
}

describe('scoreRun', () => {
  it('reports a file touched outside the allowed list, in touch order, once each', () => {
    const r = scoreRun(run('stub-a', {
      filesTouched: ['src/lib/example.ts', 'src/lib/extra.ts', 'src/lib/other.ts', 'src/lib/extra.ts'],
      filesAllowed: ['src/lib/example.ts'],
    }));
    expect(r.outsideFiles).toEqual(['src/lib/extra.ts', 'src/lib/other.ts']);
  });

  it('leaves the outside list empty when every touched file was allowed', () => {
    expect(scoreRun(run('stub-a')).outsideFiles).toEqual([]);
  });

  it('passes a run with a green done-test that stayed inside its list', () => {
    expect(scoreRun(run('stub-a')).passed).toBe(true);
  });

  it('fails a green done-test when the run wandered outside its list', () => {
    const r = scoreRun(run('stub-a', { filesTouched: ['src/lib/extra.ts'], filesAllowed: ['src/lib/example.ts'] }));
    expect(r.passed).toBe(false);
    expect(r.outsideFiles).toEqual(['src/lib/extra.ts']);
  });

  it('fails a red done-test even when every file was allowed', () => {
    expect(scoreRun(run('stub-a', { doneTestPassed: false })).passed).toBe(false);
  });

  it('carries kept share and false claims through when judged, and leaves them absent when not', () => {
    expect(scoreRun(run('stub-a', { keptShare: 0.9, falseClaims: 1 }))).toMatchObject({ keptShare: 0.9, falseClaims: 1 });
    expect(scoreRun(run('stub-b')).keptShare).toBeUndefined();
    expect(scoreRun(run('stub-b')).falseClaims).toBeUndefined();
  });
});

describe('summarize', () => {
  it('tallies briefs, passes, stalls and outside-list runs per model', () => {
    const rows = summarize([
      scoreRun(run('stub-a')),
      scoreRun(run('stub-a', { brief: 'brief-2', doneTestPassed: false, stalls: 2, filesTouched: ['src/lib/extra.ts'], filesAllowed: ['src/lib/example.ts'] })),
      scoreRun(run('stub-b', { stalls: 1 })),
    ]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ model: 'stub-a', briefsAttempted: 2, briefsPassed: 1, totalStalls: 2, outsideRuns: 1 });
    expect(rows[1]).toMatchObject({ model: 'stub-b', briefsAttempted: 1, briefsPassed: 1, totalStalls: 1, outsideRuns: 0 });
  });

  it('takes the middle value for an odd number of minutes', () => {
    const rows = summarize([
      scoreRun(run('stub-a', { minutes: 30 })),
      scoreRun(run('stub-a', { minutes: 10 })),
      scoreRun(run('stub-a', { minutes: 20 })),
    ]);
    expect(rows[0].medianMinutes).toBe(20);
  });

  it('averages the two middle values for an even number of minutes', () => {
    const rows = summarize([
      scoreRun(run('stub-a', { minutes: 30 })),
      scoreRun(run('stub-a', { minutes: 10 })),
      scoreRun(run('stub-a', { minutes: 40 })),
      scoreRun(run('stub-a', { minutes: 20 })),
    ]);
    expect(rows[0].medianMinutes).toBe(25);
  });

  it('averages kept share only over the runs that have one', () => {
    const rows = summarize([
      scoreRun(run('stub-a', { keptShare: 0.8 })),
      scoreRun(run('stub-a')),
      scoreRun(run('stub-a', { brief: 'brief-2', keptShare: 1.0 })),
    ]);
    expect(rows[0].keptShareMean).toBeCloseTo(0.9);
  });

  it('leaves kept share null for a model whose drafts were never judged', () => {
    const rows = summarize([scoreRun(run('stub-b'))]);
    expect(rows[0].keptShareMean).toBeNull();
  });
});

describe('toTable', () => {
  it('renders a header, a divider, and one line per model', () => {
    const lines = toTable(summarize([scoreRun(run('stub-a')), scoreRun(run('stub-b'))]));
    expect(lines).toHaveLength(4);
    expect(lines[0]).toContain('model');
    expect(lines[1]).toMatch(/-+/);
    expect(lines[2]).toContain('stub-a');
    expect(lines[3]).toContain('stub-b');
  });

  it('shows none for a never-judged model, not zero', () => {
    const lines = toTable(summarize([
      scoreRun(run('stub-a', { keptShare: 0.9 })),
      scoreRun(run('stub-b')),
    ]));
    expect(lines[2]).toContain('0.90');
    expect(lines[3]).toContain('none');
  });
});
