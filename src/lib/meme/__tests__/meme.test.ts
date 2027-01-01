import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Statement } from '$lib/rdf/types';
import { SITUATIONS, situationFile, type SituationId } from '../kit';
import { memeRows, memesIn, nameOf, okLink, place, readMeme, safeMeme, type Meme } from '../plan';
import { byRule, ideasIn, rules, shape, short } from '../words';
import { wrap } from '../draw';
import { memeFile } from '../file';
import { OUTPUTS } from '$lib/outputs/kinds';

const meme = (more: Partial<Meme> = {}): Meme => ({ picture: 'no-yes', words: place('no-yes', ['Reading the manual', 'Pressing every button']), look: 'outline', news: 'The new machine arrived.', link: 'https://example.org/a', means: 'We never read the manual', from: 'ours', ...more });
const PNG = 'data:image/png;base64,AAAA', ME = 'urn:kbase:concept/meme-1';
const rows = (m: Meme, about = ''): Statement[] => memeRows(m, PNG, about).map((r, i) => ({ id: String(i), s: { kind: 'iri', value: ME }, p: { kind: 'iri', value: r.p }, o: { kind: r.iri ? 'iri' : 'literal', value: r.o }, g: { kind: 'iri', value: 'urn:g' }, sourceId: 's', confidence: 1, status: 'refined', createdAt: 1, updatedAt: 1 }) as Statement);

describe('a meme', () => {
  it('has a drawing for every situation, and words that fit its places', () => { for (const [id, s] of Object.entries(SITUATIONS)) { expect(existsSync(`static${situationFile(id as SituationId)}`), id).toBe(true); for (const t of s.start) expect(t.length, id).toBe(s.slots.length); } });
  it('is the same after it was kept', () => { const m = meme({ look: 'strip' }), all = rows(m, 'urn:kbase:concept/machine'); expect(readMeme(all, ME)).toEqual(m); expect(memesIn(all)).toEqual([ME]); expect(all.some((s) => s.p.value.endsWith('/about') && s.o.value === 'urn:kbase:concept/machine')).toBe(true); });
  it('is not read once it was rejected', () => { const all = rows(meme()).map((s) => ({ ...s, status: 'rejected' as const })); expect(memesIn(all)).toEqual([]); expect(readMeme(all, ME)).toBeNull(); });
  it('takes nothing from outside that could call a website or break the page', () => {
    expect(safeMeme({ picture: 'https://example.org/spy.png' })).toBeNull(); expect(safeMeme({ picture: 'constructor' })).toBeNull(); expect(safeMeme(null)).toBeNull(); expect(okLink('javascript:alert(1)')).toBe('');
    const m = safeMeme({ picture: 'waiting', words: [{ text: 5, x: 'a', y: 99, size: Infinity }, null, ...Array(20).fill({ text: 'x' })], look: 'odd', news: { a: 1 } })!; expect(m.words).toHaveLength(6); expect(m.words[0]).toEqual({ text: '', x: 0.5, y: 1, w: 0.94, size: 1 }); expect(m.look).toBe('outline'); expect(m.news).toBe('');
  });
  it('sends its context in the file, behind one tap, with every word escaped', () => { const f = memeFile(meme({ news: '<script>alert(1)</script>', words: [{ text: '"><b>', x: 0, y: 0, w: 1, size: 1 }] }), PNG); expect(f).not.toContain('<script'); expect(f).not.toContain('"><b>'); expect(f).toContain('<details><summary>What this is about'); expect(memeFile(meme({ news: '', means: '', link: '' }), PNG)).not.toContain('<details>'); });
  it('remembers where its picture came from', () => { const own = safeMeme(meme({ picture: PNG }))!; expect(own.from).toBe('own'); expect(readMeme(rows(own), ME)).toEqual(own); expect(safeMeme(meme({ picture: PNG, from: 'drawn' }))!.from).toBe('drawn'); expect(safeMeme(meme({ from: 'own' }))!.from).toBe('ours'); });
  it('is named after its words', () => { expect(nameOf(meme())).toBe('Reading the manual / Pressing every button'); expect(nameOf(meme({ words: [] }))).toBe('Not this, but that'); });
});
describe('the words', () => {
  it('begin with what the person typed', () => { expect(byRule(meme())[0]).toEqual(['The new machine arrived', 'We never read the manual']); expect(byRule({ picture: 'new-thing', news: '', means: '' })[0]).toEqual(['', 'Me', '']); expect(byRule({ picture: 'no-yes', news: 'costs $& $1', means: 'x' })[0][0]).toBe('costs $& $1'); });
  it('are cut between words', () => { expect(short('One. Two.')).toBe('One. Two'); expect(short(`One thing. ${'and more '.repeat(9)}`)).toBe('One thing'); expect(short('The council has decided to close the bridge for eleven months from tomorrow')).toBe('The council has decided to close the bridge for eleven months from…'); expect(short(`Really? ${'Yes '.repeat(20)}`)).toBe('Really?'); });
  it('ask a model for exactly as many texts as the picture has places', () => { expect(rules({ picture: 'two-doors' })).toContain('exactly 3 short texts'); expect(shape(3).properties.ideas.items.maxItems).toBe(3); expect(ideasIn({ ideas: [['a', 'b'], ['a', 'b'], ['a'], 'x', ['', ''], [1, 2], [' c ', 'd']] }, 2)).toEqual([['a', 'b'], ['c', 'd']]); expect(ideasIn(null, 2)).toEqual([]); expect(ideasIn({ ideas: [['Who: me.', 'well...']] }, 2, ['Who', 'What'])).toEqual([['me', 'well...']]); });
  it('wrap between words, and inside a word only when they must', () => { const w = (t: string) => t.length; expect(wrap('one two three', 7, w)).toEqual(['one two', 'three']); expect(wrap('abcdefghij kl', 4, w)).toEqual(['abcd', 'efgh', 'ij', 'kl']); expect(wrap('  ', 4, w)).toEqual([]); });
});
it('every output type has an editor file', async () => { for (const o of Object.values(OUTPUTS)) expect((o.editor.toString().match(/(\w+Panel)\.svelte/) ?? [])[1]).toSatisfy((n: string) => existsSync(`src/lib/outputs/${n}.svelte`)); });
