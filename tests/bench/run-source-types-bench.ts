#!/usr/bin/env npx tsx
/**
 * HOW WELL DOES A SMALL MODEL READ EACH KIND OF SOURCE? (F333.2)
 *
 * People add web pages, tables, chats and photographed receipts, not only dictated notes. This runs
 * the app's own Ollama reader (`extractWithOllama`) over tests/fixtures/source-types-corpus and
 * reports, per model AND per kind of source:
 *
 *   found        the fact is there: right two things, joined in either direction, under any relation
 *   exact        found, under an accepted relation name, in the expected direction
 *   unsupported  statements whose subject or object shares no word or number with the source
 *   forbidden    statements naming something a correct reading never states
 *   speed, memory, failures
 *
 * "found" is the headline: a person reviews every statement and can fix a relation name in a
 * second, but cannot see a fact that never arrived. `exact` is what extraction-score.ts calls strict.
 *
 * Every request goes through the app's code. The harness only adds options to the outgoing request
 * (a CPU arm, a temperature arm) and reads Ollama's own timings from the reply.
 *
 *   npx tsx tests/bench/run-source-types-bench.ts --models=gemma3:4b,qwen3:4b --repeat=3
 *     --files=table.csv   only these sources
 *     --arms=default:3,t0,max1024,cpu   settings to compare, each with its own repeat count; join
 *                         with "+" (t0+full). t0 = temperature 0, maxN = reply limit (default 4096),
 *                         compact|full = force a prompt, cpu = off the GPU, on three sources, once
 *     --pull              download a model that is missing, and remove it again afterwards
 *   npx tsx tests/bench/run-source-types-bench.ts --report=<file.jsonl>[,<file.jsonl>]
 *
 * One model is loaded at a time and unloaded before the next. Rows are appended as they finish, so
 * a stopped run keeps what it measured.
 */
import { execFileSync } from 'child_process';
import { appendFileSync, mkdirSync, readFileSync, statfsSync } from 'fs';
import path from 'path';
import { extractWithOllama } from '../../src/lib/integrations/llm/ollama-extract.js';
import type { ExtractedTriple } from '../../src/lib/integrations/llm/extractor.js';
import { loadSpecs, norm, normPredicate, scoreOne, slotMatches, type FileSpec } from '../../scripts/offline/extraction-score.js';

const CORPUS = 'tests/fixtures/source-types-corpus';
const args = process.argv.slice(2);
const arg = (k: string, d = '') => args.find((a) => a.startsWith(`--${k}=`))?.split('=').slice(1).join('=') ?? d;
const list = (k: string, d = '') => arg(k, d).split(',').map((s) => s.trim()).filter(Boolean);

export type Row = {
  model: string; arm: string; file: string; kind: string; run: number;
  total: number; found: string[]; exact: string[]; missed: string[];
  statements: number; unsupported: string[]; forbidden: string[];
  seconds: number; loadSeconds: number; outTokens: number; outPerSecond: number; calls: number; memoryGb: number;
  error?: string;
};

/** The fact is present if its two ends are joined at all, whichever way round. */
export function foundIds(spec: FileSpec, triples: ExtractedTriple[]): string[] {
  return spec.expected.filter((e) => !e.knownBroken && triples.some((t) =>
    (slotMatches(e.s, t.subject, 'subject') && slotMatches(e.o, t.object, 'object')) ||
    (slotMatches(e.s, t.object, 'subject') && slotMatches(e.o, t.subject, 'object')))).map((e) => e.id);
}

const words = (v: string) => norm(v).split('-').filter((w) => w.length > 2 || /\d/.test(w));

const SMALL = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(' ');
/** Every number the text states, in digits or words: "fourteen thousand", "$1.4 million", "3,200". */
export function numbersIn(text: string): Set<string> {
  const out = new Set<string>();
  const re = new RegExp(`(\\d[\\d,]*(?:\\.\\d+)?|\\b(?:${SMALL.join('|')})\\b)(?:\\s+(thousand|million))?`, 'gi');
  for (const m of text.matchAll(re)) {
    const n = SMALL.includes(m[1].toLowerCase()) ? SMALL.indexOf(m[1].toLowerCase()) : Number(m[1].replace(/,/g, ''));
    out.add(String(n));
    if (m[2]) out.add(String(Math.round(n * (m[2].toLowerCase() === 'million' ? 1e6 : 1e3))));
  }
  return out;
}

/**
 * Statements with an end that shares nothing with the source. Inflections count as shared
 * ("removed" for "removing"). A class name ("person", "event") is a fair reading of a text that
 * never uses the word, so type statements are not judged.
 */
export function unsupported(text: string, triples: ExtractedTriple[]): string[] {
  const known = norm(text.replace(/[^A-Za-z0-9]+/g, ' ')).split('-');
  const set = new Set(known);
  const squeezed = known.join('');
  const numbers = numbersIn(text);
  const seen = (raw: string) => {
    const v = String(raw);
    if (/^[\d.,]+$/.test(v.trim())) return numbers.has(String(Number(v.replace(/,/g, '')))) || squeezed.includes(v.replace(/\D/g, ''));
    const ws = words(v);
    return !ws.length || ws.some((w) => set.has(w) || numbers.has(w) || (w.length > 3 && squeezed.includes(w.slice(0, 5))));
  };
  return triples
    .filter((t) => !['a', 'type', 'rdftype', 'category', 'instance-of', 'kind-of'].includes(normPredicate(t.predicate)))
    .filter((t) => !seen(t.subject) || !seen(t.object))
    .map((t) => `${t.subject} | ${t.predicate} | ${t.object}`);
}

const median = (xs: number[]) => {
  const a = [...xs].sort((p, q) => p - q), m = a.length >> 1;
  return a.length ? (a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2) : 0;
};

export function report(rows: Row[]): string {
  const out: string[] = [];
  const keys = [...new Set(rows.map((r) => `${r.model} ${r.arm}`))];
  const kinds = [...new Set(rows.map((r) => r.kind))];
  const share = (rs: Row[], f: (r: Row) => number) => {
    const t = rs.reduce((n, r) => n + r.total, 0);
    return t ? (100 * rs.reduce((n, r) => n + f(r), 0)) / t : 0;
  };
  const table = keys.map((k) => {
    const mine = rows.filter((r) => `${r.model} ${r.arm}` === k);
    const runs = [...new Set(mine.map((r) => r.run))].map((n) => mine.filter((r) => r.run === n));
    const found = runs.map((rs) => share(rs, (r) => r.found.length));
    const st = mine.reduce((n, r) => n + r.statements, 0);
    return {
      k, mine, runs: runs.length, found: median(found), lo: Math.min(...found), hi: Math.max(...found),
      exact: median(runs.map((rs) => share(rs, (r) => r.exact.length))),
      perSource: st / mine.length,
      unsup: st ? (100 * mine.reduce((n, r) => n + r.unsupported.length, 0)) / st : 0,
      forb: mine.reduce((n, r) => n + r.forbidden.length, 0) / runs.length,
      fail: mine.filter((r) => r.error).length, n: mine.length,
      sec: median(mine.map((r) => r.seconds - r.loadSeconds)), tps: median(mine.map((r) => r.outPerSecond)),
      mem: Math.max(...mine.map((r) => r.memoryGb)),
    };
  }).sort((a, b) => b.found - a.found);
  out.push('| model | runs | found | range | exact | statements per source | unsupported | forbidden per run | failed | seconds per source | tokens/s | memory GB |');
  out.push('|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const t of table) out.push(`| ${t.k} | ${t.runs} | ${t.found.toFixed(0)}% | ${t.lo.toFixed(0)}-${t.hi.toFixed(0)} | ${t.exact.toFixed(0)}% | ${t.perSource.toFixed(1)} | ${t.unsup.toFixed(0)}% | ${t.forb.toFixed(1)} | ${t.fail}/${t.n} | ${t.sec.toFixed(1)} | ${t.tps.toFixed(0)} | ${t.mem.toFixed(1)} |`);
  out.push('', `| found, by kind | ${kinds.join(' | ')} |`, `|---|${kinds.map(() => '---').join('|')}|`);
  for (const t of table) out.push(`| ${t.k} | ${kinds.map((k) => { const rs = t.mine.filter((r) => r.kind === k); return rs.length ? `${share(rs, (r) => r.found.length).toFixed(0)}%` : '-'; }).join(' | ')} |`);
  return out.join('\n');
}

/** Three sources of ordinary length: enough to time a computer with no graphics card. */
const CPU_FILES = ['web-page.md', 'chat-log.txt', 'pdf-report.txt'];

const freeGb = () => { const d = statfsSync('.'); return (d.bavail * d.bsize) / 1e9; };

/** Waits while a graphics card is too hot, so heat neither skews the timings nor throttles the next job. */
async function coolDown() {
  for (let i = 0; i < 60; i++) {
    let hottest = 0;
    try { hottest = Math.max(...execFileSync('nvidia-smi', ['--query-gpu=temperature.gpu', '--format=csv,noheader'], { encoding: 'utf8' }).trim().split('\n').map(Number)); } catch { return; }
    if (hottest < 83) return;
    await new Promise((r) => setTimeout(r, 5000));
  }
}

async function main() {
  if (arg('report')) {
    console.log(report(list('report').flatMap((f) => readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Row))));
    return;
  }
  const base = process.env.OLLAMA_BASE_URL || 'http://localhost:11434';
  const arms = list('arms', 'default').map((a) => {
    const [name, times] = a.split(':');
    const parts = name.split('+');
    const temp = parts.find((x) => /^t[\d.]+$/.test(x))?.slice(1);
    return {
      name, repeat: Number(times ?? arg('repeat', '1')), cpu: parts.includes('cpu'),
      temperature: temp === undefined ? undefined : Number(temp),
      maxTokens: Number(parts.find((x) => /^max\d+$/.test(x))?.slice(3) ?? 4096),
      prompt: (parts.find((x) => x === 'compact' || x === 'full') ?? 'auto') as 'auto' | 'compact' | 'full',
    };
  });
  let arm = arms[0];
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const outFile = arg('out') || path.join('tests/bench/results', `source-types_${stamp}.jsonl`);
  mkdirSync(path.dirname(outFile), { recursive: true });

  let load = 0, outTokens = 0, evalNs = 0, calls = 0;
  const plain = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (!url.endsWith('/api/chat') || typeof init?.body !== 'string') return plain(input, init);
    const body = JSON.parse(init.body);
    body.options = { ...body.options, ...(arm.cpu ? { num_gpu: 0 } : {}), ...(arm.temperature === undefined ? {} : { temperature: arm.temperature }) };
    const res = await plain(input, { ...init, body: JSON.stringify(body) });
    const reply = await res.clone().json().catch(() => null);
    calls += 1; load += (reply?.load_duration ?? 0) / 1e9; outTokens += reply?.eval_count ?? 0; evalNs += reply?.eval_duration ?? 0;
    return res;
  }) as typeof fetch;

  const specs = loadSpecs(CORPUS);
  const files = list('files').length ? list('files') : Object.keys(specs);
  const rows: Row[] = [];
  const post = (route: string, body: unknown, method = 'POST') => plain(`${base}${route}`, { method, body: JSON.stringify(body) });
  const installed = async () => ((await (await plain(`${base}/api/tags`)).json()).models as { name: string }[]).map((m) => m.name);
  for (const model of list('models')) {
    const had = (await installed()).some((n) => n === model || n === `${model}:latest`);
    if (!had) {
      if (!args.includes('--pull')) { console.log(`${model}: not installed, skipped (use --pull)`); continue; }
      if (freeGb() < 12) { console.log(`${model}: skipped, under 12 GB of disk free`); continue; }
      console.log(`${model}: downloading`);
      const pulled = await post('/api/pull', { model, stream: false }).then((r) => r.json()).catch((e) => ({ error: String(e) }));
      if (pulled.error) { console.log(`${model}: download FAILED ${pulled.error}`); continue; }
    }
    for (arm of arms) for (let run = 0; run < arm.repeat; run++) for (const file of arm.cpu ? files.filter((f) => CPU_FILES.includes(f)) : files) {
      await coolDown();
      const spec = specs[file];
      const text = readFileSync(path.join(CORPUS, file), 'utf8');
      load = outTokens = evalNs = calls = 0;
      const t0 = Date.now();
      let triples: ExtractedTriple[] = [], error: string | undefined;
      try {
        triples = await extractWithOllama(text, spec.title, { model, baseUrl: base, maxTokens: arm.maxTokens, promptMode: arm.prompt, signal: AbortSignal.timeout(arm.cpu ? 900_000 : 240_000) });
      } catch (e) { error = (e instanceof Error ? e.message : String(e)).slice(0, 200); }
      const seconds = (Date.now() - t0) / 1000;
      const ps = await plain(`${base}/api/ps`).then((r) => r.json()).catch(() => ({ models: [] }));
      const s = scoreOne(spec, triples);
      const found = foundIds(spec, triples);
      const row: Row = {
        model, arm: arm.name, file, kind: spec.title, run, total: spec.expected.length, found, exact: s.strict,
        missed: spec.expected.map((e) => e.id).filter((id) => !found.includes(id)),
        statements: triples.length, unsupported: unsupported(text, triples),
        forbidden: [...s.invented, ...s.misrouted].map((x) => x.triple),
        seconds, loadSeconds: load, outTokens, outPerSecond: evalNs ? outTokens / (evalNs / 1e9) : 0, calls,
        memoryGb: (ps.models?.[0]?.size ?? 0) / 1e9, error,
      };
      rows.push(row);
      appendFileSync(outFile, JSON.stringify(row) + '\n');
      if (args.includes('--show')) for (const t of triples) console.log(`   ${t.subject} | ${t.predicate} | ${t.object}`);
      console.log(`${model} [${arm.name}] #${run} ${spec.title}: found ${found.length}/${row.total} exact ${s.strict.length} of ${triples.length} · unsupported ${row.unsupported.length} · ${seconds.toFixed(1)}s${error ? ` · FAILED ${error}` : ''}`);
    }
    await post('/api/generate', { model, keep_alive: 0 }).catch(() => {});
    if (!had) { await post('/api/delete', { model }, 'DELETE'); console.log(`${model}: removed again`); }
  }
  console.log(`\n${report(rows)}\n\nSaved to ${outFile}`);
}

// Guarded so the scoring can be unit-tested without a GPU.
if (process.argv[1]?.includes('run-source-types-bench')) main().catch((e) => { console.error(e); process.exit(1); });
