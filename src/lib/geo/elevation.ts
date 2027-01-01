/**
 * ELEVATION — the ground beneath a placed item (F175.3 map-elevation-snap).
 *
 * THE ROADMAP ASK (map-elevation-snap, planned): "Sample elevation at a pinned location
 * from open elevation data ... and record it as a statement with its source and
 * resolution." This module is the deterministic half: coordinates in, sourced elevation
 * out. No rendering, no storage — the caller records statements.
 *
 * TWO SOURCES, ON PURPOSE:
 * 1. api.open-elevation.com batch lookup — one GET carries up to 100 pipe-delimited
 *    points, so a terrain grid around a place is ONE request. Verified working
 *    2026-12-25 (CORS `*`, no key, no rate-limit headers observed — observed is not
 *    promised; if it ever rate-limits, the failure surfaces here, loudly).
 * 2. open-meteo forecast API — its response carries an `elevation` field for the queried
 *    point (independent DEM). Used as a cross-check: two sources agreeing within a
 *    few metres is evidence; disagreeing is a finding to show, not to average away.
 *
 * WHAT IS *NOT* CLAIMED
 * ---------------------
 * Neither endpoint states its DEM resolution in the response body. The roadmap's
 * done-test wants "within the dataset's stated accuracy" — accuracy the APIs do not
 * state cannot be invented here. `ElevationSample.resolution` stays null and the
 * source name is recorded; claiming "SRTM 30 m" because it is commonly SRTM would be
 * exactly the aspiration-written-as-present-tense this repo forbids.
 */

import type { LatLon } from '../rdf/map-layout';
import { fetchJson } from './open-meteo';

export const OPEN_ELEVATION_LOOKUP = 'https://api.open-elevation.com/api/v1/lookup';

/** Open-elevation's batch cap, per its API docs (100 locations per request). */
export const BATCH_CAP = 100;

/** One sourced elevation reading. `source` names the service; `resolution` is null until a source states it. */
export interface ElevationSample {
  latitude: number;
  longitude: number;
  metres: number;
  source: 'open-elevation.com' | 'open-meteo.com';
  resolution: number | null;
}

/** Build the batch-lookup URL for a set of points. Order is preserved in the request. */
export function elevationGridUrl(points: readonly LatLon[]): string {
  if (points.length === 0) throw new Error('elevationGridUrl: empty point list');
  if (points.length > BATCH_CAP) throw new Error(`elevationGridUrl: ${points.length} points exceeds batch cap ${BATCH_CAP}`);
  const locations = points.map((p) => `${p.lat},${p.lon}`).join('|');
  const q = new URLSearchParams({ locations });
  return `${OPEN_ELEVATION_LOOKUP}?${q.toString()}`;
}

/**
 * Parse a batch response back onto the REQUESTED points, matched by coordinate — never
 * by array position. The observed response does come back in request order (2026-12-25),
 * but key-order within each object varies and a future response could reorder; matching
 * on the coordinates themselves is the only reading that cannot be silently wrong.
 * Tolerance: 1e-4 degrees (~11 m) — far tighter than any DEM, far looser than float noise.
 */
export function parseElevationBatch(json: unknown, requested: readonly LatLon[]): (ElevationSample | null)[] {
  const root = json as { results?: unknown[] } | null;
  const results = Array.isArray(root?.results) ? root.results : [];
  const parsed = results
    .map((r) => {
      const rec = r as Record<string, unknown>;
      const lat = Number(rec?.latitude);
      const lon = Number(rec?.longitude);
      // A null elevation must NOT become 0 (Number(null) === 0): that would put sea-level
      // ground wherever the source said nothing. Null stays null, and the cell reads null.
      const elev = rec?.elevation === null || rec?.elevation === undefined ? NaN : Number(rec.elevation);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(elev)) return null;
      return { lat, lon, elev };
    })
    .filter((x): x is { lat: number; lon: number; elev: number } => x !== null);

  return requested.map((p) => {
    const hit = parsed.find((r) => Math.abs(r.lat - p.lat) <= 1e-4 && Math.abs(r.lon - p.lon) <= 1e-4);
    return hit
      ? { latitude: hit.lat, longitude: hit.lon, metres: hit.elev, source: 'open-elevation.com' as const, resolution: null }
      : null;
  });
}

/**
 * Sample a rows×cols elevation grid centred on (lat, lon). `spanDeg` is the north-south
 * extent in degrees; cells are spaced evenly. Points are snapped to 4 decimals before
 * sending (the API echoes rounded coordinates — 44.90 came back as 44.9 — so the
 * tolerance in parseElevationBatch must match the rounding actually transmitted).
 */
export function gridPoints(centre: LatLon, rows: number, cols: number, spanDeg: number): LatLon[] {
  if (rows * cols > BATCH_CAP) throw new Error(`gridPoints: ${rows}x${cols} exceeds batch cap ${BATCH_CAP}`);
  const dLat = spanDeg / Math.max(rows - 1, 1);
  const dLon = spanDeg / Math.max(cols - 1, 1); // degrees of longitude; area distortion near poles is map-layout.ts's documented trade, not this module's problem
  const half = spanDeg / 2;
  const pts: LatLon[] = [];
  for (let r = 0; r < rows; r++) {
    const lat = centre.lat + half - r * dLat; // north edge first (row 0 = north)
    for (let c = 0; c < cols; c++) {
      const lon = centre.lon - half + c * dLon;
      pts.push({ lat: round4(clampLat(lat)), lon: round4(lon) });
    }
  }
  return pts;
}

/** Fetch the grid in ONE request. Returns row-major (north→south) samples; missing cells are null. */
export async function sampleElevationGrid(
  centre: LatLon,
  rows: number,
  cols: number,
  spanDeg: number
): Promise<(ElevationSample | null)[]> {
  const points = gridPoints(centre, rows, cols, spanDeg);
  const parsed = parseElevationBatch(await fetchJson(elevationGridUrl(points)), points);
  return parsed;
}

/**
 * Single-point elevation cross-check via open-meteo (its forecast response carries the
 * queried point's DEM elevation). Independent of open-elevation.com; disagreement
 * between the two is a finding for the review queue, not something to average.
 */
export async function pointElevationCrossCheck(latitude: number, longitude: number): Promise<number | null> {
  const { forecastUrl, fetchJson: fj } = await import('./open-meteo');
  const json = (await fj(forecastUrl(latitude, longitude))) as { elevation?: unknown };
  const elev = Number(json?.elevation);
  return Number.isFinite(elev) ? elev : null;
}

function round4(n: number): number {
  return Math.round(n * 1e4) / 1e4;
}

function clampLat(lat: number): number {
  // map-layout.ts already clamps Mercator latitude to ±85.05; elevation wants real latitude,
  // but an out-of-range input is a bug upstream — clamp rather than propagate NaN south.
  return Math.min(85, Math.max(-85, lat));
}