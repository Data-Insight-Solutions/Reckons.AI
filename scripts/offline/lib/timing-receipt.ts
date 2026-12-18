/**
 * The timing receipt (F306.1). A small, PRIVATE record of one "compare two"
 * run: how long each document took on this device, whether that met the
 * bound, and a short machine summary. Pure functions only — no network.
 *
 * The receipt is written with mode 0o600 into the local state folder (or a
 * caller-chosen folder for tests) and names the machine WITHOUT naming the
 * person: CPU count and model, RAM, OS platform and release — no hostname,
 * no user name, no paths, no network addresses.
 */
import { cpus, platform, release, totalmem } from 'node:os';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export type DocTiming = {
  side: 'a' | 'b';
  kind: 'page' | 'pdf';
  label: string;
  wallMs: number | null;
  pageReported: string;
  statements: number;
  outcome: 'added' | 'failed' | 'not-run';
  reason?: string;
};

export type Verdict = 'meets-bound' | 'over-bound' | 'failed' | 'partial';

export type Receipt = {
  docs: DocTiming[];
  boundMs: number;
  backend: string;
  model: string;
  loadedModels: string[];
  appCommit: string;
  startedAt: string;
  verdict: Verdict;
  machine: Record<string, string | number>;
  note?: string;
};

/**
 * The pair's result against the bound.
 * Any failed document → 'failed'. Else any over the bound → 'over-bound'.
 * Else any not-run → 'partial'. Else 'meets-bound'.
 */
export function verdict(docs: DocTiming[], boundMs: number): Verdict {
  if (docs.some((d) => d.outcome === 'failed')) return 'failed';
  if (docs.some((d) => d.wallMs !== null && d.wallMs > boundMs)) return 'over-bound';
  if (docs.some((d) => d.outcome === 'not-run')) return 'partial';
  return 'meets-bound';
}

/**
 * A short, private machine summary: CPU count, the first CPU's model string,
 * total RAM in GiB (one decimal), and the OS platform and release. Nothing
 * that names the person or the box: no hostname, no user name, no paths, no
 * network addresses.
 */
export function machineSummary(): Record<string, string | number> {
  const all = cpus();
  const first = all[0];
  return {
    cpuCount: all.length,
    cpuModel: (first?.model ?? 'unknown').replace(/\s+/g, ' ').trim(),
    ramGiB: Math.round((totalmem() / (1024 ** 3)) * 10) / 10,
    platform: platform(),
    release: release(),
  };
}

export function buildReceipt(input: {
  docs: DocTiming[];
  boundMs: number;
  backend: string;
  model: string;
  loadedModels: string[];
  appCommit: string;
  startedAt: string;
}): Receipt {
  const out: Receipt = {
    docs: input.docs,
    boundMs: input.boundMs,
    backend: input.backend,
    model: input.model,
    loadedModels: input.loadedModels,
    appCommit: input.appCommit,
    startedAt: input.startedAt,
    verdict: verdict(input.docs, input.boundMs),
    machine: machineSummary(),
  };
  if (input.backend === 'mock') {
    out.note = 'mock reader: wiring only, not a measurement';
  }
  return out;
}

/** Default folder: $XDG_STATE_HOME/reckons/timing/ (else ~/.local/state/reckons/timing/). */
function defaultDir(): string {
  const xdg = process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state');
  return path.join(xdg, 'reckons', 'timing');
}

/** `compare-two-<ISO time with : replaced by ->>.json` inside the folder. */
export function receiptFilename(when: Date = new Date()): string {
  return `compare-two-${when.toISOString().replace(/:/g, '-')}.json`;
}

/**
 * Write the receipt as JSON with mode 0o600, creating the folder if needed.
 * Returns the path it wrote to.
 */
export function writeReceipt(receipt: Receipt, dir?: string): string {
  const d = dir ?? defaultDir();
  mkdirSync(d, { recursive: true });
  // Name the file from the receipt's OWN start time, not the clock at writing,
  // so one receipt always maps to one file name (re-writing twice gives one file).
  const startedAt = new Date(receipt.startedAt);
  const when = Number.isNaN(startedAt.getTime()) ? new Date() : startedAt;
  const file = path.join(d, receiptFilename(when));
  writeFileSync(file, JSON.stringify(receipt, null, 2) + '\n');
  chmodSync(file, 0o600); // enforce the mode even if the file pre-existed
  return file;
}
