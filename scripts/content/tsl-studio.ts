/**
 * TSL OBJECT STUDIO, served locally (F305.1): type a title, a LOCAL model writes the object, it
 * renders live. The same page published as an Artifact asks Claude instead, because an Artifact
 * may not call localhost.
 *
 *   OLLAMA_BASE_URL=http://localhost:11434 npm run tsl:studio            http://localhost:5188
 *     --port=N   --model=NAME (default qwen3-coder:latest)
 *
 * It also turns a picture, or a title, into a textured mesh with gen-mesh.ts, one at a time. Meshes
 * are kept in RECKONS_MESHES (default ~/.local/share/reckons/meshes), outside the repository.
 *
 * Listens on 127.0.0.1 only. The model name is fixed here, never taken from the page.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { localOptions } from '../offline/lib/local-model.js';

const arg = (k: string, d: string): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const BASE = process.env.OLLAMA_BASE_URL;
if (!BASE) { console.error('Set OLLAMA_BASE_URL (for example http://localhost:11434). Local models are opt-in.'); process.exit(1); }
const model = arg('model', 'qwen3-coder:latest'), port = Number(arg('port', '5188'));
const HERE = join(dirname(fileURLToPath(import.meta.url)), 'tsl-object'), NPM = resolve('node_modules');
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.glb': 'model/gltf-binary' };

const MESHES = process.env.RECKONS_MESHES ?? join(homedir(), '.local/share/reckons/meshes');
const canMesh = existsSync(join(process.env.RECKONS_TRELLIS_HOME ?? join(homedir(), '.local/share/reckons/trellis-studio'), '.venv/bin/python'));
let meshing = false;

createServer(async (req, res) => {
  const { pathname } = new URL(req.url ?? '/', 'http://localhost');
  // Another website open in the browser must not be able to drive this server.
  if (![`localhost:${port}`, `127.0.0.1:${port}`].includes(req.headers.host ?? '') || (req.headers.origin && ![`http://localhost:${port}`, `http://127.0.0.1:${port}`].includes(req.headers.origin))) return void res.writeHead(403).end();
  try {
    if (pathname === '/api/model') return void res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ model, canMesh, meshes: (await readdir(MESHES).catch(() => [] as string[])).filter((f) => f.endsWith('.glb')).sort() }));
    if (pathname.startsWith('/meshes/')) {
      const name = decodeURIComponent(pathname.slice(8));
      if (!/^[\w -]+\.(glb|png)$/.test(name)) return void res.writeHead(404).end();
      return void res.writeHead(200, { 'content-type': name.endsWith('.png') ? 'image/png' : TYPES['.glb'] }).end(await readFile(join(MESHES, name)));
    }
    if (pathname === '/api/mesh' && req.method === 'POST') {
      const title = (new URL(req.url ?? '/', 'http://localhost').searchParams.get('title') ?? '').replace(/[^\p{L}\p{N} ,'-]/gu, ' ').trim().slice(0, 120), name = title.replace(/[^\w]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'object';
      if (!title || !canMesh) return void res.writeHead(400).end(canMesh ? 'Give it a title first' : 'TRELLIS Studio is not installed');
      if (meshing) return void res.writeHead(409).end('Another mesh is being made');
      meshing = true;
      try {
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const c of req) { chunks.push(c as Buffer); if ((size += (c as Buffer).length) > 25_000_000) return void res.writeHead(413).end('The picture is larger than 25 MB'); }
        await mkdir(MESHES, { recursive: true });
        const picture = join(MESHES, `${name}.source`);
        if (size) await writeFile(picture, Buffer.concat(chunks));
        res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
        const child = spawn('npx', ['tsx', join(HERE, '../gen-mesh.ts'), `--title=${title}`, `--out=${join(MESHES, `${name}.glb`)}`, ...(size ? [`--image=${picture}`] : [])], { stdio: ['ignore', 'pipe', 'pipe'], detached: true });
        // Closing the page stops the work, and its child processes with it.
        res.on('close', () => { if (child.exitCode === null && child.pid) try { process.kill(-child.pid); } catch { /* already gone */ } });
        child.stdout.on('data', (b: Buffer) => res.write(b));
        let wrong = '';
        child.stderr.on('data', (b: Buffer) => { wrong = (wrong + b).slice(-600); });
        const code = await new Promise((ok) => child.on('close', ok));
        return void res.end(code ? `\nFAILED ${wrong.trim().split('\n').pop()}` : `\nREADY ${name}.glb`);
      } finally { meshing = false; }
    }
    if (pathname === '/api/chat' && req.method === 'POST') {
      let body = '';
      for await (const c of req) { body += c; if (body.length > 400_000) return void res.writeHead(413).end('too long'); }
      const stop = new AbortController();
      res.on('close', () => stop.abort());
      const { messages } = JSON.parse(body) as { messages: { role: string; content: string }[] };
      const r = await fetch(`${BASE}/api/chat`, { method: 'POST', signal: stop.signal, body: JSON.stringify({ model, messages, stream: true, options: localOptions({ num_ctx: 24576, num_predict: 9000, temperature: 0.5 }) }) });
      if (!r.ok || !r.body) return void res.writeHead(502).end(`Ollama ${r.status}: ${(await r.text()).slice(0, 200)}`);
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
      let rest = '';
      const dec = new TextDecoder();
      for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
        const lines = (rest + dec.decode(chunk, { stream: true })).split('\n');
        rest = lines.pop() ?? '';
        for (const l of lines) if (l) res.write((JSON.parse(l) as { message?: { content?: string } }).message?.content ?? '');
      }
      return void res.end();
    }
    // The turtle already ships with the app; do not keep a second copy.
    if (pathname === '/objects/turtle.glb') return void res.writeHead(200, { 'content-type': TYPES['.glb'] }).end(await readFile('static/glb/Meshy_AI_Turtle_1.glb'));
    if (pathname === '/objects/meshes.json') return void res.writeHead(200, { 'content-type': 'application/json' }).end('[]'); // only the Artifact has these
    if (pathname === '/draco/draco_decoder.js') return void res.writeHead(200, { 'content-type': TYPES['.js'] }).end(await readFile(join(NPM, 'three/examples/jsm/libs/draco/gltf/draco_decoder.js')));
    const npm = pathname.startsWith('/npm/'), root = npm ? NPM : HERE;
    const file = resolve(root, `.${sep}${npm ? pathname.slice(5) : pathname === '/' ? 'index.html' : pathname.slice(1)}`);
    if (!file.startsWith(root + sep) || !TYPES[extname(file)]) return void res.writeHead(404).end();
    let data: Buffer | string = await readFile(file);
    // Offline: the page's CDN links become this checkout's own packages.
    if (file.endsWith('index.html')) data = data.toString().replace(/https:\/\/cdn\.jsdelivr\.net\/npm\/(three|acorn)@[\d.]+\//g, '/npm/$1/');
    res.writeHead(200, { 'content-type': TYPES[extname(file)] }).end(data);
  } catch (e) {
    if (!res.headersSent) res.writeHead((e as NodeJS.ErrnoException).code === 'ENOENT' ? 404 : 500);
    res.end();
  }
}).listen(port, '127.0.0.1', () => console.log(`TSL object studio: http://localhost:${port}  (${model})`));
