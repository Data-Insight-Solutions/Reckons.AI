/**
 * THE TWO WAYS TO LOOK FOR SOMETHING OPTIONAL (F334.4): what it is for, and who provides it.
 *
 * MATT, 2026-12-29: "filter-able multitudes of providers and features. There will be some duplication
 * of settings if split by those two facets, but we need some text search and filtering options for
 * settings, not a bunch of lengthy tabs". The settings page and the plugin gallery both filter with
 * this file, so the same words find the same things in both. Pure functions and data.
 */
export const FEATURES = {
  read: 'Adding sources',
  arrivals: 'Keeping up to date',
  tidy: 'Tidying and review',
  check: 'Checking facts',
  decide: 'Decisions',
  shelly: 'Shelly and voice',
  ai: 'AI and its models',
  look: 'How it looks',
  show: 'Pictures, 3D and cameras',
  sound: 'Music and voice',
  backup: 'Backup and sync',
  share: 'Sharing and publishing',
  device: 'This device and others',
} as const;
export type FeatureKey = keyof typeof FEATURES;

/**
 * What a part can help make (F58.14). MATT, 2026-12-30: "plugin gallery and settings plugins should have filters for asset
 * type". The keys are those of the makers in outputs/kinds.ts, so a type in the pick list and the filter are the same thing.
 */
export const MAKES = {
  picture: 'Pictures',
  model: '3D models',
  video: 'Videos',
  music: 'Music',
  voice: 'Spoken text',
  book: 'Picture books',
  game: 'Games',
  meme: 'Memes',
  pdf: 'PDFs',
} as const;
export type MakeKey = keyof typeof MAKES;

export const PROVIDERS = {
  builtin: 'Built in',
  ollama: 'Ollama',
  browser: 'Models in this browser',
  anthropic: 'Anthropic (Claude)',
  openai: 'OpenAI',
  google: 'Google',
  openrouter: 'OpenRouter',
  reckons: 'Reckons.AI cloud',
  firecrawl: 'Firecrawl',
  github: 'GitHub',
  go2rtc: 'go2rtc',
  hume: 'Hume',
  indico: 'Indico',
  jina: 'Jina',
  meshtastic: 'Meshtastic',
  meshy: 'Meshy',
  mistral: 'Mistral',
  n8n: 'n8n',
  polyhaven: 'Poly Haven',
  searxng: 'SearXNG',
  sketchfab: 'Sketchfab',
  tavily: 'Tavily',
  freelibraries: 'Other free libraries',
  shops: 'Fab, CGTrader, TurboSquid',
} as const;
export type ProviderKey = keyof typeof PROVIDERS;

/** The company behind each AI model provider. Gemini and Chrome's AI are both Google. */
const MODEL_COMPANY: Record<string, ProviderKey> = {
  ollama: 'ollama', wasm: 'browser', 'chrome-ai': 'google', claude: 'anthropic', openai: 'openai',
  gemini: 'google', openrouter: 'openrouter', reckons: 'reckons',
};
export const companyOf = (modelProviderId: string | null | undefined): ProviderKey[] => {
  const key = modelProviderId ? MODEL_COMPANY[modelProviderId] : undefined;
  return key ? [key] : [];
};

export type Faceted = {
  id: string;
  name: string;
  summary: string;
  features: FeatureKey[];
  providers: ProviderKey[];
  makes?: MakeKey[];
  /** Other words a person might type, including the names of the controls inside. */
  words?: string[];
  /** It has what it needs and is in use here. */
  setUp?: boolean;
};
export type FacetFilter = { text?: string; feature?: FeatureKey; provider?: ProviderKey; make?: MakeKey; setUp?: boolean };

const has = (part: string, word: string) => part.toLowerCase().includes(word);

/**
 * What the filter keeps. Every typed word must be found somewhere: in the name, the summary, the
 * extra words, or the names of its features and providers. A word in the name puts it first;
 * otherwise the order of `list` stays.
 */
export function filterFacets<T extends Faceted>(list: readonly T[], f: FacetFilter): T[] {
  const words = (f.text ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const kept = list.filter((e) => {
    if (f.feature && !e.features.includes(f.feature)) return false;
    if (f.provider && !e.providers.includes(f.provider)) return false;
    if (f.make && !e.makes?.includes(f.make)) return false;
    if (f.setUp && !e.setUp) return false;
    const parts = [e.name, e.summary, ...(e.words ?? []), ...e.features.map((k) => FEATURES[k]), ...e.providers.map((k) => PROVIDERS[k]), ...(e.makes ?? []).map((k) => MAKES[k])];
    return words.every((w) => parts.some((p) => has(p, w)));
  });
  if (!words.length) return kept;
  const inName = (e: T) => words.filter((w) => has(e.name, w)).length;
  return kept.map((e, i) => ({ e, i, n: inName(e) })).sort((a, b) => b.n - a.n || a.i - b.i).map((x) => x.e);
}

export type FacetKind = 'feature' | 'provider';
export type FacetGroup<T> = { key: FeatureKey | ProviderKey; label: string; items: T[] };

/** One group per feature or provider, in the order above. An entry with two of them is in both groups. */
export function groupFacets<T extends Faceted>(list: readonly T[], by: FacetKind): FacetGroup<T>[] {
  const labels: Record<string, string> = by === 'feature' ? FEATURES : PROVIDERS;
  return Object.entries(labels)
    .map(([key, label]) => ({
      key: key as FeatureKey | ProviderKey, label,
      items: list.filter((e) => ((by === 'feature' ? e.features : e.providers) as string[]).includes(key)),
    }))
    .filter((g) => g.items.length > 0);
}

export const isFeature = (v: string | null | undefined): v is FeatureKey => !!v && Object.hasOwn(FEATURES, v);
export const isMake = (v: string | null | undefined): v is MakeKey => !!v && Object.hasOwn(MAKES, v);
export const isProvider = (v: string | null | undefined): v is ProviderKey => !!v && Object.hasOwn(PROVIDERS, v);
