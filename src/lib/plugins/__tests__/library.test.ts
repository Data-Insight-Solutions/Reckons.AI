import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../../storage/db';
import { integrations } from '../../device/integrations';
import { FEATURES, PROVIDERS, filterFacets, groupFacets } from '../facets';
import { GALLERY_KINDS, galleryItems } from '../gallery';
import { PLUGINS } from '../library';
import { MODEL_PROVIDERS } from '../model-providers';
import { movedSetting } from '../moved-settings';
import { settingsIndex } from '../settings-index';

/**
 * The plugin library's data contract (F296.1, F334), and the lists the settings page and the gallery
 * search (F334.4). All of it is data, so these checks need no browser. The two-document compare's id
 * appears as a literal once; elsewhere it is COMPARE_ID.
 */
const COMPARE_ID = 'two-source-compare';
const ENTRIES = settingsIndex(DEFAULT_SETTINGS);
const pageFile = (href: string) => `src/routes/(app)${href.split(/[#?]/)[0]}/+page.svelte`;
/** A settings link must open a setting that exists, or a filter that finds something. */
function leadsSomewhere(href: string): boolean {
  if (!existsSync(pageFile(href))) return false;
  const url = new URL(href, 'https://x.test');
  if (url.pathname !== '/settings') return !url.hash;
  const f = url.searchParams.get('for');
  return url.hash ? ENTRIES.some((e) => `#${e.id}` === url.hash) : !f || ENTRIES.some((e) => (e.features as string[]).includes(f));
}

describe('the plugin library', () => {
  it('gives every plugin a unique id', () => {
    const ids = PLUGINS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('ships the two-document compare as a plugin with its own panel', () => {
    const plugin = PLUGINS.find((p) => p.id === COMPARE_ID);
    expect(plugin?.panel).toBe(COMPARE_ID);
    expect(plugin?.locality).toBe('this-device');
  });

  it('says what is sent, and to whom, for everything that leaves this device', () => {
    for (const p of PLUGINS.filter((p) => p.locality !== 'this-device')) expect(p.sends, p.id).toBeTruthy();
  });

  it('warns about an account wherever a key is needed', () => {
    const keyed = integrations({}).filter((i) => i.kind === 'service' && i.id !== 'n8n' && i.id !== 'indico').map((i) => i.id);
    for (const p of PLUGINS.filter((p) => p.integration && keyed.includes(p.integration))) {
      expect(p.needs?.some((n) => n.kind === 'account'), p.id).toBe(true);
    }
  });

  it('points every link at a setting or a page that exists', () => {
    for (const { settingsHref: href } of PLUGINS) if (href) expect(leadsSomewhere(href), href).toBe(true);
    for (const i of integrations({})) expect(leadsSomewhere(i.href), i.href).toBe(true);
  });

  it('names only integrations the app knows', () => {
    const known = new Set(integrations({}).map((i) => i.id));
    for (const p of PLUGINS) if (p.integration) expect(known.has(p.integration), p.id).toBe(true);
  });
});

describe('the list the settings page searches', () => {
  const find = (f: Parameters<typeof filterFacets>[1], s = DEFAULT_SETTINGS) => filterFacets(settingsIndex(s), f).map((e) => e.id);

  it('gives every setting one id, a feature, a provider, and controls or a page', () => {
    expect(new Set(ENTRIES.map((e) => e.id)).size).toBe(ENTRIES.length);
    for (const e of ENTRIES) {
      expect(e.features.length, e.id).toBeGreaterThan(0);
      expect(e.providers.length, e.id).toBeGreaterThan(0);
      expect(!!e.panel !== !!e.href, e.id).toBe(true);
      if (e.href) expect(existsSync(pageFile(e.href)), e.href).toBe(true);
    }
  });

  it('has controls behind every entry, and an entry for every set of controls', () => {
    const code = (name: string) => readFileSync(`src/lib/components/settings/${name}.svelte`, 'utf8');
    for (const [where, file] of [['space', 'SpaceSettings'], ['shelly', 'ShellySettings'], ['connection', 'ConnectionSettings']] as const) {
      const made = [...code(file).matchAll(/section === '([\w-]+)'\}/g)].map((m) => m[1]);
      if (where === 'connection') made.push(...[...code(file).matchAll(/anchor: '(\w+)'/g)].map((m) => m[1]));
      const listed = ENTRIES.filter((e) => e.panel?.in === where).map((e) => e.panel!.section);
      expect([...listed].sort(), file).toEqual([...new Set(made)].sort());
    }
    expect(ENTRIES.filter((e) => e.panel?.in === 'model').map((e) => e.panel!.section).sort()).toEqual([...MODEL_PROVIDERS.map((p) => p.id), 'choice', 'files', 'use'].sort());
  });

  it('finds a setting by the words a person would type', () => {
    for (const [typed, id] of [
      ['text size', 's-display'], ['font', 's-display'], ['claude key', 's-claude'], ['2d', 's-renderer'], ['no ai', 'ai-mode'],
      ['backup', 's-backup'], ['dropbox', 's-workspace'], ['microphone', 'shelly-voice'], ['HUME', 'shelly-hume'], ['qr', 's-mobile'],
      ['github token', 's-github'], ['offline models', 's-models'], ['factory', 's-reset'], ['developer', 's-env'],
    ]) expect(find({ text: typed }), typed).toContain(id);
    expect(find({ text: 'signing key' })[0]).toBe('s-signing'); // the name first, not a mention of a key
    expect(find({ text: 'no such thing' })).toEqual([]);
  });

  it('filters by what it is for and by who provides it, together', () => {
    expect(find({ provider: 'google' })).toEqual(['ai-setup', 's-chrome-ai', 's-gemini', 's-google']);
    expect(find({ provider: 'google', feature: 'backup' })).toEqual(['s-google']);
    expect(find({ provider: 'google', text: 'gemini' })).toContain('s-gemini');
  });

  it('lists a job under whoever does it now', () => {
    const s = { ...DEFAULT_SETTINGS, preferredBackend: 'ollama' as const, chatBackend: 'openai' as const, ingestBackend: undefined };
    expect(find({ provider: 'openai' }, s)).toEqual(['job-chat', 'job-reckon', 's-openai']);
    expect(settingsIndex(s).find((e) => e.id === 'job-chat')).toMatchObject({ warn: true, state: 'OpenAI needs a key' });
    expect(settingsIndex({ ...s, openaiApiKey: 'k' }).find((e) => e.id === 'job-chat')).toMatchObject({ warn: false, setUp: true });
    expect(settingsIndex({ ...s, byHandMode: true }).filter((e) => e.id.startsWith('job-')).every((e) => e.state === 'off')).toBe(true);
  });

  it('puts a setting with two features or providers in both groups', () => {
    const inGroups = (by: 'feature' | 'provider', id: string) => groupFacets(ENTRIES, by).filter((g) => g.items.some((e) => e.id === id)).map((g) => g.key);
    expect(inGroups('feature', 's-google')).toEqual(['read', 'arrivals', 'backup']);
    expect(inGroups('provider', 's-firecrawl')).toEqual(['firecrawl', 'jina']);
    // Nothing is lost by arranging it either way.
    for (const by of ['feature', 'provider'] as const) expect(new Set(groupFacets(ENTRIES, by).flatMap((g) => g.items)).size).toBe(ENTRIES.length);
    for (const g of groupFacets(ENTRIES, 'feature')) expect(FEATURES).toHaveProperty(g.key);
  });
});

describe('the gallery', () => {
  const items = galleryItems(DEFAULT_SETTINGS);
  it('holds plugins, AI jobs and AI providers, each with one id, found by the same filters', () => {
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
    for (const kind of Object.keys(GALLERY_KINDS)) expect(items.some((i) => i.kind === kind), kind).toBe(true);
    for (const key of Object.keys(PROVIDERS)) expect(items.some((i) => (i.providers as string[]).includes(key)), key).toBe(true);
    expect(filterFacets(items, { provider: 'mistral' }).map((i) => i.id)).toEqual(['mistral']);
    expect(filterFacets(items, { text: 'ocr' }).map((i) => i.id)).toEqual(['read-photos', 'mistral']);
    // Any provider can do a job, so the job is under each of them.
    expect(filterFacets(items, { provider: 'openai', feature: 'read' }).map((i) => i.id)).toEqual(['job-read']);
  });
});

describe('links into the older settings pages', () => {
  it('lead to a setting that exists, and leave the ones that did not move alone', () => {
    for (const [path, hash] of [
      ['/settings', '#s-chrome'], ['/settings', '#s-backends'], ['/settings', '#s-analyze'], ['/settings/models', '#s-claude'], ['/settings/models', ''],
      ['/settings/integrations', '#s-google'], ['/settings/integrations', '#s-models'], ['/settings/integrations', '#s-features'], ['/settings/integrations', ''],
      ['/settings/turtle', ''], ['/settings/publishing', ''], ['/settings/triple-check/', ''],
    ]) {
      const to = movedSetting(path, hash);
      expect(to, path + hash).toBeTruthy();
      expect(leadsSomewhere(to!), to!).toBe(true);
    }
    for (const id of ['#s-claude', '#s-signing', '#s-display', '']) expect(movedSetting('/settings', id)).toBeNull();
  });
});
