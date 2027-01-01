/**
 * The picture under the map layout (F175.1): open map tiles, latitude and longitude lines, and a
 * scale. No map engine: the canvas is already in use, and a tile is one drawImage.
 *
 * Both providers are public services of the US government, need no account, and publish their work
 * without copyright: USGS (detailed, United States only) over NASA (the whole Earth, coarse).
 * OpenStreetMap's own tile server does not allow apps to use it.
 */
import { MERCATOR_MAX_LAT, mercatorY, toLatLon, type MapFrame } from '../rdf/map-layout';

export type MapPicture = 'lines' | 'map' | 'satellite';
type Layer = { id: string; url: (z: number, x: number, y: number) => string; min: number; max: number; box?: [w: number, s: number, e: number, n: number][] };

/** Where USGS has detail: the contiguous states, Alaska, Hawaii, Puerto Rico. */
const US: Layer['box'] = [[-125.1, 24.4, -66.8, 49.5], [-170, 51, -129.9, 71.6], [-160.6, 18.8, -154.7, 22.3], [-67.4, 17.8, -65.1, 18.6]];
const usgs = (name: string): Layer => ({ id: name, min: 5, max: 16, box: US, url: (z, x, y) => `https://basemap.nationalmap.gov/arcgis/rest/services/${name}/MapServer/tile/${z}/${y}/${x}` });
const EARTH: Layer = { id: 'earth', min: 0, max: 8, url: (z, x, y) => `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/${z}/${y}/${x}.jpeg` };
const LAYERS: Record<MapPicture, Layer[]> = { lines: [], map: [EARTH, usgs('USGSTopo')], satellite: [EARTH, usgs('USGSImageryOnly')] };
export const MAP_CREDIT = 'Map pictures: USGS The National Map, NASA GIBS';

export type View = { width: number; height: number; camX: number; camY: number; camScale: number };
const TILE = 256;

/** Global Web Mercator position, 0..1 from the top-left corner of the world. */
const worldX = (lon: number) => (lon + 180) / 360;
const worldY = (lat: number) => 0.5 - mercatorY(lat) / 360;

/** The screen's corners as places, and how many pixels the whole world would be wide. */
export function seen(f: MapFrame, v: View) {
  const at = (px: number, py: number) => toLatLon(f, (px - v.width / 2 - v.camX) / v.camScale, -(py - v.height / 2 - v.camY) / v.camScale);
  const nw = at(0, 0), se = at(v.width, v.height);
  return { north: nw.lat, west: nw.lon, south: se.lat, east: se.lon, worldPx: 360 * f.scale * v.camScale };
}
export function toScreen(f: MapFrame, v: View, lat: number, lon: number) {
  return { x: (lon - f.lonMid) * f.scale * v.camScale + v.width / 2 + v.camX, y: -(mercatorY(lat) - f.yMid) * f.scale * v.camScale + v.height / 2 + v.camY };
}

export type Tile = { z: number; x: number; y: number; left: number; top: number; size: number };
/** Tiles of one layer that cover the screen. Zoomed in past its detail, the same tiles are drawn larger. */
export function tilesFor(f: MapFrame, v: View, layer: Pick<Layer, 'min' | 'max' | 'box'>): Tile[] {
  const s = seen(f, v);
  const z = Math.min(layer.max, Math.max(0, Math.round(Math.log2(s.worldPx / TILE))));
  if (z < layer.min) return [];
  const n = 2 ** z, size = s.worldPx / n;
  const origin = toScreen(f, v, 0, -180); // x of the world's left edge, y of the equator
  const left = origin.x, top = origin.y - s.worldPx / 2;
  const out: Tile[] = [];
  const y0 = Math.max(0, Math.floor(-top / size)), y1 = Math.min(n - 1, Math.floor((v.height - top) / size));
  const x0 = Math.floor(-left / size), x1 = Math.floor((v.width - left) / size);
  if ((y1 - y0 + 1) * (x1 - x0 + 1) > 400) return [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const wx = ((x % n) + n) % n; // the world repeats east and west
    if (layer.box && !layer.box.some(([w, so, e, no]) => wx + 1 > worldX(w) * n && wx < worldX(e) * n && y + 1 > worldY(no) * n && y < worldY(so) * n)) continue;
    out.push({ z, x: wx, y, left: left + x * size, top: top + y * size, size });
  }
  return out;
}

/** Loaded tiles. The browser keeps the files themselves for as long as the provider allows. */
export class TileStore {
  private kept = new Map<string, { img: HTMLImageElement; ok: boolean; failed: boolean }>();
  get loading() { return [...this.kept.values()].filter((t) => !t.ok && !t.failed).length; }
  get failed() { return [...this.kept.values()].filter((t) => t.failed).length; }
  get ready() { return [...this.kept.values()].filter((t) => t.ok).length; }
  get(url: string): HTMLImageElement | null {
    let t = this.kept.get(url);
    if (!t) {
      const img = new Image();
      t = { img, ok: false, failed: false };
      const mine = t;
      img.referrerPolicy = 'no-referrer';
      img.onload = () => { mine.ok = true; }; img.onerror = () => { mine.failed = true; };
      img.src = url;
      if (this.kept.size >= 400) this.kept.delete(this.kept.keys().next().value!);
    } else this.kept.delete(url);
    this.kept.set(url, t); // most recently used last
    return t.ok ? t.img : null;
  }
  /** Already loaded, without asking for it. */
  peek(url: string) { const t = this.kept.get(url); return t?.ok ? t.img : null; }
}

export function drawTiles(ctx: CanvasRenderingContext2D, f: MapFrame, v: View, picture: MapPicture, store: TileStore) {
  for (const layer of LAYERS[picture]) for (const t of tilesFor(f, v, layer)) {
    const img = store.get(layer.url(t.z, t.x, t.y));
    // Half a pixel of overlap hides the seams that scaling leaves between tiles.
    if (img) { ctx.drawImage(img, t.left, t.top, t.size + 0.5, t.size + 0.5); continue; }
    // While it loads, the piece of a coarser tile that covers the same ground.
    for (let up = 1; up <= 4 && t.z - up >= layer.min; up++) {
      const big = store.peek(layer.url(t.z - up, t.x >> up, t.y >> up));
      if (!big) continue;
      const part = big.width / 2 ** up;
      ctx.drawImage(big, (t.x % 2 ** up) * part, (t.y % 2 ** up) * part, part, part, t.left, t.top, t.size + 0.5, t.size + 0.5);
      break;
    }
  }
}

const STEPS = [30, 15, 10, 5, 2, 1, 0.5, 0.2, 0.1, 0.05, 0.02, 0.01, 0.005, 0.002, 0.001, 0.0005, 0.0002, 0.0001];
/** Degrees between lines so they sit about 150 px apart. */
export const gridStep = (pxPerDegree: number) => STEPS.find((s) => s * pxPerDegree <= 220) ?? STEPS.at(-1)!;
export function degrees(value: number, step: number, plus: string, minus: string): string {
  const places = Math.max(0, Math.ceil(-Math.log10(step) - 1e-9));
  return `${Math.abs(value).toFixed(places)}°${Math.abs(value) < step / 2 ? '' : value > 0 ? ` ${plus}` : ` ${minus}`}`;
}

export function drawLines(ctx: CanvasRenderingContext2D, f: MapFrame, v: View, look: { line: string; text: string; halo: string }) {
  const s = seen(f, v), step = gridStep(s.worldPx / 360);
  ctx.lineWidth = 1; ctx.strokeStyle = look.line; ctx.font = '11px sans-serif'; ctx.textBaseline = 'middle';
  const say = (text: string, x: number, y: number) => { ctx.strokeStyle = look.halo; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.strokeText(text, x, y); ctx.fillStyle = look.text; ctx.fillText(text, x, y); ctx.strokeStyle = look.line; ctx.lineWidth = 1; };
  const rule = (a: number, b: number, c: number, d: number) => { ctx.beginPath(); ctx.moveTo(a, b); ctx.lineTo(c, d); ctx.stroke(); };
  const north = Math.min(s.north, MERCATOR_MAX_LAT), south = Math.max(s.south, -MERCATOR_MAX_LAT);
  ctx.textAlign = 'center';
  for (let i = Math.ceil(s.west / step); i * step <= s.east; i++) {
    const { x } = toScreen(f, v, 0, i * step), lon = ((((i * step + 180) % 360) + 360) % 360) - 180;
    rule(x, 0, x, v.height); say(degrees(lon, step, 'E', 'W'), x, v.height - 10);
  }
  ctx.textAlign = 'right';
  for (let i = Math.ceil(south / step); i * step <= north; i++) {
    const { y } = toScreen(f, v, i * step, 0);
    rule(0, y, v.width, y); if (y < v.height - 24) say(degrees(i * step, step, 'N', 'S'), v.width - 8, y - 8);
  }
}

const EARTH_AROUND_M = 40_075_016.7;
export const pixelsPerMeter = (f: MapFrame, camScale: number, lat: number) => (360 * f.scale * camScale) / (EARTH_AROUND_M * Math.cos((lat * Math.PI) / 180));
/** A round distance no longer than `maxPx`, and its length in pixels. */
export function scaleBar(pxPerMeter: number, maxPx = 130): { px: number; metric: string; us: string } {
  const most = maxPx / pxPerMeter, ten = 10 ** Math.floor(Math.log10(most));
  const m = [5, 2, 1].map((k) => k * ten).find((k) => k <= most) ?? ten;
  const feet = m * 3.28084, miles = m / 1609.344, short = (n: number) => String(Number(n.toPrecision(2)));
  return { px: m * pxPerMeter, metric: m >= 1000 ? `${m / 1000} km` : `${m < 1 ? short(m) : m} m`, us: miles >= 0.2 ? `${short(miles)} mi` : `${short(feet)} ft` };
}
/** Meters between two places. */
export function metersBetween(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180, h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 2 * 6_371_008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}
