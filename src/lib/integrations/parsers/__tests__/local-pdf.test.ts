import { describe, it, expect } from 'vitest';
import * as pdfjsLegacy from 'pdfjs-dist/legacy/build/pdf.mjs';
import { minimalPdf } from '../../../../../scripts/lib/minimal-pdf';
import { extractPdfText, looksScanned, pageText, MIN_PAGE_CHARS, type PdfjsLike } from '../local-pdf';

/**
 * F221.1 — reading a PDF's own text layer with pdf.js. The PDFs are synthetic, written by hand
 * (scripts/lib/minimal-pdf.ts), and read with pdf.js's legacy build, which runs outside a browser; the app
 * uses the browser build with the same calls.
 */
const pdfjs = pdfjsLegacy as unknown as PdfjsLike;

const LONG = Array.from({ length: 80 }, (_, i) => `Line ${i + 1} of the orchard notes says the pears ripen late.`).join(' ');

describe('pageText', () => {
  it('joins text items into lines at each end-of-line mark and skips marked-content entries', () => {
    const items = [
      { str: 'Orchard', hasEOL: false }, { str: ' notes', hasEOL: true },
      { type: 'beginMarkedContent' },
      { str: 'pears ripen late   ', hasEOL: true }, { str: '', hasEOL: true }, { str: '', hasEOL: true }, { str: 'end' },
    ];
    expect(pageText(items)).toBe('Orchard notes\npears ripen late\n\nend');
  });
  it('is empty for a page with no items', () => {
    expect(pageText([])).toBe('');
  });
});

describe('extractPdfText (pdf.js legacy build, outside a browser)', () => {
  it('reads the title and body of a born-digital PDF, and leaves the caller\'s bytes intact', async () => {
    const bytes = minimalPdf('Orchard seed', 'The pear trees were planted in March. Frost came late.');
    const before = bytes.length;
    const r = await extractPdfText(pdfjs, bytes);
    expect(r.pages).toBe(1);
    expect(r.pagesWithText).toBe(1);
    expect(r.text).toContain('Orchard seed');
    expect(r.text).toContain('The pear trees were planted in March. Frost came late.');
    expect(looksScanned(r)).toBe(false);
    expect(bytes.length).toBe(before); // pdf.js transfers what it is given; it must get a copy
  });

  it('reads every page of a long PDF in order and reports progress per page', async () => {
    const seen: string[] = [];
    const r = await extractPdfText(pdfjs, minimalPdf('Long notes', LONG), (n, of) => seen.push(`${n}/${of}`));
    expect(r.pages).toBeGreaterThan(1);
    expect(r.pagesWithText).toBe(r.pages);
    expect(seen).toEqual(Array.from({ length: r.pages }, (_, i) => `${i + 1}/${r.pages}`));
    expect(r.text.indexOf('Line 1 ')).toBeLessThan(r.text.indexOf('Line 80 '));
  });

  it('counts a page with no visible text as unread, and a PDF of only such pages looks scanned', async () => {
    const scanned = minimalPdf('Scan', 'Nothing here can be read without OCR.', { blankPages: [1] });
    const r = await extractPdfText(pdfjs, scanned);
    expect(r.pages).toBe(1);
    expect(r.pagesWithText).toBe(0);
    expect(looksScanned(r)).toBe(true);
  });

  it('tells a partly scanned PDF apart: the pages with text are read, the blank one is counted', async () => {
    const two = minimalPdf('Long notes', LONG);
    const r0 = await extractPdfText(pdfjs, two);
    expect(r0.pages).toBeGreaterThanOrEqual(2);
    const r = await extractPdfText(pdfjs, minimalPdf('Long notes', LONG, { blankPages: [2] }));
    expect(r.pages).toBe(r0.pages);
    expect(r.pagesWithText).toBe(r0.pages - 1);
    expect(looksScanned(r)).toBe(false);
  });

  it('rejects bytes that are not a PDF', async () => {
    await expect(extractPdfText(pdfjs, new TextEncoder().encode('not a pdf at all'))).rejects.toThrow();
  });

  it('uses a threshold well under one line of text', () => {
    expect(MIN_PAGE_CHARS).toBeLessThan('The pear trees were planted'.replace(/\s/g, '').length);
  });
});
