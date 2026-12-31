import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { SPELLBOOK_FACTS } from '../registry';
import { PREDICATE } from '../settings';
import { isRetired } from '../spaces';

it('vendors licensed, hash-verified models with embedded buffers and textures', () => {
  const models = SPELLBOOK_FACTS.filter(f => f.predicate === 'urn:kbase:asset/model');
  expect(models).toHaveLength(17);
  for (const model of models) {
    const facts = SPELLBOOK_FACTS.filter(f => f.subject === model.subject);
    const bytes = readFileSync(`static/${model.object}`);
    expect(facts.find(f => f.predicate === PREDICATE + 'license')?.object).toBe('CC0-1.0');
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(facts.find(f => f.predicate === PREDICATE + 'sha256')?.object);
    expect(bytes.readUInt32LE(0)).toBe(0x46546c67);
    expect(bytes.readUInt32LE(4)).toBe(2);
    expect(bytes.readUInt32LE(8)).toBe(bytes.length);
    const json = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString());
    for (const buffer of json.buffers) expect(buffer.uri).toBeUndefined();
    for (const image of json.images ?? []) { expect(image.uri).toBeUndefined(); expect(image.bufferView).toBeTypeOf('number'); }
  }
  const sky = SPELLBOOK_FACTS.find(f => f.predicate === PREDICATE + 'has-file' && f.object.endsWith('spell-sky.hdr'))!;
  const bytes = readFileSync(sky.object);
  expect(bytes.subarray(0, 10).toString()).toContain('#?RADIANCE');
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(SPELLBOOK_FACTS.find(f => f.subject === sky.subject && f.predicate === PREDICATE + 'sha256')?.object);
});

it('names who made every scanned thing, surface and view, with its license and checksum', () => {
  const files = readdirSync('static/assets/spells').map(f => `assets/spells/${f}`);
  expect(files.filter(f => f.endsWith('.glb')).length).toBe(15); expect(files.filter(f => f.endsWith('.webp')).length).toBe(7 * 3 + 3);
  for (const file of files) {
    const at = SPELLBOOK_FACTS.find(f => f.predicate === PREDICATE + 'asset-path' && f.object === file); expect(at, file).toBeTruthy();
    const facts = SPELLBOOK_FACTS.filter(f => f.subject === at!.subject), bytes = readFileSync(`static/${file}`);
    expect(createHash('sha256').update(bytes).digest('hex'), file).toBe(facts.find(f => f.predicate === PREDICATE + 'sha256')?.object);
    if (!file.endsWith('-view.webp')) expect(facts.find(f => f.predicate === PREDICATE + 'license')?.object, file).toBe('CC0-1.0');
    expect(facts.some(f => /creator$/.test(f.predicate) && f.object), file).toBe(true);
  }
});

it('takes back only the simple models the game itself had put there', async () => {
  const url = (bytes: Buffer) => `data:model/gltf-binary;base64,${bytes.toString('base64')}`;
  expect(await isRetired(url(readFileSync('static/assets/models/spell-plant.glb')))).toBe(true);
  expect(await isRetired(url(readFileSync('static/assets/models/spell-pine.glb')))).toBe(false); // still in use
  expect(await isRetired(url(Buffer.from('somebody made this')))).toBe(false);
  expect(await isRetired('https://example.org/chest.glb')).toBe(false);
});
