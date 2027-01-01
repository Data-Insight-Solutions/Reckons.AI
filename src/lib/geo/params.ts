// Deep-link params for the /geo route: the URL carries a PLACE, not a view.
//
// Deliberately strict: garbage in the query string yields null (the page ignores
// the params), never a fabricated coordinate. `Number('') === 0` is the trap this
// module exists to close — an empty lat= must NOT become latitude 0.0, which is
// a real place in the Gulf of Guinea, not "absent".
export interface PlaceParams {
  latitude: number;
  longitude: number;
  label: string;
  spanDeg: number;
  exaggeration: number;
  coastal: boolean;
  crossCheck: boolean;
}

// The select option sets. The route renders an extra option when the state is not
// in these lists (a ?exag=7 URL must not display as 1×).
export const SPAN_OPTIONS = [0.04, 0.08, 0.25, 1];
export const EXAG_OPTIONS = [1, 2, 5, 10];

function numParam(v: string | null): number | null {
  if (v === null || v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function flagParam(v: string | null): boolean {
  const s = (v ?? '').trim().toLowerCase();
  return s === '1' || s === 'true' || s === 'yes';
}

export function parsePlaceParams(url: URL): PlaceParams | null {
  const lat = numParam(url.searchParams.get('lat'));
  const lon = numParam(url.searchParams.get('lon'));
  if (lat === null || lon === null) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const label = (url.searchParams.get('label') ?? '').trim().slice(0, 120);
  const spanRaw = numParam(url.searchParams.get('span'));
  const exagRaw = numParam(url.searchParams.get('exag'));
  return {
    latitude: lat,
    longitude: lon,
    label,
    spanDeg: spanRaw === null ? 0.08 : Math.min(2, Math.max(0.01, spanRaw)),
    exaggeration: exagRaw === null ? 2 : Math.min(50, Math.max(1, exagRaw)),
    coastal: flagParam(url.searchParams.get('coastal')),
    crossCheck: flagParam(url.searchParams.get('xcheck'))
  };
}

// The shareable form of a picked place: lat/lon/label only. The view (span,
// exaggeration, coastal) is the viewer's business, not the place's.
export function placeQuery(p: { latitude: number; longitude: number; label?: string }): string {
  const qs = new URLSearchParams();
  qs.set('lat', String(p.latitude));
  qs.set('lon', String(p.longitude));
  if (p.label && p.label.trim()) qs.set('label', p.label.trim());
  return `?${qs.toString()}`;
}