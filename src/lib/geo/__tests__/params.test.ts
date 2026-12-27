import { describe, it, expect } from 'vitest';
import { parsePlaceParams, placeQuery, SPAN_OPTIONS, EXAG_OPTIONS } from '$lib/geo/params';

function u(qs: string): URL {
  return new URL(`https://reckons.ai/geo${qs}`);
}

describe('parsePlaceParams', () => {
  it('parses a full deep link', () => {
    // Synthetic coordinates — regression tests never carry real property locations.
    const p = parsePlaceParams(u('?lat=40.123456&lon=-88.654321&label=Test%20plot&span=0.04&exag=5&coastal=1&xcheck=true'));
    expect(p).not.toBeNull();
    expect(p!.latitude).toBeCloseTo(40.123456, 6);
    expect(p!.longitude).toBeCloseTo(-88.654321, 6);
    expect(p!.label).toBe('Test plot');
    expect(p!.spanDeg).toBe(0.04);
    expect(p!.exaggeration).toBe(5);
    expect(p!.coastal).toBe(true);
    expect(p!.crossCheck).toBe(true);
  });

  it('defaults view params when absent', () => {
    const p = parsePlaceParams(u('?lat=44.9&lon=-93.2'));
    expect(p!.spanDeg).toBe(0.08);
    expect(p!.exaggeration).toBe(2);
    expect(p!.coastal).toBe(false);
    expect(p!.crossCheck).toBe(false);
    expect(p!.label).toBe('');
  });

  it('refuses an empty lat= — Number("") === 0 is a fabricated coordinate, not absence', () => {
    expect(parsePlaceParams(u('?lat=&lon=-93.2'))).toBeNull();
    expect(parsePlaceParams(u('?lat=%20&lon=-93.2'))).toBeNull();
  });

  it('refuses missing, garbage and out-of-range coordinates', () => {
    expect(parsePlaceParams(u('?lon=-93.2'))).toBeNull();
    expect(parsePlaceParams(u('?lat=44.9'))).toBeNull();
    expect(parsePlaceParams(u('?lat=abc&lon=-93.2'))).toBeNull();
    expect(parsePlaceParams(u('?lat=91&lon=-93.2'))).toBeNull();
    expect(parsePlaceParams(u('?lat=44.9&lon=-181'))).toBeNull();
    expect(parsePlaceParams(u('?lat=44.9&lon=-180'))).not.toBeNull();
    expect(parsePlaceParams(u('?lat=90&lon=0'))).not.toBeNull();
  });

  it('clamps span and exaggeration into sane ranges', () => {
    expect(parsePlaceParams(u('?lat=0&lon=0&span=0.001'))!.spanDeg).toBe(0.01);
    expect(parsePlaceParams(u('?lat=0&lon=0&span=5'))!.spanDeg).toBe(2);
    expect(parsePlaceParams(u('?lat=0&lon=0&exag=0'))!.exaggeration).toBe(1);
    expect(parsePlaceParams(u('?lat=0&lon=0&exag=999'))!.exaggeration).toBe(50);
    expect(parsePlaceParams(u('?lat=0&lon=0&span=abc'))!.spanDeg).toBe(0.08);
  });

  it('treats flags as 1/true/yes only', () => {
    expect(parsePlaceParams(u('?lat=0&lon=0&coastal=yes'))!.coastal).toBe(true);
    expect(parsePlaceParams(u('?lat=0&lon=0&coastal=0'))!.coastal).toBe(false);
    expect(parsePlaceParams(u('?lat=0&lon=0&coastal=maybe'))!.coastal).toBe(false);
  });

  it('caps the label and ignores unknown params', () => {
    const long = 'x'.repeat(200);
    const p = parsePlaceParams(u(`?lat=0&lon=0&label=${long}&view=whatever`));
    expect(p!.label).toHaveLength(120);
  });
});

describe('placeQuery', () => {
  it('round-trips through the parser', () => {
    const qs = placeQuery({ latitude: 40.123456, longitude: -88.654321, label: 'Test plot' });
    const p = parsePlaceParams(u(qs));
    expect(p!.latitude).toBeCloseTo(40.123456, 6);
    expect(p!.longitude).toBeCloseTo(-88.654321, 6);
    expect(p!.label).toBe('Test plot');
  });

  it('omits an empty label', () => {
    const qs = placeQuery({ latitude: 1, longitude: 2 });
    expect(qs).not.toContain('label');
    expect(qs).toContain('lat=1');
    expect(qs).toContain('lon=2');
  });
});

describe('option sets stay in sync with the selects', () => {
  it('exports the documented option sets', () => {
    expect(SPAN_OPTIONS).toEqual([0.04, 0.08, 0.25, 1]);
    expect(EXAG_OPTIONS).toEqual([1, 2, 5, 10]);
  });
});