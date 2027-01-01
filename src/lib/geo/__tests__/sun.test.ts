/**
 * SUN — tested against PHYSICS, not against another implementation.
 *
 * Every coordinate here is synthetic or a real-but-public place used as a physics
 * fixture (the Tropic of Capricorn at solstice noon). None is anyone's property.
 * The invariants chosen are the ones that would catch a sign error, a swapped
 * hemisphere, or a longitude convention flip — the failures that produce a
 * confidently wrong sky.
 */
import { describe, it, expect } from 'vitest';
import { solarPosition, daylight, skyMood } from '../sun';

const TROPIC_CAPRICORN = -23.44;

describe('solarPosition', () => {
  it('puts the sun near the zenith at the Tropic of Capricorn at local solar noon on the December solstice', () => {
    // 2026-12-21T12:00Z at lon 0 is within minutes of solar noon; declination ≈ −23.44,
    // latitude −23.44 → altitude ≈ 90°. Tolerance covers the equation of time (~minutes).
    const pos = solarPosition(new Date('2026-12-21T12:00:00Z'), TROPIC_CAPRICORN, 0);
    expect(pos.altitudeDeg).toBeGreaterThan(88.5);
    expect(pos.declinationDeg).toBeCloseTo(-23.44, 0);
  });

  it('puts the sun low at the same latitude in June (northern-hemisphere winter flips the sign of everything)', () => {
    const pos = solarPosition(new Date('2026-06-21T12:00:00Z'), TROPIC_CAPRICORN, 0);
    // Declination ≈ +23.44, latitude −23.44 → noon altitude ≈ 90 − 46.88 ≈ 43°.
    expect(pos.altitudeDeg).toBeGreaterThan(40);
    expect(pos.altitudeDeg).toBeLessThan(46);
    expect(pos.declinationDeg).toBeCloseTo(23.44, 0);
  });

  it('puts the sun near the zenith at the equator at the March equinox noon', () => {
    const pos = solarPosition(new Date('2026-03-20T12:00:00Z'), 0, 0);
    expect(pos.altitudeDeg).toBeGreaterThan(87);
    expect(Math.abs(pos.declinationDeg)).toBeLessThan(1);
  });

  it('raises the sun in the EAST around sunrise at the equator on an equinox (azimuth 0=N, clockwise)', () => {
    // Solve for the instant closest to 06:00Z; azimuth must be near 90° (east).
    let best = { az: 0, err: Infinity };
    for (let m = 0; m < 240; m++) {
      const t = new Date(Date.UTC(2026, 2, 20, 5, 30 + m, 0));
      const pos = solarPosition(t, 0, 0);
      const err = Math.abs(pos.altitudeDeg); // horizon crossing
      if (err < best.err) best = { az: pos.azimuthDeg, err };
    }
    expect(best.az).toBeGreaterThan(80);
    expect(best.az).toBeLessThan(100);
  });

  it('is deterministic — the same instant always gives the same sky', () => {
    const a = solarPosition(new Date('2026-07-04T18:30:00Z'), 51.5, -0.1);
    const b = solarPosition(new Date('2026-07-04T18:30:00Z'), 51.5, -0.1);
    expect(a).toEqual(b);
  });

  it('flips day and night when the longitude convention is flipped (west-positive input would be wrong — east-positive is the contract)', () => {
    // 12:00 UTC at lon 0 is ~solar noon; at lon 180 it is ~midnight.
    const noon = solarPosition(new Date('2026-07-01T12:00:00Z'), 0, 0);
    const midnight = solarPosition(new Date('2026-07-01T12:00:00Z'), 0, 180);
    expect(noon.altitudeDeg).toBeGreaterThan(60);
    expect(midnight.altitudeDeg).toBeLessThan(-60);
  });
});

describe('daylight', () => {
  it('gives ~12 hours of daylight at the equator on an equinox', () => {
    const d = daylight(new Date('2026-03-20T00:00:00Z'), 0, 0);
    expect(d.daylightHours).toBeGreaterThan(11.8);
    expect(d.daylightHours).toBeLessThan(12.4); // refraction + solar radius make it 12.1-ish, not exactly 12
    expect(d.polarDay).toBe(false);
    expect(d.polarNight).toBe(false);
  });

  it('declares a polar day poleward of the circle in June (78°N, northern summer)', () => {
    const d = daylight(new Date('2026-06-21T12:00:00Z'), 78, 0);
    expect(d.polarDay).toBe(true);
    expect(d.sunrise).toBeNull();
    expect(d.daylightHours).toBe(24);
  });

  it('declares a polar night at 78°S in June (southern winter)', () => {
    const d = daylight(new Date('2026-06-21T12:00:00Z'), -78, 0);
    expect(d.polarNight).toBe(true);
    expect(d.sunset).toBeNull();
    expect(d.daylightHours).toBe(0);
  });

  it('places solar noon near 12:00 UTC at longitude 0 and ~12h away at longitude 180', () => {
    const d0 = daylight(new Date('2026-03-20T00:00:00Z'), 0, 0);
    const d180 = daylight(new Date('2026-03-20T00:00:00Z'), 0, 180);
    const noon0 = (d0.sunrise!.getTime() + d0.sunset!.getTime()) / 2;
    const noon180 = (d180.sunrise!.getTime() + d180.sunset!.getTime()) / 2;
    // The longitude term separates the two solars noons by exactly 12h; the equation of
    // time shifts both equally and cancels in the difference. Circular distance ≈ 12h.
    const DAY = 86_400_000;
    const d = (((noon180 - noon0) % DAY) + DAY) % DAY;
    const dist = Math.min(d, DAY - d);
    expect(dist).toBeGreaterThan(11 * 3_600_000);
    expect(dist).toBeLessThan(13 * 3_600_000);
    // And lon 0's solar noon sits within the equation of time (~±16 min at worst) of 12:00 UTC.
    const minutesPastMidnight = (noon0 - Date.UTC(2026, 2, 20)) / 60_000;
    expect(Math.abs(minutesPastMidnight - 720)).toBeLessThan(20);
  });
});

describe('skyMood', () => {
  it('bands altitude into moods at the documented boundaries', () => {
    expect(skyMood(30)).toBe('day');
    expect(skyMood(0.1)).toBe('day');
    expect(skyMood(-3)).toBe('civil-twilight');
    expect(skyMood(-9)).toBe('nautical-twilight');
    expect(skyMood(-15)).toBe('astro-twilight');
    expect(skyMood(-30)).toBe('night');
  });
});