/** The instruments that look at a picture of the fox game: a vision model on this computer, and a color count. */
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';

export const MODEL = 'qwen2.5vl:7b';
export const OLLAMA = process.env.OLLAMA_BASE_URL;

export const QUESTIONS = {
  facets: 'Is the land in this picture made of large flat triangles with visible hard edges (faceted low-poly), rather than smooth or textured?',
  trees: 'Are there both rounded leafy trees and pointed pine trees in this picture?',
  shore: 'Does the water get visibly lighter in a rim along the shore?',
  above: 'Is the land seen from high above at an angle, so that its layout can be read like a map?',
  real: 'Does this look close to realistic, with detailed textures, clouds or reflections, rather than a simple toy-like style?',
};
export type Answers = Record<keyof typeof QUESTIONS, boolean> & { daylight: boolean };

/** Strong color and little dark, counted over the picture: a rule, so no model is asked. */
export async function daylight(page: Page, file: string): Promise<boolean> {
  return page.evaluate(async (src) => {
    const img = new Image(); img.src = src; await img.decode();
    const c = document.createElement('canvas'); c.width = 160; c.height = 90;
    const g = c.getContext('2d')!; g.drawImage(img, 0, 0, 160, 90);
    const d = g.getImageData(0, 0, 160, 90).data; let strong = 0, dark = 0;
    for (let i = 0; i < d.length; i += 4) { const hi = Math.max(d[i], d[i + 1], d[i + 2]) / 255, lo = Math.min(d[i], d[i + 1], d[i + 2]) / 255; if (hi < 0.25) dark++; if (hi > 0.45 && (hi - lo) / hi > 0.45) strong++; }
    const n = d.length / 4;
    return strong / n >= 0.4 && dark / n <= 0.1;
  }, `data:image/${file.endsWith('.webp') ? 'webp' : 'png'};base64,${readFileSync(file).toString('base64')}`);
}
/** The model reads PNG and JPEG only. */
async function png(page: Page, file: string): Promise<string> {
  const raw = readFileSync(file).toString('base64');
  if (!file.endsWith('.webp')) return raw;
  return page.evaluate(async (src) => { const img = new Image(); img.src = src; await img.decode(); const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d')!.drawImage(img, 0, 0); return c.toDataURL('image/png').split(',')[1]; }, `data:image/webp;base64,${raw}`);
}
export async function ask(page: Page, file: string): Promise<Omit<Answers, 'daylight'>> {
  const keys = Object.keys(QUESTIONS);
  const res = await fetch(`${OLLAMA}/api/chat`, { method: 'POST', body: JSON.stringify({
    model: MODEL, stream: false, options: { temperature: 0, num_ctx: 8192 },
    format: { type: 'object', properties: Object.fromEntries(keys.map((k) => [k, { type: 'boolean' }])), required: keys },
    messages: [{ role: 'user', content: `Look at this one picture from a game. Answer each question true or false from what is visible.\n${Object.entries(QUESTIONS).map(([k, q]) => `${k}: ${q}`).join('\n')}`, images: [await png(page, file)] }],
  }) });
  if (!res.ok) throw new Error(`${MODEL}: ${res.status} ${await res.text()}`);
  return JSON.parse((await res.json()).message.content);
}

