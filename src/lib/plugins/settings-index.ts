/**
 * EVERY SETTING, AS ONE LIST (F334.4).
 *
 * MATT, 2026-12-29: "we need some text search and filtering options for settings, not a bunch of
 * lengthy tabs". The settings page is this list with a search box and two filters; each entry opens
 * its own controls in place. A new setting is one entry here plus its section in the component that
 * `panel` names. An entry with `href` keeps a page of its own because it is a tool, not a setting.
 *
 * `id` is also the address: /settings#s-github opens that one. The s- ids are in bookmarks, notes
 * and the browser extension, so they never change.
 */
import type { SettingsRecord } from '../storage/db';
import { integrations } from '../device/integrations';
import { AI_FEATURES, aiFeatureEnabled, backendFor, type AiFeatureId } from './ai-features';
import { companyOf, type Faceted, type FeatureKey } from './facets';
import { PLUGINS, type PluginId } from './library';
import { MODEL_PROVIDERS, modelProvider, providerHasKey } from './model-providers';

export type SettingPanel = {
  in: 'mode' | 'job' | 'model' | 'connection' | 'space' | 'shelly' | 'signing' | 'publishing' | 'check';
  section?: string;
};
export type SettingEntry = Faceted & {
  /** What it is now, in a few words. */
  state?: string;
  /** Something is missing before it can work. */
  warn?: boolean;
  /** The gallery item it belongs to. Its settings are listed once that is added. None = the core. */
  owner?: string;
} & ({ panel: SettingPanel; href?: undefined } | { href: string; panel?: undefined });

/** What each AI job is for, besides being AI. */
export const JOB_FEATURES: Record<AiFeatureId, FeatureKey[]> = {
  read: ['read', 'ai'], improve: ['tidy', 'ai'], summarize: ['tidy', 'ai'], merge: ['tidy', 'ai'],
  match: ['read', 'tidy', 'ai'], chat: ['shelly', 'ai'], reckon: ['decide', 'ai'],
};

const space = (id: string, section: string, name: string, summary: string, features: FeatureKey[], words: string[], state?: string): SettingEntry =>
  ({ id, name, summary, features, providers: ['builtin'], words, state, panel: { in: 'space', section } });

const shelly = (section: string, name: string, summary: string, words: string[]): SettingEntry =>
  ({ id: `shelly-${section}`, name, summary, features: ['shelly'], providers: ['builtin'], words: ['turtle', 'persona', ...words], panel: { in: 'shelly', section } });

export function settingsIndex(s: SettingsRecord): SettingEntry[] {
  const configured = new Map(integrations(s).map((i) => [i.id, i.configured]));

  /** A service from the plugin library: its words, features and providers are written there once. */
  const service = (id: string, plugin: PluginId, section: string, set: boolean, name?: string, words: string[] = []): SettingEntry => {
    const p = PLUGINS.find((x) => x.id === plugin)!;
    return {
      id, owner: p.id, name: name ?? p.name, summary: p.summary, features: p.features, providers: p.providers, makes: p.makes, setUp: set, state: set ? 'set up' : undefined,
      words: [...p.purposes, 'connection', 'integration', ...(p.needs?.some((n) => n.kind === 'account') ? ['key', 'token', 'account'] : []), ...words],
      panel: { in: 'connection', section },
    };
  };

  const jobs = AI_FEATURES.map((f): SettingEntry => {
    const on = aiFeatureEnabled(s, f.id);
    const by = modelProvider(backendFor(s, f.id));
    const missing = on && !!by && !providerHasKey(by, s);
    return {
      id: `job-${f.id}`, owner: `job-${f.id}`, name: f.name, summary: f.why, features: JOB_FEATURES[f.id], providers: f.field ? companyOf(by?.id) : ['browser'],
      words: ['job', 'ingest', 'automatic', f.byHand, by?.name ?? ''], setUp: on && !missing, warn: missing,
      state: !on ? 'off' : missing ? `${by!.name} needs a key` : by ? `on, ${by.name}` : 'on',
      panel: { in: 'job', section: f.id },
    };
  });

  const models = MODEL_PROVIDERS.map((p): SettingEntry => {
    const used = AI_FEATURES.filter((f) => f.field && aiFeatureEnabled(s, f.id) && backendFor(s, f.id) === p.id).length;
    const key = !!p.keyField && providerHasKey(p, s);
    const missing = used > 0 && !!p.keyField && !key;
    return {
      id: `s-${p.id}`, owner: `model-${p.id}`, name: p.name, summary: `${p.locality === 'cloud' ? 'An AI on the internet.' : 'An AI on this device.'} ${p.cost}`,
      features: ['ai'], providers: companyOf(p.id), words: ['model', 'llm', 'backend', p.maker, p.keyField ? 'api key' : 'local offline', p.id],
      setUp: key || (used > 0 && !missing), warn: missing,
      state: missing ? 'needs a key' : used ? `does ${used} job${used === 1 ? '' : 's'}` : key ? 'key saved' : undefined,
      panel: { in: 'model', section: p.id },
    };
  });

  return [
    { id: 'ai-mode', name: 'AI on or off', summary: 'Work by hand, or let AI do the jobs you allow.', features: ['ai'], providers: ['builtin'], words: ['no ai', 'by hand', 'manual', 'disable'], state: s.byHandMode ? 'no AI' : 'allowed', panel: { in: 'mode' } },
    ...jobs,
    { id: 's-choice', name: 'One AI for everything', summary: 'Give every AI job to the same provider.', features: ['ai'], providers: ['builtin'], words: ['backend', 'provider', 'prefer ollama', 'local', 'who does the work'], panel: { in: 'model', section: 'choice' } },
    { id: 'ai-setup', name: 'Set up an AI on this computer', summary: 'A guide, step by step, that checks each step as you go.', features: ['ai', 'device'], providers: ['ollama', 'google', 'browser'], words: ['install', 'local', 'help'], href: '/settings/local-ai' },
    ...models,
    { id: 's-use', name: 'Which models have worked here', summary: 'Counts the sources in this space that each model has read.', features: ['ai'], providers: ['builtin'], words: ['history', 'provenance'], panel: { in: 'model', section: 'use' } },
    { id: 's-models', name: 'Model files in this browser', summary: 'See, load or remove the models kept in this browser.', features: ['ai', 'device'], providers: ['browser'], words: ['cache', 'download', 'sideload', 'offline', 'storage', 'whisper', 'embedding'], panel: { in: 'model', section: 'files' } },

    service('s-firecrawl', 'web-pages', 'firecrawl', configured.get('firecrawl')!, undefined, ['scrape']),
    service('s-mistral', 'mistral', 'mistral', configured.get('mistral')!),
    service('s-github', 'github', 'github', configured.get('github')!),
    service('s-google', 'google', 'google', configured.get('google')!, undefined, ['oauth', 'sign in']),
    service('s-indico', 'indico', 'indico', configured.get('indico')!),
    service('s-n8n', 'n8n', 'n8n', configured.get('n8n')!, undefined, ['webhook', 'server', 'listener', 'action', 'trigger', 'automation']),
    space('s-refresh', 'refresh', 'Look again at web sources', 'Check pages, repositories and calendars for changes, when this space opens or on a timer.', ['arrivals', 'read'], ['source refresh', 'interval', 'minutes', 'automatic'],
      s.autoRefreshOnOpen || (s.autoRefreshIntervalMinutes ?? 0) > 0 ? 'on' : 'off'),

    { id: 'entity-types', name: 'Types of thing', summary: 'Name, color and picture for each type in this space.', features: ['tidy', 'look'], providers: ['builtin'], words: ['entity types', 'color', 'icon', 'shape'], href: '/settings/entity-types' },
    { id: 'triple-check', owner: 'triple-check', name: 'Triple Check', summary: 'Checks statements against your other spaces and, if you allow it, the internet.', features: ['check'], providers: ['builtin', 'searxng', 'ollama'], words: ['validate', 'facts', 'web', 'evidence'], setUp: !!s.tripleCheckEnabled, state: s.tripleCheckEnabled ? 'on' : 'off', panel: { in: 'check' } },
    service('s-tavily', 'tavily', 'tavily', configured.get('tavily')!),

    shelly('name', 'Shelly’s name and greeting', 'What Shelly is called and says first.', ['identity']),
    shelly('personality', 'Shelly’s manner', 'Tone, answer length and how freely it interrupts.', ['personality', 'tone', 'patience', 'words']),
    shelly('prompt', 'Your own instructions for Shelly', 'Text Shelly reads before every answer.', ['system prompt', 'custom']),
    { owner: 'voice', ...shelly('voice', 'Shelly’s voice', 'Speak and listen, with a voice that runs in this browser.', ['speech', 'kokoro', 'dictation', 'volume', 'microphone', 'read aloud']) },
    { owner: 'voice', ...shelly('hume', 'Hume voice', 'A more natural voice from Hume, with your own key.', ['speech', 'api key', 'evi']), providers: ['hume'], setUp: configured.get('hume'), state: configured.get('hume') ? 'set up' : undefined },
    shelly('motion', 'How the turtle moves', 'Speed, size and wandering.', ['animation', 'visual', 'companion']),
    shelly('help', 'Tips from Shelly', 'How often the turtle offers help.', ['tutorial', 'proactive', 'reactions']),
    shelly('file', 'Send a persona in a file', 'How to write Shelly’s character into a space you share.', ['ttl', 'share']),

    space('s-display', 'text-size', 'Text size', 'Small, medium or large text in the whole app.', ['look'], ['display', 'font', 'ui scale'], { sm: 'small', md: 'medium', lg: 'large' }[s.uiScale ?? 'md']),
    space('s-labels', 'labels', 'Label size on the canvas', 'How large names are drawn next to each thing.', ['look'], ['display', 'node label', 'font'], `${s.nodeLabelFontSize ?? 14} px`),
    space('s-renderer', 'renderer', '3D or flat canvas', 'Flat is lighter and works on every device.', ['look', 'show'], ['display', 'graph renderer', '2d', 'webgl'], s.prefer2D ? '2D' : '3D'),
    space('s-previews', 'previews', 'Pictures on the canvas', 'When pictures show, and how large.', ['look', 'show'], ['display', 'previews', 'image size']),
    space('s-colors', 'compare-colors', 'Colors when comparing', 'One color for each side, and one for what both hold.', ['look', 'check'], ['display', 'compare layout', 'venn']),
    space('s-hints', 'hints', 'Hints for new users', 'Small tips that appear the first time you use something.', ['look'], ['display', 'tutorial'], s.showTutorialHints !== false ? 'on' : 'off'),
    space('s-extension', 'extension', 'Browser extension highlights', 'Colors and labels the extension draws on web pages.', ['look', 'check'], ['compare', 'font', 'saturation']),

    service('s-go2rtc', 'cameras', 'go2rtc', !!s.go2rtcBaseUrl, undefined, ['address', 'restream']),
    service('s-meshy', 'meshy', 'meshy', configured.get('meshy')!),
    ...PLUGINS.filter((p) => p.use).map((p): SettingEntry => ({ id: `s-${p.id}`, owner: p.id, name: p.name, summary: p.summary, features: p.features, providers: p.providers, makes: p.makes, words: [...p.purposes, p.cost ?? ''], href: p.use!.href })),

    space('s-backup', 'backup', 'Back up and export', 'Save this space to a file, once or after every change.', ['backup', 'share'], ['auto-save', 'turtle', 'ttl', 'csv', 'changelog', 'download']),
    space('s-workspace', 'workspace', 'Folder on this computer', 'Keep a copy of every space in a folder you choose.', ['backup', 'device'], ['local workspace', 'sync', 'dropbox', 'import']),
    space('s-defaults', 'defaults', 'My defaults', 'Save these settings, go back to them, or carry them to another device.', ['backup', 'device'], ['settings profile', 'snapshot', 'json', 'import', 'export']),
    space('s-identity', 'identity', 'This space’s ID and fingerprint', 'Proves which space a copy came from and whether it changed.', ['backup', 'share'], ['graph identity', 'stable id', 'hash']),
    { id: 's-signing', name: 'Signing key', summary: 'Signs the spaces you share, so others can tell they came from you.', features: ['share', 'backup'], providers: ['builtin'], words: ['passphrase', 'restore', 'signature'], panel: { in: 'signing' } },
    { id: 'publishing', owner: 'publishing', name: 'Exports for search engines and AI crawlers', summary: 'JSON-LD and llms.txt files made from this space.', features: ['share'], providers: ['builtin'], words: ['publishing', 'website', 'schema.org', 'semantic'], panel: { in: 'publishing' } },

    service('s-mobile', 'phone', 'mobile', false, undefined, ['lan', 'firewall']),
    { id: 'mesh', owner: 'mesh-radio', name: 'Mesh radio', summary: 'Short texts over a Meshtastic radio, with no internet.', features: ['device', 'arrivals'], providers: ['meshtastic'], words: ['lora', 'off-grid', 'usb'], href: '/mesh' },
    { id: 'sound', name: 'Music and voice', summary: 'Make a tune by rule, or have a text read aloud, and keep it in this space.', features: ['sound'], providers: ['builtin', 'browser'], makes: ['music', 'voice'], words: ['music', 'tune', 'speech', 'tts', 'narration', 'audio'], href: '/sound' },
    { id: 'device', name: 'What runs on this device', summary: 'Local services, agents, hardware and what is installed.', features: ['device'], providers: ['builtin'], makes: ['picture', 'model', 'video', 'music'], words: ['specs', 'gpu', 'agents', 'services', 'installed'], href: '/settings/device' },
    space('s-env', 'env', 'For people who host it themselves', 'The build variables that set the first defaults.', ['device'], ['developer', '.env', 'environment', 'self-host']),
    space('s-reset', 'reset', 'Reset settings', 'Back to how it came. Your statements and sources stay.', ['device', 'backup'], ['factory', 'clear', 'defaults']),
  ];
}
