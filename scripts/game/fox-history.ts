/**
 * Asks of every version of the fox game what fox-checks.ts asks of the newest, and writes
 * scripts/game/fox-history.json: how many of a version's two pictures got a yes. Only the checks that can
 * tell the references from other games are asked for (fox-checks.json says which).
 *
 *   OLLAMA_BASE_URL=http://localhost:11434 npx tsx scripts/game/fox-history.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { MODEL, OLLAMA, ask, daylight, type Answers } from './fox-look.js';
import { FOX_REFERENCES } from './fox-target.js';
import { FOX_VERSIONS, foxPicture } from './fox-versions.js';
import { standingOf, type AspectCheck, type Reading } from '../../src/lib/rdf/reference-checks.js';

if (!OLLAMA) throw new Error('Set OLLAMA_BASE_URL: the pictures are looked at by a model on this computer.');
const [, islands, dragon] = FOX_REFERENCES;
const ASKED: [keyof Answers, string, string][] = [['facets', islands.key, islands.aspects[0]], ['trees', islands.key, islands.aspects[1]], ['daylight', islands.key, islands.aspects[2]], ['real', dragon.key, dragon.aspects[0]]];
const { checks } = JSON.parse(readFileSync('scripts/game/fox-checks.json', 'utf8')) as { checks: AspectCheck[] };
const worth = ASKED.filter(([, ref, aspect]) => { const c = checks.find((x) => x.reference === ref && x.aspect === aspect); return c && ['met', 'not met'].includes(standingOf(c).standing); });

const browser = await chromium.launch(), page = await browser.newPage();
try {
  const versions: { id: string; reads: { reference: string; aspect: string; ours: Reading }[] }[] = [];
  for (const v of FOX_VERSIONS) {
    const seen: Answers[] = [];
    for (const view of ['side', 'bird'] as const) { const file = `static${foxPicture(v.id, view)}`; seen.push({ ...(await ask(page, file)), daylight: await daylight(page, file) }); }
    versions.push({ id: v.id, reads: worth.map(([k, reference, aspect]) => ({ reference, aspect, ours: { yes: seen.filter((s) => s[k]).length, of: seen.length } })) });
    console.log(v.id, v.name.padEnd(14), worth.map(([k], i) => `${k} ${versions.at(-1)!.reads[i].ours.yes}/2`).join('  '));
  }
  writeFileSync('scripts/game/fox-history.json', `${JSON.stringify({ date: new Date().toISOString().slice(0, 10), model: MODEL, versions }, null, 1)}\n`);
} finally {
  await browser.close();
  await fetch(`${OLLAMA}/api/generate`, { method: 'POST', body: JSON.stringify({ model: MODEL, keep_alive: 0 }) }).catch(() => {});
}
