import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { KIND_LABELS, PLUGINS, filterPlugins } from '../library';
import { MODEL_PROVIDERS } from '../model-providers';
import { movedSetting } from '../moved-settings';
import { integrations } from '../../device/integrations';

/**
 * The plugin library's data contract (F296.1, F334): the list is data, so these checks need no
 * browser. The two-document compare's id appears as a literal once; elsewhere it is COMPARE_ID.
 */
const COMPARE_ID = 'two-source-compare';
const pageFile = (href: string) => `src/routes/(app)${href.split('#')[0]}/+page.svelte`;
/** Every anchor a settings page can answer to, including the ones it makes from a list. */
function hasAnchor(href: string): boolean {
  const [path, hash] = href.split('#');
  if (!hash) return true;
  const code = readFileSync(pageFile(path), 'utf8');
  if (code.includes(`id="${hash}"`) || code.includes(`anchor: '${hash}'`)) return true;
  if (path === '/settings/models') return MODEL_PROVIDERS.some((p) => hash === `s-${p.id}`) || readFileSync('src/lib/components/ModelCachePanel.svelte', 'utf8').includes(`id="${hash}"`);
  return false;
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

  it('points every link at a settings page and a place on it that exist', () => {
    for (const { settingsHref: href } of PLUGINS) if (href) {
      expect(existsSync(pageFile(href)), href).toBe(true);
      expect(hasAnchor(href), href).toBe(true);
    }
  });

  it('names only integrations the app knows', () => {
    const known = new Set(integrations({}).map((i) => i.id));
    for (const p of PLUGINS) if (p.integration) expect(known.has(p.integration), p.id).toBe(true);
    for (const i of integrations({})) expect(hasAnchor(i.href), i.href).toBe(true);
  });

  it('filters by use, by where it runs and by text, keeping the order', () => {
    const publish = filterPlugins(PLUGINS, { kind: 'publish' });
    expect(publish.map((p) => p.id)).toEqual(['publishing']);
    const cloud = filterPlugins(PLUGINS, { locality: 'cloud' });
    expect(cloud).toEqual(PLUGINS.filter((p) => p.locality === 'cloud'));
    expect(filterPlugins(PLUGINS, { text: ' OCR ' }).map((p) => p.id)).toEqual(['read-photos', 'mistral']);
    expect(filterPlugins(PLUGINS, { locality: 'cloud', text: 'ocr' }).map((p) => p.id)).toEqual(['mistral']);
    expect(filterPlugins(PLUGINS, { text: 'no such thing' })).toEqual([]);
    expect(filterPlugins(PLUGINS, {})).toEqual([...PLUGINS]);
    for (const kind of Object.keys(KIND_LABELS)) expect(PLUGINS.some((p) => p.kind === kind), kind).toBe(true);
  });
});

describe('links into the old settings page', () => {
  it('lead to a place that exists, and leave the ones that did not move alone', () => {
    for (const id of ['claude', 'openai', 'gemini', 'openrouter', 'ollama', 'wasm', 'chrome', 'backends', 'analyze', 'mistral', 'meshy', 'google']) {
      const to = movedSetting('/settings', `#s-${id}`);
      expect(to, id).toBeTruthy();
      expect(existsSync(pageFile(to!)), to!).toBe(true);
      expect(hasAnchor(to!), to!).toBe(true);
    }
    expect(movedSetting('/settings', '#s-signing')).toBeNull();
    expect(movedSetting('/settings/integrations', '#s-models')).toBe('/settings/models#s-models');
    expect(movedSetting('/settings/integrations', '#s-google')).toBeNull(); // it lives there now
  });
});
