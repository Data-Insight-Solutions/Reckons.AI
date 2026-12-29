/**
 * WHO MAKES EACH MODEL, WHERE IT RUNS AND WHERE YOUR TEXT GOES (F334.2).
 *
 * MATT, 2026-12-29: "clear transparent sourcing of the AI models". Each entry says only what can be
 * checked: the maker, where the text is sent, how it is paid for, the license, and links to the
 * provider's OWN pages for what it does with the text. Its terms can change without us, so they are
 * linked, never summarized. Links and licenses checked 2026-12-29.
 */
import type { SettingsRecord } from '../storage/db';
import type { Backend } from './ai-features';

export type ProviderId = Exclude<Backend, 'mock' | 'manual'>;
type TextField = { [K in keyof SettingsRecord]-?: NonNullable<SettingsRecord[K]> extends string ? K : never }[keyof SettingsRecord];

export type ModelProvider = {
  id: ProviderId;
  name: string;
  /** One line for a list. */
  summary: string;
  locality: 'this-device' | 'cloud';
  /** Who trained the model, as far as the provider says. */
  maker: string;
  /** Where the text goes. */
  goes: string;
  cost: string;
  license: string;
  /** What must be there first: shown as a warning until it is. */
  needs: string;
  /** What it is good or bad at. Only what was measured or is plainly so. */
  note?: string;
  links: { label: string; href: string }[];
  keyField?: TextField;
  keyPlaceholder?: string;
  modelField?: TextField;
};

export const MODEL_PROVIDERS: readonly ModelProvider[] = [
  {
    id: 'ollama', name: 'Ollama', summary: 'Runs free AI models on your own computer, or on another one of yours.',
    locality: 'this-device',
    maker: 'Each model has its own maker. They are listed in its settings once Ollama answers.',
    goes: 'To the address in its settings. With localhost that is this computer, and nothing leaves it.',
    cost: 'Free.', license: 'Ollama itself is MIT. Each model has its own license, shown next to it.',
    needs: 'The Ollama program, and one model of 1 GB or more.',
    links: [{ label: 'Models it can run', href: 'https://ollama.com/library' }],
    modelField: 'ollamaModel',
  },
  {
    id: 'chrome-ai', name: 'Chrome’s built-in AI', summary: 'The AI that comes with Chrome. It stays on this computer.',
    locality: 'this-device',
    maker: 'Google (Gemini Nano).', goes: 'Nowhere. Chrome runs it on this device.',
    cost: 'Free.', license: 'Google’s terms. The model is not open.',
    needs: 'Chrome 148 or newer on a computer, 22 GB free on the disk, and 16 GB of memory or a graphics card with more than 4 GB. Chrome downloads the model itself.',
    links: [{ label: 'About it', href: 'https://developer.chrome.com/docs/ai/built-in' }],
  },
  {
    id: 'wasm', name: 'Small AI in this browser', summary: 'A small AI that runs in this page, with no other program.',
    locality: 'this-device',
    maker: 'Alibaba (Qwen2.5) or Hugging Face (SmolLM2), whichever you pick.',
    goes: 'Nowhere. It runs in this page. The model files come from huggingface.co.',
    cost: 'Free.', license: 'Apache 2.0, both.',
    needs: 'A download of 135 MB to 1.7 GB, once. You are asked first.',
    note: 'It misses a lot. Use it to try things out, not to read something that matters.',
    links: [
      { label: 'Qwen2.5 0.5B', href: 'https://huggingface.co/onnx-community/Qwen2.5-0.5B-Instruct' },
      { label: 'SmolLM2 360M', href: 'https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct' },
    ],
    modelField: 'wasmModel',
  },
  {
    id: 'claude', name: 'Claude', summary: 'Anthropic’s AI, over the internet with your own key.',
    locality: 'cloud', maker: 'Anthropic.', goes: 'To Anthropic, over the internet, with your key.',
    cost: 'Paid by use. A Claude subscription does not include it.', license: 'Closed. You use it, you cannot run it yourself.',
    needs: 'An Anthropic account and an API key.',
    links: [
      { label: 'Get a key', href: 'https://platform.claude.com/settings/keys' },
      { label: 'What it does with your text', href: 'https://privacy.claude.com' },
      { label: 'Terms', href: 'https://www.anthropic.com/legal/commercial-terms' },
    ],
    keyField: 'claudeApiKey', keyPlaceholder: 'sk-ant-…', modelField: 'claudeModel',
  },
  {
    id: 'openai', name: 'OpenAI', summary: 'The company behind ChatGPT, over the internet with your own key.',
    locality: 'cloud', maker: 'OpenAI.', goes: 'To OpenAI, over the internet, with your key.',
    cost: 'Paid by use. A ChatGPT subscription does not include it.', license: 'Closed. You use it, you cannot run it yourself.',
    needs: 'An OpenAI account and an API key.',
    links: [
      { label: 'Get a key', href: 'https://platform.openai.com/api-keys' },
      { label: 'What it does with your text', href: 'https://developers.openai.com/api/docs/guides/your-data' },
    ],
    keyField: 'openaiApiKey', keyPlaceholder: 'sk-…', modelField: 'openaiModel',
  },
  {
    id: 'gemini', name: 'Gemini', summary: 'Google’s AI, over the internet with your own key.',
    locality: 'cloud', maker: 'Google.', goes: 'To Google, over the internet, with your key.',
    cost: 'Has a free level and a paid one. Their terms for your text differ, so read them first.', license: 'Closed. You use it, you cannot run it yourself.',
    needs: 'A Google account and an API key.',
    links: [
      { label: 'Get a key', href: 'https://aistudio.google.com/apikey' },
      { label: 'What it does with your text', href: 'https://ai.google.dev/gemini-api/terms' },
    ],
    keyField: 'geminiApiKey', keyPlaceholder: 'AIza…', modelField: 'geminiModel',
  },
  {
    id: 'openrouter', name: 'OpenRouter', summary: 'One key for the models of many companies.',
    locality: 'cloud', maker: 'Many. The first part of the model’s name is its maker.',
    goes: 'To OpenRouter, which passes it on to whichever company runs that model.',
    cost: 'Paid by use. Models ending in “:free” cost nothing.', license: 'Depends on the model.',
    needs: 'An OpenRouter account and a key.',
    links: [
      { label: 'Get a key', href: 'https://openrouter.ai/keys' },
      { label: 'What it does with your text', href: 'https://openrouter.ai/docs/guides/privacy/data-collection' },
      { label: 'Privacy', href: 'https://openrouter.ai/privacy' },
    ],
    keyField: 'openrouterApiKey', keyPlaceholder: 'sk-or-…', modelField: 'openrouterModel',
  },
  {
    id: 'reckons', name: 'Reckons.AI cloud', summary: 'Our own server, for people who have a key from us.',
    locality: 'cloud', maker: 'Meta (Llama), unless you name another model.',
    goes: 'To our server at Cloudflare, which runs the model there.',
    cost: 'Needs a key from us. There is no public sign-up yet.', license: 'The model’s own.',
    needs: 'A Reckons.AI key.',
    links: [{ label: 'What Cloudflare does with your text', href: 'https://developers.cloudflare.com/workers-ai/platform/data-usage/' }],
    keyField: 'reckonsApiKey', keyPlaceholder: 'rck-…', modelField: 'reckonsModel',
  },
];

export const modelProvider = (id: string | null | undefined): ModelProvider | undefined => MODEL_PROVIDERS.find((p) => p.id === id);

/** Whether it has what it needs, as far as the settings can tell. A saved key can still be wrong. */
export const providerHasKey = (p: ModelProvider, s: SettingsRecord): boolean => !p.keyField || !!String(s[p.keyField] ?? '').trim();

/** Models offered for the in-browser reader. Sizes are of the download. */
export const BROWSER_MODELS = [
  { id: 'HuggingFaceTB/SmolLM2-135M-Instruct', name: 'SmolLM2 135M', maker: 'Hugging Face', size: '135 MB', note: 'Quick to download. Simple chat only.' },
  { id: 'HuggingFaceTB/SmolLM2-360M-Instruct', name: 'SmolLM2 360M', maker: 'Hugging Face', size: '360 MB', note: 'Light. Reads poorly.' },
  { id: 'onnx-community/Qwen2.5-0.5B-Instruct', name: 'Qwen2.5 0.5B', maker: 'Alibaba', size: '500 MB', note: 'The usual choice.' },
  { id: 'onnx-community/Qwen2.5-1.5B-Instruct', name: 'Qwen2.5 1.5B', maker: 'Alibaba', size: '1.5 GB', note: 'Reads better. Needs 4 GB of free memory.' },
  { id: 'HuggingFaceTB/SmolLM2-1.7B-Instruct', name: 'SmolLM2 1.7B', maker: 'Hugging Face', size: '1.7 GB', note: 'Slow, and may stop the browser tab.' },
] as const;

/** Sources and analyses in this space by the model that worked on them, most first. */
export function modelUse(sources: readonly { extractionBackend?: string; extractionModel?: string; analysisProvider?: string; analysisModel?: string }[]) {
  const count = new Map<string, { provider: string; model: string; sources: number }>();
  for (const s of sources) {
    const provider = s.extractionBackend ?? s.analysisProvider;
    if (!provider || provider === 'manual') continue;
    const model = s.extractionModel ?? s.analysisModel ?? 'model not recorded';
    const key = `${provider}\n${model}`;
    const row = count.get(key) ?? { provider, model, sources: 0 };
    row.sources += 1;
    count.set(key, row);
  }
  return [...count.values()].sort((a, b) => b.sources - a.sources || a.model.localeCompare(b.model));
}
