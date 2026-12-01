import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { SPELLBOOK_FACTS } from '../registry';
import { PREDICATE } from '../settings';

it('vendors licensed, hash-verified models with embedded buffers and textures', () => {
  const models = SPELLBOOK_FACTS.filter(f => f.predicate === 'urn:kbase:asset/model');
  expect(models).toHaveLength(13);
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

it('packages the six PBR maps with verified hashes and CC0 provenance', () => {
  const maps = SPELLBOOK_FACTS.filter(f => f.predicate === PREDICATE + 'asset-path' && f.object.startsWith('assets/materials/'));
  expect(maps).toHaveLength(6);
  for (const map of maps) {
    const facts = SPELLBOOK_FACTS.filter(f => f.subject === map.subject), bytes = readFileSync(`static/${map.object}`);
    expect(bytes.toString('ascii', 8, 12)).toBe('WEBP');
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(facts.find(f => f.predicate === PREDICATE + 'sha256')?.object);
    expect(facts.find(f => f.predicate === PREDICATE + 'license')?.object).toBe('CC0-1.0');
    expect(facts.find(f => f.predicate === PREDICATE + 'creator')?.object).toBe('Rob Tuytel');
  }
});
