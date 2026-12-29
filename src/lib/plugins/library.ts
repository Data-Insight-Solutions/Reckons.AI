/**
 * The plugin library (F296, F334). A plugin is anything the core can do without: it says what it is
 * for, where it runs, what it sends, and what it NEEDS before it works. The needs are shown on its
 * card before anyone turns it on (Matt, 2026-12-29: "The plugin should have clear warnings on any
 * additional dependencies"). The AI jobs are plugins too; they carry their own reasons in
 * ai-features.ts, and gallery.ts puts them all in one list.
 *
 * Pure TypeScript, no Svelte: the list is data, so a unit test can check them
 * without a browser. Matt, 2026-12-09: for the two-document compare, "the plugin is required" —
 * it ships only as a plugin in this library, never as a loose form on a page of its own.
 */
import type { FeatureKey, ProviderKey } from './facets';

export type PluginKind = 'read' | 'connect' | 'publish' | 'check' | 'make';
export type PluginLocality = 'this-device' | 'local-network' | 'cloud';

export type PluginId =
  | 'two-source-compare' | 'browser-ai' | 'read-pdf' | 'read-photos' | 'web-pages' | 'mistral' | 'github'
  | 'google' | 'indico' | 'n8n' | 'cameras' | 'mesh-radio' | 'phone' | 'triple-check' | 'tavily' | 'publishing'
  | 'voice' | '3d-scans' | 'games' | 'meshy' | 'device-services';

/** Something a person must have, install, download or pay for. */
export type PluginNeed = {
  kind: 'download' | 'program' | 'account' | 'hardware';
  text: string;
};

export interface PluginDef {
  id: PluginId;
  name: string;
  kind: PluginKind;
  locality: PluginLocality;
  /** What it is for and who provides it: the two filters it is found by (facets.ts). */
  features: FeatureKey[];
  providers: ProviderKey[];
  /** Extra words the filter should find it by. */
  purposes: string[];
  summary: string;
  /** What leaves this device, and to whom. Required for anything that is not on this device. */
  sends?: string;
  needs?: PluginNeed[];
  /** Where it is set up. */
  settingsHref?: string;
  /** The panel the library opens in place for this plugin. */
  panel?: 'two-source-compare';
  /** The integration (device/integrations.ts) which says whether it is set up. */
  integration?: string;
}

export const KIND_LABELS: Record<PluginKind, string> = {
  read: 'Read more kinds of source', connect: 'Connect', check: 'Check', make: 'Make and show', publish: 'Publish',
};
export const LOCALITY_LABELS: Record<PluginLocality, string> = {
  'this-device': 'on this device', 'local-network': 'on your own network', cloud: 'on the internet',
};

export const PLUGINS: readonly PluginDef[] = [
  {
    id: 'read-pdf', name: 'PDF files', kind: 'read', locality: 'this-device', purposes: ['document'],
    features: ['read'], providers: ['builtin'],
    summary: 'Gets the text out of a PDF. It loads the first time you add one.',
  },
  {
    id: 'read-photos', name: 'Photos and scans', kind: 'read', locality: 'this-device', purposes: ['ocr', 'image', 'document'],
    features: ['read'], providers: ['builtin'],
    summary: 'Reads printed words in a picture. It loads the first time you add one.',
    needs: [{ kind: 'download', text: 'Downloads its reading engine and one language the first time.' }],
  },
  {
    id: 'web-pages', name: 'Web pages', kind: 'read', locality: 'cloud', purposes: ['url', 'link', 'firecrawl', 'jina'],
    features: ['read', 'arrivals'], providers: ['jina', 'firecrawl'],
    summary: 'Fetches a page from its address. Without a key it goes through Jina Reader; with a Firecrawl key it uses Firecrawl, which also handles pages that build themselves with scripts.',
    sends: 'The address of the page, to Jina or to Firecrawl.',
    needs: [{ kind: 'account', text: 'Firecrawl needs an account and a key. Jina Reader needs neither.' }],
    settingsHref: '/settings#s-firecrawl',
  },
  {
    id: 'mistral', name: 'Mistral document reading', kind: 'read', locality: 'cloud', purposes: ['ocr', 'pdf', 'document'],
    features: ['read'], providers: ['mistral'],
    summary: 'Reads hard scans, tables and handwriting better than the on-device reader.',
    sends: 'The whole PDF or picture, to Mistral.',
    needs: [{ kind: 'account', text: 'Needs a paid Mistral account and a key.' }],
    settingsHref: '/settings#s-mistral', integration: 'mistral',
  },
  {
    id: 'github', name: 'GitHub', kind: 'read', locality: 'cloud', purposes: ['code', 'repository'],
    features: ['read', 'arrivals'], providers: ['github'],
    summary: 'Adds a code repository as a source. Public ones work without a token.',
    sends: 'The repository name, and your token if you add one, to GitHub.',
    needs: [{ kind: 'account', text: 'Private repositories need a GitHub access token.' }],
    settingsHref: '/settings#s-github', integration: 'github',
  },
  {
    id: 'google', name: 'Google Drive and Calendar', kind: 'connect', locality: 'cloud', purposes: ['sync', 'calendar', 'files'],
    features: ['read', 'arrivals', 'backup'], providers: ['google'],
    summary: 'Adds files and events from your Google account, and can keep a copy of a space in Drive.',
    sends: 'What you choose to copy there, to your own Google account.',
    needs: [{ kind: 'account', text: 'Needs a Google Cloud project of your own, for its client ID.' }],
    settingsHref: '/settings#s-google', integration: 'google',
  },
  {
    id: 'indico', name: 'Indico events', kind: 'connect', locality: 'cloud', purposes: ['calendar', 'events'],
    features: ['read', 'arrivals'], providers: ['indico'],
    summary: 'Adds events from an Indico server.',
    sends: 'Your request, and a token if the events are protected, to that server.',
    settingsHref: '/settings#s-indico', integration: 'indico',
  },
  {
    id: 'n8n', name: 'n8n automation', kind: 'connect', locality: 'local-network', purposes: ['currents', 'streams', 'automation'],
    features: ['arrivals'], providers: ['n8n'],
    summary: 'Brings new arrivals in by themselves, on a schedule you run.',
    sends: 'This space’s ID and the streams you set up, to your own n8n server.',
    needs: [{ kind: 'program', text: 'Needs an n8n server that you run, with the matching workflows on it.' }],
    settingsHref: '/settings#s-n8n', integration: 'n8n',
  },
  {
    id: 'cameras', name: 'Cameras', kind: 'connect', locality: 'local-network', purposes: ['go2rtc', 'video'],
    features: ['show'], providers: ['go2rtc'],
    summary: 'Shows your own cameras inside a space.',
    sends: 'Nothing. The picture goes from your camera program to this browser.',
    needs: [{ kind: 'program', text: 'Needs go2rtc running on this computer.' }],
    settingsHref: '/settings#s-go2rtc',
  },
  {
    id: 'mesh-radio', name: 'Mesh radio', kind: 'connect', locality: 'local-network', purposes: ['meshtastic', 'lora', 'off-grid', 'messages', 'text'],
    features: ['device', 'arrivals'], providers: ['meshtastic'],
    summary: 'Short texts over a Meshtastic radio on a USB cable, with no internet. You can save what arrives as a note.',
    sends: 'Only what you type and send, by radio, to whoever has the same channel and is in range.',
    needs: [
      { kind: 'hardware', text: 'Needs a Meshtastic radio with its region already set, and a USB cable that carries data.' },
      { kind: 'program', text: 'Works in Chrome or Edge on a computer. Other browsers cannot use USB radios.' },
    ],
    settingsHref: '/mesh',
  },
  {
    id: 'phone', name: 'Open on a phone', kind: 'connect', locality: 'local-network', purposes: ['mobile', 'qr', 'tablet'],
    features: ['device', 'share'], providers: ['builtin'],
    summary: 'Shows a code that opens this space on a phone on the same network.',
    sends: 'This space, to the phone that scans the code. Whoever has the code can read and change it.',
    needs: [{ kind: 'program', text: 'Works only when you run Reckons.AI on your own computer, with its firewall open to your network.' }],
    settingsHref: '/settings#s-mobile',
  },
  {
    id: 'two-source-compare', name: 'Two-document compare', kind: 'check', locality: 'this-device', purposes: ['compare'],
    features: ['check'], providers: ['builtin'],
    summary: 'Read two web pages or two PDFs and compare what each says: only in one, in both, or where they disagree.',
    needs: [{ kind: 'program', text: 'Uses “Simplify sources”, so an AI must be set up.' }],
    panel: 'two-source-compare',
  },
  {
    id: 'triple-check', name: 'Triple Check', kind: 'check', locality: 'this-device', purposes: ['facts'],
    features: ['check'], providers: ['builtin', 'searxng', 'ollama'],
    summary: 'Checks each statement you add against the statements you already keep, and, if you allow it, against the internet.',
    settingsHref: '/settings#triple-check',
  },
  {
    id: 'tavily', name: 'Tavily web search', kind: 'check', locality: 'cloud', purposes: ['search', 'enrich'],
    features: ['check', 'tidy'], providers: ['tavily'],
    summary: 'Looks up missing facts on the web when you ask for suggestions.',
    sends: 'Search words made from your statements, to Tavily.',
    needs: [{ kind: 'account', text: 'Needs a Tavily account and a key.' }],
    settingsHref: '/settings#s-tavily', integration: 'tavily',
  },
  {
    id: 'browser-ai', name: 'AI inside this browser', kind: 'make', locality: 'this-device', purposes: ['model', 'dictation', 'whisper', 'wasm'],
    features: ['ai', 'read', 'shelly'], providers: ['browser'],
    summary: 'The engine behind matching names, dictation and the small reader that need no other program.',
    needs: [{ kind: 'download', text: 'Each model is downloaded once, after asking: 33 MB to match names, about 42 MB for dictation, about 500 MB for the small reader.' }],
    settingsHref: '/settings#s-wasm',
  },
  {
    id: 'voice', name: 'Shelly’s voice', kind: 'make', locality: 'this-device', purposes: ['speech', 'hume', 'kokoro', 'read aloud'],
    features: ['shelly'], providers: ['builtin', 'hume'],
    summary: 'Reads aloud and listens. It can use the Hume service instead, if you give it a key.',
    sends: 'Nothing with the built-in voice. With Hume, the conversation goes to Hume.',
    needs: [
      { kind: 'download', text: 'The built-in voice is a download of about 88 MB.' },
      { kind: 'account', text: 'Hume needs an account and a key.' },
    ],
    settingsHref: '/settings?for=shelly', integration: 'hume',
  },
  {
    id: '3d-scans', name: '3D scans', kind: 'make', locality: 'this-device', purposes: ['splat', '3d'],
    features: ['show'], providers: ['builtin'],
    summary: 'Shows scans of real places on the canvas. It loads when a space holds one.',
    needs: [{ kind: 'hardware', text: 'Large scans need a computer with its own graphics card.' }],
  },
  {
    id: 'games', name: 'Simulations and games', kind: 'make', locality: 'this-device', purposes: ['physics', '3d'],
    features: ['show'], providers: ['builtin'],
    summary: 'Physics for the simulations and games a space can hold. It loads when you open one.',
  },
  {
    id: 'meshy', name: 'Meshy 3D models', kind: 'make', locality: 'cloud', purposes: ['3d', 'generate', 'icon'],
    features: ['show'], providers: ['meshy'],
    summary: 'Makes a small 3D model from a description, to use as an icon.',
    sends: 'The description, to Meshy.',
    needs: [{ kind: 'account', text: 'Needs a paid Meshy account and a key.' }],
    settingsHref: '/settings#s-meshy', integration: 'meshy',
  },
  {
    id: 'device-services', name: 'Device services', kind: 'make', locality: 'this-device', purposes: ['generate', 'image', '3d'],
    features: ['show', 'device'], providers: ['builtin'],
    summary: 'Picture and 3D generation that the agent watcher starts on this device only when you ask.',
    needs: [
      { kind: 'program', text: 'Needs the agent watcher and the generation programs installed on this computer.' },
      { kind: 'hardware', text: 'Needs a strong graphics card.' },
    ],
    settingsHref: '/settings/device',
  },
  {
    id: 'publishing', name: 'Publishing', kind: 'publish', locality: 'cloud', purposes: ['website', 'blog'],
    features: ['share'], providers: ['builtin'],
    summary: 'Turns pages in a space into a website.',
    sends: 'The pages you publish, to the place you choose. Anyone can then read them.',
    settingsHref: '/settings#publishing',
  },
];
