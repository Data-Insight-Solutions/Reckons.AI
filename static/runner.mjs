#!/usr/bin/env node
// @ts-nocheck
/**
 * The Reckons.AI runner (F294.15): one job queue on your own computer, with plugins that do the jobs. One file, needs
 * only Node 20 or newer, on Windows, a Mac or Linux. It is started by hand, stops with Ctrl+C, and installs no service.
 *
 *   node runner.mjs                 asks before it downloads, then waits for jobs from the page it opens
 *   node runner.mjs --check         says what this computer has and what would be downloaded, and does nothing
 *   node runner.mjs --plugins=pictures     only this plugin        --yes  does not ask        --page=URL  another page
 *
 * WHO CAN USE IT: only programs on this computer can reach it, only pages of Reckons.AI may ask, and only with the code
 * that this program hands to the page it opens. It runs nothing but the programs named below, and never a command from a page.
 *
 * A PLUGIN HAS ONE PART FOR EACH SYSTEM, because the program behind it is another file there, and may have another maker
 * and another language. MATT, 2026-12-30: "Maybe 3 different publishers, linux, mac, and windows". `tried` is the day
 * somebody ran that part on a real computer, or null.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, statfsSync, writeFileSync, chmodSync, openSync, closeSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir, totalmem } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { pathToFileURL } from 'node:url';

export const VERSION = 1, PORT = 8717, PAGE = 'https://reckons.ai/book';
const HF = 'https://huggingface.co', SD = 'https://github.com/leejet/stable-diffusion.cpp/releases/download/master-1352-400a530', LL = 'https://github.com/ggml-org/llama.cpp/releases/download/b13844';
const WORDS = { file: 'Qwen3-4B-Q4_K_M.gguf', url: `${HF}/unsloth/Qwen3-4B-GGUF/resolve/22c9fc8a8c7700b76a1789366280a6a5a1ad1120/Qwen3-4B-Q4_K_M.gguf`, size: 2497281312, sha256: 'f6f851777709861056efcdad3af01da38b31223a3ba26e61a4f8bf3a2195813a', license: 'Apache-2.0' };
export const PLUGINS = {
  pictures: {
    name: 'Pictures', jobs: ['picture'], does: 'Draws a picture from a description.',
    models: [
      { file: 'flux-2-klein-4b-Q8_0.gguf', url: `${HF}/leejet/FLUX.2-klein-4B-GGUF/resolve/3b1f5a9dc3abb32238b053aeb3d823c30afdacbd/flux-2-klein-4b-Q8_0.gguf`, size: 4300629440, sha256: '0bba6951258ec8f92d51114a8fa13e66828297bfff58a738f52729b3ef66fa28', license: 'Apache-2.0' },
      { file: 'flux2-vae.safetensors', url: `${HF}/Comfy-Org/Flux-2-Dev/resolve/9630c1b4b6e690497ae0c19bb6b1b35d4ebedcb7/split_files/vae/flux2-vae.safetensors`, size: 336213556, sha256: 'd64f3a68e1cc4f9f4e29b6e0da38a0204fe9a49f2d4053f0ec1fa1ca02f9c4b5', license: 'Apache-2.0' },
      WORDS,
    ],
    parts: {
      'win32-x64': { publisher: 'leejet (stable-diffusion.cpp)', language: 'C++', license: 'MIT', tried: null, program: 'sd-cli.exe', url: `${SD}/sd-master-400a530-bin-win-vulkan-x64.zip`, sha256: '8deed846e8ca3d3aff009f64bbde37b23719b9484e8fd091382640bfecce694a' },
      'darwin-arm64': { publisher: 'leejet (stable-diffusion.cpp)', language: 'C++', license: 'MIT', tried: null, program: 'sd-cli', url: `${SD}/sd-master-400a530-bin-Darwin-macOS-26.7.3-arm64.zip`, sha256: '102e391f5a3cebfba1c31aa78d00bf3f26a6f5fcb013e5100797234af396a904' },
      'linux-x64': { publisher: 'leejet (stable-diffusion.cpp)', language: 'C++', license: 'MIT', tried: '2026-12-30', program: 'sd-cli', url: `${SD}/sd-master-400a530-bin-Linux-Ubuntu-24.04-x86_64-vulkan.zip`, sha256: '62a5d3f3913ec80cda499c2d2bd52e6d2e49eff6aa021dfbb2a5aa2bb8193d61' },
    },
  },
  stories: {
    name: 'Stories', jobs: ['story'], does: 'Writes a story from one sentence.', models: [WORDS],
    parts: {
      'win32-x64': { publisher: 'ggml-org (llama.cpp)', language: 'C++', license: 'MIT', tried: null, program: 'llama-server.exe', url: `${LL}/llama-b13844-bin-win-vulkan-x64.zip`, sha256: 'c6d1879e9a408fc00db48ab6059a3d40fab4e6b6939f051e049366747f611ad0' },
      'darwin-arm64': { publisher: 'ggml-org (llama.cpp)', language: 'C++', license: 'MIT', tried: null, program: 'llama-server', url: `${LL}/llama-b13844-bin-macos-arm64.tar.gz`, sha256: '5e0b0e6a28b22e19a813bb3a9ecc808d02f932882c24909fb0f665f89da9f3af' },
      'linux-x64': { publisher: 'ggml-org (llama.cpp)', language: 'C++', license: 'MIT', tried: '2026-12-30', program: 'llama-server', url: `${LL}/llama-b13844-bin-ubuntu-vulkan-x64.tar.gz`, sha256: '1f0f17f4393d4f8e8dbc59b3419dae21840c4f692bc6b8a63acdd2de97893467' },
    },
  },
};
export const SYSTEM = `${process.platform}-${process.arch}`;
const gb = (n) => `${(n / 1e9).toFixed(1)} GB`, say = (...a) => console.log(...a);

export function home(platform = process.platform, env = process.env, user = homedir()) {
  if (env.RECKONS_RUNNER_HOME) return env.RECKONS_RUNNER_HOME; const p = platform === 'win32' ? path.win32 : path.posix;
  return platform === 'win32' ? p.join(env.LOCALAPPDATA || p.join(user, 'AppData', 'Local'), 'Reckons', 'runner') : platform === 'darwin' ? p.join(user, 'Library', 'Application Support', 'Reckons', 'runner') : p.join(env.XDG_DATA_HOME || p.join(user, '.local', 'share'), 'reckons', 'runner');
}

// ── What a page may ask for ──────────────────────────────────────────────────
/** Pages of Reckons.AI, its previews, and a copy that runs on this computer. */
export const okOrigin = (o) => /^https:\/\/(www\.)?reckons\.ai$|^https:\/\/([a-z0-9-]+\.)?reckons-ai\.pages\.dev$|^http:\/\/(localhost|127\.0\.0\.1):\d{2,5}$/.test(o ?? '');
/** A page cannot reach this program under a name that somebody pointed at this computer. */
export const okHost = (h, port) => h === `localhost:${port}` || h === `127.0.0.1:${port}` || h === `[::1]:${port}`;
const text = (v, most, what) => { if (typeof v !== 'string' || !v.trim() || v.length > most) throw new Error(`${what} is missing or too long.`); return v; };
/** Windows hands a program its words in an old alphabet, so letters outside plain ones are written without their marks. */
export const plainWords = (v) => v.replace(/ß/g, 'ss').normalize('NFKD').replace(/\p{M}/gu, '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/[^\x20-\x7e]/g, ' ').replace(/\s+/g, ' ').trim();
export function checkJob(j) {
  if (j?.kind === 'picture') {
    const side = (v) => { if (!Number.isInteger(v) || v < 256 || v > 1536 || v % 64) throw new Error('A side is 256 to 1536, in steps of 64.'); return v; }, prompt = plainWords(text(j.prompt, 3000, 'The description')); if (!prompt) throw new Error('The description has no plain letters in it.');
    if (j.like !== undefined && !/^[a-f0-9]{16}$/.test(j.like)) throw new Error('That is not a picture made here.');
    return { kind: 'picture', prompt, width: side(j.width), height: side(j.height), seed: Number.isInteger(j.seed) && j.seed >= 0 && j.seed < 2 ** 31 ? j.seed : 1, like: j.like };
  }
  if (j?.kind === 'story') { if (!j.schema || typeof j.schema !== 'object' || JSON.stringify(j.schema).length > 20000) throw new Error('The shape of the answer is missing.'); return { kind: 'story', rules: text(j.rules, 8000, 'The rules'), wish: text(j.wish, 1000, 'The wish'), schema: j.schema, seed: Number.isInteger(j.seed) && j.seed >= 0 ? j.seed : 1 }; }
  throw new Error('No plugin here does that kind of job.');
}

// ── Getting the files ────────────────────────────────────────────────────────
async function shaOf(file) { const h = createHash('sha256'); await pipeline(createReadStream(file), h); return h.digest('hex'); }
/** Goes on where it stopped, and keeps a file only when it is exactly the one that was named. */
export async function fetchFile(url, to, sha256, size, tell = () => {}) {
  mkdirSync(path.dirname(to), { recursive: true }); const part = `${to}.part`;
  for (let turn = 0; ; turn++) {
    try {
      const had = existsSync(part) ? statSync(part).size : 0;
      if (!size || had < size) {
        const r = await fetch(url, { headers: had ? { range: `bytes=${had}-` } : {}, redirect: 'follow' }); if (!r.ok || !r.body) throw new Error(`The server answered ${r.status}.`);
        const goesOn = r.status === 206; let got = goesOn ? had : 0; const all = size || got + Number(r.headers.get('content-length') || 0), body = Readable.fromWeb(r.body); body.on('data', (c) => { got += c.length; tell(got, all); });
        await pipeline(body, createWriteStream(part, { flags: goesOn ? 'a' : 'w' }));
      }
      break;
    } catch (e) { if (turn >= 5) throw new Error(`${path.basename(to)} could not be downloaded. ${e.message}`); await new Promise((r) => setTimeout(r, 2000 * (turn + 1))); }
  }
  if ((await shaOf(part)) !== sha256) { rmSync(part, { force: true }); throw new Error(`${path.basename(to)} is not the file it should be, so it was deleted. Start again to download it once more.`); }
  renameSync(part, to);
}
function unpackTo(archive, dir) {
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  // The tar of Windows and of a Mac opens zip files too. On Windows by its full path: the one of Git does not.
  const [cmd, args] = process.platform === 'win32' ? [path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', archive, '-C', dir]] : archive.endsWith('.zip') && process.platform === 'linux' ? ['unzip', ['-oq', archive, '-d', dir]] : ['tar', ['-xf', archive, '-C', dir]];
  const r = spawnSync(cmd, args, { encoding: 'utf8' }); if (r.status !== 0) throw new Error(`${path.basename(archive)} could not be opened with ${cmd}. ${r.error?.message ?? r.stderr}`);
}
async function find(dir, name) { const { readdir } = await import('node:fs/promises'); const hit = (await readdir(dir, { recursive: true })).find((f) => path.basename(f) === name); return hit ? path.join(dir, hit) : null; }

export function missing(ids, dir, system = SYSTEM) {
  const need = new Map();
  for (const id of ids) { const p = PLUGINS[id], part = p.parts[system]; if (!part) continue; const engine = path.join(dir, 'programs', id, part.sha256.slice(0, 12)); if (!existsSync(path.join(engine, 'ready'))) need.set(part.url, { what: 'program', id, part, engine, size: 0 }); for (const m of p.models) if (!existsSync(path.join(dir, 'models', m.file))) need.set(m.url, { what: 'model', ...m }); }
  return [...need.values()];
}
export async function install(list, dir) {
  for (const n of list) {
    const name = n.what === 'model' ? n.file : path.basename(n.part.url); let last = 0;
    const tell = (got, all) => { if (Date.now() - last < 500) return; last = Date.now(); process.stdout.write(`\r  ${name}  ${gb(got)}${all ? ` of ${gb(all)} (${Math.floor((got / all) * 100)}%)` : ''}   `); };
    if (n.what === 'model') await fetchFile(n.url, path.join(dir, 'models', n.file), n.sha256, n.size, tell);
    else { const file = path.join(dir, 'downloads', name); await fetchFile(n.part.url, file, n.part.sha256, 0, tell); unpackTo(file, n.engine); const prog = await find(n.engine, n.part.program); if (!prog) throw new Error(`${n.part.program} is not in ${name}.`); if (process.platform !== 'win32') chmodSync(prog, 0o755); writeFileSync(path.join(n.engine, 'ready'), path.relative(dir, prog)); rmSync(file, { force: true }); }
    process.stdout.write(`\r  ${name}  checked and ready                         \n`);
  }
}

// ── The jobs ─────────────────────────────────────────────────────────────────
export const programOf = (id, dir) => path.join(dir, readFileSync(path.join(dir, 'programs', id, PLUGINS[id].parts[SYSTEM].sha256.slice(0, 12), 'ready'), 'utf8'));
function run(prog, args, dir, log, children) {
  const out = openSync(log, 'w'), lib = path.dirname(prog), extra = process.env.RECKONS_RUNNER_LIBS;
  // Paths are given from the runner's folder, so a user name with other letters in it cannot get in the way.
  const c = spawn(prog, args, { cwd: dir, stdio: ['ignore', out, out], windowsHide: true, env: { ...process.env, LD_LIBRARY_PATH: [lib, extra, process.env.LD_LIBRARY_PATH].filter(Boolean).join(':') } }); closeSync(out); children.add(c); c.once('close', () => children.delete(c)); return c;
}
export function why(code, log) {
  if (code === 3221225781 || code === -1073741515) return 'A part of Windows that it needs is missing. Install the "Microsoft Visual C++ Redistributable" (x64) and the newest driver of your graphics card, then start again.';
  if (/ErrorOutOfDeviceMemory|out of memory|failed to allocate|alloc.*fail/i.test(log)) return 'The graphics card did not have enough free memory. Close other programs that use it, such as games, and try again.';
  if (/no.*vulkan.*device|vkCreateInstance|no usable gpu/i.test(log)) return 'No graphics card was found that it can use. Install the newest driver of your graphics card.';
  const l = log.trim().split('\n').filter((x) => /error|fail/i.test(x)).slice(-2).join(' '); return `The program stopped (${code}). ${l.slice(0, 300)}`;
}
const tail = (f) => { try { return readFileSync(f, 'utf8').slice(-20000); } catch { return ''; } };
const DO = {
  async picture(job, dir, x) {
    const out = path.join('jobs', `${job.id}.png`), log = path.join(dir, 'jobs', `${job.id}.log`), m = (f) => path.join('models', f), a = job.ask;
    const args = ['--diffusion-model', m('flux-2-klein-4b-Q8_0.gguf'), '--llm', m(WORDS.file), '--vae', m('flux2-vae.safetensors'), '--cfg-scale', '1.0', '--steps', '4', '-p', a.prompt, '-W', String(a.width), '-H', String(a.height), '--seed', String(a.seed), '-o', out, ...(process.env.RECKONS_MAX_VRAM ? ['--max-vram', process.env.RECKONS_MAX_VRAM] : [])];
    if (a.like) { const ref = path.join('jobs', `${a.like}.png`); if (!existsSync(path.join(dir, ref))) throw new Error('The picture to follow is gone.'); args.push('-r', ref); }
    const c = run(programOf('pictures', dir), args, dir, log, x.children); job.child = c;
    const code = await new Promise((ok, no) => { c.once('error', no); c.once('close', ok); }); if (code !== 0 || !existsSync(path.join(dir, out))) throw new Error(why(code, tail(log)));
    return { type: 'image/png', file: path.join(dir, out) };
  },
  async story(job, dir, x) {
    const log = path.join(dir, 'jobs', `${job.id}.log`), port = 20000 + Math.floor(Math.random() * 20000), key = randomBytes(16).toString('hex'), a = job.ask;
    const c = run(programOf('stories', dir), ['-m', path.join('models', WORDS.file), '-ngl', '99', '-c', '8192', '--host', '127.0.0.1', '--port', String(port), '--api-key', key], dir, log, x.children); job.child = c; let ended = null; c.once('error', () => { ended = -1; }); c.once('close', (n) => { ended = n ?? -1; });
    try {
      const at = `http://127.0.0.1:${port}`, until = Date.now() + 180_000; for (;;) { if (ended !== null) throw new Error(why(ended, tail(log))); if (Date.now() > until) throw new Error('The story writer did not start within three minutes.'); if (await fetch(`${at}/health`).then((r) => r.ok, () => false)) break; await new Promise((r) => setTimeout(r, 400)); }
      const r = await fetch(`${at}/v1/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify({ messages: [{ role: 'system', content: a.rules }, { role: 'user', content: a.wish }], temperature: 0.8, seed: a.seed, max_tokens: 4000, chat_template_kwargs: { enable_thinking: false }, response_format: { type: 'json_schema', json_schema: { name: 'answer', schema: a.schema } } }) });
      if (!r.ok) throw new Error(`The story writer answered ${r.status}.`); return { type: 'application/json', body: JSON.stringify(JSON.parse((await r.json()).choices[0].message.content)) };
    } catch (e) { throw ended !== null && !job.cancelled ? new Error(why(ended, tail(log))) : e; } finally { c.kill(); if (ended === null) await new Promise((r) => { c.once('close', r); setTimeout(r, 8000); }); }
  },
};
/** One job at a time, in the order they came: two at once would not fit in most graphics cards. */
export function makeQueue(dir, does = DO, log = say) {
  const jobs = new Map(), wait = [], children = new Set(); let busy = false;
  async function next() {
    if (busy) return; const job = wait.shift(); if (!job) return; busy = true; job.state = 'running'; job.began = Date.now(); log(`  ${job.ask.kind} … ${job.ask.prompt?.slice(0, 70) ?? job.ask.wish.slice(0, 70)}`);
    try { job.result = await does[job.ask.kind](job, dir, { children }); if (!job.cancelled) job.state = 'done'; } catch (e) { if (!job.cancelled) { job.state = 'failed'; job.error = String(e?.message ?? e).slice(0, 500); } }
    job.seconds = Math.round((Date.now() - job.began) / 100) / 10; job.child = undefined; log(`  ${job.ask.kind} ${job.state}, ${job.seconds} s${job.error ? `: ${job.error}` : ''}`); busy = false; void next();
  }
  return {
    children, get: (id) => jobs.get(id),
    add(ask) { if (wait.length >= 40) throw new Error('The queue is full. Wait for a job to finish.'); const job = { id: randomBytes(8).toString('hex'), ask, state: 'queued' }; jobs.set(job.id, job); wait.push(job); void next(); return job; },
    cancel(id) { const j = jobs.get(id); if (!j || j.state === 'done' || j.state === 'failed') return; j.cancelled = true; j.state = 'cancelled'; const i = wait.indexOf(j); if (i >= 0) wait.splice(i, 1); j.child?.kill(); },
    view: (j) => ({ id: j.id, kind: j.ask.kind, state: j.state, ahead: Math.max(0, wait.indexOf(j) + (busy ? 1 : 0)), seconds: j.seconds ?? (j.began ? Math.round((Date.now() - j.began) / 1000) : 0), error: j.error }),
  };
}

// ── The door ─────────────────────────────────────────────────────────────────
export function makeHandler({ code, port, queue, about }) {
  const same = (v) => { const a = Buffer.from(v), b = Buffer.from(`Bearer ${code}`); return a.length === b.length && timingSafeEqual(a, b); };
  return async (req, res) => {
    const from = req.headers.origin, send = (n, v) => { res.writeHead(n, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); res.end(JSON.stringify(v)); };
    if (!okHost(req.headers.host, port()) || (from !== undefined && !okOrigin(from))) return send(403, { error: 'Not from here.' });
    if (from) { res.setHeader('access-control-allow-origin', from); res.setHeader('vary', 'origin'); }
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-methods': 'GET, POST, DELETE', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-private-network': 'true', 'access-control-max-age': '600' }); return res.end(); }
    if (!same(req.headers.authorization ?? '')) return send(401, { error: 'The code is missing or old. Open the page from the runner again.' });
    try {
      const url = new URL(req.url, 'http://x'), m = /^\/jobs\/([a-f0-9]{16})(\/result)?$/.exec(url.pathname);
      if (req.method === 'GET' && url.pathname === '/') return send(200, about);
      if (req.method === 'POST' && url.pathname === '/jobs') { let n = 0; const parts = []; for await (const c of req) { n += c.length; if (n > 60_000) return send(413, { error: 'Too long.' }); parts.push(c); } const ask = checkJob(JSON.parse(Buffer.concat(parts).toString('utf8'))); if (!about.plugins.some((p) => p.jobs.includes(ask.kind))) throw new Error('The plugin for that is not running.'); return send(201, queue.view(queue.add(ask))); }
      const job = m && queue.get(m[1]); if (!job) return send(404, { error: 'There is no such job.' });
      if (req.method === 'DELETE') { queue.cancel(job.id); return send(200, queue.view(job)); }
      if (req.method !== 'GET') return send(405, { error: 'No.' }); if (!m[2]) return send(200, queue.view(job));
      if (job.state !== 'done') return send(409, { error: 'It is not finished.' });
      res.writeHead(200, { 'content-type': job.result.type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); if (job.result.file) createReadStream(job.result.file).on('error', () => res.destroy()).pipe(res); else res.end(job.result.body);
    } catch (e) { send(400, { error: e instanceof SyntaxError ? 'That was not readable.' : String(e.message) }); }
  };
}

/** NVIDIA's own tool knows the memory. Windows names other cards; their memory it reports wrongly above 4 GB, so it is left out. */
export function graphics() {
  const nv = spawnSync('nvidia-smi', ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits'], { encoding: 'utf8', windowsHide: true, timeout: 10_000 }); if (nv.status === 0 && nv.stdout.trim()) return nv.stdout.trim().split('\n').map((l) => { const [name, mb] = l.split(',').map((x) => x.trim()); return { name, gb: Math.round(Number(mb) / 1024) }; });
  if (process.platform === 'win32') { const r = spawnSync('powershell.exe', ['-NoProfile', '-Command', '(Get-CimInstance Win32_VideoController).Name'], { encoding: 'utf8', windowsHide: true, timeout: 20_000 }); if (r.status === 0) return r.stdout.split(/\r?\n/).map((x) => x.trim()).filter(Boolean).map((name) => ({ name })); }
  if (process.platform === 'darwin') return [{ name: 'Apple', gb: Math.round(totalmem() / 2 ** 30) }]; return [];
}
function openPage(url) { const [c, a] = process.platform === 'win32' ? ['rundll32.exe', ['url.dll,FileProtocolHandler', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]]; try { spawn(c, a, { stdio: 'ignore', detached: true, windowsHide: true }).on('error', () => {}).unref(); } catch { /* the address is printed too */ } }

async function main(argv) {
  const opt = (n) => argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3), has = (n) => argv.includes(`--${n}`);
  if (has('help')) { say(readFileSync(new URL(import.meta.url), 'utf8').split('*/')[0].replace(/^.*?\/\*\*\r?\n/s, '').replace(/^ \* ?/gm, '')); return; }
  const ids = (opt('plugins') ?? Object.keys(PLUGINS).join(',')).split(','), page = opt('page') ?? PAGE, dir = home(); for (const id of ids) if (!Object.hasOwn(PLUGINS, id)) throw new Error(`There is no plugin "${id}". There are: ${Object.keys(PLUGINS).join(', ')}.`);
  if (!okOrigin(new URL(page).origin)) throw new Error('--page is not a page of Reckons.AI.'); if (Number(process.versions.node.split('.')[0]) < 20) throw new Error('Node 20 or newer is needed.');
  const cards = graphics(); say(`Reckons.AI runner on ${SYSTEM}\n  Graphics: ${cards.map((c) => c.name + (c.gb ? ` (${c.gb} GB)` : '')).join(', ') || 'none found'}\n  Folder:   ${dir}`);
  for (const id of ids) { const p = PLUGINS[id], part = p.parts[SYSTEM]; if (!part) throw new Error(`${p.name} has no part for ${SYSTEM} yet.`); say(`  ${p.name}: ${p.does} Made by ${part.publisher}. ${part.tried ? `Tried on this system on ${part.tried}.` : 'NOBODY HAS TRIED IT ON THIS SYSTEM YET, so please say how it went.'}`); }
  if (cards.length && cards.every((c) => c.gb && c.gb < 6)) say('  This graphics card has little memory. It may be very slow, or stop.'); if (!cards.length) say('  Without a graphics card a picture can take many minutes, or may not work.');
  const list = missing(ids, dir), size = list.reduce((n, x) => n + (x.size || 60e6), 0);
  if (list.length) {
    say(`\nTo download, about ${gb(size)}:\n${list.map((n) => `  ${n.what === 'model' ? `${n.file}, ${gb(n.size)}, ${n.license}` : `${n.part.program} for ${PLUGINS[n.id].name}, ${n.part.license}`}\n    ${n.what === 'model' ? n.url : n.part.url}`).join('\n')}`);
    mkdirSync(dir, { recursive: true }); const f = statfsSync(dir), free = f.bavail * f.bsize; say(`  Free here: ${gb(free)}`);
    if (has('check')) return; if (free < size * 1.05 + 1e9) throw new Error('There is not enough free space on that drive. Set RECKONS_RUNNER_HOME to a folder on another one.');
    if (!has('yes')) { const rl = createInterface({ input: process.stdin, output: process.stdout }), a = await rl.question('\nDownload it now? (y/n) '); rl.close(); if (!/^y/i.test(a.trim())) { say('Nothing was downloaded.'); return; } }
    await install(list, dir);
  } else if (has('check')) { say('\nEverything is here already.'); return; }
  rmSync(path.join(dir, 'jobs'), { recursive: true, force: true }); mkdirSync(path.join(dir, 'jobs'), { recursive: true });
  // Kept, so that a page that was connected stays connected after the runner was started again.
  const codeFile = path.join(dir, 'code'); if (!existsSync(codeFile)) writeFileSync(codeFile, randomBytes(24).toString('base64url'), { mode: 0o600 }); const code = readFileSync(codeFile, 'utf8').trim();
  const queue = makeQueue(dir), about = { runner: VERSION, system: SYSTEM, graphics: cards, plugins: ids.map((id) => ({ id, name: PLUGINS[id].name, jobs: PLUGINS[id].jobs, publisher: PLUGINS[id].parts[SYSTEM].publisher, tried: PLUGINS[id].parts[SYSTEM].tried })) }, port = Number(opt('port') ?? PORT), door = makeHandler({ code, port: () => port, queue, about });
  const listen = (host) => new Promise((ok, no) => { const s = createServer((q, r) => void door(q, r)); s.once('error', no); s.listen(port, host, () => ok(s)); });
  try { await listen('127.0.0.1'); } catch (e) { throw e.code === 'EADDRINUSE' ? new Error(`Port ${port} is taken. Is the runner open in another window already? If not, start it with --port=${port + 1}`) : e; } await listen('::1').catch(() => {});
  const url = `${page}#runner=${port}.${code}`; say(`\nReady. Opening the page. If nothing opens, copy this address into Chrome, Edge or Firefox:\n  ${url}\nThe address holds your code, so do not send it to anybody. When the browser asks about your local network, say yes.\nStop with Ctrl+C.\n`); if (!has('no-open')) openPage(url);
  const stop = () => { for (const c of queue.children) c.kill(); process.exit(0); }; process.on('SIGINT', stop); process.on('SIGTERM', stop);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2)).catch((e) => { console.error(`\n${e.message}`); process.exit(1); });
