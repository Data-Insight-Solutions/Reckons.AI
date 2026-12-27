/**
 * SUN POSITION — deterministic, pure, no network. The day/night half of a geo scene.
 *
 * Tidewind drives its sky from real sun position; so does this. The algorithm is the
 * standard NOAA approximate one (equation of time + declination + hour angle), accurate
 * to roughly half a degree for horizon-level questions — which is what a sky colour and
 * a sunrise time need. It is NOT a survey-grade ephemeris and does not claim to be.
 *
 * CONVENTIONS, stated once:
 * - latitude: degrees north-positive; longitude: degrees EAST-positive (open-meteo and
 *   the geocoding results agree on this; a west-positive input would flip day/night).
 * - azimuth: degrees from TRUE NORTH, clockwise through east (0=N, 90=E, 180=S, 270=W).
 * - altitude: degrees above the horizon, negative below.
 * - All returned times are absolute instants (Date/epoch ms in UTC); converting to the
 *   place's local timezone is the caller's job (open-meteo supplies the IANA name).
 */

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;

/** Official sunrise/sunset zenith: 90° + 34′ refraction + 16′ solar radius ≈ 90.833°. */
const SUNRISE_ZENITH = 90.833;

export interface SunPosition {
  /** Degrees above the horizon (negative = below). */
  altitudeDeg: number;
  /** Degrees from true north, clockwise. */
  azimuthDeg: number;
  /** Solar declination, degrees. */
  declinationDeg: number;
  /** Equation of time, minutes (apparent solar time − mean solar time). */
  equationOfTimeMin: number;
}

export interface DayLight {
  /** Absolute instant of sunrise, or null on a polar day/night. */
  sunrise: Date | null;
  /** Absolute instant of sunset, or null on a polar day/night. */
  sunset: Date | null;
  polarDay: boolean;
  polarNight: boolean;
  /** Hours of daylight (0 on polar night, 24 on polar day). */
  daylightHours: number;
}

/**
 * Solar position at an instant. `date` is an absolute UTC instant; `lonDeg` east-positive.
 *
 * The NOAA approximation chain: fractional-year γ → equation of time + declination →
 * hour angle → altitude/azimuth. Every step is closed-form; no tables, no network,
 * no randomness — the same input always gives the same output, which is what makes
 * this testable against physics rather than against another implementation.
 */
export function solarPosition(date: Date, latDeg: number, lonDeg: number): SunPosition {
  const dayMs = Date.UTC(date.getUTCFullYear(), 0, 1);
  const dayOfYear = (date.getTime() - dayMs) / 86_400_000;
  const hourUtc = date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
  // Fractional year in radians (NOAA spreadsheet convention).
  const gamma = (2 * Math.PI / 365) * (dayOfYear - 1 + (hourUtc - 12) / 24);

  // Equation of time, minutes.
  const eqTime =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(gamma) -
      0.032077 * Math.sin(gamma) -
      0.014615 * Math.cos(2 * gamma) -
      0.040849 * Math.sin(2 * gamma));

  // Solar declination, radians.
  const decl =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) +
    0.00148 * Math.sin(3 * gamma);

  const lat = latDeg * DEG;

  // True solar time (hours) → hour angle (degrees). Solar noon is when HA = 0.
  const solarTimeHours = (((hourUtc + lonDeg / 15 + eqTime / 60) % 24) + 24) % 24;
  const hourAngleDeg = solarTimeHours * 15 - 180; // -180..180, 0 at solar noon
  const ha = hourAngleDeg * DEG;

  // Altitude from the spherical law of cosines.
  const sinAlt =
    Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(ha);
  const altitudeDeg = Math.asin(Math.min(1, Math.max(-1, sinAlt))) * RAD;

  // Azimuth from true north, clockwise. atan2 form is stable at all latitudes
  // (the naive acos form divides by sin(zenith), which is 0 at the poles).
  const zen = 90 - altitudeDeg;
  const y = Math.sin(ha);
  const x = Math.cos(ha) * Math.sin(lat) - Math.tan(decl) * Math.cos(lat);
  let azimuthDeg = Math.atan2(y, x) * RAD; // from south, westward-positive
  azimuthDeg = ((azimuthDeg + 180) % 360 + 360) % 360; // → from north, clockwise

  void zen;
  return { altitudeDeg, azimuthDeg, declinationDeg: decl * RAD, equationOfTimeMin: eqTime };
}

/**
 * Sunrise/sunset for the UTC day containing `date`.
 *
 * The hour-angle formula cos H₀ = (cos Z / (cos φ cos δ)) − tan φ tan δ decides all
 * three cases by the sign/magnitude of its argument: |arg| > 1 means the sun never
 * rises or never sets (polar night/day); otherwise H₀ gives the half-day length.
 * Polar cases return null instants and a flag — inventing a sunrise time for them
 * would be the null-island mistake map-layout.ts documents, in a new costume.
 */
export function daylight(date: Date, latDeg: number, lonDeg: number): DayLight {
  const pos = solarPosition(date, latDeg, lonDeg);
  const decl = pos.declinationDeg * DEG;
  const lat = latDeg * DEG;
  const cosH0 = Math.cos(SUNRISE_ZENITH * DEG) / (Math.cos(lat) * Math.cos(decl)) - Math.tan(lat) * Math.tan(decl);

  // Solar noon, absolute instant: when the hour angle crosses 0.
  const dayStartMs = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  const noonMs = dayStartMs + (12 - lonDeg / 15 - pos.equationOfTimeMin / 60) * 3_600_000;

  if (cosH0 < -1) {
    // Sun never sets (poleward of the Arctic/Antarctic circle in summer).
    return { sunrise: null, sunset: null, polarDay: true, polarNight: false, daylightHours: 24 };
  }
  if (cosH0 > 1) {
    return { sunrise: null, sunset: null, polarDay: false, polarNight: true, daylightHours: 0 };
  }
  const halfDayHours = Math.acos(cosH0) * RAD / 15;
  return {
    sunrise: new Date(noonMs - halfDayHours * 3_600_000),
    sunset: new Date(noonMs + halfDayHours * 3_600_000),
    polarDay: false,
    polarNight: false,
    daylightHours: 2 * halfDayHours
  };
}

/** Sky mood for the scene, derived from altitude alone. Bands are coarse ON PURPOSE: a scene's sky is a mood, not an almanac. */
export type SkyMood = 'night' | 'astro-twilight' | 'nautical-twilight' | 'civil-twilight' | 'day';

export function skyMood(altitudeDeg: number): SkyMood {
  if (altitudeDeg > 0) return 'day';
  if (altitudeDeg > -6) return 'civil-twilight';
  if (altitudeDeg > -12) return 'nautical-twilight';
  if (altitudeDeg > -18) return 'astro-twilight';
  return 'night';
}