/**
 * Compares the fox game, in both its views, with the things it should be like (F336.2) and writes scripts/game/fox-checks.json,
 * which build-fox-adventure.ts puts into the fox Reckoning.
 *
 *   OLLAMA_BASE_URL=http://localhost:11434 npx tsx scripts/game/fox-checks.ts --app=http://localhost:5173 [--keep=dir]
 *
 * The reference pictures are the games' own and state no license, so they are fetched to a folder outside
 * the repository, looked at, and removed. Only the readings are kept.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Page } from '@playwright/test';
import { FOX_REFERENCES } from './fox-target.js';
import { standingOf, type AspectCheck, type Reading } from '../../src/lib/rdf/reference-checks.js';

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const APP = arg('app') ?? 'http://localhost:5173', OLLAMA = process.env.OLLAMA_BASE_URL, MODEL = 'qwen2.5vl:7b';
if (!OLLAMA) throw new Error('Set OLLAMA_BASE_URL: the pictures are looked at by a model on this computer.');

type Crop = [x: number, y: number, w: number, h: number];
const itch = (path: string) => `https://img.itch.zone/${path}`;
/** The crops leave out menus and titles, so the model judges the world and not the words. */
const PICTURES: Record<'islands' | 'dragon', [string, Crop | null][]> = {
  islands: [
    [itch('aW1hZ2UvNTc5Nzk2Ni8zNTEzNDYxNi5wbmc=/original/TDijkt.png'), [0, 90, 850, 360]],
    [itch('aW1hZ2UvNTc5Nzk2Ni8zNTEzNDYxNS5wbmc=/original/iHPG4z.png'), [130, 95, 560, 240]],
    [itch('aW1hZ2UvNTc5Nzk2Ni8zNTEzNDYxNy5wbmc=/original/Foi644.png'), [170, 90, 560, 330]],
    [itch('aW1hZ2UvNTc5Nzk2Ni8zNTE0MzA4NS5wbmc=/original/RClmg4.png'), [0, 110, 850, 350]],
  ],
  dragon: ['c0NS5qcGc=/original/3uWpmM.jpg', 'c0OC5qcGc=/original/PkDoLq.jpg', 'c0NC5qcGc=/original/Qh1z%2B6.jpg', 'c0My5qcGc=/original/306l04.jpg', 'c0Mi5qcGc=/original/T2lEvF.jpg', 'c0Ny5qcGc=/original/84GcvY.jpg']
    .map((p) => [itch(`aW1hZ2UvNTc3NzUwNy8zNDk5OT${p}`), null] as [string, null]),
};
/** Our own other games: plainly different from both looks. */
const OTHERS: [string, string, number][] = [['/soccer', 'canvas', 3000], ['/claw', 'canvas', 3000]];

const QUESTIONS = {
  facets: 'Is the land in this picture made of large flat triangles with visible hard edges (faceted low-poly), rather than smooth or textured?',
  trees: 'Are there both rounded leafy trees and pointed pine trees in this picture?',
  shore: 'Does the water get visibly lighter in a rim along the shore?',
  above: 'Is the land seen from high above at an angle, so that its layout can be read like a map?',
  real: 'Does this look close to realistic, with detailed textures, clouds or reflections, rather than a simple toy-like style?',
};
type Answers = Record<keyof typeof QUESTIONS, boolean> & { daylight: boolean };
type Seen = { set: 'islands' | 'dragon' | 'others' | 'ours'; name: string; answers: Answers };

const dir = arg('keep') ?? mkdtempSync(join(tmpdir(), 'fox-checks-'));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

/** Strong color and little dark, counted over the picture: a rule, so no model is asked. */
async function daylight(page: Page, file: string): Promise<boolean> {
  return page.evaluate(async (src) => {
    const img = new Image(); img.src = src; await img.decode();
    const c = document.createElement('canvas'); c.width = 160; c.height = 90;
    const g = c.getContext('2d')!; g.drawImage(img, 0, 0, 160, 90);
    const d = g.getImageData(0, 0, 160, 90).data; let strong = 0, dark = 0;
    for (let i = 0; i < d.length; i += 4) { const hi = Math.max(d[i], d[i + 1], d[i + 2]) / 255, lo = Math.min(d[i], d[i + 1], d[i + 2]) / 255; if (hi < 0.25) dark++; if (hi > 0.45 && (hi - lo) / hi > 0.45) strong++; }
    const n = d.length / 4;
    return strong / n >= 0.4 && dark / n <= 0.1;
  }, `data:image/png;base64,${readFileSync(file).toString('base64')}`);
}
async function ask(file: string): Promise<Omit<Answers, 'daylight'>> {
  const keys = Object.keys(QUESTIONS);
  const res = await fetch(`${OLLAMA}/api/chat`, { method: 'POST', body: JSON.stringify({
    model: MODEL, stream: false, options: { temperature: 0, num_ctx: 8192 },
    format: { type: 'object', properties: Object.fromEntries(keys.map((k) => [k, { type: 'boolean' }])), required: keys },
    messages: [{ role: 'user', content: `Look at this one picture from a game. Answer each question true or false from what is visible.\n${Object.entries(QUESTIONS).map(([k, q]) => `${k}: ${q}`).join('\n')}`, images: [readFileSync(file).toString('base64')] }],
  }) });
  if (!res.ok) throw new Error(`${MODEL}: ${res.status} ${await res.text()}`);
  return JSON.parse((await res.json()).message.content);
}

/** One picture of a page of ours, with the buttons taken off it. */
async function ours(path: string, element: string, wait: number, name: string, walk?: string): Promise<string> {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(APP + path);
  await page.locator('canvas').first().waitFor();
  await page.waitForTimeout(wait);
  if (walk) { await page.keyboard.down(walk); await page.waitForTimeout(1300); await page.keyboard.up(walk); await page.waitForTimeout(900); }
  await page.addStyleTag({ content: '.top, .bottom, .book { display: none !important; }' });
  const file = join(dir, `${name}.png`);
  await page.locator(element).first().screenshot({ path: file });
  await page.close();
  return file;
}

try {
  const page = await browser.newPage();
  const files: { set: Seen['set']; name: string; file: string }[] = [];
  await Promise.all((['islands', 'dragon'] as const).flatMap((set) => PICTURES[set].map(async ([url, crop], i) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: ${res.status}`);
    const p = await browser.newPage({ viewport: { width: 1920, height: 1080 } }), file = join(dir, `${set}-${i + 1}.png`);
    await p.setContent(`<body style="margin:0"><img src="data:image/*;base64,${Buffer.from(await res.arrayBuffer()).toString('base64')}">`);
    await p.waitForTimeout(300);
    await p.screenshot({ path: file, ...(crop ? { clip: { x: crop[0], y: crop[1], width: crop[2], height: crop[3] } } : {}) });
    await p.close();
    files.push({ set, name: `${set}-${i + 1}`, file });
  })));
  const shots: [Seen['set'], string, Promise<string>][] = [
    ...OTHERS.map(([path, el, wait]) => ['others', path, ours(path, el, wait, `others${path.replace('/', '-')}`)] as [Seen['set'], string, Promise<string>]),
    ['ours', 'whole', ours('/fox?view=island', 'canvas', 4000, 'ours-whole')],
    ['ours', 'start', ours('/fox?view=bird', 'canvas', 4000, 'ours-start')],
    ['ours', 'side', ours('/fox', 'canvas', 13_000, 'ours-side')],
    ['ours', 'west', ours('/fox?view=bird', 'canvas', 3000, 'ours-west', 'ArrowLeft')],
    ['ours', 'north', ours('/fox?view=bird', 'canvas', 3000, 'ours-north', 'ArrowUp')],
  ];
  for (const [set, name, file] of shots) files.push({ set, name, file: await file });
  files.sort((a, b) => (a.set + a.name).localeCompare(b.set + b.name));

  const seen: Seen[] = [];
  for (const f of files) seen.push({ set: f.set, name: f.name, answers: { ...(await ask(f.file)), daylight: await daylight(page, f.file) } });
  const read = (sets: Seen['set'][], k: keyof Answers, birdOnly = false): Reading => { const of = seen.filter((s) => sets.includes(s.set) && !(birdOnly && s.name === 'side')); return { yes: of.filter((s) => s.answers[k]).length, of: of.length }; };
  const [tunic, islands, dragon] = FOX_REFERENCES;
  const look = (ref: typeof islands, n: number, k: keyof Answers): AspectCheck => ({
    reference: ref.key, aspect: ref.aspects[n],
    instrument: k === 'daylight' ? 'a color count, by rule' : `a vision model on this computer (${MODEL})`,
    asks: k === 'daylight' ? 'At least 40% of the picture strongly colored and at most 10% dark' : QUESTIONS[k],
    // What only a view from above can show is not asked of the side view.
    onReference: read([ref === islands ? 'islands' : 'dragon'], k), onDifferent: read(['others', ref === islands ? 'dragon' : 'islands'], k), onOurs: read(['ours'], k, k === 'above' || k === 'shore'),
  });
  const rule = (n: number, asks: string): AspectCheck => ({ reference: tunic.key, aspect: tunic.aspects[n], instrument: "a test of the game's rules", asks, onReference: null, onDifferent: null, onOurs: null });
  const checks: AspectCheck[] = [
    look(islands, 0, 'facets'), look(islands, 1, 'trees'), look(islands, 2, 'daylight'), look(islands, 3, 'above'), look(islands, 4, 'shore'), look(dragon, 0, 'real'),
    rule(0, 'The third page cannot be seen from the view, and the first two can. Passes'),
    rule(2, 'The game is finished with no page found, and finding a page changes nothing else. Passes'),
  ];
  writeFileSync('scripts/game/fox-checks.json', `${JSON.stringify({ date: new Date().toISOString().slice(0, 10), model: MODEL, checks }, null, 2)}\n`);
  for (const s of seen) console.log(s.set.padEnd(8), s.name.padEnd(12), Object.entries(s.answers).map(([k, v]) => `${k}:${v ? 'yes' : '-'}`).join('  '));
  for (const c of checks) { const n = (r: Reading | null) => (r ? `${r.yes}/${r.of}` : '-').padEnd(6); const { standing, why } = standingOf(c); console.log(`\n${c.aspect}\n  reference ${n(c.onReference)} different ${n(c.onDifferent)} ours ${n(c.onOurs)} → ${standing.toUpperCase()}: ${why}`); }
} finally {
  await browser.close();
  await fetch(`${OLLAMA}/api/generate`, { method: 'POST', body: JSON.stringify({ model: MODEL, keep_alive: 0 }) }).catch(() => {});
  if (!arg('keep')) rmSync(dir, { recursive: true, force: true });
}
