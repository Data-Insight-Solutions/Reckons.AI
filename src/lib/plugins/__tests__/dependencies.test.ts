import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { packagesLoadedBy } from '../../../../scripts/lib/import-closure';
import { CORE_DEPENDENCIES, PLUGIN_DEPENDENCIES } from '../dependencies';
import { PLUGINS } from '../library';

/** The registry is a claim about the code, so the code is what it is checked against (F334.2). */
const root = process.cwd();
const shipped = Object.keys(JSON.parse(readFileSync('package.json', 'utf8')).dependencies);
const all = [...CORE_DEPENDENCIES, ...PLUGIN_DEPENDENCIES];
/** The compiler's own runtime; it ships with every Svelte app and is a build dependency. */
const FRAMEWORK = new Set(['svelte']);

const routes = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? routes(path.join(dir, e.name)) : /^\+(page|layout)\.svelte$/.test(e.name) ? [path.join(dir, e.name)] : []);

describe('the dependency registry', () => {
  it('lists every shipped package once, and nothing else', () => {
    expect(all.map((d) => d.name).sort()).toEqual([...shipped].sort());
  });

  it('gives each plugin package to a plugin that exists', () => {
    const ids = new Set(PLUGINS.map((p) => p.id));
    for (const d of PLUGIN_DEPENDENCIES) expect(ids.has(d.plugin), d.name).toBe(true);
  });

  it('names the license each package states', () => {
    for (const d of all) {
      const stated = JSON.parse(readFileSync(`node_modules/${d.name}/package.json`, 'utf8')).license;
      // hume states none in package.json; its LICENSE file is what says MIT.
      if (stated) expect(stated, d.name).toBe(d.license);
      else expect(readFileSync(`node_modules/${d.name}/LICENSE`, 'utf8'), d.name).toContain(`${d.license} License`);
    }
  });

  it('loads nothing but the core with the start screen, so no plugin and no AI', () => {
    const loaded = packagesLoadedBy(root, ['src/routes/(app)/+layout.svelte', 'src/routes/(app)/+page.svelte']);
    const core = new Set(CORE_DEPENDENCIES.map((d) => d.name));
    const extra = [...loaded].filter(([name]) => !core.has(name) && !FRAMEWORK.has(name));
    expect(extra.map(([name, chain]) => `${name} through ${chain.join(' > ')}`)).toEqual([]);
    expect(loaded.has('dexie')).toBe(true); // it did look
  });

  it('keeps AI, document readers and voices out of every page until they are used', () => {
    const onDemand = new Set(['browser-ai', 'voice', 'read-pdf', 'read-photos', '3d-scans']);
    const names = new Set(PLUGIN_DEPENDENCIES.filter((d) => onDemand.has(d.plugin)).map((d) => d.name));
    for (const route of routes('src/routes')) {
      for (const [name, chain] of packagesLoadedBy(root, [route])) expect(names.has(name), `${name} through ${chain.join(' > ')}`).toBe(false);
    }
  });
});
