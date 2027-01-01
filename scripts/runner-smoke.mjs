/**
 * Does the runner get as far as it can without a graphics card? (F294.15) Downloads the programs of this system, checks
 * and unpacks them, starts each one, and asks the queue through its door. The models, 7 GB, are left out, so NO PICTURE IS
 * DRAWN HERE: that needs a person with a graphics card. Runs on Windows, a Mac and Linux in .github/workflows/runner.yml.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PLUGINS, SYSTEM, graphics, install, makeHandler, makeQueue, missing, programOf, why } from '../static/runner.mjs';

// A gap and letters that are not plain, as in the name of many people's folders.
const dir = mkdtempSync(path.join(tmpdir(), 'runner Jörg ')), ids = Object.keys(PLUGINS); let bad = 0;
const ok = (what, yes, more = '') => { console.log(`${yes ? 'ok  ' : 'FAIL'} ${what} ${more}`); if (!yes) bad++; };
try {
  console.log(SYSTEM, dir, JSON.stringify(graphics())); await install(missing(ids, dir).filter((n) => n.what === 'program'), dir); ok('the programs are here', !missing(ids, dir).some((n) => n.what === 'program'));
  for (const id of ids) { const r = spawnSync(programOf(id, dir), ['--help'], { cwd: dir, encoding: 'utf8', timeout: 60_000, env: { ...process.env, LD_LIBRARY_PATH: path.dirname(programOf(id, dir)) } }), said = `${r.stdout}${r.stderr}`; ok(`${id} starts`, r.status === 0 && said.length > 500, r.status === 0 ? '' : why(r.status, said) + (r.error?.message ?? '')); if (id === 'pictures') for (const f of ['--diffusion-model', '--llm', '--vae', '--cfg-scale', '--max-vram', '--ref-image']) ok(`it knows ${f}`, said.includes(f)); }
  const queue = makeQueue(dir, { story: async (j) => ({ type: 'application/json', body: JSON.stringify({ wish: j.ask.wish }) }) }, () => {}); let port = 0; const s = createServer((q, r) => void makeHandler({ code: 'secret', port: () => port, queue, about: { plugins: [{ jobs: ['story'] }] } })(q, r)); await new Promise((r) => s.listen(0, '127.0.0.1', r)); port = s.address().port;
  const ask = (p, o = {}) => fetch(`http://localhost:${port}${p}`, { ...o, headers: { authorization: 'Bearer secret', origin: 'https://reckons.ai', ...o.headers } });
  const j = await (await ask('/jobs', { method: 'POST', body: JSON.stringify({ kind: 'story', rules: 'r', wish: 'ein Bär', schema: {} }) })).json(); await new Promise((r) => setTimeout(r, 50)); ok('a job goes through the queue', (await (await ask(`/jobs/${j.id}/result`)).json()).wish === 'ein Bär'); ok('another website is refused', (await ask('/', { headers: { origin: 'https://example.org' } })).status === 403); s.close();
} catch (e) { ok('no surprise', false, e.stack); } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
process.exit(bad ? 1 : 0);
