import { describe, expect, it } from 'vitest';
import { minimalPdf } from '../minimal-pdf';

/**
 * The hand-written PDF must be a real, parseable PDF: the right header and
 * trailer, and every xref offset pointing at exactly the object it names —
 * because the timing run feeds these to a real reader and a broken xref is a
 * broken run. (Full conformance is the reader's job to check; these are the
 * invariants we can assert from bytes.)
 */
describe('minimalPdf', () => {
  it('starts %PDF-1.4 and ends %%EOF', () => {
    const bytes = minimalPdf('A title', 'Some text to read.');
    const s = Buffer.from(bytes).toString('latin1');
    expect(s.startsWith('%PDF-1.4')).toBe(true);
    expect(s.trimEnd().endsWith('%%EOF')).toBe(true);
  });

  it('every xref offset points at the object it names', () => {
    const s = Buffer.from(minimalPdf('A title', 'One sentence per page.' + ' '.repeat(50) + ' and a second.')).toString('latin1');
    const xrefAt = s.indexOf('xref\n');
    expect(xrefAt).toBeGreaterThan(0);

    // Parse the xref table: "N M" count line, then M ten-digit offset lines.
    const table = s.slice(xrefAt).split('\n');
    const [countLine, ...entries] = table.slice(1);
    const count = Number(countLine.split(' ')[1]);
    expect(entries.length).toBeGreaterThanOrEqual(count);

    const offsets: Array<{ id: number; off: number }> = [];
    for (let i = 1; i < count; i++) {
      const off = Number(entries[i].slice(0, 10));
      offsets.push({ id: i, off });
      expect(entries[i].match(/^\d{10} 00000 n /), `entry ${i}: "${entries[i]}"`).toBeTruthy();
    }

    for (const { id, off } of offsets) {
      const at = s.slice(off, off + 20);
      expect(at.startsWith(`${id} 0 obj`), `object ${id} at ${off}: got "${at.slice(0, 10).trim()}"`).toBe(true);
    }

    // startxref points at the xref table itself.
    const m = s.slice(s.lastIndexOf('startxref')).match(/\n(\d+)\n/);
    expect(m).not.toBeNull();
    const startxref = Number(m![1]);
    expect(s.slice(startxref, startxref + 4)).toBe('xref');
  });

  it('a long text takes more than one page', () => {
    const short = Buffer.from(minimalPdf('T', 'Short text.')).toString('latin1');
    // 120 numbered sentences ≈ 4000 chars ≈ 50 wrapped lines > 42 rows per page.
    const longText = Array.from({ length: 120 }, (_, i) => `Line ${i}: a sentence in the notes.`).join(' ');
    const long = Buffer.from(minimalPdf('T', longText)).toString('latin1');
    // One page = 2 page objects (page + content). Two pages = 4.
    const countPages = (s: string) => s.match(/\x2fType \x2fPage[ >]/g)?.length ?? 0;
    expect(countPages(short)).toBe(1);
    expect(countPages(long)).toBeGreaterThan(1);
    // The /Count on the pages object agrees.
    expect(long).toMatch(/\x2fCount 2/);
  });

  it('wraps a single word longer than the line width', () => {
    const s = Buffer.from(minimalPdf('T', 'x'.repeat(500))).toString('latin1');
    expect(s).toContain('%PDF-1.4');
    expect(s).toContain('%%EOF');
  });
  it('blankPages keeps the page and its byte length but shows no character on it', () => {
    const longText = Array.from({ length: 120 }, (_, i) => `Line ${i}: a sentence in the notes.`).join(' ');
    const plain = Buffer.from(minimalPdf('T', longText)).toString('latin1');
    const blanked = Buffer.from(minimalPdf('T', longText, { blankPages: [2] })).toString('latin1');
    // Same length, so every xref offset in the blanked file is still exact.
    expect(blanked.length).toBe(plain.length);
    expect(blanked.slice(blanked.indexOf('xref\n'))).toBe(plain.slice(plain.indexOf('xref\n')));
    const content = (s: string, id: number) => s.slice(s.indexOf(`\n${id} 0 obj\n`), s.indexOf('endobj', s.indexOf(`\n${id} 0 obj\n`)));
    expect(content(blanked, 5)).toBe(content(plain, 5)); // page 1 untouched
    const page2 = content(blanked, 7);
    expect(page2).toMatch(/\( +\) Tj/);
    expect([...page2.matchAll(/\(([^)]*)\) Tj/g)].every((m) => m[1].trim() === '')).toBe(true);
  });
});
