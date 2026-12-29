/**
 * TITLE → TSL OBJECT (F305.1). "Dragon" in; a three.js object with TSL materials out.
 *
 *   OLLAMA_BASE_URL=http://localhost:11434 npm run gen:tsl -- --titles="Dragon,Archer,Tower"
 *     --out=DIR        default ~/.local/state/reckons/tsl-objects (outside the repository)
 *     --model=NAME     default qwen3-coder:latest, the measured code-draft route
 *     --brief          plan the parts in words first, then write the code from the plan
 *     --improve=N      N rounds of: a vision model reviews the renders, the code model revises
 *     --vision=NAME    default qwen2.5vl:7b
 *     --tries=N        repair attempts per version, default 4
 *     --style=NAME     standard, realistic, lowpoly, anime or manga: how much detail to ask for, and how to
 *                      photograph it. Any object can be shown in any style later without the model.
 *     --seed=N         default 1
 *
 * ground → prompt → validate → keep. The model never decides that its own code works: check.js reads
 * it, render.ts runs it under WebGPU with no network, and the exact errors go back to the model.
 * The BLIND NAME is the honest score: a vision model names the render without being told the title.
 * It is a small model and it can be wrong both ways, so a person's look is still the verdict.
 *
 * Phases run title by title WITHIN one model, so only one local model is in memory at a time.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import * as TSL from 'three/tsl';
import { logEvent } from '../agent/local-activity.js';
import { fetchFreeVramMiB, fetchModelSizes, fetchResidentModels, modelStartVerdict, normalizeModel } from '../agent/model-routing.js';
import { OllamaHttpError, localOptions, retryTransient } from '../offline/lib/local-model.js';
import { addMissingTSL, checkSource, extractCode, numericIndexes } from './tsl-object/check.js';
import { BRIEF_SYSTEM, askFor, improveFor, kindFor, parseKind, repairFor, rigProblem, STYLE_HINTS, systemFor } from './tsl-object/prompt.js';
import { ObjectRenderer, type Rendered } from './tsl-object/render.js';

type Message = { role: 'system' | 'user' | 'assistant'; content: string; images?: string[] };
type Version = { code: string; render: Rendered; tries: number; errors: string[][]; blind?: string; named?: boolean; notes?: string };
type Item = { title: string; slug: string; kind?: string; brief?: string; versions: Version[]; failed?: string; ms: number };

const arg = (k: string, d = ''): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const flag = (k: string): boolean => process.argv.includes(`--${k}`);
const BASE = process.env.OLLAMA_BASE_URL ?? '';
const run = `tsl-object-${Date.now()}`;

async function chat(model: string, messages: Message[], o: { seed: number; temperature: number; predict: number; think?: boolean }): Promise<string> {
  return retryTransient(async () => {
    // Streamed: a long answer would otherwise outlast fetch's five-minute wait for headers.
    const res = await fetch(`${BASE}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, stream: true, ...(o.think === undefined ? {} : { think: o.think }), options: localOptions({ num_ctx: 24576, num_predict: o.predict, temperature: o.temperature, seed: o.seed }) }),
    });
    if (!res.ok || !res.body) throw new OllamaHttpError(res.status, await res.text());
    let text = '', rest = '';
    const decoder = new TextDecoder();
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      rest += decoder.decode(chunk, { stream: true });
      const lines = rest.split('\n');
      rest = lines.pop() ?? '';
      for (const l of lines) if (l) text += (JSON.parse(l) as { message?: { content?: string } }).message?.content ?? '';
    }
    return text.trim();
  });
}

const unload = (model: string): Promise<unknown> => fetch(`${BASE}/api/generate`, { method: 'POST', body: JSON.stringify({ model, keep_alive: 0 }) }).then((r) => r.text()).catch(() => undefined);

async function gate(model: string): Promise<void> {
  const size = (await fetchModelSizes(BASE))?.get(normalizeModel(model));
  if (size === undefined) throw new Error(`${model} is not installed`);
  const resident = (await fetchResidentModels(BASE)).has(normalizeModel(model));
  const verdict = modelStartVerdict(null, size, undefined, resident, await fetchFreeVramMiB());
  if (!verdict.ok) throw new Error(`${model} does not fit now: ${verdict.reason}`);
}

/** Ask, check, run, and hand back the exact errors until the object builds or the tries run out. */
async function makeVersion(renderer: ObjectRenderer, model: string, history: Message[], tries: number, seed: number, kind: string, style: string): Promise<Version | undefined> {
  const errors: string[][] = [];
  let best: Version | undefined;
  for (let t = 1; t <= tries; t++) {
    const reply = await chat(model, history, { seed: seed + t, temperature: 0.5, predict: 9000 });
    const raw = addMissingTSL(extractCode(reply), (n) => n in TSL);
    let problems = [...checkSource(raw), ...rigProblem(kind, raw)];
    let render: Rendered | undefined;
    const code = problems.length ? raw : numericIndexes(raw);
    if (!problems.length) {
      render = await renderer.render(code, 384, style);
      problems = render.errors;
      if (render.ok) {
        const v = { code, render, tries: t, errors: [...errors] };
        if (!best || render.built!.floating.length <= best.render.built!.floating.length) best = v;
        // A gap is worth one more attempt, but some things do float: sparks, a halo, smoke.
        if (render.built!.floating.length && errors.every((e) => !e[0]?.startsWith('floating'))) {
          problems = render.built!.floating.slice(0, 8).map((f) => `floating: ${f} touches nothing else. Move it so it overlaps what it belongs to (leave it only if it should hang in the air)`);
        }
      }
    }
    if (!problems.length) return best;
    errors.push(problems);
    console.log(`    try ${t}: ${problems[0].slice(0, 150)}${problems.length > 1 ? ` (+${problems.length - 1})` : ''}`);
    history = [...history.slice(0, 2), { role: 'assistant', content: `\`\`\`js\n${raw}\n\`\`\`` }, { role: 'user', content: repairFor(problems) }];
  }
  return best;
}

const BLIND = 'These are four views of ONE 3D model. What object or creature does it show? Answer with the single most likely name, 1 to 3 words, nothing else.';
const review = (title: string): string =>
  `These are four views of ONE 3D model that is meant to be: "${title}". You are a strict art director. In at most 5 short bullet points say what is missing, misplaced, out of proportion or unreadable compared with a real "${title}", most important first, and say how to change it. Name body parts or building parts and directions. No praise.`;

async function main(): Promise<void> {
  if (!BASE) throw new Error('Set OLLAMA_BASE_URL (for example http://localhost:11434). Local models are opt-in.');
  const titles = arg('titles').split(',').map((s) => s.trim()).filter(Boolean);
  if (!titles.length) throw new Error('Give one or more titles: --titles="Dragon,Archer,Tower"');
  const model = arg('model', 'qwen3-coder:latest'), vision = arg('vision', 'qwen2.5vl:7b');
  const tries = Number(arg('tries', '4')), rounds = Number(arg('improve', '0')), seed = Number(arg('seed', '1')) * 1000;
  const out = resolve(arg('out', join(process.env.XDG_STATE_HOME || join(homedir(), '.local', 'state'), 'reckons', 'tsl-objects')));
  const style = arg('style', 'standard'), hint = (STYLE_HINTS as Record<string, string | undefined>)[style];
  if (hint === undefined) throw new Error(`Unknown --style=${style}. Use one of: ${Object.keys(STYLE_HINTS).join(', ')}`);
  mkdirSync(out, { recursive: true });
  const items: Item[] = titles.map((title) => ({ title, slug: title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'object', versions: [], ms: 0 }));
  const start = Date.now();
  logEvent({ kind: 'run-start', run, at: new Date().toISOString(), task: 'title to TSL object', models: [model, vision], items: items.length, votesPerModel: 1, engine: 'ollama', cwd: process.cwd(), pid: process.pid });
  const renderer = await ObjectRenderer.open();
  const save = (): void => {
    for (const it of items) it.versions.forEach((v, i) => {
      writeFileSync(join(out, `${it.slug}.v${i + 1}.js`), v.code + '\n');
      if (v.render.png) writeFileSync(join(out, `${it.slug}.v${i + 1}.png`), v.render.png);
    });
    writeFileSync(join(out, 'run.json'), JSON.stringify({ at: new Date().toISOString(), model, vision, style, brief: flag('brief'), rounds, seed, ms: Date.now() - start, items: items.map((it) => ({ ...it, versions: it.versions.map(({ code: _c, render: { png: _p, ...render }, ...v }) => ({ ...v, render })) })) }, null, 1));
  };

  try {
    for (let round = 0; round <= rounds; round++) {
      await gate(model);
      for (const it of items) {
        const t0 = Date.now(), last = it.versions.at(-1);
        if (round > 0 && !last) continue;
        console.log(`${it.title}: version ${round + 1}`);
        if (round === 0 && flag('brief')) it.brief = await chat(model, [{ role: 'system', content: BRIEF_SYSTEM }, { role: 'user', content: `TITLE: ${it.title}` }], { seed, temperature: 0.4, predict: 1200 });
        it.kind ??= parseKind(await chat(model, [{ role: 'user', content: kindFor(it.title) }], { seed, temperature: 0, predict: 12 }));
        const history: Message[] = [{ role: 'system', content: systemFor(it.kind as 'object') }, { role: 'user', content: askFor(it.title, it.brief, hint) }];
        if (last) history.push({ role: 'assistant', content: `\`\`\`js\n${last.code}\n\`\`\`` }, { role: 'user', content: improveFor(it.title, last.notes ?? '') });
        const v = await makeVersion(renderer, model, history, tries, seed + round * 100, it.kind ?? 'object', style);
        it.ms += Date.now() - t0;
        if (v) it.versions.push(v);
        else if (!last) it.failed = `no version ran in ${tries} tries`;
        const b = v?.render.built;
        console.log(v ? `  ${it.kind}, ok on try ${v.tries}: ${b!.parts} parts, ${b!.materials} materials, ${b!.floating.length} floating, ${((Date.now() - t0) / 1000).toFixed(0)} s, ${v.render.backend}` : '  FAILED');
        logEvent({ kind: 'vote', run, at: new Date().toISOString(), model, item: it.title, value: v ? 'built' : 'failed', ms: Date.now() - t0 });
        save();
      }
      await unload(model);
      await gate(vision);
      for (const it of items) {
        const v = it.versions.at(-1);
        if (!v?.render.png || v.blind) continue;
        const images = [v.render.png.toString('base64')];
        v.blind = await chat(vision, [{ role: 'user', content: BLIND, images }], { seed, temperature: 0, predict: 20 });
        const words = it.title.toLowerCase().split(/\W+/).filter((w) => w.length > 2);
        v.named = words.some((w) => v.blind!.toLowerCase().includes(w));
        if (round < rounds) v.notes = await chat(vision, [{ role: 'user', content: review(it.title), images }], { seed, temperature: 0.2, predict: 300 });
        console.log(`  blind look at ${it.title}: "${v.blind}"${v.named ? ' ✓' : ''}`);
      }
      await unload(vision);
      save();
    }
  } finally {
    await renderer.close();
    const built = items.filter((i) => i.versions.length).length;
    logEvent({ kind: 'run-end', run, at: new Date().toISOString(), ms: Date.now() - start, counts: { built, failed: items.length - built }, resultPath: join(out, 'run.json') });
  }
  console.log(`\n${items.filter((i) => i.versions.length).length} of ${items.length} built; ${items.filter((i) => i.versions.at(-1)?.named).length} named correctly with no title given. ${((Date.now() - start) / 1000).toFixed(0)} s. ${out}`);
  if (items.some((i) => i.failed)) process.exitCode = 1;
}

main().catch((e) => { console.error((e as Error).message); process.exit(1); });
