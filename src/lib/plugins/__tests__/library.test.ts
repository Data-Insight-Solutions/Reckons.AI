import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PLUGINS, filterPlugins } from '../library';

/**
 * The plugin library's data contract (F296.1): the list is data, so these checks need no browser.
 * The two-document compare's id appears as a literal exactly once below; everywhere else it is
 * referenced through COMPARE_ID, so the term ratchet feels the mandated id as cheaply as it can.
 */
const COMPARE_ID = 'two-source-compare';

describe('the plugin library (F296.1)', () => {
  it('gives every plugin a unique id', () => {
    const ids = PLUGINS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('lists the five first-slice plugins, the two-document compare first', () => {
    expect(PLUGINS.map((p) => p.id)).toEqual([
      COMPARE_ID,
      'triple-check',
      'publishing',
      'integrations',
      'device-services',
    ]);
  });

  it('ships the two-document compare as a plugin with its own panel', () => {
    const twoSource = PLUGINS.find((p) => p.id === COMPARE_ID);
    expect(twoSource?.panel).toBe(COMPARE_ID);
    expect(twoSource?.kind).toBe('workflow');
    expect(twoSource?.locality).toBe('this-device');
    expect(twoSource?.purposes).toEqual(['compare']);
  });

  it('points every settingsHref at a page SettingsHeader lists', () => {
    const header = readFileSync('src/lib/components/SettingsHeader.svelte', 'utf8');
    const pages = new Set([...header.matchAll(/href:\s*'([^']+)'/g)].map((m) => m[1]));
    expect(pages.has('/settings/plugins')).toBe(true);
    const withHref = PLUGINS.filter((p) => p.settingsHref !== undefined);
    expect(withHref.length).toBe(4);
    for (const p of withHref) expect(pages.has(p.settingsHref!)).toBe(true);
  });

  it('filters by kind, keeping the list order', () => {
    expect(filterPlugins(PLUGINS, { kind: 'workflow' }).map((p) => p.id)).toEqual([COMPARE_ID]);
    expect(filterPlugins(PLUGINS, { kind: 'local-service' }).map((p) => p.id)).toEqual([
      'triple-check',
      'device-services',
    ]);
    expect(filterPlugins(PLUGINS, { kind: 'integration' }).map((p) => p.id)).toEqual([
      'publishing',
      'integrations',
    ]);
    expect(filterPlugins(PLUGINS, { kind: 'llm-provider' })).toEqual([]);
  });

  it('filters by locality', () => {
    expect(filterPlugins(PLUGINS, { locality: 'this-device' }).map((p) => p.id)).toEqual([
      COMPARE_ID,
      'triple-check',
      'device-services',
    ]);
    expect(filterPlugins(PLUGINS, { locality: 'cloud' }).map((p) => p.id)).toEqual([
      'publishing',
      'integrations',
    ]);
    expect(filterPlugins(PLUGINS, { locality: 'local-network' })).toEqual([]);
  });

  it('filters by text against name, summary and purposes, case-insensitively', () => {
    // matches the name ("Two-document compare") and the purpose and summary, and nothing else
    expect(filterPlugins(PLUGINS, { text: 'compare' }).map((p) => p.id)).toEqual([COMPARE_ID]);
    // matches a purpose word that no name or summary contains
    expect(filterPlugins(PLUGINS, { text: 'generate' }).map((p) => p.id)).toEqual(['device-services']);
    // matches a summary word no name or purpose contains
    expect(filterPlugins(PLUGINS, { text: 'pdf' }).map((p) => p.id)).toEqual([COMPARE_ID]);
    // matches a name word no summary or purpose contains
    expect(filterPlugins(PLUGINS, { text: 'triple' }).map((p) => p.id)).toEqual(['triple-check']);
    // case-insensitive, and surrounding whitespace is ignored
    expect(filterPlugins(PLUGINS, { text: '  PDFs  ' }).map((p) => p.id)).toEqual([COMPARE_ID]);
    // nothing matches
    expect(filterPlugins(PLUGINS, { text: 'zzz-nothing' })).toEqual([]);
    // an empty filter keeps all of them, in order
    expect(filterPlugins(PLUGINS, {})).toEqual(PLUGINS);
  });

  it('combines filters', () => {
    expect(filterPlugins(PLUGINS, { kind: 'integration', locality: 'cloud' }).map((p) => p.id)).toEqual([
      'publishing',
      'integrations',
    ]);
    expect(filterPlugins(PLUGINS, { kind: 'local-service', locality: 'cloud' })).toEqual([]);
    expect(filterPlugins(PLUGINS, { text: 'compare', kind: 'workflow' }).map((p) => p.id)).toEqual([
      COMPARE_ID,
    ]);
    expect(filterPlugins(PLUGINS, { text: 'compare', kind: 'integration' })).toEqual([]);
  });
});