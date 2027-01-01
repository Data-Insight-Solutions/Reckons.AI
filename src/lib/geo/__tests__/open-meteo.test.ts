/**
 * OPEN-METEO PARSERS — tested on synthetic fixtures shaped like the real responses
 * (which were probed keyless on 2026-12-25; the shapes below mirror them). The
 * parsers' job is to refuse to invent: missing fields stay null, garbage rows are
 * dropped, and every candidate from a search survives for the user to choose.
 */
import { describe, it, expect } from 'vitest';
import {
  geocodingUrl,
  marineUrl,
  forecastUrl,
  parseGeocoding,
  parseMarine,
  parseForecast
} from '../open-meteo';

describe('URL builders', () => {
  it('geocoding trims the name and caps the count', () => {
    expect(geocodingUrl('  Bermuda  ')).toContain('name=Bermuda');
    expect(geocodingUrl('Bermuda', 999)).toContain('count=10');
    expect(geocodingUrl('Bermuda', 0)).toContain('count=1');
  });

  it('marine requests only variables the marine endpoint actually serves (no wind_speed_10m — it came back "undefined" in the 2026-12-25 probe)', () => {
    const url = marineUrl(32.3, -64.8);
    expect(url).toContain('marine-api.open-meteo.com');
    expect(url).toContain('wave_height');
    expect(url).not.toContain('wind_speed');
  });

  it('forecast asks for current conditions plus today min/max in the local timezone', () => {
    const url = forecastUrl(44.9, -93.1);
    expect(url).toContain('api.open-meteo.com/v1/forecast');
    expect(url).toContain('temperature_2m_max');
    expect(url).toContain('timezone=auto');
  });
});

describe('parseGeocoding', () => {
  it('keeps EVERY candidate — the Bermuda-returns-Kazakhstan-first quirk means the first result is not "the" place', () => {
    const json = {
      results: [
        { name: 'Bermuda', latitude: 43.07, longitude: 76.95, country: 'Kazakhstan' },
        { name: 'Hamilton', latitude: 32.3, longitude: -64.79, country: 'Bermuda' },
        { name: 'Bermuda City', latitude: 32.3, longitude: -64.78 }
      ]
    };
    const out = parseGeocoding(json);
    expect(out).toHaveLength(3);
    expect(out[0].country).toBe('Kazakhstan');
    expect(out[1].name).toBe('Hamilton');
  });

  it('drops rows without finite coordinates and survives an empty/error body', () => {
    expect(parseGeocoding({ results: [{ name: 'x', latitude: 'nope', longitude: 1 }] })).toHaveLength(0);
    expect(parseGeocoding({})).toHaveLength(0);
    expect(parseGeocoding(null)).toHaveLength(0);
  });
});

describe('parseMarine / parseForecast', () => {
  it('maps the marine current block, keeping nulls null', () => {
    const json = {
      current: { time: '2026-12-25T15:45', wave_height: 2.42, wave_direction: 310, wave_period: 8.1, sea_surface_temperature: 24.9 }
    };
    const m = parseMarine(json)!;
    expect(m.waveHeightM).toBe(2.42);
    expect(m.waveDirectionDeg).toBe(310);
    expect(m.seaSurfaceTemperatureC).toBe(24.9);

    const missing = parseMarine({ current: { time: 'x', wave_height: null } })!;
    expect(missing.waveHeightM).toBeNull();
    expect(parseMarine({})).toBeNull();
  });

  it('maps the forecast current+daily blocks, and reports null (not zero) when a value is absent', () => {
    const json = {
      current: { time: '2026-12-25T12:00', temperature_2m: -4.2, wind_speed_10m: 14.1, wind_direction_10m: 275, weather_code: 3 },
      daily: { temperature_2m_max: [1.2], temperature_2m_min: [-7.8] }
    };
    const f = parseForecast(json)!;
    expect(f.temperatureC).toBe(-4.2);
    expect(f.dailyMaxC).toBe(1.2);
    expect(f.dailyMinC).toBe(-7.8);

    const partial = parseForecast({ current: { time: 'x' } })!;
    expect(partial.temperatureC).toBeNull();
    expect(partial.dailyMaxC).toBeNull();
    expect(parseForecast(null)).toBeNull();
  });
});