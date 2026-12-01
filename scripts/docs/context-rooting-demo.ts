/** A captioned concept demonstration with real Add/Review captures and fictional inputs.
 * No model is called. Example drafts are labelled illustrations, never benchmark results.
 * Run with --base=http://localhost:5194; writes to private staging unless --out is supplied.
 */
import { chromium, expect } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const arg = (name: string) => process.argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const base = arg('base');
if (!base || !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(base)) throw new Error('Supply a local app --base=http://localhost:<port>');
const out = resolve(arg('out') ?? join(process.env.XDG_STATE_HOME || join(homedir(), '.local/state'), 'reckons/context-rooting-demo'));
mkdirSync(out, { recursive: true, mode: 0o700 });
const source = resolve('static/examples/context-rooting-resume.txt');
const svg = readFileSync('static/examples/context-rooting.svg');
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const captures: Record<string, string> = {};
const pageErrors: string[] = [];
const escape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const data = (path: string) => `data:image/png;base64,${readFileSync(path).toString('base64')}`;
type Scene = { id: string; seconds: number; title: string; caption: string; body: string; description?: string; kind: 'interface' | 'illustration' };
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await context.newPage(); page.on('pageerror', e => pageErrors.push(e.message));
  // A fresh temporary context has no personal sources or credentials.
  await page.goto(`${base}/ingest`);
  await expect(page.getByPlaceholder(/what is this about/i).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('loading…', { exact: true })).not.toBeVisible();
  await expect(page.locator('nav').getByRole('button', { name: /^add$/i })).toBeVisible();
  for (let n = 0; n < 6 && await page.getByRole('button', { name: 'dismiss', exact: true }).count(); n++) {
    await page.getByRole('button', { name: 'dismiss', exact: true }).first().click();
  }
  async function capture(id: string) {
    await expect(page.getByText('loading…', { exact: true })).not.toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    // Let the native disclosure transition settle so the example is readable.
    await page.waitForTimeout(500);
    const file = join(out, `${id}.png`); await page.screenshot({ path: file, animations: 'disabled' }); captures[id] = file;
  }
  await page.locator('nav').getByRole('button', { name: /^add$/i }).click();
  await expect(page.getByRole('menu', { name: 'Ways to add' })).toBeVisible();
  await capture('add');
  await page.getByRole('menuitem', { name: /source/ }).first().click();
  await expect(page.getByPlaceholder('document title', { exact: true })).toBeVisible();
  await page.locator('input[type=file]').first().setInputFiles(source);
  await expect(page.getByText(/chars loaded from context-rooting-resume.txt/)).toBeVisible();
  await capture('document');
  // A manual statement is an actual supported Add path; no fake extraction is presented.
  await page.locator('nav').getByRole('button', { name: /^add$/i }).click();
  await page.getByRole('menuitem', { name: /statement/ }).click();
  await page.getByPlaceholder('name for this set of notes').fill('Fictional work history — Riley Brooks');
  await page.getByLabel('Fact 1 subject', { exact: true }).fill('Riley Brooks');
  await page.getByLabel('Fact 1 predicate', { exact: true }).fill('coordinated');
  await page.getByLabel('Fact 1 object', { exact: true }).fill('weekly rota for 12 volunteers');
  await capture('statement');
  await page.getByRole('button', { name: /add to graph/ }).click();
  await page.waitForURL(url => url.pathname === '/review');
  await expect(page.getByText(/Riley Brooks/).first()).toBeVisible({ timeout: 20_000 });
  await capture('review');
  if (pageErrors.length) throw new Error(pageErrors.join('\n'));
  await context.close();

  const scenes: Scene[] = [
    { id: 'question', seconds: 8, title: '“Generate my resume.”', kind: 'illustration',
      caption: 'The task is personal. The model still needs the particulars.',
      body: '<p class="lead">Which work? Which role? Which evidence?</p><div class="card"><span class="label">A responsible starting draft</span><p>[Your role] · [Your experience] · [An achievement you can support]</p></div><p class="aside">General training can supply a format. Your history has to come from somewhere.</p>' },
    { id: 'roots', seconds: 9, title: 'Add gives an output its roots.', kind: 'illustration',
      caption: 'Connect the task to sources, experience, goals and constraints.',
      description: 'A tree diagram: sources, experience, goals and constraints are the roots. Your chosen situation and target form the trunk. The branches lead to a supported draft and open questions. Add connects the roots. Review checks the claims. Reckoning gives them a purpose.',
      body: `<img class="tree" src="data:image/svg+xml;base64,${svg.toString('base64')}" alt="Context Rooting diagram">` },
    { id: 'add', seconds: 8, title: 'Start with something you already have.', kind: 'interface',
      caption: 'The existing Add menu connects a document, note, link or statement to your task.', body: `<img class="app" src="${data(captures.add)}">` },
    { id: 'document', seconds: 8, title: 'Choose a useful source.', kind: 'interface',
      description: readFileSync(source, 'utf8').trim(),
      caption: 'Here: a fictional work history, a target role and the details still unknown. File selected; extraction is not shown.', body: `<img class="app" src="${data(captures.document)}">` },
    { id: 'statement', seconds: 8, title: 'Or add one explicit claim.', kind: 'interface',
      description: 'In Add statement, the note set is Fictional work history — Riley Brooks. Fact 1: Riley Brooks / coordinated / weekly rota for 12 volunteers.',
      caption: 'This separate manual-entry example records a detail from Riley’s fictional work history.', body: `<img class="app" src="${data(captures.statement)}">` },
    { id: 'review', seconds: 8, title: 'Check what the root actually says.', kind: 'interface',
      description: 'Review displays the newly added claim: Riley Brooks / coordinated / weekly rota for 12 volunteers. This capture does not accept it.',
      caption: 'Add opens Review. Compare the claim with its source before deciding. Acceptance alone does not prove it true.', body: `<img class="app" src="${data(captures.review)}">` },
    { id: 'draft', seconds: 14, title: 'Now the draft has something specific to say.', kind: 'illustration',
      caption: 'Illustrative wording, not a generated result or a model benchmark. The evidence sets the boundary.',
      body: '<div class="columns"><div class="card"><span class="label">Relevant roots</span><p>Weekly rota for <b>12 volunteers</b></p><p>Trained <b>four new starters</b></p><p>Target: scheduling and onboarding</p><p>Tone: concise and factual</p></div><div class="card accent"><span class="label">A supported draft can say</span><p class="quote">“Coordinated a weekly rota for 12 volunteers and trained four new starters.”</p><p class="aside">Budget responsibility and retention gains are unknown. Ask; do not invent them.</p></div></div>' },
    { id: 'next', seconds: 9, title: 'One source. One purpose. A better starting point.', kind: 'illustration',
      caption: 'Choose a suitable model, then give it the relevant context it cannot infer about you.',
      body: '<div class="steps"><p><b>1 · Add</b> something relevant.</p><p><b>2 · Review</b> the claim against its source.</p><p><b>3 · Reckon</b> with the situation and target you choose.</p></div><p class="aside">Keep corrections reusable. Keep unknowns visible. Keep the task small.</p><p class="link">reckons.ai/docs/features/context-rooting</p>' },
  ];
  const renderer = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  const frameFiles: string[] = []; let elapsed = 0;
  const time = (s: number) => `00:${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}.000`;
  let vtt = 'WEBVTT\n\n'; const transcript: string[] = ['Context Rooting — captioned demonstration', 'Fictional person and illustrative drafts. Actual interface captures. No model comparison.\n'];
  for (const [index, scene] of scenes.entries()) {
    await renderer.setContent(`<!doctype html><meta charset="utf-8"><style>
      *{box-sizing:border-box}html,body{overflow:hidden}body{position:fixed;inset:0;margin:0;width:1280px;height:900px;background:#102e2a;color:#f3f1e7;font-family:Arial,sans-serif}
      header{height:118px;padding:25px 44px 12px}header small{font-size:15px;letter-spacing:2px;color:#b1c8be}h1{font-size:34px;margin:12px 0}
      main{height:666px;padding:10px 44px;display:flex;flex-direction:column;justify-content:center;gap:22px}.app{width:1168px;height:657px;object-fit:contain;align-self:center;border-radius:10px}.tree{width:1168px}
      footer{height:116px;padding:16px 44px;border-top:1px solid #547368;font-size:20px;line-height:1.25}footer small{display:block;color:#b1c8be;font-size:13px;margin-top:8px}
      p{margin:8px 0;font-size:28px;line-height:1.45}.lead{font-size:44px;max-width:960px}.card{padding:30px;border-radius:18px;background:#20463e;border:1px solid #557267}.label{color:#c5d8bf;text-transform:uppercase;letter-spacing:1px;font-size:17px}.aside{color:#c3d2c8;font-size:24px}.columns{display:grid;grid-template-columns:1fr 1.15fr;gap:24px}.accent{background:#344b36;border-color:#b4c49a}.quote{font-size:36px;line-height:1.4;margin:22px 0}.steps{border-left:5px solid #d8b981;padding-left:25px}.steps p{font-size:38px;margin:20px 0}.link{color:#d8b981;font-size:26px}
    </style><header><small>RECKONS.AI / CONTEXT ROOTING</small><h1>${escape(scene.title)}</h1></header><main>${scene.body}</main><footer>${escape(scene.caption)}<small>${scene.kind === 'interface' ? 'Actual interface capture · fictional data' : 'Illustration · fictional example'} · Captioned concept demonstration · ${index + 1}/${scenes.length}</small></footer>`);
    await renderer.locator('img').evaluateAll(images => Promise.all(images.map(image => (image as HTMLImageElement).decode())));
    await renderer.evaluate(() => window.scrollTo(0, 0));
    const frame = join(out, `frame-${index}.png`); await renderer.screenshot({ path: frame }); frameFiles.push(frame);
    vtt += `${index + 1}\n${time(elapsed)} --> ${time(elapsed + scene.seconds)}\n${scene.title}\n${scene.caption}\n\n`;
    const visibleText = scene.description ?? (scene.kind === 'illustration' ? await renderer.locator('main').innerText() : 'The Add menu is open, showing the available ways to add context.');
    transcript.push(`${time(elapsed)} — ${scene.title}\n${scene.caption}\n\n${visibleText}\n`); elapsed += scene.seconds;
  }
  const quotePath = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'";
  const concat = scenes.map((scene, index) => `file ${quotePath(frameFiles[index])}\nduration ${scene.seconds}`).join('\n') + `\nfile ${quotePath(frameFiles.at(-1)!)}\n`;
  writeFileSync(join(out, 'frames.ffconcat'), concat);
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', join(out, 'frames.ffconcat'), '-t', String(elapsed), '-vf', 'fps=20,format=yuv420p', '-c:v', 'libx264', '-crf', '21', '-preset', 'fast', '-threads', '2', '-movflags', '+faststart', join(out, 'context-rooting.mp4')]);
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', frameFiles[1], '-frames:v', '1', join(out, 'context-rooting.webp')]);
  writeFileSync(join(out, 'context-rooting.vtt'), vtt);
  writeFileSync(join(out, 'context-rooting-transcript.txt'), transcript.join('\n'));
  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'quiet', '-show_format', '-show_streams', '-of', 'json', join(out, 'context-rooting.mp4')], { encoding: 'utf8' }));
  if (Math.abs(Number(probe.format.duration) - elapsed) > 0.1 || probe.streams[0].width !== 1280) throw new Error('Unexpected encoded video dimensions or duration');
  writeFileSync(join(out, 'receipt.json'), JSON.stringify({ capturedAt: new Date().toISOString(), commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), seconds: elapsed,
    pageErrors, type: 'Captioned explainer using actual interface stills and labelled illustrative drafts; no model calls',
    scenes: scenes.map(s => ({ id: s.id, seconds: s.seconds, kind: s.kind })),
    inputSha256: createHash('sha256').update(readFileSync(source)).digest('hex'),
    videoSha256: createHash('sha256').update(readFileSync(join(out, 'context-rooting.mp4'))).digest('hex') }, null, 2));
  console.log(`Created ${elapsed}s captioned demo and transcript in ${out}; zero page errors. Needs visual inspection before publishing.`);
} finally { await browser.close(); }
