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
import type { FeatureKey, MakeKey, ProviderKey } from './facets';
import type { Requirement } from './requirements';

export type PluginKind = 'read' | 'connect' | 'publish' | 'check' | 'make';
export type PluginLocality = 'this-device' | 'local-network' | 'cloud';

export type PluginId =
  | 'two-source-compare' | 'browser-ai' | 'read-pdf' | 'read-photos' | 'web-pages' | 'mistral' | 'github'
  | 'google' | 'indico' | 'n8n' | 'cameras' | 'mesh-radio' | 'phone' | 'triple-check' | 'tavily' | 'publishing'
  | 'voice' | 'simple-tunes' | 'read-texts' | '3d-scans' | 'games' | 'meshy' | 'make-pictures' | 'make-video' | 'make-splats' | 'make-music' | 'draw-books' | 'print-pdf'
  | 'poly-haven' | 'sketchfab' | 'free-objects' | '3d-shops';

/** Something a person must have, download or pay for, which no scan can see. */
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
  /** What it can make, or help to make: the third filter. */
  makes?: MakeKey[];
  /** Extra words the filter should find it by. */
  purposes: string[];
  summary: string;
  /** What it costs, in a few words. */
  cost?: string;
  /** What leaves this device, and to whom. Required for anything that is not on this device. */
  sends?: string;
  needs?: PluginNeed[];
  /** What this device must have. A scan checks each one (requirements.ts). */
  requires?: Requirement[];
  /** What it produces. Plugins which share one are offered as alternatives to each other. */
  gives?: string[];
  /** Part of the app: nothing to add or remove. It loads only when it is used. */
  included?: true;
  /** How to install the program it needs, for every system. */
  guide?: { label: string; href: string };
  /** Where it is used, when it needs no setting up. */
  use?: { label: string; href: string };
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

const GENERATION_GUIDE = { label: 'Set up the generation programs', href: '/docs/features/generation-setup' };

const FIND_OBJECT = { label: 'Find an object', href: '/?make=model' };

export const PLUGINS: readonly PluginDef[] = [
  {
    id: 'read-pdf', name: 'PDF files', kind: 'read', locality: 'this-device', purposes: ['document'],
    features: ['read'], providers: ['builtin'],
    included: true,
    summary: 'Gets the text out of a PDF. It loads the first time you add one.',
  },
  {
    id: 'read-photos', name: 'Photos and scans', kind: 'read', locality: 'this-device', purposes: ['ocr', 'image', 'document'],
    features: ['read'], providers: ['builtin'],
    included: true, gives: ['words in a picture'],
    summary: 'Reads printed words in a picture. It loads the first time you add one.',
    needs: [{ kind: 'download', text: 'Downloads its reading engine and one language the first time.' }],
  },
  {
    id: 'web-pages', name: 'Web pages', kind: 'read', locality: 'cloud', purposes: ['url', 'link', 'firecrawl', 'jina'],
    features: ['read', 'arrivals'], providers: ['jina', 'firecrawl'],
    included: true,
    summary: 'Fetches a page from its address. Without a key it goes through Jina Reader; with a Firecrawl key it uses Firecrawl, which also handles pages that build themselves with scripts.',
    sends: 'The address of the page, to Jina or to Firecrawl.',
    needs: [{ kind: 'account', text: 'Firecrawl needs an account and a key. Jina Reader needs neither.' }],
    settingsHref: '/settings#s-firecrawl',
  },
  {
    id: 'mistral', name: 'Mistral document reading', kind: 'read', locality: 'cloud', purposes: ['ocr', 'pdf', 'document'],
    features: ['read'], providers: ['mistral'],
    gives: ['words in a picture'],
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
    gives: ['events'],
    summary: 'Adds files and events from your Google account, and can keep a copy of a space in Drive.',
    sends: 'What you choose to copy there, to your own Google account.',
    needs: [{ kind: 'account', text: 'Needs a Google Cloud project of your own, for its client ID.' }],
    settingsHref: '/settings#s-google', integration: 'google',
  },
  {
    id: 'indico', name: 'Indico events', kind: 'connect', locality: 'cloud', purposes: ['calendar', 'events'],
    features: ['read', 'arrivals'], providers: ['indico'],
    gives: ['events'],
    summary: 'Adds events from an Indico server.',
    sends: 'Your request, and a token if the events are protected, to that server.',
    settingsHref: '/settings#s-indico', integration: 'indico',
  },
  {
    id: 'n8n', name: 'n8n automation', kind: 'connect', locality: 'local-network', purposes: ['currents', 'streams', 'automation'],
    features: ['arrivals'], providers: ['n8n'],
    guide: { label: 'Install n8n', href: 'https://docs.n8n.io/hosting/' },
    summary: 'Brings new arrivals in by themselves, on a schedule you run.',
    sends: 'This space’s ID and the streams you set up, to your own n8n server.',
    needs: [{ kind: 'program', text: 'Needs an n8n server that you run, with the matching workflows on it.' }],
    settingsHref: '/settings#s-n8n', integration: 'n8n',
  },
  {
    id: 'cameras', name: 'Cameras', kind: 'connect', locality: 'local-network', purposes: ['go2rtc', 'video'],
    features: ['show'], providers: ['go2rtc'],
    requires: [{ check: 'computer', text: 'A computer, for go2rtc to run on' }], guide: { label: 'Get go2rtc', href: 'https://github.com/AlexxIT/go2rtc' },
    summary: 'Shows your own cameras inside a space.',
    sends: 'Nothing. The picture goes from your camera program to this browser.',
    needs: [{ kind: 'program', text: 'Needs go2rtc running on this computer.' }],
    settingsHref: '/settings#s-go2rtc',
  },
  {
    id: 'mesh-radio', name: 'Mesh radio', kind: 'connect', locality: 'local-network', purposes: ['meshtastic', 'lora', 'off-grid', 'messages', 'text'],
    features: ['device', 'arrivals'], providers: ['meshtastic'],
    requires: [{ check: 'usb-serial', text: 'A browser that can use USB radios' }],
    summary: 'Short texts over a Meshtastic radio on a USB cable, with no internet. You can save what arrives as a note.',
    sends: 'Only what you type and send, by radio, to whoever has the same channel and is in range.',
    needs: [
      { kind: 'hardware', text: 'Needs a Meshtastic radio with its region already set, and a USB cable that carries data.' },
    ],
    settingsHref: '/mesh',
  },
  {
    id: 'phone', name: 'Open on a phone', kind: 'connect', locality: 'local-network', purposes: ['mobile', 'qr', 'tablet'],
    features: ['device', 'share'], providers: ['builtin'],
    requires: [{ check: 'own-server', text: 'Reckons.AI running on your own computer' }],
    summary: 'Shows a code that opens this space on a phone on the same network.',
    sends: 'This space, to the phone that scans the code. Whoever has the code can read and change it.',
    needs: [{ kind: 'program', text: 'The firewall of your computer must be open to your network.' }],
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
    gives: ['web search'],
    summary: 'Checks each statement you add against the statements you already keep, and, if you allow it, against the internet.',
    settingsHref: '/settings#triple-check',
  },
  {
    id: 'tavily', name: 'Tavily web search', kind: 'check', locality: 'cloud', purposes: ['search', 'enrich'],
    features: ['check', 'tidy'], providers: ['tavily'],
    gives: ['web search'],
    summary: 'Looks up missing facts on the web when you ask for suggestions.',
    sends: 'Search words made from your statements, to Tavily.',
    needs: [{ kind: 'account', text: 'Needs a Tavily account and a key.' }],
    settingsHref: '/settings#s-tavily', integration: 'tavily',
  },
  {
    id: 'browser-ai', name: 'AI inside this browser', kind: 'make', locality: 'this-device', purposes: ['model', 'dictation', 'whisper', 'wasm'],
    features: ['ai', 'read', 'shelly'], providers: ['browser'],
    included: true,
    summary: 'The engine behind matching names, dictation and the small reader that need no other program.',
    needs: [{ kind: 'download', text: 'Each model is downloaded once, after asking: 33 MB to match names, about 42 MB for dictation, about 500 MB for the small reader.' }],
    settingsHref: '/settings#s-wasm',
  },
  {
    id: 'voice', name: 'Shelly’s voice', kind: 'make', locality: 'this-device', purposes: ['speech', 'hume', 'kokoro', 'read aloud'],
    features: ['shelly', 'sound'], providers: ['builtin', 'hume'],
    summary: 'Reads aloud and listens. It can use the Hume service instead, if you give it a key.',
    sends: 'Nothing with the built-in voice. With Hume, the conversation goes to Hume.',
    needs: [
      { kind: 'download', text: 'The built-in voice is a download of about 88 MB.' },
      { kind: 'account', text: 'Hume needs an account and a key.' },
    ],
    settingsHref: '/settings?for=shelly', integration: 'hume',
  },
  {
    id: 'simple-tunes', name: 'Simple tunes', kind: 'make', locality: 'this-device', purposes: ['music', 'song', 'background', 'generate', 'loop', 'no ai'],
    features: ['sound'], providers: ['builtin'], makes: ['music'],
    included: true, gives: ['music'],
    summary: 'Makes a short tune by rule, from a mood and a length. No AI and nothing to download.',
    settingsHref: '/sound',
  },
  {
    id: 'read-texts', name: 'Texts read aloud', kind: 'make', locality: 'this-device', purposes: ['speech', 'tts', 'text to speech', 'narration', 'kokoro', 'voice', 'generate'],
    features: ['sound'], providers: ['browser'], makes: ['voice'],
    included: true, gives: ['speech'],
    summary: 'Turns a text into a sound file, with the voice Shelly uses. It reads English.',
    needs: [{ kind: 'download', text: 'The voice is a download of about 88 MB, the first time you use it.' }],
    settingsHref: '/sound',
  },
  {
    id: '3d-scans', name: '3D scans', kind: 'make', locality: 'this-device', purposes: ['splat', '3d'],
    features: ['show'], providers: ['builtin'],
    included: true,
    summary: 'Shows scans of real places on the canvas. It loads when a space holds one.',
    needs: [{ kind: 'hardware', text: 'Large scans need a computer with its own graphics card.' }],
  },
  {
    id: 'games', name: 'Simulations and games', kind: 'make', locality: 'this-device', purposes: ['physics', '3d'],
    features: ['show'], providers: ['builtin'], makes: ['game'],
    included: true,
    summary: 'Physics for the simulations and games a space can hold. It loads when you open one.',
  },
  {
    id: 'meshy', name: 'Meshy 3D models', kind: 'make', locality: 'cloud', purposes: ['3d', 'generate', 'icon'],
    features: ['show'], providers: ['meshy'], makes: ['model'],
    gives: ['3D model'],
    cost: 'Paid',
    summary: 'Makes a small 3D model from a description, to use as an icon.',
    sends: 'The description, to Meshy.',
    needs: [{ kind: 'account', text: 'Needs a paid Meshy account and a key.' }],
    settingsHref: '/settings#s-meshy', integration: 'meshy',
  },
  {
    id: 'poly-haven', name: 'Poly Haven objects', kind: 'make', locality: 'cloud', purposes: ['3d', 'library', 'free', 'cc0', 'scan', 'glb', 'realistic', 'furniture', 'nature'],
    features: ['show'], providers: ['polyhaven'], makes: ['model'], gives: ['3D model'],
    cost: 'Free, no account',
    summary: 'Hundreds of realistic objects: furniture, tools, plants, rocks and more. You search and add them inside Reckons.AI, and may use them for anything.',
    sends: 'Which object you pick, to Poly Haven. Your search words stay on this device.',
    use: FIND_OBJECT,
  },
  {
    id: 'sketchfab', name: 'Sketchfab objects', kind: 'make', locality: 'cloud', purposes: ['3d', 'library', 'free', 'creative commons', 'glb', 'low poly'],
    features: ['show'], providers: ['sketchfab'], makes: ['model'], gives: ['3D model'],
    cost: 'Free, with an account',
    summary: 'A very large library by many makers. You search inside Reckons.AI, download on Sketchfab, and add the file. The maker and the license are filled in for you.',
    sends: 'Your search words, to Sketchfab.',
    needs: [{ kind: 'account', text: 'Downloading needs a free Sketchfab account. You sign in on their site and never here.' }],
    use: FIND_OBJECT,
  },
  {
    id: 'free-objects', name: 'More free object libraries', kind: 'make', locality: 'cloud', purposes: ['3d', 'library', 'free', 'low poly', 'glb', 'trees', 'kenney', 'quaternius', 'poly pizza', 'free tree'],
    features: ['show'], providers: ['freelibraries'], makes: ['model'], gives: ['3D model'],
    cost: 'Free',
    summary: 'Free Tree for trees and plants, and Poly Pizza, Kenney and Quaternius for simple shapes. You download on their site and add the file here, with its maker and license.',
    sends: 'Nothing. Links open their sites.',
    needs: [{ kind: 'program', text: 'They cannot be searched from here. Some offer ZIP files, which you open first to get the GLB inside.' }],
    use: FIND_OBJECT,
  },
  {
    id: '3d-shops', name: '3D shops', kind: 'make', locality: 'cloud', purposes: ['3d', 'library', 'paid', 'buy', 'shop', 'store', 'glb', 'fab', 'cgtrader', 'turbosquid', 'professional'],
    features: ['show'], providers: ['shops'], makes: ['model'], gives: ['3D model'],
    cost: 'Paid, per object',
    summary: 'Fab, CGTrader and TurboSquid sell professional objects. You buy in the shop and add the file here, with its maker and license.',
    sends: 'Nothing. Links open the shops, and nothing is bought through Reckons.AI.',
    needs: [
      { kind: 'account', text: 'Needs an account at the shop.' },
      { kind: 'program', text: 'Most shops do not let you pass the file itself on, and it travels with what you publish. Read the license first.' },
    ],
    use: FIND_OBJECT,
  },
  {
    id: 'make-pictures', name: 'Pictures on this computer', kind: 'make', locality: 'this-device', purposes: ['generate', 'image', 'stable diffusion'],
    features: ['show', 'device'], providers: ['builtin'], makes: ['picture', 'model', 'video', 'game'],
    summary: 'Draws a picture from a description, with a program on this computer that starts only when you ask.',
    gives: ['picture'],
    requires: [
      { check: 'os', works: ['linux'], untried: ['mac'], text: 'Runs on Linux. A Mac with Apple silicon is prepared for, and untried' },
      { check: 'gpu-memory', uses: 11.7, tried: 24, text: 'A graphics card with enough memory' },
      { check: 'folder', text: 'A browser that can keep files in a folder you choose' },
    ],
    needs: [{ kind: 'download', text: 'A program and a model of about 11 GB. The guide sets up pictures, video and 3D scans together, about 30 GB.' }],
    guide: GENERATION_GUIDE, settingsHref: '/settings/device',
  },
  {
    id: 'make-video', name: 'Video on this computer', kind: 'make', locality: 'this-device', purposes: ['generate', 'clip', 'animation'],
    features: ['show', 'device'], providers: ['builtin'], makes: ['video'],
    summary: 'Makes a short clip from a description or a picture, with a program on this computer that starts only when you ask.',
    gives: ['video'],
    requires: [
      { check: 'os', works: ['linux'], untried: ['mac'], text: 'Runs on Linux. A Mac with Apple silicon is prepared for, and untried' },
      { check: 'gpu-memory', uses: 16.9, tried: 24, text: 'A graphics card with enough memory' },
      { check: 'folder', text: 'A browser that can keep files in a folder you choose' },
    ],
    needs: [{ kind: 'download', text: 'A program and a model of about 13 GB. The guide sets up pictures, video and 3D scans together, about 30 GB.' }],
    guide: GENERATION_GUIDE, settingsHref: '/settings/device',
  },
  {
    id: 'make-music', name: 'Make music', kind: 'make', locality: 'this-device', purposes: ['generate', 'song', 'background', 'soundtrack', 'instrumental', 'ace-step', 'ai'],
    features: ['sound', 'device'], providers: ['builtin'], makes: ['music'],
    summary: 'Makes a piece of music from a description, up to two minutes, with a program on this computer that starts only when you ask.',
    gives: ['music'],
    requires: [
      { check: 'os', works: ['linux'], text: 'Runs on Linux. Nobody has tried it on a Mac or on Windows' },
      { check: 'gpu-memory', uses: 4.2, tried: 24, text: 'A graphics card with enough memory. No browser can run this model, so it always runs as a program beside it' },
      { check: 'folder', text: 'A browser that can keep files in a folder you choose' },
    ],
    needs: [
      { kind: 'download', text: 'A program and a model of about 5.7 GB. It has a setup script of its own.' },
      { kind: 'program', text: 'Needs cmake and a C++ compiler, because the program is built on your computer.' },
    ],
    guide: GENERATION_GUIDE, settingsHref: '/sound',
  },
  {
    id: 'make-splats', name: '3D from a picture, on this computer', kind: 'make', locality: 'this-device', purposes: ['generate', 'splat', '3d', 'gaussian', 'cuda'],
    features: ['show', 'device'], providers: ['builtin'], makes: ['model'],
    summary: 'Turns one picture into a 3D object you can walk around, with a program on this computer that starts only when you ask.',
    gives: ['3D model'],
    requires: [
      { check: 'os', works: ['linux'], text: 'Runs on Linux' },
      { check: 'cuda', text: 'An NVIDIA graphics card, because the model needs CUDA. No browser has CUDA, so this always runs as a program beside it' },
      { check: 'gpu-memory', uses: 6.8, tried: 24, text: 'A graphics card with enough memory' },
      { check: 'folder', text: 'A browser that can keep files in a folder you choose' },
    ],
    needs: [{ kind: 'download', text: 'A program and a model of about 4.5 GB. The guide sets up pictures, video and 3D scans together, about 30 GB.' }],
    guide: GENERATION_GUIDE, settingsHref: '/settings/device',
  },
  {
    id: 'draw-books', name: 'Stories and characters for books', kind: 'make', locality: 'this-device', purposes: ['generate', 'picture book', 'storybook', 'character', 'runner', 'story'],
    features: ['show', 'device'], providers: ['builtin'], makes: ['book'],
    summary: 'Writes a picture book from one sentence and draws a new character for it, with one program on this computer that starts only when you start it.',
    requires: [
      { check: 'os', works: ['linux'], untried: ['windows', 'mac'], text: 'Runs on Linux. On Windows and on a Mac its programs start, and nobody has made a book there yet' },
      { check: 'gpu-memory', uses: 7, tried: 24, text: 'A graphics card with enough memory' },
    ],
    needs: [
      { kind: 'program', text: 'Needs Node.js 20 or newer, and two lines in a terminal. The book page shows them.' },
      { kind: 'download', text: 'About 7 GB, the first time. It asks before it downloads.' },
    ],
    guide: { label: 'How to install it, step by step', href: '/docs/features/picture-books' }, settingsHref: '/book',
  },
  {
    id: 'print-pdf', name: 'PDFs from this browser', kind: 'make', locality: 'this-device', purposes: ['print', 'paper', 'document', 'report'],
    features: ['share'], providers: ['builtin'], makes: ['pdf'],
    included: true,
    summary: 'Turns what is known about a thing, or your own words, into a document that the browser prints or saves as a PDF.',
  },
  {
    id: 'publishing', name: 'Publishing', kind: 'publish', locality: 'cloud', purposes: ['website', 'blog'],
    features: ['share'], providers: ['builtin'],
    summary: 'Turns pages in a space into a website.',
    sends: 'The pages you publish, to the place you choose. Anyone can then read them.',
    settingsHref: '/settings#publishing',
  },
];
