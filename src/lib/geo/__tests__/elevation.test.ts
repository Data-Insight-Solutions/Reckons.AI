/**
 * ELEVATION — the tests that matter are the ones about NOT inventing data.
 *
 * All coordinates are synthetic (a grid over northern Minnesota's bluffs is a real
 * PLACE but these exact points are fixtures, not anyone's property). The traps this
 * module must not fall into: positional matching when the API could reorder, silent
 * nulls where a sample is missing, and a batch cap that overflows without saying so.
 */
import { describe, it, expect } from 'vitest';
import {
  elevationGridUrl,
  parseElevationBatch,
  gridPoints,
  BATCH_CAP
} from '../elevation';
import type { LatLon } from '../../rdf/map-layout';

const centre: LatLon = { lat: 44.9, lon: -93.1 };

describe('elevationGridUrl', () => {
  it('builds a pipe-delimited batch request with 4-decimal coordinates', () => {
    const url = elevationGridUrl([
      { lat: 44.9, lon: -93.1 },
      { lat: 44.95, lon: -93.15 }
    ]);
    expect(url).toContain('api.open-elevation.com/api/v1/lookup?locations=');
    // URLSearchParams percent-encodes ',' → %2C and '|' → %7C; the server decodes back.
    expect(url).toContain('44.9%2C-93.1%7C44.95%2C-93.15');
  });

  it('refuses an empty list and refuses more than the batch cap — loudly, not truncated', () => {
    expect(() => elevationGridUrl([])).toThrow(/empty point list/);
    const tooMany: LatLon[] = Array.from({ length: BATCH_CAP + 1 }, (_, i) => ({ lat: 44 + i * 1e-4, lon: -93 }));
    expect(() => elevationGridUrl(tooMany)).toThrow(/exceeds batch cap/);
  });
});

describe('parseElevationBatch', () => {
  const requested: LatLon[] = [
    { lat: 44.9, lon: -93.1 },
    { lat: 44.95, lon: -93.1 },
    { lat: 45.0, lon: -93.1 }
  ];

  it('matches results by COORDINATE, not by array position — a reordered response still maps correctly', () => {
    const shuffled = {
      results: [
        { latitude: 45.0, longitude: -93.1, elevation: 271.65 },
        { latitude: 44.9, longitude: -93.1, elevation: 312.18 },
        { latitude: 44.95, longitude: -93.1, elevation: 240.29 }
      ]
    };
    const parsed = parseElevationBatch(shuffled, requested);
    expect(parsed.map((s) => s?.metres)).toEqual([312.18, 240.29, 271.65]);
    expect(parsed.map((s) => s?.source)).toEqual(['open-elevation.com', 'open-elevation.com', 'open-elevation.com']);
  });

  it('returns null for a cell the response omits — never a fabricated zero', () => {
    const partial = {
      results: [{ latitude: 44.9, longitude: -93.1, elevation: 312.18 }]
    };
    const parsed = parseElevationBatch(partial, requested);
    expect(parsed[0]?.metres).toBe(312.18);
    expect(parsed[1]).toBeNull();
    expect(parsed[2]).toBeNull();
  });

  it('drops malformed rows instead of poisoning the grid', () => {
    const junk = {
      results: [
        { latitude: 'not-a-number', longitude: -93.1, elevation: 100 },
        { latitude: 44.9, longitude: -93.1, elevation: null },
        { latitude: 44.95, longitude: -93.1, elevation: 240.29 }
      ]
    };
    const parsed = parseElevationBatch(junk, requested);
    expect(parsed[1]?.metres).toBe(240.29);
    expect(parsed[0]).toBeNull();
  });
});

describe('gridPoints', () => {
  it('lays out rows×cols centred on the point, row 0 = NORTH edge', () => {
    const pts = gridPoints(centre, 3, 3, 0.08);
    expect(pts).toHaveLength(9);
    // North edge first: row 0 latitudes descend.
    expect(pts[0].lat).toBeCloseTo(44.94, 4);
    expect(pts[3].lat).toBeCloseTo(44.9, 4);
    expect(pts[6].lat).toBeCloseTo(44.86, 4);
    // Columns ascend west→east.
    expect(pts[0].lon).toBeCloseTo(-93.14, 4);
    expect(pts[2].lon).toBeCloseTo(-93.06, 4);
  });

  it('snap coordinates to 4 decimals so the parse tolerance matches what was transmitted', () => {
    const pts = gridPoints({ lat: 44.90123456, lon: -93.09876543 }, 2, 2, 0.04);
    for (const p of pts) {
      expect(String(p.lat).split('.')[1]?.length ?? 0).toBeLessThanOrEqual(4);
      expect(String(p.lon).split('.')[1]?.length ?? 0).toBeLessThanOrEqual(4);
    }
  });

  it('refuses a grid larger than the batch cap', () => {
    expect(() => gridPoints(centre, 11, 11, 0.08)).toThrow(/exceeds batch cap/);
  });
});