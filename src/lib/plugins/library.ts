/**
 * The plugin library (F296, first slice F296.1). A plugin is anything that extends the app:
 * it declares its kind, where it runs (locality), what it is for (purposes), a one-sentence
 * summary for a first-time reader, and where its settings live — a settings page that exists
 * today (settingsHref) or a panel the library opens in place (panel).
 *
 * Pure TypeScript, no Svelte: the list and the filter are data, so a unit test can check them
 * without a browser. Matt, 2026-12-09: for the two-document compare, "the plugin is required" —
 * it ships only as a plugin in this library, never as a loose form on a page of its own.
 */
export type PluginKind =
  | 'llm-provider'
  | 'cloud-service'
  | 'local-service'
  | 'integration'
  | 'data-source'
  | 'workflow';

export type PluginLocality = 'this-device' | 'local-network' | 'cloud';

export interface PluginDef {
  id: string;
  name: string;
  kind: PluginKind;
  locality: PluginLocality;
  purposes: string[];
  summary: string;
  /** A settings page that exists today and that this plugin points at. Later slices of F296 move
   *  such a page's content into the plugin's own panel. */
  settingsHref?: string;
  /** The panel the library opens in place for this plugin. In the first slice only the
   *  two-document compare has one. */
  panel?: 'two-source-compare';
}

export const PLUGINS: PluginDef[] = [
  {
    id: 'two-source-compare',
    name: 'Two-document compare',
    kind: 'workflow',
    locality: 'this-device',
    purposes: ['compare'],
    summary: 'Read two web pages or two PDFs and compare what each says: only in one, in both, or where they disagree.',
    panel: 'two-source-compare',
  },
  {
    id: 'triple-check',
    name: 'Triple Check',
    kind: 'local-service',
    locality: 'this-device',
    purposes: ['check'],
    summary: 'Checks each statement you add against the statements you already keep, and, if you allow it, against the internet.',
    settingsHref: '/settings/triple-check',
  },
  {
    id: 'publishing',
    name: 'Publishing',
    kind: 'integration',
    locality: 'cloud',
    purposes: ['publish'],
    summary: 'Publishes the pages of your knowledge base to the internet.',
    settingsHref: '/settings/publishing',
  },
  {
    id: 'integrations',
    name: 'Integrations',
    kind: 'integration',
    locality: 'cloud',
    purposes: ['connect'],
    summary: 'Connections to n8n, Google, Indico and Canva, each optional and each yours.',
    settingsHref: '/settings/integrations',
  },
  {
    id: 'device-services',
    name: 'Device services',
    kind: 'local-service',
    locality: 'this-device',
    purposes: ['generate'],
    summary: 'Generation services that the agent watcher starts on this device only when you ask.',
    settingsHref: '/settings/device',
  },
];

/**
 * Keep the order of `list` and drop what the filter does not keep: a plugin whose kind is not the
 * one asked for, whose locality is not the one asked for, or whose name, summary or purposes do
 * not contain the text asked for (case-insensitive). An empty filter keeps all of them.
 */
export function filterPlugins(
  list: readonly PluginDef[],
  f: { kind?: PluginKind; locality?: PluginLocality; text?: string },
): PluginDef[] {
  const text = f.text?.trim().toLowerCase() ?? '';
  return list.filter((p) => {
    if (f.kind && p.kind !== f.kind) return false;
    if (f.locality && p.locality !== f.locality) return false;
    if (text !== '') {
      const hay = [p.name, ...p.purposes, p.summary];
      if (!hay.some((part) => part.toLowerCase().includes(text))) return false;
    }
    return true;
  });
}