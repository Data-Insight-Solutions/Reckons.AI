import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import { loadSpecs, scoreOne } from '../../../scripts/offline/extraction-score';
import { foundIds, numbersIn, report, unsupported, type Row } from '../run-source-types-bench';

const CORPUS = 'tests/fixtures/source-types-corpus';
const t = (subject: string, predicate: string, object: string) => ({ subject, predicate, object, gloss: '', confidence: 1 });
const specs = loadSpecs(CORPUS);

describe('source-types benchmark', () => {
  it('has a source file and unique expectations for every kind', () => {
    const ids = Object.entries(specs).flatMap(([file, spec]) => {
      expect(readFileSync(path.join(CORPUS, file), 'utf8').length).toBeGreaterThan(100);
      return spec.expected.map((e) => e.id);
    });
    expect(Object.keys(specs)).toHaveLength(10);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('gives a perfect score to the expectations themselves, so none is unreachable', () => {
    for (const [file, spec] of Object.entries(specs)) {
      const perfect = spec.expected.map((e) => t(e.s[0], e.p[0], e.o[0]));
      expect(scoreOne(spec, perfect).strict, file).toHaveLength(spec.expected.length);
      expect(scoreOne(spec, perfect).invented, file).toEqual([]);
      const text = readFileSync(path.join(CORPUS, file), 'utf8');
      expect(unsupported(text, perfect).length, file).toBeLessThanOrEqual(3);
    }
  });

  it('counts a fact joined the other way round as found but not exact', () => {
    const spec = specs['web-page.md'];
    const reversed = [t('harrow-coastal-trust', 'runs', 'harrow-lighthouse')];
    expect(foundIds(spec, reversed)).toEqual(['web.6']);
    expect(scoreOne(spec, reversed).strict).toEqual([]);
  });

  it('reads numbers written as words, and flags an end the source never mentions', () => {
    expect([...numbersIn('fourteen thousand dollars, $1.4 million, 3,200')]).toEqual(['14', '14000', '1.4', '1400000', '3200']);
    const text = 'The budget is fourteen thousand dollars. It takes three weeks. We are removing the swings.';
    expect(unsupported(text, [t('budget', 'is', '14000'), t('work', 'takes', '3'), t('swings', 'will-be', 'removed'), t('budget', 'is-a', 'amount')])).toEqual(['work | takes | 3']);
  });

  it('reports the median run and its range', () => {
    const row = (run: number, found: string[]): Row => ({ model: 'm', arm: 'default', file: 'a', kind: 'A', run, total: 4, found, exact: [], missed: [], statements: 4, unsupported: [], forbidden: [], seconds: 1, loadSeconds: 0, outTokens: 1, outPerSecond: 1, calls: 1, memoryGb: 1 });
    expect(report([row(0, ['a']), row(1, ['a', 'b']), row(2, ['a', 'b', 'c'])])).toContain('| m default | 3 | 50% | 25-75 |');
  });
});
