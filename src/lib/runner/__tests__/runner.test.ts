import { describe, expect, it } from 'vitest';
import * as file from '../../../../static/runner.mjs';
import { doorIn } from '../client';
import { cutSheet } from '../../book/cut';
import { SHEETS, placeWords, readDraft, sheetWords } from '../../book/wish';
import { bookTurtle, finished, placeOf, poseOf, readBook, type Book } from '../../book/plan';
import { importTurtleFull } from '$lib/rdf/import-ttl';

// One file without types, so that it can be downloaded and run as it is.
const { PLUGINS, checkJob, home, makeQueue, missing, okHost, okOrigin, plainWords, why } = file as unknown as { PLUGINS: Record<string, unknown> } & Record<'checkJob' | 'home' | 'makeQueue' | 'missing' | 'okHost' | 'okOrigin' | 'plainWords' | 'why', (...a: unknown[]) => any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const pic = { kind: 'picture', prompt: 'a hill', width: 1024, height: 1024, seed: 3 }, until = async (f: () => boolean) => { for (let i = 0; i < 200 && !f(); i++) await new Promise((r) => setTimeout(r, 5)); };
describe('who may use the runner', () => {
  it('lets in pages of Reckons.AI and nobody else', () => {
    for (const o of ['https://reckons.ai', 'https://feat-a.reckons-ai.pages.dev', 'http://localhost:5173']) expect(okOrigin(o), o).toBe(true);
    for (const o of ['https://reckons.ai.evil.com', 'https://evil-reckons.ai', 'http://reckons.ai', 'https://a.b.reckons-ai.pages.dev', 'https://reckons-ai.pages.dev.evil.com', 'null', '', undefined, 'http://localhost.evil.com:80']) expect(okOrigin(o), String(o)).toBe(false);
    expect(okHost('localhost:8717', 8717)).toBe(true); for (const h of ['evil.com:8717', 'localhost:1', 'localhost', undefined]) expect(okHost(h, 8717)).toBe(false);
    expect(doorIn(`#runner=8717.${'a'.repeat(32)}`)).toEqual({ port: 8717, code: 'a'.repeat(32) }); for (const h of ['#runner=8717.', '#runner=99999.' + 'a'.repeat(32), '#runner=1@evil.com.' + 'a'.repeat(32)]) expect(doorIn(h)).toBeNull();
  });
  it('takes two kinds of jobs and no command', () => {
    expect(checkJob({ ...pic, like: 'a'.repeat(16) })).toMatchObject(pic); for (const j of [null, {}, { kind: 'shell' }, { ...pic, prompt: '' }, { ...pic, width: 1000 }, { ...pic, width: 9999 }, { ...pic, like: '../../etc/passwd' }, { ...pic, prompt: '日本' }, { kind: 'story', rules: 'a', wish: 'b' }]) expect(() => checkJob(j), JSON.stringify(j)).toThrow();
    expect(plainWords('Ein “müder” Fuchs – groß')).toBe('Ein "muder" Fuchs - gross');
  });
});
describe('plugins and systems', () => {
  it('each part names its publisher, language, license, address and checksum', () => { for (const p of Object.values(PLUGINS) as { parts: Record<string, Record<string, string | null>>; models: Record<string, string>[] }[]) { expect(Object.keys(p.parts).sort()).toEqual(['darwin-arm64', 'linux-x64', 'win32-x64']); for (const x of [...Object.values(p.parts), ...p.models]) { expect(x.sha256).toMatch(/^[a-f0-9]{64}$/); expect(x.url).toMatch(/^https:\/\/(github\.com|huggingface\.co)\//); expect(x.license).toBeTruthy(); } for (const x of Object.values(p.parts)) { expect(x.publisher && x.language).toBeTruthy(); expect(x.tried === null || /^\d{4}-\d\d-\d\d$/.test(x.tried!)).toBe(true); } } });
  it('lists the model that both use once, and keeps its files where each system does', () => {
    const l = missing(['pictures', 'stories'], '/nowhere', 'win32-x64') as { what: string; size: number }[]; expect(l.filter((x) => x.what === 'model')).toHaveLength(3); expect(l.reduce((n, x) => n + x.size, 0) / 1e9).toBeCloseTo(7.1, 1);
    expect(home('win32', { LOCALAPPDATA: 'C:\\Users\\J\\AppData\\Local' }, 'C:\\Users\\J')).toBe('C:\\Users\\J\\AppData\\Local\\Reckons\\runner'); expect(home('darwin', {}, '/Users/j')).toBe('/Users/j/Library/Application Support/Reckons/runner');
  });
  it('says what to do when a program does not start', () => { expect(why(3221225781, '')).toContain('Visual C++'); expect(why(1, 'ErrorOutOfDeviceMemory')).toContain('memory'); });
});
describe('the queue', () => {
  it('does one job at a time, in order, goes on after a failure, and can drop a job', async () => {
    const order: string[] = []; let now = 0, most = 0; const q = makeQueue('/tmp', { picture: async (j: { ask: { prompt: string } }) => { most = Math.max(most, ++now); await new Promise((r) => setTimeout(r, 10)); now--; order.push(j.ask.prompt); if (j.ask.prompt === 'b') throw new Error('broken'); return {}; } }, () => {});
    const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((prompt) => q.add({ kind: 'picture', prompt })); expect(q.view(d).ahead).toBe(3); q.cancel(c.id); await until(() => d.state === 'done'); expect(order).toEqual(['a', 'b', 'd']); expect(most).toBe(1); expect(q.view(b)).toMatchObject({ state: 'failed', error: 'broken' }); expect([a.state, c.state]).toEqual(['done', 'cancelled']);
  });
});
describe('a book from a wish', () => {
  const draft = () => ({ title: 'T', hero: 'Pip', looks: 'a tiny green dragon', wears: 'a red scarf', places: [{ id: 'a', name: 'Cave', looks: 'a cave', light: 'firelight' }, { id: 'b', name: 'Unused', looks: 'x', light: 'rain' }], pages: ['One.', 'Two.', 'Three.'].map((text) => ({ text, place: 'a', pose: 'run' })) });
  it('checks what the writer gave, and paints no place that no page uses', () => {
    const d = readDraft({ ...draft(), pages: [...draft().pages, { text: 'Four.', place: 'z', pose: 'fly' }] }); expect(d.places.map((p) => [p.id, p.like])).toEqual([['own-a', 'hearth']]); expect(d.pages[3]).toEqual({ text: 'Four.', place: 'own-a', pose: 'front' });
    for (const x of [null, {}, { ...draft(), looks: '' }, { ...draft(), places: [] }, { ...draft(), pages: [] }]) expect(() => readDraft(x)).toThrow('cannot be used');
  });
  it('says the same about the character for every sheet, within what the runner takes', () => { const d = readDraft(draft()); for (const n of [0, 1]) { expect(SHEETS[n]).toHaveLength(6); expect(sheetWords(d, n)).toContain('Pip, a tiny green dragon, wearing: a red scarf'); expect(() => checkJob({ ...pic, prompt: sheetWords(d, n), width: 1536 })).not.toThrow(); } expect(placeWords(d.places[0])).toContain('warm firelight'); });
  it('cuts drawings off the paper, keeps white inside them, and drops the shadow and the dust', () => {
    const w = 300, h = 200, px = new Uint8ClampedArray(w * h * 4).fill(255), box = (x: number, y: number, bw: number, bh: number, c: number[]) => { for (let j = y; j < y + bh; j++) for (let i = x; i < x + bw; i++) px.set([...c, 255], (j * w + i) * 4); }, a = (x: number, y: number) => px[(y * w + x) * 4 + 3];
    box(20, 20, 50, 60, [200, 60, 40]); box(35, 35, 12, 12, [255, 255, 255]); box(15, 80, 60, 8, [226, 224, 236]); box(220, 120, 40, 50, [40, 90, 60]); box(150, 50, 2, 2, [0, 0, 0]);
    expect(cutSheet(px, w, h)).toEqual([{ cell: 0, x: 20, y: 20, w: 50, h: 60 }, { cell: 5, x: 220, y: 120, w: 40, h: 50 }]); expect([a(40, 40), a(45, 60), a(45, 84), a(150, 50), a(2, 2)]).toEqual([255, 255, 0, 0, 0]); expect(a(20, 50)).toBeLessThan(255);
  });
  it('keeps its character and places as statements, and comes back the same', async () => {
    const D = 'data:image/webp;base64,AAAA', d = readDraft(draft()), b: Book = finished({ title: 'T', by: '', hero: 'Pip', looks: d.looks, wears: d.wears, cast: { front: D, run: `${D}BBBB` }, places: d.places.map((p) => ({ ...p, picture: D })), pages: d.pages.map((p) => ({ ...p, flip: false, own: '' })) });
    const rows = (await importTurtleFull(bookTurtle(b), { name: 'b.ttl' })).statements.map((s, i) => ({ ...s, status: 'confirmed' as const, updatedAt: i })); expect(readBook(rows)).toEqual(b); expect(placeOf(b, 'own-a')).toMatchObject({ name: 'Cave', picture: D }); expect([poseOf(b, 'run'), poseOf(b, 'cry')]).toEqual([`${D}BBBB`, D]);
    const without = finished({ ...b, places: [] }); expect(without.pages[0].place).toBe('hill');
  });
});
