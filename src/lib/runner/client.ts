/**
 * Talks to the runner on this computer (F294.15, static/runner.mjs). The runner opens this page with its port and a code
 * after the #, a part that is never sent to a website. The code is kept in this browser only, and goes to this computer only.
 */
export interface RunnerInfo { runner: number; system: string; graphics: { name: string; gb?: number }[]; plugins: { id: string; name: string; jobs: string[]; publisher: string; tried: string | null }[] }
export type Job = { kind: 'picture'; prompt: string; width: number; height: number; seed: number; /** A picture made here before, to follow. */ like?: string } | { kind: 'story'; rules: string; wish: string; schema: object; seed: number };
export interface JobState { id: string; state: 'queued' | 'running' | 'done' | 'failed' | 'cancelled'; ahead: number; seconds: number; error?: string }
const KEY = 'reckons:runner';

export function doorIn(hash: string): { port: number; code: string } | null { const m = /^#runner=(\d{2,5})\.([\w-]{20,64})$/.exec(hash); return m && Number(m[1]) < 65536 ? { port: Number(m[1]), code: m[2] } : null; }
function door() { try { return doorIn(`#runner=${localStorage.getItem(KEY) ?? ''}`); } catch { return null; } }
export const known = () => !!door();
export function remember(d: { port: number; code: string }) { try { localStorage.setItem(KEY, `${d.port}.${d.code}`); } catch { /* then it holds until the page is closed */ } }
export function forget() { try { localStorage.removeItem(KEY); } catch { /* nothing was kept */ } }

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const d = door(); if (!d) throw new Error('The runner is not connected.'); let r: Response;
  try { r = await fetch(`http://localhost:${d.port}${path}`, { ...init, cache: 'no-store', headers: { authorization: `Bearer ${d.code}`, ...(init.body ? { 'content-type': 'application/json' } : {}) } }); } catch (e) { if (init.signal?.aborted) throw e; throw new Error('The runner does not answer. Is its window still open? If the browser asked about your local network, it needs a yes.'); }
  if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? `The runner answered ${r.status}.`); return r;
}
export const hello = async (): Promise<RunnerInfo> => (await call('/', { signal: AbortSignal.timeout(60_000) })).json();
/** Puts one job in the queue and waits for it. Stopping here stops it there too. */
export async function work(job: Job, tell: (s: JobState) => void, signal: AbortSignal): Promise<{ id: string; blob: Blob }> {
  signal.throwIfAborted(); const { id } = (await (await call('/jobs', { method: 'POST', body: JSON.stringify(job) })).json()) as JobState;
  const drop = () => void call(`/jobs/${id}`, { method: 'DELETE' }).catch(() => {}); signal.addEventListener('abort', drop, { once: true }); if (signal.aborted) { drop(); signal.throwIfAborted(); }
  try { for (let missed = 0; ; ) { await new Promise((r) => setTimeout(r, 700)); signal.throwIfAborted(); let s: JobState; try { s = await (await call(`/jobs/${id}`, { signal })).json(); missed = 0; } catch (e) { if (signal.aborted || ++missed > 4) throw e; continue; } tell(s); if (s.state === 'done') return { id, blob: await (await call(`/jobs/${id}/result`, { signal })).blob() }; if (s.state === 'failed' || s.state === 'cancelled') throw new Error(s.error ?? 'The job was stopped.'); } }
  finally { signal.removeEventListener('abort', drop); }
}
