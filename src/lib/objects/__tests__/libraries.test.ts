import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { packGlb, resized, wrongWith } from '../glb';
import { LIBRARIES, LIBRARY_IDS, match, polyHavenFiles, polyHavenList, searchSketchfab, sketchfabList } from '../libraries';
import { PLUGINS } from '../../plugins/library';

const enc = (s: string) => new TextEncoder().encode(s);
const jsonOf = (g: Uint8Array) => JSON.parse(new TextDecoder().decode(g.subarray(20, 20 + new DataView(g.buffer).getUint32(12, true))));
const sf = (over: object = {}) => ({ uid: 'a1', name: 'Lantern', viewerUrl: 'https://sketchfab.com/3d-models/lantern-a1', isDownloadable: true, isAgeRestricted: false, faceCount: 900, license: { label: 'CC Attribution' }, user: { displayName: 'A Maker' }, thumbnails: { images: [{ width: 1024, url: 'https://media.sketchfab.com/l.jpeg' }, { width: 256, url: 'https://media.sketchfab.com/s.jpeg' }] }, archives: { glb: { size: 5000 } }, ...over });
afterEach(() => vi.unstubAllGlobals());

describe('the object libraries (F307.1)', () => {
  it('has a plugin for each, which says what it costs and what it sends', () => {
    for (const id of LIBRARY_IDS) { const p = PLUGINS.find((x) => x.id === id)!; expect(p.cost, id).toBeTruthy(); expect(p.sends, id).toBeTruthy(); expect(p.makes).toEqual(['model']); }
    expect(PLUGINS.filter((p) => p.use).map((p) => p.id).sort()).toEqual([...LIBRARY_IDS].sort());
    expect(LIBRARY_IDS.map((i) => PLUGINS.find((p) => p.id === i)!.cost!.split(/[ ,]/)[0])).toEqual(['Free', 'Free', 'Free', 'Paid']);
    for (const l of LIBRARY_IDS) for (const s of LIBRARIES[l].shops ?? []) expect(s.url).toMatch(/^https:/);
  });
  it('may reach only the addresses that the page allows', () => {
    const csp = readFileSync('src/app.html', 'utf8').match(/connect-src 'self'([^;]*)/)![1]; for (const h of ['api.polyhaven.com', 'dl.polyhaven.org', 'api.sketchfab.com']) expect(csp).toContain(`https://${h}`);
  });
  it('searches Poly Haven on this device: every word, and names first', () => {
    const all = polyHavenList({ box: { name: 'Wooden Box', tags: ['lantern'], categories: [], authors: { Ann: 'All' }, polycount: 12, thumbnail_url: 'https://cdn.polyhaven.com/a.png' }, lamp: { name: 'Lantern 01', tags: ['wooden'], authors: {} }, '../bad': { name: 'x' } });
    expect(all).toHaveLength(2); expect(match(all, 'lantern wooden').map((x) => x.id)).toEqual(['box', 'lamp']); expect(match(all, 'lantern').map((x) => x.id)).toEqual(['lamp', 'box']); expect(match(all, 'sofa')).toEqual([]);
    expect(all[0]).toMatchObject({ maker: 'Ann', license: { name: 'CC0', credit: false }, page: 'https://polyhaven.com/a/box', triangles: 12 });
  });
  it('shows only Sketchfab objects that may be used in a business and that anybody may see', () => {
    const got = sketchfabList({ results: [sf(), sf({ license: { label: 'CC Attribution-NonCommercial' } }), sf({ license: { label: 'Standard' } }), sf({ isAgeRestricted: true }), sf({ isDownloadable: false }), sf({ viewerUrl: 'https://evil.test/x' }), sf({ viewerUrl: 'javascript:alert(1)' })] });
    expect(got).toEqual([expect.objectContaining({ name: 'Lantern', maker: 'A Maker', picture: 'https://media.sketchfab.com/s.jpeg', bytes: 5000, license: expect.objectContaining({ name: 'CC BY 4.0', credit: true }) })]); expect(sketchfabList(null)).toEqual([]);
  });
  it('asks Sketchfab without a sign-in, and says in words what went wrong', async () => {
    const f = vi.fn().mockResolvedValue(new Response('{}', { status: 429 })); vi.stubGlobal('fetch', f); await expect(searchSketchfab('a b')).rejects.toThrow('slow down');
    expect(f.mock.calls[0][0]).toContain('licenses=cc0%2Cby%2Cby-sa'); expect(f.mock.calls[0][1]).toEqual({ credentials: 'omit' }); f.mockRejectedValue(new TypeError('x')); await expect(searchSketchfab('a')).rejects.toThrow('did not answer');
  });
  it('fetches files from Poly Haven only', () => {
    const files = (url: string) => ({ gltf: { '1k': { gltf: { url: 'https://dl.polyhaven.org/a.gltf', size: 5, include: { 'a.bin': { url, size: 4 } } } } } });
    expect(polyHavenFiles(files('https://dl.polyhaven.org/a.bin')).map((p) => p.path)).toEqual(['', 'a.bin']); expect(() => polyHavenFiles(files('https://evil.test/a.bin'))).toThrow(); expect(() => polyHavenFiles({})).toThrow();
  });
});

describe('one file for one object', () => {
  const gltf = { asset: { version: '2.0' }, buffers: [{ uri: 'a.bin', byteLength: 5 }], bufferViews: [{ buffer: 0, byteOffset: 1, byteLength: 4 }], images: [{ uri: 'textures/a%20b.jpg' }] };
  const files = new Map([['', enc(JSON.stringify(gltf))], ['a.bin', new Uint8Array([9, 1, 2, 3, 4])], ['textures/a b.jpg', new Uint8Array([7, 7, 7])]]);
  it('packs the shape and the pictures into one GLB that is whole', () => {
    const g = packGlb(files), j = jsonOf(g), bin = 28 + new DataView(g.buffer).getUint32(12, true); expect(wrongWith(g)).toBe(''); expect(g.length % 4).toBe(0);
    expect(j.buffers).toEqual([{ byteLength: 12 }]); expect(j.images).toEqual([{ mimeType: 'image/jpeg', bufferView: 1 }]); expect([...g.subarray(bin + 1, bin + 5)]).toEqual([1, 2, 3, 4]); expect([...g.subarray(bin + j.bufferViews[1].byteOffset, bin + j.bufferViews[1].byteOffset + 3)]).toEqual([7, 7, 7]);
    expect(() => packGlb(new Map([['', files.get('')!]]))).toThrow('missing');
  });
  it('gives an object another size without touching its shape', () => {
    const with2 = new Map(files).set('', enc(JSON.stringify({ ...gltf, nodes: [{ mesh: 0 }], scenes: [{ nodes: [0] }] }))), g = packGlb(with2), r = resized(g, [1, 2, 0], 10), j = jsonOf(r);
    expect(wrongWith(r)).toBe(''); expect(j.scenes[0].nodes).toEqual([1]); expect(j.nodes[1]).toMatchObject({ children: [0], scale: [10, 10, 10], translation: [-10, -20, 0] }); expect([...r.slice(-12)]).toEqual([...g.slice(-12)]);
  });
  it('refuses a file that would not show, and says what to do', () => {
    const g = packGlb(files); expect(wrongWith(enc('PK a zip file, long enough to read'))).toContain('not a GLB'); expect(wrongWith(new Uint8Array(3))).toContain('not a GLB'); expect(wrongWith(g.slice(0, -4))).toContain('damaged');
    const j = enc(JSON.stringify({ images: [{ uri: 'x.png' }] }).padEnd(32)), loose = new Uint8Array(20 + j.length), v = new DataView(loose.buffer); [0x46546c67, 2, loose.length, j.length, 0x4e4f534a].forEach((n, i) => v.setUint32(i * 4, n, true)); loose.set(j, 20); expect(wrongWith(loose)).toContain('other files');
    expect(wrongWith(new Uint8Array(40_000_001))).toContain('smaller');
  });
});
