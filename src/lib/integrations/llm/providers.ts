/**
 * Client-side LLM provider abstraction.
 *
 * All calls go directly from the browser to the provider's public API.
 * API keys are stored in IndexedDB and only sent over TLS to their
 * respective provider endpoints — they never touch a backend server.
 */

import { assertAiOn } from '../../ai-setup/ai-switch';
import { DEFAULT_GEMINI_MODEL } from './cloud-models';
import { pickDefaultOllamaModel, NO_OLLAMA_MODEL_MESSAGE } from './model-for-task';

export type ChatMessage = { role: 'user' | 'assistant'; content: string };

// ── Claude (Anthropic) ────────────────────────────────────────────────────────

const CLAUDE_URL = 'https://api.anthropic.com/v1/messages';

/**
 * Claude Opus 5 / 5.5, Sonnet 5 and Fable/Mythos think whenever `thinking` is omitted (Opus 5.5
 * cannot turn it off at all), and thinking tokens count toward `max_tokens` even though their
 * text is not returned. A ceiling sized for a thinking-off reply (512, 1024) is spent on thinking
 * and the reply comes back cut off or empty, so those models get room for both. Older models
 * (the Haiku 4.5 default included) keep the caller's number unchanged.
 */
export function claudeMaxTokens(model: string, replyTokens: number): number {
  return /^claude-(opus-5|sonnet-5|fable|mythos)/.test(model) ? Math.max(replyTokens, 16_000) : replyTokens;
}

/**
 * The reply text of a Messages API response. Reads blocks by `type`, never by position: on
 * thinking models the first block is a `thinking` block. A safety-classifier decline is an HTTP
 * 200 with `stop_reason: "refusal"`, so it is surfaced as an error here rather than as an empty
 * string that a JSON parser downstream reports as "no array found".
 */
export function claudeReplyText(data: { stop_reason?: string; content?: { type: string; text?: string }[] }): string {
  if (data.stop_reason === 'refusal') throw new Error('Claude declined this request (stop_reason: refusal)');
  return (data.content ?? [])
    .filter((b) => b.type === 'text')
    .map((b) => b.text ?? '')
    .join('');
}

export async function chatClaude(
  messages: ChatMessage[],
  system: string,
  apiKey: string,
  model = 'claude-haiku-4-5-20251001',
  maxTokens = 1024,
  signal?: AbortSignal
): Promise<string> {
  assertAiOn();
  const res = await fetch(CLAUDE_URL, {
    method: 'POST',
    signal,
    headers: {
      'content-type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true'
    },
    body: JSON.stringify({
      model,
      max_tokens: claudeMaxTokens(model, maxTokens),
      system,
      messages
    })
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Claude API ${res.status}: ${body.slice(0, 300)}`);
  }
  return claudeReplyText(await res.json());
}

// ── OpenAI ────────────────────────────────────────────────────────────────────

const OPENAI_URL = 'https://api.openai.com/v1/chat/completions';

export async function chatOpenAI(
  messages: ChatMessage[],
  system: string,
  apiKey: string,
  model = 'gpt-4o-mini',
  maxTokens = 1024,
  signal?: AbortSignal
): Promise<string> {
  assertAiOn();
  const res = await fetch(OPENAI_URL, {
    method: 'POST',
    signal,
    headers: {
      'content-type': 'application/json',
      'authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      messages: [{ role: 'system', content: system }, ...messages]
    })
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`OpenAI API ${res.status}: ${body.slice(0, 300)}`);
  }
  const data = await res.json();
  return data.choices?.[0]?.message?.content ?? '';
}

// ── Ollama (local) ────────────────────────────────────────────────────────────

/**
 * Shared network layer for both Ollama endpoints (`/v1/chat/completions` and
 * `/api/chat`). Interprets fetch-level failures (CORS blocked, connection
 * refused, offline) into actionable error messages, then leaves HTTP-status
 * and body handling to the caller since the two endpoints shape errors
 * differently.
 */
async function ollamaFetch(
  url: string,
  body: unknown,
  baseUrl: string,
  signal?: AbortSignal
): Promise<Response> {
  assertAiOn();
  try {
    return await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal
    });
  } catch (e) {
    // A user-cancelled request is not a network fault. Without this, aborting extraction would
    // surface "Cannot reach Ollama — start it with OLLAMA_ORIGINS=…", sending someone to debug a
    // server that is running fine.
    if (e instanceof Error && e.name === 'AbortError') throw e;
    // Network errors (CORS blocked, connection refused, offline)
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.includes('NetworkError') || msg.includes('Failed to fetch') || msg.includes('Load failed')) {
      const origin = typeof globalThis.location !== 'undefined' ? globalThis.location.origin : '';
      const isRemote = origin && !origin.includes('localhost') && !origin.includes('127.0.0.1');
      const isLocalUrl = baseUrl.includes('localhost') || baseUrl.includes('127.0.0.1');

      // Most common mobile mistake: app accessed via LAN IP but Ollama URL still points to localhost
      if (isRemote && isLocalUrl) {
        const host = new URL(origin).hostname;
        throw new Error(
          `Ollama URL is "${baseUrl}" but you're accessing this app from ${origin}. ` +
          `"localhost" means this device — your phone can't reach the desktop's Ollama that way. ` +
          `Change the Ollama URL in Settings to http://${host}:11434`
        );
      }

      throw new Error(
        `Cannot reach Ollama at ${baseUrl}. ` +
        `Either Ollama is not running, or CORS is blocking the request. ` +
        `Start Ollama with: OLLAMA_ORIGINS="${origin}" ollama serve`
      );
    }
    throw e;
  }
}

/**
 * SIZE THE CONTEXT TO THE PROMPT, because the server default is sized for the worst case.
 *
 * Measured 2026-09-04 on a 2x RTX 3090 box (48GB): `ollama ps` reported
 * `qwen3:32b · 25 GB · 100% CPU · context 32768` with both GPUs at 0-8% and load average 145.
 * The weights are 20GB and fit a single 24GB card fine — it was the KV CACHE that pushed the
 * working set past the card, and Ollama then fell back to CPU ENTIRELY rather than partially.
 * The host sets OLLAMA_CONTEXT_LENGTH=32768, so every request inherited a 32K window whether it
 * needed one or not; extraction of a dictated note needs a small fraction of that.
 *
 * A per-request `num_ctx` overrides the server default, so this makes the window follow the actual
 * prompt instead of the server's maximum. The failure it prevents is not "slower" — it is a silent
 * 20x slowdown with no error, on hardware that looks idle while the CPU melts.
 *
 * Deliberately generous headroom (25%) and a 4K floor: a context that is too SMALL silently
 * truncates the source text, which loses facts and would look exactly like a model getting worse.
 */
export function contextWindowFor(promptChars: number, maxTokens: number): number {
  // ~3.6 chars per token is conservative for English prose; under-estimating tokens here would
  // under-size the window, so the divisor errs small on purpose.
  const promptTokens = Math.ceil(promptChars / 3.6);
  const needed = Math.ceil((promptTokens + maxTokens) * 1.25);
  const POWERS = [4096, 8192, 16384, 32768, 65536];
  return POWERS.find((p) => p >= needed) ?? POWERS[POWERS.length - 1];
}

/** Total characters a request will send, system prompt included. */
function promptSize(messages: ChatMessage[], system: string): number {
  return system.length + messages.reduce((n, m) => n + m.content.length, 0);
}

/**
 * No chosen model and none resolved by the caller: ask the server what it has (cheap, one
 * /api/tags call) and use the best installed one. Throws the actionable "pull a model" message
 * rather than sending a request that would 404. A name that was passed is returned untouched.
 */
export async function resolveOllamaModelOrThrow(model: string | undefined, baseUrl: string): Promise<string> {
  if (model && model.trim()) return model;
  // Not listOllamaModels: it answers [] for a server that is down, and "pull a model" is the
  // wrong fix for that. Unreachable and nothing-installed get different messages.
  let installed: string[];
  try {
    const res = await fetch(`${baseUrl}/api/tags`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    installed = (data.models ?? []).map((m: { name: string }) => m.name);
  } catch {
    throw new Error(`Ollama is not reachable at ${baseUrl} — start it with \`ollama serve\`, or check the address in Settings → Ollama.`);
  }
  const picked = pickDefaultOllamaModel(installed);
  if (!picked) throw new Error(NO_OLLAMA_MODEL_MESSAGE);
  return picked;
}

/** Calls a locally running Ollama instance via its OpenAI-compatible chat endpoint. */
export async function chatOllama(
  messages: ChatMessage[],
  system: string,
  model: string | undefined = undefined,
  baseUrl = 'http://localhost:11434',
  maxTokens = 1024,
  signal?: AbortSignal
): Promise<string> {
  const url = `${baseUrl}/v1/chat/completions`;
  model = await resolveOllamaModelOrThrow(model, baseUrl);
  const res = await ollamaFetch(url, {
    model,
    max_tokens: maxTokens,
    messages: [{ role: 'system', content: system }, ...messages]
  }, baseUrl, signal);
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Ollama ${res.status}: ${body.slice(0, 300)} — is Ollama running at ${baseUrl}?`);
  }
  const data = await res.json();
  return data.choices?.[0]?.message?.content ?? '';
}

/**
 * Calls a locally running Ollama instance via its native `/api/chat` endpoint
 * with the `format` parameter set to a JSON Schema, constraining decoding so
 * the model can only emit tokens that keep the output schema-valid (Ollama
 * converts the schema to a GBNF grammar under the hood, same as llama.cpp's
 * `--json-schema`). This is the schema-constrained counterpart to
 * `chatOllama` — used for structured extraction, not for plain chat.
 *
 * `think: false` disables reasoning on hybrid-thinking models (Qwen3,
 * gpt-oss, …). Without it, those models spend the entire token budget on a
 * hidden `<think>` block and return empty `message.content` — measured
 * empirically against qwen3:4b, which produced 0 usable output at
 * `num_predict: 2048` with thinking on, vs. correct schema-valid JSON in
 * under a second with it off. Ignored (harmlessly) by non-thinking models
 * and older Ollama builds that don't recognize the field.
 */
export async function chatOllamaStructured(
  messages: ChatMessage[],
  system: string,
  schema: Record<string, unknown>,
  model: string | undefined = undefined,
  baseUrl = 'http://localhost:11434',
  maxTokens = 1024,
  signal?: AbortSignal
): Promise<string> {
  const url = `${baseUrl}/api/chat`;
  model = await resolveOllamaModelOrThrow(model, baseUrl);
  const res = await ollamaFetch(url, {
    model,
    stream: false,
    think: false,
    format: schema,
    options: {
      num_predict: maxTokens,
      num_ctx: contextWindowFor(promptSize(messages, system), maxTokens)
    },
    messages: [{ role: 'system', content: system }, ...messages]
  }, baseUrl, signal);
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Ollama ${res.status}: ${body.slice(0, 300)} — is Ollama running at ${baseUrl}?`);
  }
  const data = await res.json();
  return data.message?.content ?? '';
}

/** List models available on a running Ollama instance. Returns [] on error. */
export async function listOllamaModels(baseUrl = 'http://localhost:11434'): Promise<string[]> {
  try {
    const res = await fetch(`${baseUrl}/api/tags`);
    if (!res.ok) return [];
    const data = await res.json();
    return (data.models ?? []).map((m: { name: string }) => m.name);
  } catch {
    return [];
  }
}

// ── OpenRouter ────────────────────────────────────────────────────────────────

/**
 * OpenRouter.ai — unified API with access to many models, some free.
 * Uses the OpenAI-compatible endpoint. Free models include Llama 3, Mistral, etc.
 * Keys are free at openrouter.ai/keys.
 */
export async function chatOpenRouter(
  messages: ChatMessage[],
  system: string,
  apiKey: string,
  model = 'meta-llama/llama-3.2-3b-instruct:free',
  maxTokens = 1024,
  signal?: AbortSignal
): Promise<string> {
  assertAiOn();
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    signal,
    headers: {
      'content-type': 'application/json',
      'authorization': `Bearer ${apiKey}`,
      'http-referer': typeof window !== 'undefined' ? window.location.origin : 'https://reckons.ai',
    },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      messages: [{ role: 'system', content: system }, ...messages],
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`OpenRouter ${res.status}: ${body.slice(0, 300)}`);
  }
  const data = await res.json();
  return data.choices?.[0]?.message?.content ?? '';
}

// ── Reckons.AI Cloud Workers ──────────────────────────────────────────────────

/**
 * Reckons.AI Cloud Workers — managed AI inference running on Cloudflare Workers AI.
 * Uses the OpenAI-compatible chat completions format.
 * API keys are provisioned via reckons.ai (Stripe-managed subscription).
 */
export async function chatReckons(
  messages: ChatMessage[],
  system: string,
  apiKey: string,
  baseUrl = 'https://api.reckons.ai',
  model = '@cf/meta/llama-3.1-8b-instruct',
  maxTokens = 1024,
  signal?: AbortSignal
): Promise<string> {
  assertAiOn();
  const url = `${baseUrl.replace(/\/$/, '')}/v1/chat/completions`;
  const res = await fetch(url, {
    method: 'POST',
    signal,
    headers: {
      'content-type': 'application/json',
      'authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      messages: [{ role: 'system', content: system }, ...messages]
    })
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Reckons Cloud ${res.status}: ${body.slice(0, 300)}`);
  }
  const data = await res.json();
  return data.choices?.[0]?.message?.content ?? '';
}

// ── Chrome Built-in AI (Gemini Nano) ─────────────────────────────────────────

type ChromeAvailability = 'unavailable' | 'downloadable' | 'downloading' | 'available';
type ChromeLanguageModel = {
  availability(options?: object): Promise<ChromeAvailability>;
  create(options?: object): Promise<{ prompt(input: string, options?: object): Promise<string>; destroy(): void }>;
};
const chromeModel = () => (globalThis as { LanguageModel?: ChromeLanguageModel }).LanguageModel;

/** Whether this browser has its own model. 'unavailable' covers other browsers and computers too small for it. */
export async function chromeAIAvailability(): Promise<ChromeAvailability> {
  try { return (await chromeModel()?.availability()) ?? 'unavailable'; } catch { return 'unavailable'; }
}

/**
 * Have Chrome load its model, downloading it if needed. Call it straight from a click: Chrome refuses
 * to start the download otherwise. `onProgress` gets 0 to 1 while a download runs.
 */
export async function prepareChromeAI(onProgress: (loaded: number) => void): Promise<void> {
  const model = chromeModel();
  if (!model) throw new Error('This browser has no built-in AI.');
  const session = await model.create({
    monitor: (m: EventTarget) => m.addEventListener('downloadprogress', (e) => onProgress((e as Event & { loaded: number }).loaded)),
  });
  session.destroy();
}

/**
 * Chrome's built-in model, through the Prompt API: on ordinary pages since Chrome 148 on a desktop
 * computer (developer.chrome.com/docs/ai/prompt-api, read 2026-12-29). No key, and the text stays on
 * the device. Chrome downloads the model itself, once, and only right after a click.
 *
 * It takes no output limit. A schema keeps the reply to the shape asked for; the prompt already
 * describes that shape, so the schema is not sent a second time as text.
 */
export async function chatChromeAI(
  messages: ChatMessage[],
  system: string,
  _maxTokens = 1024,
  schema?: Record<string, unknown>,
): Promise<string> {
  assertAiOn();
  const model = chromeModel();
  if (!model || (await chromeAIAvailability()) === 'unavailable') {
    throw new Error('Chrome’s built-in AI is not available here. It needs desktop Chrome 148 or newer, 22 GB free on the disk, and either 16 GB of memory or a graphics card with more than 4 GB.');
  }
  const session = await model.create({ initialPrompts: [{ role: 'system', content: system }] });
  try {
    const userText = messages.filter((m) => m.role === 'user').map((m) => m.content).join('\n');
    return await session.prompt(userText, schema ? { responseConstraint: schema, omitResponseConstraintInput: true } : undefined);
  } finally {
    session.destroy();
  }
}

// ── Gemini (Google) ───────────────────────────────────────────────────────────

export async function chatGemini(
  messages: ChatMessage[],
  system: string,
  apiKey: string,
  model = DEFAULT_GEMINI_MODEL,
  maxTokens = 1024,
  signal?: AbortSignal
): Promise<string> {
  assertAiOn();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  // Gemini uses alternating user/model roles; inject system as first user turn
  const contents = messages.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }]
  }));

  const body: Record<string, unknown> = {
    contents,
    generationConfig: { maxOutputTokens: maxTokens }
  };
  if (system) {
    body.systemInstruction = { parts: [{ text: system }] };
  }

  const res = await fetch(url, {
    method: 'POST',
    signal,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!res.ok) {
    const b = await res.text().catch(() => '');
    throw new Error(`Gemini API ${res.status}: ${b.slice(0, 300)}`);
  }
  const data = await res.json();
  return data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
}
