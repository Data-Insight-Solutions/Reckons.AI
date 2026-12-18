import { afterEach, describe, expect, it, vi } from 'vitest';
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import os from 'node:os';
import {
  buildReceipt, machineSummary, receiptFilename, verdict, writeReceipt,
  type DocTiming,
} from '../lib/timing-receipt';

const base = (over = false): DocTiming[] => [
  { side: 'a', kind: 'page', label: 'A', wallMs: 10_000, pageReported: 'added, 3', statements: 3, outcome: 'added' },
  { side: 'b', kind: 'pdf', label: 'B', wallMs: over ? 999_000 : 20_000, pageReported: 'added, 4', statements: 4, outcome: 'added' },
];

const input = {
  docs: base(),
  boundMs: 5 * 60_000,
  backend: 'ollama',
  model: 'some-model',
  loadedModels: ['some-model'],
  appCommit: 'abc1234',
  startedAt: '2026-12-02T12:00:00.000Z',
};

describe('verdict', () => {
  it('meets-bound when every document finished inside the bound', () => {
    expect(verdict(base(), 5 * 60_000)).toBe('meets-bound');
  });

  it('over-bound when any finished document is past the bound', () => {
    expect(verdict(base(true), 5 * 60_000)).toBe('over-bound');
  });

  it('failed when any document failed, even if another is over the bound', () => {
    const docs = [base(true)[0], { ...base(true)[1], outcome: 'failed' as const, reason: 'reader down' }];
    expect(verdict(docs, 5 * 60_000)).toBe('failed');
  });

  it('partial when nothing failed and nothing is over, but something did not run', () => {
    const docs = [base()[0], { ...base()[1], outcome: 'not-run' as const, wallMs: null, reason: 'no key' }];
    expect(verdict(docs, 5 * 60_000)).toBe('partial');
  });

  it('an over-bound document outranks a not-run one', () => {
    const over = base(true)[1]; // B: finished, 999 s — past the bound
    const skipped: DocTiming = { side: 'a', kind: 'pdf', label: 'C', wallMs: null, pageReported: 'not run', statements: 0, outcome: 'not-run', reason: 'no key' };
    expect(verdict([over, skipped], 5 * 60_000)).toBe('over-bound');
  });
});

describe('machineSummary', () => {
  it('has the expected keys and sane values', () => {
    const m = machineSummary();
    expect(typeof m.cpuCount).toBe('number');
    expect((m.cpuCount as number) > 0).toBe(true);
    expect(typeof m.cpuModel).toBe('string');
    expect((m.ramGiB as number) > 0).toBe(true);
    expect(typeof m.platform).toBe('string');
    expect(typeof m.release).toBe('string');
  });

  it('never names the person or the box: no hostname, user name, path or address', () => {
    const json = JSON.stringify(machineSummary());
    expect(json).not.toContain(os.hostname());
    expect(json).not.toContain(os.userInfo().username);
    // No path (slash) and no network address (dotted quad, scheme, localhost) anywhere in it.
    expect(json).not.toContain('/');
    expect(json).not.toMatch(/\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}/);
    expect(json).not.toContain('://');
    expect(json).not.toContain('localhost');
  });
});

describe('buildReceipt', () => {
  it('carries every input, the verdict and the machine', () => {
    const r = buildReceipt(input);
    expect(r.docs).toBe(input.docs);
    expect(r.boundMs).toBe(input.boundMs);
    expect(r.backend).toBe('ollama');
    expect(r.model).toBe('some-model');
    expect(r.loadedModels).toEqual(['some-model']);
    expect(r.appCommit).toBe('abc1234');
    expect(r.startedAt).toBe(input.startedAt);
    expect(r.verdict).toBe('meets-bound');
    expect(r.machine).toEqual(machineSummary());
  });

  it('mock backend carries the not-a-measurement note; a real one does not', () => {
    expect(buildReceipt({ ...input, backend: 'mock' }).note).toBe('mock reader: wiring only, not a measurement');
    expect(buildReceipt(input).note).toBeUndefined();
  });
});

describe('writeReceipt', () => {
  const dirs: string[] = [];
  afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });

  it('writes JSON with mode 0o600 into the given folder', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'timing-receipt-'));
    dirs.push(dir);
    const file = writeReceipt(buildReceipt({ ...input, backend: 'mock' }), dir);
    expect(path.dirname(file)).toBe(dir);
    expect(path.basename(file)).toMatch(/^compare-two-.*\.json$/);
    const raw = readFileSync(file, 'utf8');
    expect(raw.endsWith('\n')).toBe(true);
    expect(raw.endsWith('\n\n')).toBe(false);
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as { verdict: string; note?: string };
    expect(parsed.verdict).toBe('meets-bound');
    expect(parsed.note).toBe('mock reader: wiring only, not a measurement');
    const mode = statSync(file).mode & 0o777;
    expect(mode).toBe(0o600);
  });

  it('re-writes a pre-existing file and re-enforces 0o600', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'timing-receipt-'));
    dirs.push(dir);
    const r = buildReceipt(input);
    const first = writeReceipt(r, dir);
    // Simulate a loosened mode, then write again.
    chmodSync(first, 0o644);
    const again = writeReceipt(r, dir);
    expect(again).toBe(first);
    expect(statSync(first).mode & 0o777).toBe(0o600);
  });

  it('names the file from the receipt’s own start time, not the clock at writing', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'timing-receipt-'));
    dirs.push(dir);
    const r = buildReceipt(input); // startedAt: 2026-12-02T12:00:00.000Z
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-02T12:00:00.000Z'));
      const first = writeReceipt(r, dir);
      vi.advanceTimersByTime(5); // the wall clock moves past a millisecond
      const again = writeReceipt(r, dir);
      expect(again).toBe(first);
      expect(path.basename(first)).toBe('compare-two-2026-12-02T12-00-00.000Z.json');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('receiptFilename', () => {
  it('is compare-two-<ISO time, colons as dashes>-json', () => {
    expect(receiptFilename(new Date('2026-12-02T12:34:56.789Z'))).toBe('compare-two-2026-12-02T12-34-56.789Z.json');
  });
});
