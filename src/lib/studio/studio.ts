/**
 * What the studio page shows about a knowledge base and its jobs (F294.10). Counting only, so it is tested without a page.
 * MATT, 2026-12-30: "Game Studio, should show attached hardware, and the job queue, and other details about a space in a dashboard type route."
 */
import type { Source, Statement } from '$lib/rdf/types';
import type { GenerationJob, GenerationRequest } from '$lib/generation/protocol';

const TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
/** Letters of a picture kept inside a statement become bytes; base64 writes three bytes as four letters. */
const bytesIn = (v: string) => (v.startsWith('data:') ? Math.round((v.length - v.indexOf(',') - 1) * 0.75) : 0);

/** GameThing, as a person would write it. */
const words = (name: string) => name.replace(/([a-z])([A-Z])/g, (_, a: string, b: string) => `${a} ${b.toLowerCase()}`);

export interface SpaceFacts { facts: number; things: number; sources: number; waiting: number; pictures: number; pictureBytes: number; changed: number | null; kinds: [name: string, many: number][] }
export function spaceFacts(all: readonly Statement[], from: readonly Source[]): SpaceFacts {
  const used = all.filter((s) => s.status === 'confirmed' || s.status === 'refined'), kinds = new Map<string, number>(), shown = used.filter((s) => s.p.value.endsWith('/photo') || bytesIn(s.o.value));
  for (const s of used) if (s.p.value === TYPE) { const name = words(s.o.value.split(/[/#:]/).at(-1)!); kinds.set(name, (kinds.get(name) ?? 0) + 1); }
  return {
    facts: used.length, things: new Set(used.filter((s) => s.s.kind === 'iri').map((s) => s.s.value)).size, sources: from.length,
    waiting: all.filter((s) => s.status === 'pending' || s.status === 'pending-removal').length, pictures: shown.length, pictureBytes: shown.reduce((a, s) => a + bytesIn(s.o.value), 0),
    changed: all.reduce<number | null>((a, s) => Math.max(a ?? 0, s.updatedAt ?? s.createdAt ?? 0) || null, null), kinds: [...kinds].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 6),
  };
}

export type JobState = GenerationJob['state'] | 'saving';
export interface JobRow { request: GenerationRequest; state: JobState; error?: string; /** Place in line, from 1, while it waits. */ line?: number; seconds?: number }
const RANK: Record<JobState, number> = { running: 0, saving: 1, queued: 2, failed: 3, completed: 4, cancelled: 5 };
/** Running first, then the line in the order it is worked through, then what is over with the newest first. */
export function jobRows(requests: readonly GenerationRequest[], jobs: readonly GenerationJob[], attached: readonly string[]): JobRow[] {
  const rows = requests.map((request, i) => {
    const job = jobs.find((j) => j.request.id === request.id), done = attached.includes(request.id), state: JobState = done ? 'completed' : job?.state === 'completed' ? 'saving' : (job?.state ?? 'queued');
    return { i, row: { request, state, ...(state === 'failed' ? { error: job?.error } : {}), ...(job?.receipt ? { seconds: job.receipt.durationS } : {}) } as JobRow };
  }).sort((a, b) => RANK[a.row.state] - RANK[b.row.state] || (a.row.state === 'queued' ? a.i - b.i : b.i - a.i)).map((r) => r.row);
  let line = 0; for (const r of rows) if (r.state === 'queued') r.line = ++line; return rows;
}
export const STATE_WORDS: Record<JobState, string> = { running: 'Working', saving: 'Saving', queued: 'In line', failed: 'Failed', completed: 'Done', cancelled: 'Stopped' };

/** A name like "Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)", without the numbers. */
export const controllerName = (id: string) => id.replace(/\s*\((?:STANDARD GAMEPAD\s*)?(?:Vendor:.*)?\)\s*$/i, '').replace(/^[0-9a-f]{4}-[0-9a-f]{4}-/i, '').trim() || 'Game controller';
