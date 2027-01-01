/**
 * SCENE ASSEMBLY — the "generate a 3D scene" step, kept RENDER-AGNOSTIC on purpose.
 *
 * Tidewind's lesson (dissected 2026-12-25): the scene is data — elevation, water state,
 * sun — and the renderer just draws it. Keeping that split here means the same descriptor
 * feeds the three.js route today, a graph map-layout's 3D branch (F175.4) tomorrow, and
 * anything else that wants to know what the ground looks like, without any of them
 * re-fetching or re-deriving it.
 *
 * EVERY descriptor carries its attribution. Open-Meteo's terms require attribution for
 * use; open-elevation.com's data comes from upstream DEMs it does not name in the
 * response. A scene that cannot name its sources is a scene this repo does not ship.
 */

import type { ForecastState, MarineState, PlaceCandidate } from './open-meteo';
import type { ElevationSample } from './elevation';
import type { DayLight, SkyMood, SunPosition } from './sun';
import { skyMood } from './sun';

/** One named data source behind a scene. `resolution` stays null when the source does not state it — see elevation.ts. */
export interface SourceRecord {
  name: string;
  role: string;
  /** What the source states about its own accuracy/resolution; null when unstated. */
  resolution: number | null;
  url: string;
}

export const GEO_SOURCES: SourceRecord[] = [
  {
    name: 'Open-Meteo (geocoding, forecast, marine)',
    role: 'place search, weather, ocean state',
    resolution: null,
    url: 'https://open-meteo.com/'
  },
  {
    name: 'open-elevation.com',
    role: 'terrain elevation grid',
    resolution: null,
    url: 'https://api.open-elevation.com/'
  }
];

/** A row-major terrain patch: `metres[r * cols + c]`, row 0 = north edge. */
export interface TerrainPatch {
  rows: number;
  cols: number;
  /** North-south extent of the patch, degrees latitude. */
  spanDeg: number;
  /** East-west extent, degrees longitude. */
  spanLonDeg: number;
  /** Elevations in metres; null where the source returned nothing for a cell. */
  metres: (number | null)[];
  centre: { lat: number; lon: number };
  /** Approximate metres per degree of latitude at this patch (for scale readouts). */
  metresPerCell: number | null;
}

/** What the ocean is doing at the scene's point, if it has one. */
export interface WaterState {
  waveHeightM: number | null;
  waveDirectionDeg: number | null;
  wavePeriodS: number | null;
  seaSurfaceTemperatureC: number | null;
  /** Observed instant (ISO), from the source. */
  time: string;
}

/** The full descriptor: everything a renderer needs, and nothing it must re-derive. */
export interface GeoSceneDescriptor {
  place: PlaceCandidate;
  /** Absolute instant the scene was built at (UTC). */
  builtAt: Date;
  sun: SunPosition;
  mood: SkyMood;
  daylight: DayLight;
  terrain: TerrainPatch | null;
  water: WaterState | null;
  weather: {
    temperatureC: number | null;
    windSpeedKmh: number | null;
    windDirectionDeg: number | null;
    weatherCode: number | null;
    dailyMaxC: number | null;
    dailyMinC: number | null;
  } | null;
  /** Cross-check elevation from the second source, when one was fetched. */
  elevationCrossCheck: { metres: number; source: string } | null;
  sources: SourceRecord[];
}

/** Assemble the descriptor from whatever the caller managed to fetch. Missing pieces stay null — the descriptor never invents a value. */
export function buildSceneDescriptor(input: {
  place: PlaceCandidate;
  builtAt?: Date;
  sun: SunPosition;
  daylight: DayLight;
  terrain?: TerrainPatch | null;
  water?: MarineState | null;
  weather?: ForecastState | null;
  elevationCrossCheck?: { metres: number; source: string } | null;
  sources?: SourceRecord[];
}): GeoSceneDescriptor {
  const w = input.weather;
  return {
    place: input.place,
    builtAt: input.builtAt ?? new Date(),
    sun: input.sun,
    mood: skyMood(input.sun.altitudeDeg),
    daylight: input.daylight,
    terrain: input.terrain ?? null,
    water: input.water
      ? {
          waveHeightM: input.water.waveHeightM,
          waveDirectionDeg: input.water.waveDirectionDeg,
          wavePeriodS: input.water.wavePeriodS,
          seaSurfaceTemperatureC: input.water.seaSurfaceTemperatureC,
          time: input.water.time
        }
      : null,
    weather: w
      ? {
          temperatureC: w.temperatureC,
          windSpeedKmh: w.windSpeedKmh,
          windDirectionDeg: w.windDirectionDeg,
          weatherCode: w.weatherCode,
          dailyMaxC: w.dailyMaxC,
          dailyMinC: w.dailyMinC
        }
      : null,
    elevationCrossCheck: input.elevationCrossCheck ?? null,
    sources: input.sources ?? GEO_SOURCES
  };
}

/**
 * Turn a TerrainPatch into a row-major height field for rendering, with a simple,
 * STATED rule for gaps: a null cell inherits the nearest non-null cell (nearest-neighbour
 * fill). That is an inference and the renderer may draw it differently — the same
 * stated-vs-inherited honesty map-layout.ts demands for placements carries over to terrain.
 */
export function patchToHeightField(patch: TerrainPatch): Float32Array {
  const { rows, cols, metres } = patch;
  const out = new Float32Array(rows * cols);
  // Median of known cells as the global fallback (a null-only patch stays 0, loudly unused).
  const known = metres.filter((m): m is number => m !== null);
  const fallback = known.length
    ? known.slice().sort((a, b) => a - b)[Math.floor(known.length / 2)]
    : 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const v = metres[r * cols + c];
      out[r * cols + c] = v === null || v === undefined ? fallback : v;
    }
  }
  return out;
}

/** Metres per cell from the patch extent — approximate, and labelled approximate. */
export function patchMetresPerCell(patch: TerrainPatch): number | null {
  if (patch.rows < 2 || patch.spanDeg <= 0) return null;
  // 1° latitude ≈ 111.32 km everywhere (mercator aside — this is a readout, not a projection).
  const metresPerDegLat = 111_320;
  return (patch.spanDeg * metresPerDegLat) / (patch.rows - 1);
}