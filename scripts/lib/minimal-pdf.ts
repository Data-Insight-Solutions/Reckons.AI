/**
 * A small text-only PDF, written by hand — no dependency.
 *
 * PDF 1.4, Helvetica (a base font, so no font stream), wrapped lines at a
 * fixed character width, and a new page whenever one fills. The xref table
 * carries the EXACT byte offset of every object, because the timing run
 * feeds these files to a real reader and a broken xref is a broken run.
 *
 * Text is flattened to printable ASCII: Helvetica with no encoding table
 * would not show anything else, and these are synthetic notes anyway.
 */

const CHARS_PER_LINE = 78; // Helvetica 12 pt fits ~78 chars in the 468 pt text width
const ROWS_PER_PAGE = 42; // 730 pt down to 40 pt at 16 pt leading
const LEFT = 72;
const TOP = 730;

type Row = { text: string; size: number };

function toAscii(s: string): string {
  let out = '';
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    if (ch === '\n' || ch === '\r' || ch === '\t') out += ' ';
    else out += c >= 32 && c < 127 ? ch : '?';
  }
  return out;
}

/** Split one long word so it cannot overflow the line. */
function chunks(w: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < w.length; i += CHARS_PER_LINE) out.push(w.slice(i, i + CHARS_PER_LINE));
  return out;
}

function wrap(text: string): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const word of words) {
    for (const piece of chunks(word)) {
      if (!cur) cur = piece;
      else if (cur.length + 1 + piece.length <= CHARS_PER_LINE) cur += ' ' + piece;
      else { lines.push(cur); cur = piece; }
    }
  }
  if (cur) lines.push(cur);
  if (lines.length === 0) lines.push('');
  return lines;
}

function escape(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function contentStream(rows: Row[]): string {
  const parts: string[] = ['BT', `${LEFT} ${TOP} Td`, `/F1 ${rows[0].size} Tf`, `(${escape(rows[0].text)}) Tj`];
  for (let i = 1; i < rows.length; i++) {
    parts.push('0 -16 Td', `/F1 ${rows[i].size} Tf`, `(${escape(rows[i].text)}) Tj`);
  }
  parts.push('ET');
  return parts.join('\n') + '\n';
}

/**
 * `blankPages` (1-based) draws those pages' rows as blanks of the same length: the page keeps its
 * text operators but shows no visible character, which is how a scanned page (pictures, no text
 * layer) looks to a text reader such as pdf.js (F221.1 tests).
 */
export function minimalPdf(title: string, text: string, opts: { blankPages?: readonly number[] } = {}): Uint8Array {
  const body = wrap(toAscii(text));
  // The title is drawn as the first row in a slightly larger size, on the first page only.
  const rows: Row[] = [];
  if (title.trim()) rows.push({ text: toAscii(title).slice(0, CHARS_PER_LINE), size: 14 });
  for (const line of body) rows.push({ text: line, size: 12 });

  const pages: Row[][] = [];
  for (let i = 0; i < rows.length; i += ROWS_PER_PAGE) pages.push(rows.slice(i, i + ROWS_PER_PAGE));
  const pageCount = pages.length;
  const objectCount = 3 + pageCount * 2; // catalog, pages, font, then page + content per page

  const parts: string[] = [];
  const offsets = new Map<number, number>();
  let pos = 0;
  const push = (s: string) => { parts.push(s); pos += Buffer.byteLength(s, 'latin1'); };
  const obj = (id: number, body: string) => { offsets.set(id, pos); push(`${id} 0 obj\n${body}\nendobj\n`); };

  push('%PDF-1.4\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  const kids = pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ');
  obj(2, `<< /Type /Pages /Kids [${kids}] /Count ${pageCount} >>`);
  obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  pages.forEach((pageRows, i) => {
    const blank = opts.blankPages?.includes(i + 1);
    const stream = contentStream(blank ? pageRows.map((r) => ({ ...r, text: ' '.repeat(r.text.length) })) : pageRows);
    const streamLen = Buffer.byteLength(stream, 'latin1');
    obj(4 + i * 2,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`);
    obj(5 + i * 2, `<< /Length ${streamLen} >>\nstream\n${stream}endstream`);
  });

  const xrefOffset = pos;
  const entry = (off: number, inUse: boolean) =>
    off.toString().padStart(10, '0') + (inUse ? ' 00000 n \n' : ' 65535 f \n');
  push(`xref\n0 ${objectCount + 1}\n${entry(0, false)}`);
  for (let id = 1; id <= objectCount; id++) push(entry(offsets.get(id)!, true));
  push(`trailer\n<< /Size ${objectCount + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`);

  return new Uint8Array(Buffer.from(parts.join(''), 'latin1'));
}
