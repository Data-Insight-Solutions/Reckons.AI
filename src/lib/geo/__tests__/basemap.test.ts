import { describe, expect, it } from 'vitest';
import { degrees, gridStep, metersBetween, pixelsPerMeter, scaleBar, seen, tilesFor, toScreen, type View } from '../basemap';
import { buildMapLayout, toLatLon, toLayout, MIN_SPAN_DEG } from '../../rdf/map-layout';
import { iri, lit, type Statement } from '../../rdf/types';

const st = (s: string, p: string, o: string) => ({ id: `${s}${p}`, s: iri(s), p: iri(p), o: lit(o), g: iri('g'), sourceId: 't', confidence: 1, status: 'confirmed', createdAt: 0, updatedAt: 0 }) as Statement;
const at = (s: string, lat: number, lon: number, ns = 'urn:kbase:predicate/') => [st(s, `${ns}lat`, String(lat)), st(s, `${ns}lon`, String(lon))];
// The Gateway Arch, and Forest Park to its west.
const ARCH = { lat: 38.6247, lon: -90.1848 }, PARK = { lat: 38.6373, lon: -90.2846 };
const map = buildMapLayout([...at('arch', ARCH.lat, ARCH.lon), ...at('park', PARK.lat, PARK.lon, 'urn:reckons:geo/')]);
const f = map.frame!;
const view: View = { width: 1000, height: 700, camX: 0, camY: 0, camScale: 20 };

describe('the ground under the map', () => {
  it('puts north up and west left on the screen', () => {
    const a = toScreen(f, view, ARCH.lat, ARCH.lon), p = toScreen(f, view, PARK.lat, PARK.lon);
    expect(p.y).toBeLessThan(a.y);
    expect(p.x).toBeLessThan(a.x);
    const s = seen(f, view);
    expect(s.north).toBeGreaterThan(s.south);
    expect(s.east).toBeGreaterThan(s.west);
  });
  it('agrees with the layout, there and back', () => {
    const p = toLayout(f, PARK), back = toLatLon(f, p.x, p.y);
    expect(p.x).toBeCloseTo(map.anchors.get('park')!.x); expect(p.y).toBeCloseTo(map.anchors.get('park')!.y);
    expect(back.lat).toBeCloseTo(PARK.lat, 9); expect(back.lon).toBeCloseTo(PARK.lon, 9);
  });
  it('asks for the published tile of a known place, drawn where that place is', () => {
    const layer = { min: 5, max: 16 }, tiles = tilesFor(f, view, layer), z = tiles[0].z, n = 2 ** z;
    // The tile numbers every web map uses, worked out here on their own.
    const x = Math.floor(((ARCH.lon + 180) / 360) * n), y = Math.floor(((1 - Math.asinh(Math.tan((ARCH.lat * Math.PI) / 180)) / Math.PI) / 2) * n);
    const t = tiles.find((t) => t.x === x && t.y === y)!, p = toScreen(f, view, ARCH.lat, ARCH.lon);
    expect(t).toBeTruthy();
    expect(p.x).toBeGreaterThanOrEqual(t.left); expect(p.x).toBeLessThanOrEqual(t.left + t.size);
    expect(p.y).toBeGreaterThanOrEqual(t.top); expect(p.y).toBeLessThanOrEqual(t.top + t.size);
  });
  it('keeps drawing the finest tiles when zoomed in past them, and never asks where a layer has nothing', () => {
    expect(tilesFor(f, { ...view, camScale: 4000 }, { min: 5, max: 16 }).every((t) => t.z === 16)).toBe(true);
    expect(tilesFor(f, view, { min: 5, max: 16, box: [[100, 10, 120, 20]] })).toEqual([]);
  });
  it('measures distance', () => {
    const m = metersBetween(ARCH, PARK), px = Math.hypot(...(['x', 'y'] as const).map((k) => toScreen(f, view, ARCH.lat, ARCH.lon)[k] - toScreen(f, view, PARK.lat, PARK.lon)[k]));
    expect(m).toBeGreaterThan(8_700); expect(m).toBeLessThan(8_900);
    expect(px / pixelsPerMeter(f, view.camScale, 38.63)).toBeCloseTo(m, -2);
    expect(scaleBar(0.05)).toEqual({ px: 100, metric: '2 km', us: '1.2 mi' });
    expect(scaleBar(1)).toEqual({ px: 100, metric: '100 m', us: '330 ft' });
  });
  it('labels the lines in plain degrees', () => {
    expect(gridStep(1000)).toBe(0.2);
    expect(degrees(-92.6, 0.2, 'E', 'W')).toBe('92.6° W');
    expect(degrees(0, 5, 'N', 'S')).toBe('0°');
  });
  it('does not blow up a few meters into a whole map', () => {
    const near = buildMapLayout([...at('a', 38.6247, -90.1848), ...at('b', 38.62471, -90.18481)]);
    expect(near.frame!.scale).toBeCloseTo(40 / MIN_SPAN_DEG);
    expect(Math.abs(near.anchors.get('a')!.x - near.anchors.get('b')!.x)).toBeLessThan(0.2);
  });
});
