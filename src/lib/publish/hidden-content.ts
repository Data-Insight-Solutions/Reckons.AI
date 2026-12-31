/**
 * F217.11 — looks for text a reader would not see, and for ways to reach somebody outside the registry.
 *
 * Matt, 2026-12-30: a team hunts for hidden messages, and nobody may pass contact details to a minor.
 * This is the part a rule can decide. It runs on what is offered to the registry, never on what a
 * person keeps on their own computer (clause C12).
 *
 * SAID PLAINLY: this finds careless hiding, not clever hiding. A code made of ordinary words, or one
 * placed in the colors of a picture, passes. These rules are public, so somebody can read them first.
 * It never says that a package is safe. It says what a person has to look at.
 */
export type HiddenKind = 'invisible-text' | 'encoded-text' | 'data-after-picture' | 'contact-details';
export type HiddenFinding = { where: string; kind: HiddenKind; count: number; what: string };

/** Zero-width marks, direction overrides and the tag block: they change or carry text and show nothing. */
const INVISIBLE = /[\u00AD\u180E\u200B\u2060-\u2064\u202A-\u202E\u2066-\u2069\uFEFF]|[\u{E0000}-\u{E007F}]/gu;
/** Joiners are normal inside emoji and several scripts, so only one between two Latin letters or digits counts. */
const LATIN_JOINER = /(?<=[A-Za-z0-9])[\u200C\u200D]+(?=[A-Za-z0-9])/g;
/** Flags of England, Scotland and Wales are written with the tag block. */
const TAG_FLAG = /\u{1F3F4}[\u{E0020}-\u{E007E}]+\u{E007F}/gu;
const DATA_URI = /data:[a-z]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi;
const ENCODED = /(?<![A-Za-z0-9+/_-])[A-Za-z0-9+/_-]{80,}={0,2}/g;

const CONTACT: [string, RegExp][] = [
  ['e-mail address', /\b[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)*\.[A-Z]{2,}\b/gi],
  ['phone number', /(?<![\w.:/#-])(?:\+\d{1,3}[ .-]?)?\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}(?![\w-])/g],
  ['chat invitation', /\b(?:discord\.gg|discord\.com\/invite|t\.me|wa\.me|chat\.whatsapp\.com|signal\.me|snapchat\.com\/add)\/[\w#+/-]+/gi],
  ['chat name', /\b(?:snap(?:chat)?|discord|telegram|whatsapp|kik|insta(?:gram)?)\s*(?:is|:|=|@)\s*@?[\w.#-]{3,}/gi],
];

/** Long mixed runs are encoded data; a long lower-case word, a path or a hash is not. */
const looksEncoded = (run: string) => /[a-z]/.test(run) && /[A-Z]/.test(run) && /\d/.test(run) && run.split('/').every((p) => p.length > 12 || p.length === 0 || run.length > 400);

const count = (text: string, re: RegExp) => [...text.matchAll(re)].length;

/** Where a PNG or JPEG ends. Bytes after it are shown by no viewer. */
export function pictureEnd(b: Uint8Array): number | null {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    for (let at = 8; at + 12 <= b.length;) {
      const end = at + 12 + view.getUint32(at);
      if (String.fromCharCode(b[at + 4], b[at + 5], b[at + 6], b[at + 7]) === 'IEND') return end;
      at = end;
    }
    return null;
  }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let at = 2;
    while (at + 2 <= b.length && b[at] === 0xff) {
      const marker = b[at + 1];
      if (marker === 0xd9) return at + 2;
      if (at + 4 > b.length) return null;
      at += 2 + view.getUint16(at + 2);
      // After a scan header comes compressed data, up to the next real marker.
      if (marker === 0xda) while (at + 1 < b.length && !(b[at] === 0xff && b[at + 1] !== 0 && !(b[at + 1] >= 0xd0 && b[at + 1] <= 0xd7))) at++;
    }
  }
  return null;
}

/** `files` as they are in the package. The signed manifest is skipped: it is keys, hashes and signatures. */
export function findHidden(files: Record<string, Uint8Array>): HiddenFinding[] {
  const found: HiddenFinding[] = [];
  const add = (where: string, kind: HiddenKind, n: number, what: string) => { if (n) found.push({ where, kind, count: n, what }); };
  for (const [where, bytes] of Object.entries(files)) {
    if (where === 'manifest.ttl') continue;
    const end = pictureEnd(bytes);
    if (end !== null && end < bytes.length) add(where, 'data-after-picture', bytes.length - end, 'bytes after the end of the picture');
    let text: string;
    try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); } catch { continue; }
    // One mark at the very start says how the file is written, and is ordinary. Escapes in Turtle and JSON count as the letter they stand for.
    text = text.replace(/^\uFEFF/, '').replace(/\\U([0-9A-Fa-f]{8})|\\u([0-9A-Fa-f]{4})/g, (whole, long, short) => { const n = parseInt(long ?? short, 16); return n <= 0x10ffff ? String.fromCodePoint(n) : whole; });
    add(where, 'invisible-text', count(text.replace(TAG_FLAG, ''), INVISIBLE) + count(text, LATIN_JOINER), 'characters that show nothing');
    const plain = text.replace(DATA_URI, '');
    add(where, 'encoded-text', [...plain.matchAll(ENCODED)].filter((m) => looksEncoded(m[0])).length, 'long encoded passages');
    for (const [what, re] of CONTACT) add(where, 'contact-details', count(plain, re), what);
  }
  return found;
}

/** Text nobody can see has no honest use in a listing, so it stops one. The rest needs a person to look and say so. */
export const stopsListing = (f: HiddenFinding) => f.kind === 'invisible-text' || f.kind === 'data-after-picture';

/** Never prints what was found: a report can be passed around, and a phone number in it would be passed around too. */
export const describeHidden = (f: HiddenFinding) => `${f.where}: ${f.count} × ${f.what}`;
