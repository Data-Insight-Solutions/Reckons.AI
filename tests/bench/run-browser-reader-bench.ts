#!/usr/bin/env npx tsx
/**
 * CAN THE BROWSER DO WHAT OLLAMA DOES? (F333.3)
 *
 * wllama is llama.cpp compiled to WebAssembly: the engine Ollama is built on, reading the same GGUF
 * model files, with nothing to install. This gives it the app's own prompt and schema and the
 * source-types corpus, in a real Chromium, and writes the same rows as run-source-types-bench.ts so
 * the two are read in one table.
 *
 *   npx tsx tests/bench/run-browser-reader-bench.ts --wllama=<unpacked npm package> --gguf=<file>
 *     --name=gemma3:4b      the name to report        --files=chat-log.txt
 *     --arms=gpu,threads,single                       default: all three
 *         gpu      WebGPU
 *         threads  processor only, many threads (needs two response headers on the site)
 *         single   processor only, one thread: what a site without those headers gets
 *
 * wllama is not a dependency of the app yet, so the package folder is passed in.
 */
import { appendFileSync, createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'fs';
import http from 'http';
import { tmpdir } from 'os';
import path from 'path';
import { chromium } from '@playwright/test';
import { buildExtractedTripleSchema, buildExtractionUserPrompt, isSmallOllamaModel, parseTriplesJSON, type ExtractedTriple } from '../../src/lib/integrations/llm/extractor.js';
import { resolveOllamaSystemPrompt } from '../../src/lib/integrations/llm/ollama-extract.js';
import { loadSpecs, scoreOne } from '../../scripts/offline/extraction-score.js';
import { foundIds, report, unsupported, type Row } from './run-source-types-bench.js';

const CORPUS = 'tests/fixtures/source-types-corpus';
const arg = (k: string, d = '') => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=').slice(1).join('=') ?? d;
const MIME: Record<string, string> = { '.js': 'text/javascript', '.wasm': 'application/wasm', '.html': 'text/html' };

function serve(pkg: string, gguf: string, isolated: boolean): Promise<{ url: string; close: () => void }> {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x').pathname;
    const headers: Record<string, string | number> = isolated
      ? { 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'credentialless' } : {};
    if (url === '/') { res.writeHead(200, { ...headers, 'content-type': 'text/html' }); return res.end('<!doctype html><title>reader</title>'); }
    const file = url === '/model.gguf' ? gguf : path.join(pkg, path.normalize(url));
    if (!existsSync(file) || !file.startsWith(url === '/model.gguf' ? gguf : pkg)) { res.writeHead(404, headers); return res.end(); }
    const size = statSync(file).size;
    Object.assign(headers, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream', 'accept-ranges': 'bytes' });
    const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '');
    const start = range ? Number(range[1]) : 0;
    const end = range?.[2] ? Number(range[2]) : size - 1;
    res.writeHead(range ? 206 : 200, { ...headers, 'content-length': end - start + 1, ...(range ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}) });
    if (req.method === 'HEAD') return res.end();
    createReadStream(file, { start, end }).pipe(res);
  });
  return new Promise((done) => server.listen(0, '127.0.0.1', () => {
    done({ url: `http://localhost:${(server.address() as { port: number }).port}/`, close: () => { server.closeAllConnections(); server.close(); } });
  }));
}

async function main() {
  const pkg = path.resolve(arg('wllama'));
  const gguf = path.resolve(arg('gguf'));
  const model = arg('name', path.basename(gguf));
  const out = arg('out') || path.join('tests/bench/results', `browser-reader_${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.jsonl`);
  mkdirSync(path.dirname(out), { recursive: true });
  const specs = loadSpecs(CORPUS);
  const files = arg('files') ? arg('files').split(',') : Object.keys(specs);
  const system = resolveOllamaSystemPrompt({ model, promptMode: isSmallOllamaModel(model) ? 'compact' : 'full' });
  const rows: Row[] = [];
  for (const arm of arg('arms', 'gpu,threads,single').split(',')) {
    const server = await serve(pkg, gguf, arm !== 'single');
    // A profile on disk: a private window caps its storage below the size of a useful model.
    const profile = mkdtempSync(path.join(arg('profiles') || tmpdir(), 'reader-bench-'));
    const browser = await chromium.launchPersistentContext(profile, { channel: arg('channel') || undefined, args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=vulkan', '--ignore-gpu-blocklist', ...(arg('no-f16') ? [] : ['--enable-dawn-features=vulkan_enable_f16_on_nvidia'])] });
    try {
      const page = await browser.newPage();
      await page.addInitScript('globalThis.__name = (f) => f'); // tsx names functions; the page must know how
      page.on('pageerror', (e) => console.log(`page error: ${e.message}`));
      await page.goto(server.url);
      const loaded = await page.evaluate(async ({ arm }) => {
        const runtimeImport = (p: string) => import(/* @vite-ignore */ p);
        const { Wllama, LoggerWithoutDebug } = await runtimeImport('/esm/index.js');
        const w = new Wllama({ default: '/esm/wasm/wllama.wasm' }, { logger: LoggerWithoutDebug });
        const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<{ info?: { vendor: string; architecture: string } } | null> } }).gpu;
        const adapter = await gpu?.requestAdapter().catch(() => null);
        const t0 = performance.now();
        await w.loadModelFromUrl(`${location.origin}/model.gguf`, { n_ctx: 8192, reasoning: false, ...(arm === 'gpu' ? {} : { n_gpu_layers: 0 }), ...(arm === 'single' ? { n_threads: 1 } : {}) });
        (window as unknown as { w: unknown }).w = w;
        return { seconds: (performance.now() - t0) / 1000, threads: w.getNumThreads(), adapter: adapter?.info ? `${adapter.info.vendor} ${adapter.info.architecture}` : 'none', isolated: crossOriginIsolated };
      }, { arm });
      console.log(`${model} [${arm}] loaded in ${loaded.seconds.toFixed(1)}s · threads ${loaded.threads} · graphics ${loaded.adapter} · isolated ${loaded.isolated}`);
      if (arm === 'gpu' && loaded.adapter === 'none') { console.log('no graphics card reached the browser: the gpu arm is skipped, not measured'); continue; }
      for (const file of files) {
        const spec = specs[file];
        const text = readFileSync(path.join(CORPUS, file), 'utf8');
        let triples: ExtractedTriple[] = [], error: string | undefined, outTokens = 0, perSecond = 0;
        const t0 = Date.now();
        try {
          const reply = await page.evaluate(async ({ system, user, schema }) => {
            const w = (window as unknown as { w: { createChatCompletion(o: unknown): Promise<{ choices: { message: { content: string } }[]; usage?: { completion_tokens: number }; timings?: { predicted_per_second: number } }> } }).w;
            const r = await w.createChatCompletion({
              messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
              max_tokens: 4096, temperature: 0,
              response_format: { type: 'json_schema', json_schema: { name: 'statements', schema } },
            });
            return { content: r.choices[0].message.content, tokens: r.usage?.completion_tokens ?? 0, perSecond: r.timings?.predicted_per_second ?? 0 };
          }, { system, user: buildExtractionUserPrompt(text, spec.title), schema: buildExtractedTripleSchema() });
          outTokens = reply.tokens; perSecond = reply.perSecond;
          triples = parseTriplesJSON(reply.content);
        } catch (e) { error = (e instanceof Error ? e.message : String(e)).slice(0, 200); }
        const seconds = (Date.now() - t0) / 1000;
        const s = scoreOne(spec, triples), found = foundIds(spec, triples);
        const row: Row = {
          model, arm: `browser ${arm}`, file, kind: spec.title, run: 0, total: spec.expected.length, found, exact: s.strict,
          missed: spec.expected.map((e) => e.id).filter((id) => !found.includes(id)), statements: triples.length,
          unsupported: unsupported(text, triples), forbidden: [...s.invented, ...s.misrouted].map((x) => x.triple),
          seconds, loadSeconds: 0, outTokens, outPerSecond: perSecond || outTokens / seconds, calls: 1, memoryGb: 0, error,
        };
        rows.push(row);
        appendFileSync(out, JSON.stringify(row) + '\n');
        console.log(`${model} [${arm}] ${spec.title}: found ${found.length}/${row.total} of ${triples.length} · ${seconds.toFixed(1)}s · ${row.outPerSecond.toFixed(1)} tokens/s${error ? ` · FAILED ${error}` : ''}`);
      }
    } finally { await browser.close(); server.close(); rmSync(profile, { recursive: true, force: true }); }
  }
  console.log(`\n${report(rows)}\n\nSaved to ${out}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
