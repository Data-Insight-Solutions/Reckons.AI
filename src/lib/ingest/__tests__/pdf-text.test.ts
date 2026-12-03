import { describe, it, expect, vi } from 'vitest';
import { readPdfText, unreadPagesNotice, SCANNED_NEEDS_OCR, type PdfReaders } from '../pdf-text';
import type { LocalPdfText } from '../../integrations/parsers/local-pdf';

/**
 * F221.1 — the order a PDF is read in: its own text on this device first, OCR only for pages with
 * no text layer and only with a key, and a plain sentence otherwise. The readers are fakes; the
 * pdf.js reading itself is tested in integrations/parsers/__tests__/local-pdf.test.ts.
 */
const file = () => new File([new Uint8Array([37, 80, 68, 70])], 'notes.pdf', { type: 'application/pdf' });
const local = (r: LocalPdfText) => vi.fn(async () => r);
const ocr = () => vi.fn(async () => 'text from ocr');

describe('readPdfText', () => {
  it('a born-digital PDF is read on the device and OCR is never called, even with a key', async () => {
    const o = ocr();
    const r = await readPdfText(file(), { local: local({ text: 'own text', pages: 2, pagesWithText: 2 }), ocr: o });
    expect(r).toEqual({ text: 'own text', reader: 'local', pages: 2, unreadPages: 0 });
    expect(o).not.toHaveBeenCalled();
  });

  it('a scanned PDF goes to OCR when a key is saved', async () => {
    const r = await readPdfText(file(), { local: local({ text: '', pages: 3, pagesWithText: 0 }), ocr: ocr() });
    expect(r).toMatchObject({ text: 'text from ocr', reader: 'mistral-ocr', pages: 3, unreadPages: 0 });
  });

  it('a scanned PDF without a key fails with the sentence that names what is needed', async () => {
    await expect(readPdfText(file(), { local: local({ text: '', pages: 3, pagesWithText: 0 }) })).rejects.toThrow(SCANNED_NEEDS_OCR);
  });

  it('a partly scanned PDF goes to OCR whole when a key is saved', async () => {
    const r = await readPdfText(file(), { local: local({ text: 'page one', pages: 2, pagesWithText: 1 }), ocr: ocr() });
    expect(r.reader).toBe('mistral-ocr');
  });

  it('a partly scanned PDF without a key keeps its text and counts the pages it could not read', async () => {
    const r = await readPdfText(file(), { local: local({ text: 'page one', pages: 3, pagesWithText: 2 }) });
    expect(r).toEqual({ text: 'page one', reader: 'local', pages: 3, unreadPages: 1 });
    expect(unreadPagesNotice(r)).toMatch(/^1 of 3 pages have no text layer/);
  });

  it('a file pdf.js cannot open goes to OCR with a key, and otherwise says it could not be read', async () => {
    const broken: PdfReaders['local'] = async () => { throw new Error('Invalid PDF structure'); };
    expect((await readPdfText(file(), { local: broken, ocr: ocr() })).reader).toBe('mistral-ocr');
    await expect(readPdfText(file(), { local: broken })).rejects.toThrow(/could not be read on this device \(Invalid PDF structure\)/);
  });

  it('reports each page read as a phase the page can show', async () => {
    const phases: string[] = [];
    const reader: PdfReaders['local'] = async (_b, onPage) => { onPage?.(1, 2); onPage?.(2, 2); return { text: 'x'.repeat(20), pages: 2, pagesWithText: 2 }; };
    await readPdfText(file(), { local: reader }, (p) => phases.push(p));
    expect(phases).toEqual([
      'reading the PDF on this device…',
      'reading the PDF on this device, page 1 of 2…',
      'reading the PDF on this device, page 2 of 2…',
    ]);
  });
});

describe('unreadPagesNotice', () => {
  it('is null when nothing was left unread', () => {
    expect(unreadPagesNotice({ text: 'x', reader: 'local', pages: 2, unreadPages: 0 })).toBeNull();
  });
});
