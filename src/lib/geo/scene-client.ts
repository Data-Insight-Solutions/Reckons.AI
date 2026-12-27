/**
 * SCENE CLIENT — the "pick a place, get a scene" pipeline, client-side, keyless.
 *
 * This is the Tidewind pattern in one function: geocode → elevation grid → (opt-in)
 * marine → forecast → sun → descriptor. Every fetch runs through allSettled so ONE
 * unreachable source degrades the scene instead of killing it — and every failure is
 * COLLECTED AND SURFACED, never swallowed. A scene that silently dropped its ocean
 * layer would be the honest-status violation this repo exists to prevent.
 *
 * THE MARINE TRAP, stated out loud: open-meteo's marine API answers for INLAND points
 * too, clamped to the nearest ocean model cell (probed 2026-12-25: Minneapolis got
 * wave data). The response does not say how far the water is. So marine is OPT-IN
 * (`coastal: true`) and labelled "nearest ocean model cell" wherever it is shown —
 * the app must not assert that a place has waves when it does not.
 */

import {
  fetchForecast,
  fetchMarine,
  geocodePlace,
  type ForecastState,
  type MarineState,
  type PlaceCandidate
} from './open-meteo';
import { pointElevationCrossCheck, sampleElevationGrid } from './elevation';
import { daylight, solarPosition } from './sun';
import { buildSceneDescriptor, patchMetresPerCell, type GeoSceneDescriptor, type SourceRecord, GEO_SOURCES } from './scene';

export interface SceneFetchOptions {
  /** Terrain grid size. 7×7 = 49 points, one batch request; stays under the 100 cap. */
  gridRows?: number;
  gridCols?: number;
  /** North-south extent of the grid, degrees. ~0.08° ≈ 9 km — a property-scale patch. */
  spanDeg?: number;
  /** Fetch ocean state. FALSE by default: inland points would get nearest-ocean-cell data mislabelled as local. */
  coastal?: boolean;
  /** Cross-check the centre elevation against open-meteo's own DEM. */
  crossCheck?: boolean;
  now?: Date;
}

export interface SceneFetchResult {
  descriptor: GeoSceneDescriptor;
  /** Sources that failed for this place, with the message. Empty means everything the caller asked for arrived. */
  failures: { source: string; message: string }[];
  /** The place candidates the search returned, when the input was a name rather than coordinates. */
  candidates?: PlaceCandidate[];
}

/** Search by place name. Returns ALL candidates — the UI shows them; nothing auto-picks the first (see open-meteo.ts's Bermuda quirk). */
export async function searchPlaces(name: string, count = 5): Promise<PlaceCandidate[]> {
  return geocodePlace(name, count);
}

/**
 * Build a scene for one place. Fetches run in parallel where independent; each failure
 * is recorded, and the descriptor is assembled from whatever arrived.
 */
export async function fetchSceneForPlace(
  place: PlaceCandidate,
  opts: SceneFetchOptions = {}
): Promise<SceneFetchResult> {
  const rows = opts.gridRows ?? 7;
  const cols = opts.gridCols ?? 7;
  const span = opts.spanDeg ?? 0.08;
  const now = opts.now ?? new Date();
  const failures: SceneFetchResult['failures'] = [];
  const sources: SourceRecord[] = [...GEO_SOURCES];

  // Sun is pure — never fails, never needs the network.
  const sun = solarPosition(now, place.latitude, place.longitude);
  const day = daylight(now, place.latitude, place.longitude);

  const [gridRes, marineRes, forecastRes, crossRes] = await Promise.allSettled([
    sampleElevationGrid({ lat: place.latitude, lon: place.longitude }, rows, cols, span),
    opts.coastal ? fetchMarine(place.latitude, place.longitude) : Promise.resolve(null),
    fetchForecast(place.latitude, place.longitude),
    opts.crossCheck ? pointElevationCrossCheck(place.latitude, place.longitude) : Promise.resolve(null)
  ]);

  let terrain: GeoSceneDescriptor['terrain'] = null;
  if (gridRes.status === 'fulfilled') {
    const metres = gridRes.value.map((s) => s?.metres ?? null);
    terrain = {
      rows,
      cols,
      spanDeg: span,
      spanLonDeg: span,
      metres,
      centre: { lat: place.latitude, lon: place.longitude },
      metresPerCell: null
    };
    terrain.metresPerCell = patchMetresPerCell(terrain);
  } else {
    failures.push({ source: 'open-elevation.com', message: String(gridRes.reason?.message ?? gridRes.reason) });
  }

  let water: MarineState | null = null;
  if (opts.coastal) {
    if (marineRes.status === 'fulfilled') water = marineRes.value;
    else failures.push({ source: 'open-meteo marine', message: String(marineRes.reason?.message ?? marineRes.reason) });
  }

  let weather: ForecastState | null = null;
  if (forecastRes.status === 'fulfilled') weather = forecastRes.value;
  else failures.push({ source: 'open-meteo forecast', message: String(forecastRes.reason?.message ?? forecastRes.reason) });

  const cross = crossRes.status === 'fulfilled' && crossRes.value !== null
    ? { metres: crossRes.value, source: 'open-meteo.com' }
    : null;
  if (opts.crossCheck && crossRes.status === 'rejected') {
    failures.push({ source: 'open-meteo elevation cross-check', message: String(crossRes.reason?.message ?? crossRes.reason) });
  }

  const descriptor = buildSceneDescriptor({
    place,
    builtAt: now,
    sun,
    daylight: day,
    terrain,
    water,
    weather,
    elevationCrossCheck: cross,
    sources
  });

  return { descriptor, failures };
}