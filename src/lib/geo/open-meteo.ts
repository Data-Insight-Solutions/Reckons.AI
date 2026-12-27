/**
 * OPEN-METEO — the keyless, CORS-open data sources behind the geo scene (F175.3 / F175.4).
 *
 * WHY THIS MODULE EXISTS
 * ----------------------
 * The Tidewind pattern (Matt, 2026-12-25: "select anywhere on the globe and generate a 3D
 * scene") is a client-side app with NO backend of its own. Every source it uses is free and
 * keyless. This module reproduces that half for Reckons.AI: place search, ocean state, and
 * weather forecast — all fetched DIRECTLY from the browser, all verified CORS-open
 * (`access-control-allow-origin: *`, probed 2026-12-25), so the local-first thesis holds:
 * nothing here needs a server, an account, or an API key.
 *
 * Open-Meteo's terms: free for non-commercial use, attribution required. The attribution
 * record this module emits (see `attribution()` in scene.ts) is the product's half of that
 * deal — every scene built from these sources names them.
 *
 * WHAT IS *NOT* HERE
 * -------------------
 * The AWS elevation-tiles-prod terrarium tiles (what Tidewind's bundle references) are
 * deliberately NOT used: that S3 bucket sends no CORS headers (probed 2026-12-25), so a
 * browser fetch() from the app's origin is blocked. The terrain grid comes from
 * api.open-elevation.com's batch lookup instead (see elevation.ts). If tiles are ever
 * wanted for a zoomable basemap, that needs a proxy or a CORS-enabled mirror — recorded as
 * debt in HANDOFF.md, not papered over here.
 */

/** Open-Meteo endpoints. All GET, all keyless, all CORS-open. */
export const OPEN_METEO = {
  geocoding: 'https://geocoding-api.open-meteo.com/v1/search',
  forecast: 'https://api.open-meteo.com/v1/forecast',
  marine: 'https://marine-api.open-meteo.com/v1/marine'
} as const;

/** One place-search result, as the geo scene consumes it. */
export interface PlaceCandidate {
  name: string;
  latitude: number;
  longitude: number;
  country?: string;
  timezone?: string;
  elevation?: number;
}

/** Current ocean state at a point (open-meteo marine API). */
export interface MarineState {
  time: string;
  waveHeightM: number | null;
  waveDirectionDeg: number | null;
  wavePeriodS: number | null;
  seaSurfaceTemperatureC: number | null;
}

/** Current + today's land weather at a point (open-meteo forecast API). */
export interface ForecastState {
  time: string;
  temperatureC: number | null;
  windSpeedKmh: number | null;
  windDirectionDeg: number | null;
  weatherCode: number | null;
  dailyMaxC: number | null;
  dailyMinC: number | null;
}

/** Build the geocoding URL. `count` is capped: a search box wants candidates, not a database. */
export function geocodingUrl(name: string, count = 5): string {
  const q = new URLSearchParams({
    name: name.trim(),
    count: String(Math.min(Math.max(count, 1), 10)),
    language: 'en',
    format: 'json'
  });
  return `${OPEN_METEO.geocoding}?${q.toString()}`;
}

/**
 * Parse a geocoding response.
 *
 * QUIRK OBSERVED 2026-12-25: searching "Bermuda" returns a Kazakh mountain first —
 * open-meteo geocoding ranks by name popularity per its own index, not by what the
 * searcher meant. The UI must SHOW the candidates (country + admin1), never auto-pick
 * the first one. This parser keeps every candidate for exactly that reason.
 */
export function parseGeocoding(json: unknown): PlaceCandidate[] {
  const root = json as { results?: unknown[] } | null;
  const results = Array.isArray(root?.results) ? root.results : [];
  const out: PlaceCandidate[] = [];
  for (const r of results) {
    const rec = r as Record<string, unknown>;
    const lat = Number(rec?.latitude);
    const lon = Number(rec?.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    out.push({
      name: String(rec?.name ?? ''),
      latitude: lat,
      longitude: lon,
      country: rec?.country === undefined ? undefined : String(rec.country),
      timezone: rec?.timezone === undefined ? undefined : String(rec.timezone),
      elevation: rec?.elevation === undefined ? undefined : Number(rec.elevation)
    });
  }
  return out;
}

/**
 * Build the marine URL. Only variables the marine API actually serves are requested:
 * wave_height, wave_direction, wave_period, sea_surface_temperature. (wind_speed_10m
 * came back with units "undefined" when requested from the MARINE endpoint — 2026-12-25
 * probe; wind comes from the forecast endpoint instead.)
 */
export function marineUrl(latitude: number, longitude: number): string {
  const q = new URLSearchParams({
    latitude: latitude.toFixed(4),
    longitude: longitude.toFixed(4),
    current: 'wave_height,wave_direction,wave_period,sea_surface_temperature',
    timezone: 'auto'
  });
  return `${OPEN_METEO.marine}?${q.toString()}`;
}

/** Build the forecast URL: current conditions + today's min/max, local timezone. */
export function forecastUrl(latitude: number, longitude: number): string {
  const q = new URLSearchParams({
    latitude: latitude.toFixed(4),
    longitude: longitude.toFixed(4),
    current: 'temperature_2m,wind_speed_10m,wind_direction_10m,weather_code',
    daily: 'temperature_2m_max,temperature_2m_min',
    forecast_days: '1',
    timezone: 'auto'
  });
  return `${OPEN_METEO.forecast}?${q.toString()}`;
}

/**
 * A finite-number reader that REFUSES null: `Number(null)` is 0, and a fabricated 0 m
 * wave height is the kind of silent invention this module exists to prevent. (Found by
 * the unit test on 2026-12-25, not by reading.)
 */
function finiteOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Parse a marine `current` block. Missing/null values stay null — never invented. */
export function parseMarine(json: unknown): MarineState | null {
  const root = json as { current?: Record<string, unknown> } | null;
  const cur = root?.current;
  if (!cur || typeof cur !== 'object') return null;
  const num = finiteOrNull;
  return {
    time: String(cur.time ?? ''),
    waveHeightM: num(cur.wave_height),
    waveDirectionDeg: num(cur.wave_direction),
    wavePeriodS: num(cur.wave_period),
    seaSurfaceTemperatureC: num(cur.sea_surface_temperature)
  };
}

/** Parse a forecast response's `current` + `daily` blocks. */
export function parseForecast(json: unknown): ForecastState | null {
  const root = json as { current?: Record<string, unknown>; daily?: Record<string, unknown[]> } | null;
  const cur = root?.current;
  if (!cur || typeof cur !== 'object') return null;
  const num = finiteOrNull;
  const daily = root?.daily ?? {};
  const maxArr = Array.isArray(daily.temperature_2m_max) ? daily.temperature_2m_max : [];
  const minArr = Array.isArray(daily.temperature_2m_min) ? daily.temperature_2m_min : [];
  return {
    time: String(cur.time ?? ''),
    temperatureC: num(cur.temperature_2m),
    windSpeedKmh: num(cur.wind_speed_10m),
    windDirectionDeg: num(cur.wind_direction_10m),
    weatherCode: num(cur.weather_code),
    dailyMaxC: maxArr.length ? num(maxArr[0]) : null,
    dailyMinC: minArr.length ? num(minArr[0]) : null
  };
}

/**
 * Fetch JSON from any of the above URLs. Client-side only; every endpoint is CORS-open,
 * so no proxy is involved. Throws with the status in the message — a failed fetch must
 * be loud, not silently empty (the repo's honest-status rule, applied to the network).
 */
export async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`geo fetch failed: HTTP ${res.status} for ${new URL(url).host}`);
  return res.json();
}

/** Place search. Returns every candidate; the UI shows them, the user picks. */
export async function geocodePlace(name: string, count = 5): Promise<PlaceCandidate[]> {
  if (!name.trim()) return [];
  return parseGeocoding(await fetchJson(geocodingUrl(name, count)));
}

/** Current ocean state at a point, or null if the endpoint has no marine block for it. */
export async function fetchMarine(latitude: number, longitude: number): Promise<MarineState | null> {
  return parseMarine(await fetchJson(marineUrl(latitude, longitude)));
}

/** Current weather + today's min/max at a point, or null. */
export async function fetchForecast(latitude: number, longitude: number): Promise<ForecastState | null> {
  return parseForecast(await fetchJson(forecastUrl(latitude, longitude)));
}