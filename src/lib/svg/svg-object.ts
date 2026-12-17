/**
 * Recognise an object value that carries an SVG we can safely preview, and turn
 * it into an `<img>`-safe `src`.
 *
 * WHY `<img>` AND WHY THIS IS SAFE: an SVG loaded through an `<img>` element is
 * treated by the browser as an isolated image — its scripts do not run and it
 * cannot fetch external resources (no network, no `<image href>`, no CSS
 * `@import`). So previewing an untrusted SVG this way needs no sanitizer: the
 * isolation is the guarantee. (`{@html}` injection would be the opposite — it
 * executes — which is exactly what we avoid here.) The pending queue is an
 * untrusted boundary (see `rdf/pending-entry.ts`), so this matters.
 *
 * This is the render half of F58's local SVG generation (F58.11 / F58.4): the
 * generator ships a validated SVG inline as a `data:image/svg+xml;base64,…`
 * object value, and the review queue shows it from that one value — no binary
 * sidecar, no asset-upload step.
 */

/**
 * Upper bound on the object-value length we will try to render, in characters.
 * Comfortably above the generator's icon ceiling (24 KB raw → ~32 KB base64)
 * and diagram ceiling (48 KB → ~64 KB base64), with slack; anything larger is
 * not an icon and we decline rather than paint a runaway string into the DOM.
 */
export const MAX_SVG_OBJECT_CHARS = 96_000;

const DATA_SVG = /^data:image\/svg\+xml[;,]/i;
const SVG_PATH = /^(?:\/|https?:\/\/)[^\s]+\.svg(?:[?#][^\s]*)?$/i;
const RAW_SVG_OPEN = /^<svg[\s>]/i;
const RAW_SVG_CLOSE = /<\/svg>\s*$/i;

/** Base64-encode a UTF-8 string in the browser (btoa is Latin-1 only). */
function toBase64Utf8(s: string): string {
  // encodeURIComponent → %XX escapes → bytes; unescape maps each to one char.
  return btoa(unescape(encodeURIComponent(s)));
}

/**
 * If `value` carries an SVG we can show, return an `<img>`-safe `src`; otherwise
 * `null`. Accepts: an `image/svg+xml` data URL (returned as-is), a path or URL
 * ending in `.svg` (returned as-is), or raw `<svg>…</svg>` markup (wrapped into
 * a base64 data URL). Emoji, plain text, other URLs and oversize strings → null.
 */
export function svgImageSrc(value: string | null | undefined): string | null {
  if (!value) return null;
  const v = value.trim();
  if (!v || v.length > MAX_SVG_OBJECT_CHARS) return null;
  if (DATA_SVG.test(v)) return v;
  if (SVG_PATH.test(v)) return v;
  if (RAW_SVG_OPEN.test(v) && RAW_SVG_CLOSE.test(v)) {
    return `data:image/svg+xml;base64,${toBase64Utf8(v)}`;
  }
  return null;
}

/** True when `value` is an object we would render as an SVG preview. */
export function isSvgObject(value: string | null | undefined): boolean {
  return svgImageSrc(value) !== null;
}
