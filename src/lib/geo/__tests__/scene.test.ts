/**
 * SCENE ASSEMBLY + CLIENT PIPELINE — the descriptor must never invent a value, and a
 * failing source must degrade the scene while being RECORDED. The fetch mocking here is
 * the only network-shaped code under test; every fixture is synthetic.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  buildSceneDescriptor,
  patchToHeightField,
  patchMetresPerCell,
  type TerrainPatch
} from '../scene';
import { fetchSceneForPlace, searchPlaces } from '../scene-client';
import { solarPosition, daylight } from '../sun';
import type { PlaceCandidate } from '../open-meteo';

const syntheticPlace: PlaceCandidate = {
  name: 'Testville',
  latitude: 44.9,
  longitude: -93.1,
  country: 'Testland',
  timezone: 'America/Test'
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('buildSceneDescriptor', () => {
  it('derives the mood from the sun altitude and keeps missing pieces null', () => {
    const now = new Date('2026-12-25T18:00:00Z');
    const sun = solarPosition(now, 44.9, -93.1);
    const d = buildSceneDescriptor({
      place: syntheticPlace,
      builtAt: now,
      sun,
      daylight: daylight(now, 44.9, -93.1)
    });
    expect(d.mood).toBeDefined();
    expect(d.terrain).toBeNull();
    expect(d.water).toBeNull();
    expect(d.weather).toBeNull();
    expect(d.sources.length).toBeGreaterThan(0);
    // Mood must agree with the altitude band, whatever the instant:
    expect(d.mood === 'day').toBe(sun.altitudeDeg > 0);
  });
});

describe('patchToHeightField', () => {
  const patch: TerrainPatch = {
    rows: 2,
    cols: 3,
    spanDeg: 0.04,
    spanLonDeg: 0.04,
    metres: [100, null, 300, null, 200, null],
    centre: { lat: 44.9, lon: -93.1 },
    metresPerCell: null
  };

  it('fills null cells with the median of the known ones, keeping known cells exact', () => {
    const hf = patchToHeightField(patch);
    expect(hf).toHaveLength(6);
    expect(hf[0]).toBe(100);
    expect(hf[2]).toBe(300);
    expect(hf[4]).toBe(200);
    // Median of [100, 200, 300] is 200 — the stated fill rule, not an average.
    expect(hf[1]).toBe(200);
    expect(hf[3]).toBe(200);
    expect(hf[5]).toBe(200);
  });

  it('an all-null patch stays at zero rather than pretending to data', () => {
    const empty: TerrainPatch = { ...patch, rows: 1, cols: 3, metres: [null, null, null] };
    expect(Array.from(patchToHeightField(empty))).toEqual([0, 0, 0]);
  });
});

describe('patchMetresPerCell', () => {
  it('computes the approximate metres-per-cell readout from the span', () => {
    const patch: TerrainPatch = {
      rows: 3, cols: 3, spanDeg: 0.04, spanLonDeg: 0.04,
      metres: [0, 0, 0], centre: { lat: 0, lon: 0 }, metresPerCell: null
    };
    expect(patchMetresPerCell(patch)).toBeCloseTo((0.04 * 111_320) / 2, 6);
  });
});

describe('fetchSceneForPlace (mocked network)', () => {
  function mockFetchFor(opts: { failElevation?: boolean } = {}) {
    return vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('api.open-elevation.com')) {
        if (opts.failElevation) throw new Error('mock: elevation down');
        // Echo the REQUESTED coordinates back (searchParams.get decodes %7C → '|').
        const locations = new URL(url).searchParams.get('locations')!.split('|');
        const results = locations.map((loc, i) => {
          const [lat, lon] = loc.split(',').map(Number);
          return { latitude: lat, longitude: lon, elevation: 250 + i };
        });
        return new Response(JSON.stringify({ results }), { status: 200 });
      }
      if (url.includes('marine-api.open-meteo.com')) {
        return new Response(JSON.stringify({
          current: { time: '2026-12-25T15:45', wave_height: 1.8, wave_direction: 300, wave_period: 7.2, sea_surface_temperature: 12.1 }
        }), { status: 200 });
      }
      if (url.includes('api.open-meteo.com/v1/forecast')) {
        return new Response(JSON.stringify({
          elevation: 253,
          current: { time: '2026-12-25T12:00', temperature_2m: -3.1, wind_speed_10m: 12, wind_direction_10m: 280, weather_code: 1 },
          daily: { temperature_2m_max: [0.5], temperature_2m_min: [-8.2] }
        }), { status: 200 });
      }
      if (url.includes('geocoding-api.open-meteo.com')) {
        return new Response(JSON.stringify({ results: [{ name: 'Testville', latitude: 44.9, longitude: -93.1, country: 'Testland' }] }), { status: 200 });
      }
      throw new Error(`mock: unexpected URL ${url}`);
    });
  }

  it('assembles a scene from all sources and reports no failures on the happy path', async () => {
    vi.stubGlobal('fetch', mockFetchFor());
    const now = new Date('2026-12-25T18:00:00Z');
    const { descriptor, failures } = await fetchSceneForPlace(syntheticPlace, { now, crossCheck: true });
    expect(failures).toHaveLength(0);
    expect(descriptor.terrain?.metres).toHaveLength(49); // 7×7 default
    expect(descriptor.water).toBeNull(); // coastal defaults to false — inland points must not claim waves
    expect(descriptor.weather?.temperatureC).toBe(-3.1);
    expect(descriptor.elevationCrossCheck?.metres).toBe(253);
    expect(descriptor.sun.altitudeDeg).toBeCloseTo(solarPosition(now, 44.9, -93.1).altitudeDeg, 9);
  });

  it('fetches and labels ocean state only when coastal is asked for', async () => {
    vi.stubGlobal('fetch', mockFetchFor());
    const { descriptor, failures } = await fetchSceneForPlace(syntheticPlace, { coastal: true });
    expect(failures).toHaveLength(0);
    expect(descriptor.water?.waveHeightM).toBe(1.8);
  });

  it('records a failing source and still builds the scene from what arrived', async () => {
    vi.stubGlobal('fetch', mockFetchFor({ failElevation: true }));
    const { descriptor, failures } = await fetchSceneForPlace(syntheticPlace);
    expect(descriptor.terrain).toBeNull();
    expect(descriptor.weather).not.toBeNull();
    expect(failures).toHaveLength(1);
    expect(failures[0].source).toContain('open-elevation');
    expect(failures[0].message).toContain('mock: elevation down');
  });

  it('searchPlaces returns every geocoding candidate', async () => {
    vi.stubGlobal('fetch', mockFetchFor());
    const cands = await searchPlaces('Testville');
    expect(cands).toHaveLength(1);
    expect(cands[0].name).toBe('Testville');
  });
});