/**
 * Setting up AI on the person's own computer (F333). Everything here is a fact or a rule: what the
 * browser can see of Ollama, what is wrong when it cannot, the exact fix for this system, and which
 * model fits the memory they have. The page (components/AiSetup.svelte) only draws it.
 *
 * WHY DIAGNOSE. "Cannot reach Ollama: either it is not running or CORS is blocking" gave a person two
 * unrelated problems and one command that fixed only the second. The two can be told apart: a request
 * the page may not READ (no-cors) still succeeds when the server is there and refusing this site.
 */

export type Platform = 'mac' | 'windows' | 'linux' | 'mobile';

export function detectPlatform(n: { userAgent?: string; platform?: string; maxTouchPoints?: number } = navigator): Platform {
  const ua = n.userAgent ?? '';
  // iPadOS says it is a Mac; only a tablet has several touch points.
  if (/iPhone|iPad|iPod|Android/i.test(ua) || (n.platform === 'MacIntel' && (n.maxTouchPoints ?? 0) > 1)) return 'mobile';
  if (/Windows/i.test(ua)) return 'windows';
  if (/Mac OS X|Macintosh/i.test(ua)) return 'mac';
  return 'linux';
}

export type OllamaCheck =
  | { state: 'ready'; models: InstalledModel[] }
  /** Running and answering, with nothing installed that can read text. */
  | { state: 'no-model'; models: [] }
  /** Running, and refusing this site's address. */
  | { state: 'blocked' }
  /** The browser itself was told not to let this site reach the computer. */
  | { state: 'denied' }
  /** Nothing answered. */
  | { state: 'off' };

export type InstalledModel = { name: string; bytes?: number };

const trimSlash = (base: string) => base.trim().replace(/\/+$/, '');

/** Models that can read and write text. An embedding model is installed for search and cannot. */
export function textModels(tags: unknown): InstalledModel[] {
  const list = (tags as { models?: unknown })?.models;
  if (!Array.isArray(list)) return [];
  return list.flatMap((m: { name?: unknown; size?: unknown; capabilities?: unknown }) => {
    if (typeof m?.name !== 'string' || !m.name) return [];
    const can = Array.isArray(m.capabilities) ? m.capabilities.includes('completion') : !/embed/i.test(m.name);
    return can ? [{ name: m.name, ...(typeof m.size === 'number' ? { bytes: m.size } : {}) }] : [];
  });
}

/**
 * Chrome asks before a public site may reach a program on this computer. The permission has had two
 * names, and other browsers know neither, so an unknown name is "no answer" and never an error.
 * A page served from this computer is never asked, though Chrome still reports "prompt" for it.
 */
export async function localAccess(
  permissions: Pick<Permissions, 'query'> | undefined = navigator.permissions,
  pageHost: string = location.hostname,
): Promise<PermissionState | undefined> {
  if (['localhost', '127.0.0.1', '[::1]'].includes(pageHost)) return 'granted';
  for (const name of ['loopback-network', 'local-network-access']) {
    try {
      const status = await permissions?.query({ name: name as PermissionName });
      if (status) return status.state;
    } catch { /* not known to this browser */ }
  }
  return undefined;
}

async function within<T>(ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try { return await run(ctrl.signal); } finally { clearTimeout(timer); }
}

export async function checkOllama(
  baseUrl: string,
  deps: { fetch?: typeof fetch; access?: () => Promise<PermissionState | undefined>; timeoutMs?: number } = {},
): Promise<OllamaCheck> {
  const get = deps.fetch ?? fetch;
  const access = deps.access ?? localAccess;
  // An unanswered permission prompt holds the request open, so wait for the person, not for 1.5 seconds.
  const ms = deps.timeoutMs ?? ((await access()) === 'prompt' ? 60_000 : 3_000);
  const url = `${trimSlash(baseUrl)}/api/tags`;
  try {
    const res = await within(ms, (signal) => get(url, { signal }));
    if (res.ok) {
      const models = textModels(await res.json().catch(() => null));
      return models.length ? { state: 'ready', models } : { state: 'no-model', models: [] };
    }
    if (res.status === 403) return { state: 'blocked' };
  } catch { /* told apart below */ }
  if ((await access()) === 'denied') return { state: 'denied' };
  try {
    await within(ms, (signal) => get(url, { mode: 'no-cors', signal }));
    return { state: 'blocked' };
  } catch {
    return { state: 'off' };
  }
}

export type Step = { text: string; command?: string };

/** Install and start Ollama. */
export function installSteps(platform: Platform): Step[] {
  switch (platform) {
    case 'mac': return [{ text: 'Download Ollama for Mac, move it to Applications and open it. A small llama appears in the menu bar.' }];
    case 'windows': return [{ text: 'Download Ollama for Windows and run the installer. A small llama appears near the clock.' }];
    case 'linux': return [{ text: 'Run this in a terminal. It installs Ollama from ollama.com and starts it.', command: 'curl -fsSL https://ollama.com/install.sh | sh' }];
    case 'mobile': return [];
  }
}

/** Already installed, and nothing answers. */
export function startSteps(platform: Platform): Step[] {
  if (platform === 'linux') return [{ text: 'If it is already installed, start it.', command: 'sudo systemctl start ollama' }];
  return [{ text: 'If it is already installed, open the Ollama app.' }];
}

/**
 * Let this one site use Ollama. Names the exact address, never "*": a wildcard would let any page the
 * person ever opens run models on their computer.
 */
export function allowSteps(platform: Platform, origin: string): Step[] {
  // The origin is pasted into a shell. It comes from location.origin, and this keeps it that way.
  const site = new URL(origin).origin;
  switch (platform) {
    case 'mac': return [
      { text: 'Run this in the Terminal app.', command: `launchctl setenv OLLAMA_ORIGINS "${site}"` },
      { text: 'Quit Ollama from the menu bar and open it again. After restarting the Mac, run the command once more.' },
    ];
    case 'windows': return [
      { text: 'Run this in the Command Prompt.', command: `setx OLLAMA_ORIGINS "${site}"` },
      { text: 'Quit Ollama from the icon near the clock and open it again.' },
    ];
    case 'linux': return [{
      text: 'Run this in a terminal. It adds a setting for this site and restarts Ollama.',
      command: `sudo mkdir -p /etc/systemd/system/ollama.service.d && printf '[Service]\\nEnvironment="OLLAMA_ORIGINS=${site}"\\n' | sudo tee /etc/systemd/system/ollama.service.d/reckons.conf && sudo systemctl daemon-reload && sudo systemctl restart ollama`,
    }];
    case 'mobile': return [];
  }
}

export type ModelChoice = { name: string; gb: number; memoryGb: number; label: string; note: string };

/**
 * One family in three sizes, so the question is how much memory, not which of a thousand names.
 * Download sizes read from the Ollama registry on 2026-12-29. Only the largest has been measured on
 * our own notes; the smaller two say so.
 */
export const MODEL_CHOICES: ModelChoice[] = [
  { name: 'gemma3:4b', gb: 3.4, memoryGb: 8, label: 'Small', note: 'Fits most laptops. Expect it to miss things. We have not measured it.' },
  { name: 'gemma3:12b', gb: 8.2, memoryGb: 16, label: 'Medium', note: 'For a computer with 16 GB of memory. We have not measured it.' },
  { name: 'gemma3:27b', gb: 17.4, memoryGb: 32, label: 'Large', note: 'For 32 GB of memory or a 24 GB graphics card. Found 72% of the facts in our three test notes, the best of six local models we tried.' },
];

/** The largest that fits, or the smallest when nothing does. */
export function recommendModel(memoryGb: number): ModelChoice {
  return [...MODEL_CHOICES].reverse().find((m) => m.memoryGb <= memoryGb) ?? MODEL_CHOICES[0];
}

/** Which size to suggest when the browser gives a hint. Browsers cap or hide memory, so it is only a start. */
export function startingMemory(n: { deviceMemory?: number } = navigator as { deviceMemory?: number }): number {
  return (n.deviceMemory ?? 8) >= 16 ? 16 : 8;
}

export type PullProgress = { status: string; percent: number | null };

/** Download a model through Ollama, so nobody needs a terminal for it. Rejects on failure or cancel. */
export async function pullModel(
  baseUrl: string, name: string, onProgress: (p: PullProgress) => void,
  opts: { signal?: AbortSignal; fetch?: typeof fetch } = {},
): Promise<void> {
  const res = await (opts.fetch ?? fetch)(`${trimSlash(baseUrl)}/api/pull`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: name, stream: true }), signal: opts.signal,
  });
  if (!res.ok || !res.body) throw new Error(`Ollama could not start the download (${res.status}).`);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let rest = '';
  let finished = false;
  const line = (raw: string) => {
    if (!raw.trim()) return;
    const m = JSON.parse(raw) as { status?: string; error?: string; total?: number; completed?: number };
    if (m.error) throw new Error(m.error);
    if (m.status === 'success') finished = true;
    onProgress({ status: m.status ?? '', percent: m.total ? Math.min(100, Math.floor(((m.completed ?? 0) / m.total) * 100)) : null });
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const lines = (rest + value).split('\n');
    rest = lines.pop() ?? '';
    lines.forEach(line);
  }
  line(rest);
  // A dropped connection ends the stream without an error. Ollama keeps the part it has.
  if (!finished) throw new Error('The download stopped before it finished. Try again and it carries on from there.');
}

export const SAMPLE_TEXT = 'The harbor ferry leaves Pier Nine at six. It carries forty people. Mara is the captain.';

export type ReadingTest = { lines: string[]; seconds: number };

/** Read a short sample exactly the way a source is read. Throws when nothing usable comes back. */
export async function testReading(baseUrl: string, model: string, signal?: AbortSignal): Promise<ReadingTest> {
  const { extractWithOllama } = await import('../integrations/llm/ollama-extract');
  const started = performance.now();
  const triples = await extractWithOllama(SAMPLE_TEXT, 'Harbor note', { model, baseUrl: trimSlash(baseUrl), signal });
  if (!triples.length) throw new Error('The model answered, but found nothing in the sample. Try a larger one.');
  return {
    lines: triples.slice(0, 6).map((t) => `${t.subject} ${t.predicate} ${t.object}`.replace(/[-_]+/g, ' ')),
    seconds: Math.max(1, Math.round((performance.now() - started) / 1000)),
  };
}
