import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { describeHidden, findHidden, pictureEnd, stopsListing } from '../hidden-content';

const enc = (s: string) => new TextEncoder().encode(s);
const kinds = (text: string) => findHidden({ 'a.ttl': enc(text) }).map((f) => f.kind);
const png = (extra = 0) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 2, 0x49, 0x44, 0x41, 0x54, 1, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82, ...Array(extra).fill(7)]);

describe('text nobody can see', () => {
  it.each(['a\u200Bb', 'a\u200Db', 'x\u202Eabc', 'hi\u{E0068}\u{E0069}', '"a\\u200Bb"', '\uFEFFok\uFEFF'])('finds %j', (t) => expect(kinds(t)).toEqual(['invisible-text']));
  it.each(['plain text', '👩‍🚀 and 👨‍👩‍👧', 'می‌خواهم', '\uFEFFstarts with a mark', '🏴󠁧󠁢󠁳󠁣󠁴󠁿'])('leaves %j alone', (t) => expect(kinds(t)).toEqual([]));
  it('stops a listing', () => expect(findHidden({ a: enc('a\u200Bb') }).every(stopsListing)).toBe(true));
});
describe('data after a picture', () => {
  it('knows where a PNG and a JPEG end', () => {
    expect(pictureEnd(png())).toBe(png().length);
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2, 5, 0xff, 0, 6, 0xff, 0xd9]);
    expect(pictureEnd(jpeg)).toBe(12); expect(pictureEnd(enc('text'))).toBeNull(); expect(pictureEnd(new Uint8Array([0xff, 0xd8, 0xff]))).toBeNull();
  });
  it('counts the bytes', () => { expect(findHidden({ 'a.png': png() })).toEqual([]); expect(findHidden({ 'a.png': png(9) })).toMatchObject([{ kind: 'data-after-picture', count: 9 }]); });
});
describe('encoded passages and contact details', () => {
  it('finds a long encoded passage, but not a hash, an address or a picture in the text', () => {
    expect(kinds(`"${'aB3dE5'.repeat(20)}"`)).toEqual(['encoded-text']);
    expect(kinds('ab12'.repeat(16) + ' ' + 'long-words-with-dashes-'.repeat(6) + ' data:image/png;base64,' + 'aB3d'.repeat(60))).toEqual([]);
  });
  it.each(['write to someone@example.com', 'call 555-010-0199 today', 'call (555) 010-0199', 'https://discord.gg/abc123', 'my snap is fox_fan_9', 'Discord: foxfan#1234'])('finds %j', (t) => expect(kinds(t)).toEqual(['contact-details']));
  it.each(['2026-12-30', 'position 5.30 0.38 -3.10', 'v0.3.0', 'a snap of the fingers', 'discord between friends', 'urn:x:123-456-7890'])('leaves %j alone', (t) => expect(kinds(t)).toEqual([]));
  it('does not stop a listing, and does not repeat what it found', () => {
    const [f] = findHidden({ 'a.ttl': enc('someone@example.com') });
    expect(stopsListing(f)).toBe(false); expect(describeHidden(f)).toBe('a.ttl: 1 × e-mail address');
  });
});
it('the starter files that come with the app hide nothing', () => {
  const files = Object.fromEntries(readdirSync('static').filter((n) => /^starter-.*\.ttl$/.test(n)).map((n) => [n, new Uint8Array(readFileSync(`static/${n}`))]));
  expect(Object.keys(files).length).toBeGreaterThan(5);
  expect(findHidden(files).filter((f) => stopsListing(f) || f.kind === 'encoded-text').map(describeHidden)).toEqual([]);
});
