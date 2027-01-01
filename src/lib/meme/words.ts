/** Words to begin with: by rule from what the person typed, or by the small model on this computer when a runner is there. */
import { work, type JobState } from '$lib/runner/client';
import { situationOf } from './kit';
import { LIMITS, type Meme } from './plan';

/** All of it when it fits on a picture, else the first sentence, else as much of that as fits without cutting a word. */
export function short(text: string, most = 70): string {
  const t = text.replace(/\s+/g, ' ').trim(); if (t.length <= most) return t.replace(/(?<!\.)\.$/, ''); const s = /^.+?[.!?](?=\s|$)/.exec(t)?.[0] ?? t, one = s.replace(/\.$/, ''); if (one.length <= most) return one;
  const cut = one.slice(0, most), at = cut.lastIndexOf(' '); return `${(at > most / 2 ? cut.slice(0, at) : cut).replace(/[\s,;:–-]+$/, '')}…`;
}
export function byRule(m: Pick<Meme, 'picture' | 'news' | 'means'>): string[][] {
  const news = short(m.news), means = short(m.means), seen = new Set<string>();
  return situationOf(m.picture).start.map((t) => t.map((x) => x.replace('{news}', () => news).replace('{means}', () => means).trim())).filter((t) => t.some(Boolean) && !seen.has(t.join('\n')) && !!seen.add(t.join('\n')));
}
export const rules = (m: Pick<Meme, 'picture'>) => { const s = situationOf(m.picture); return `You write the words for a meme. The picture: ${s.says}
Give four different ideas. Each idea has exactly ${s.slots.length} short texts, in this order: ${s.slots.map((x, i) => `${i + 1}. ${x.hint}`).join('; ')}.
Write only the text itself, never the name of its place. Each text is at most seven words, dry and short, as a friend would text it. Never explain the joke. The four ideas are really different: one understates, one exaggerates, one says it as if it were good news, one is just honest. Use the language of the person.
Use only facts that the person gave. Never make up news, names, numbers or quotes. Never mock how somebody looks, their body, origin, religion or health, and never a private person.`; };
export const shape = (n: number) => ({ type: 'object', required: ['ideas'], properties: { ideas: { type: 'array', minItems: 4, maxItems: 4, items: { type: 'array', minItems: n, maxItems: n, items: { type: 'string', maxLength: 70 } } } } });
/** Only what can be used from an answer: the right number of texts, not empty, no idea twice. */
export function ideasIn(answer: unknown, n: number, hints: readonly string[] = []): string[][] {
  const all = (answer as { ideas?: unknown } | null)?.ideas, seen = new Set<string>(); if (!Array.isArray(all)) return [];
  return all.filter((i): i is string[] => Array.isArray(i) && i.length === n && i.every((t) => typeof t === 'string')).map((i) => i.map((t, k) => { const v = t.replace(/\s+/g, ' ').trim(), h = hints[k]; return (h && v.toLowerCase().startsWith(`${h.toLowerCase()}:`) ? v.slice(h.length + 1).trim() : v).replace(/(?<!\.)\.$/, '').slice(0, LIMITS.text); })).filter((i) => i.some(Boolean) && !seen.has(i.join('\n')) && !!seen.add(i.join('\n')));
}
export async function byModel(m: Meme, seed: number, tell: (s: JobState) => void, signal: AbortSignal): Promise<string[][]> {
  const hints = situationOf(m.picture).slots.map((s) => s.hint), n = hints.length, wish = `What happened: ${m.news || 'nothing in the news, an everyday thing'}\nWhat I want to say: ${m.means || 'something funny about it'}`.slice(0, 1000);
  const { blob } = await work({ kind: 'story', rules: rules(m), wish, schema: shape(n), seed }, tell, signal), ideas = ideasIn(JSON.parse(await blob.text()), n, hints);
  if (!ideas.length) throw new Error('The writer had no idea that can be used. Try it again.'); return ideas;
}
