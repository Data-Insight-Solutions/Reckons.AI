import { describe, expect, it } from 'vitest';
import type { Source, Statement } from '$lib/rdf/types';
import { existsSync } from 'node:fs';
import { FEATURES, MAKES, filterFacets } from '$lib/plugins/facets';
import { galleryItems } from '$lib/plugins/gallery';
import { PLUGINS } from '$lib/plugins/library';
import { settingsIndex } from '$lib/plugins/settings-index';
import { DEFAULT_SETTINGS } from '$lib/storage/db';
import { documentFile, draftOf } from '../document';
import { OUTPUTS, OUTPUT_IDS, isReady, type OutputKind } from '../kinds';
const P = 'urn:kbase:predicate/', C = 'urn:kbase:concept/', L = 'http://www.w3.org/2000/01/rdf-schema#label';
const st = (s: string, p: string, o: string, over: object = {}) => ({ id: s + p + o, s: { kind: 'iri', value: C + s }, p: { kind: 'iri', value: p }, o: { kind: o.startsWith('urn:') ? 'iri' : 'literal', value: o }, status: 'confirmed', sourceId: 'a', ...over }) as unknown as Statement;
const ALL = [st('tea', L, 'Tea'), st('pot', L, 'The pot'), st('tea', `${P}description`, 'A warm drink.'), st('tea', `${P}made-in`, `${C}pot`), st('tea', `${P}cost`, '2', { status: 'pending' }), st('tea', `${P}photo`, 'data:image/png;base64,AA'), st('pot', `${P}holds`, 'one liter', { sourceId: 'b' })];
const SOURCES = [{ id: 'a', title: 'Notes on tea' }, { id: 'b', title: 'The shop' }] as Source[];

describe('a document from what is known', () => {
  it('holds the accepted facts of one thing by their names, and where these alone came from', () => {
    expect(draftOf(ALL, SOURCES, `${C}tea`, 'x')).toEqual({ title: 'Tea', body: 'A warm drink.\n\n- Made in: The pot', sources: ['Notes on tea'], left: 0 });
  });
  it('has one part for each thing when nothing is selected', () => {
    const d = draftOf(ALL, SOURCES, '', 'Kitchen'); expect(d.title).toBe('Kitchen'); expect(d.body).toContain('# Tea\nA warm drink.'); expect(d.body).toContain('# The pot\n- Holds: one liter'); expect(d.sources).toHaveLength(2);
  });
  it('keeps what was written as text, never as code', () => {
    const html = documentFile('<i>T</i>', '# One\n- a <script>\nand more', ['<b>']); expect(html).not.toMatch(/<script|<i>T|<b><\/li>/); expect(html).toMatch(/<h2>One<\/h2><ul><li>a .*<\/li><\/ul><p>and more<\/p>/);
  });
});

describe('what can make each type of output', () => {
  const kinds = OUTPUT_IDS.map((id) => [id, OUTPUTS[id] as OutputKind] as const);
  it('names a way for every type, and plugins that say the same in the gallery', () => {
    expect([...OUTPUT_IDS].sort()).toEqual(Object.keys(MAKES).sort());
    for (const [id, k] of kinds) { expect(k.here || k.ways.length, id).toBeTruthy(); for (const w of k.ways) { for (const b of w.by) expect(PLUGINS.find((p) => p.id === b)?.makes, `${b} makes ${id}`).toContain(id); if (w.on) expect(existsSync(`src/routes/(app)${w.on.page}/+page.svelte`), w.on.page).toBe(true); } }
  });
  it('is ready only when all of one way is connected, and it works in this editor', () => {
    expect(isReady(OUTPUTS.model, (id) => id === 'make-pictures' || id === 'meshy')).toBe(false); expect(isReady(OUTPUTS.model, (id) => id.startsWith('make-'))).toBe(true); expect(isReady(OUTPUTS.pdf, () => false)).toBe(true);
  });
  it('can be filtered by in the gallery and in the settings, and every type finds something in the gallery', () => {
    const g = galleryItems(DEFAULT_SETTINGS); for (const make of OUTPUT_IDS) if (make !== 'meme') expect(filterFacets(g, { make }).length, make).toBeGreaterThan(0);
    expect(filterFacets(g, { make: 'model' }).map((i) => i.id).sort()).toEqual(['3d-shops', 'free-objects', 'make-pictures', 'make-splats', 'meshy', 'poly-haven', 'sketchfab']); expect(filterFacets(settingsIndex(DEFAULT_SETTINGS), { make: 'model', feature: 'show' }).map((e) => e.id)).toEqual(['s-meshy', 's-poly-haven', 's-sketchfab', 's-free-objects', 's-3d-shops']); expect(FEATURES.show).toBeTruthy();
  });
});
