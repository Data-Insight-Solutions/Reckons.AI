/**
 * How a PDF becomes text (F221.1). One reading order shared by the Ingest page's document tab and
 * the 'compare two' reader (F306.1), so the two cannot drift apart.
 *
 * 1. ON THE DEVICE FIRST. pdf.js reads the PDF's own text layer: free, offline, and the file stays
 *    here. That is the whole job for a born-digital PDF.
 * 2. OCR ONLY FOR WHAT HAS NO TEXT LAYER. When some or all pages are pictures (a scan), and a
 *    Mistral key is saved, the whole file goes to Mistral OCR, so the pages with text and the pages
 *    without come back in one reading.
 * 3. OTHERWISE SAY SO. With no key, a fully scanned PDF fails with a sentence naming what reading it
 *    needs. A partly scanned PDF returns the text it has and the count of pages it could not read.
 *    The caller shows that count; silently dropping pages would read as a complete document.
 */

import { looksScanned, type LocalPdfText } from '../integrations/parsers/local-pdf';

export type PdfReader = 'local' | 'mistral-ocr';

export type PdfReadResult = {
  text: string;
  reader: PdfReader;
  pages: number;
  /** Pages with no text layer that nothing read. Zero when OCR ran or every page had text. */
  unreadPages: number;
};

export type PdfReaders = {
  local: (bytes: Uint8Array, onPage?: (page: number, of: number) => void) => Promise<LocalPdfText>;
  /** Present only when a Mistral key is saved. */
  ocr?: (file: File) => Promise<string>;
};

export const SCANNED_NEEDS_OCR =
  'This PDF has no text layer (it looks scanned), so there is no text to read on this device. ' +
  'Reading scanned pages needs OCR: add a Mistral key in Settings → Integrations.';

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

export async function readPdfText(
  file: File,
  readers: PdfReaders,
  onPhase?: (phase: string) => void,
): Promise<PdfReadResult> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let local: LocalPdfText | null = null;
  let localError: unknown = null;
  try {
    onPhase?.('reading the PDF on this device…');
    local = await readers.local(bytes, (n, of) => onPhase?.(`reading the PDF on this device, page ${n} of ${of}…`));
  } catch (err) {
    localError = err;
  }

  const unread = local ? local.pages - local.pagesWithText : 0;
  if (local && unread === 0) return { text: local.text, reader: 'local', pages: local.pages, unreadPages: 0 };

  if (readers.ocr) {
    onPhase?.('some pages have no text layer, so reading them with mistral ocr…');
    const text = await readers.ocr(file);
    return { text, reader: 'mistral-ocr', pages: local?.pages ?? 0, unreadPages: 0 };
  }

  if (local && !looksScanned(local)) {
    return { text: local.text, reader: 'local', pages: local.pages, unreadPages: unread };
  }
  if (local) throw new Error(SCANNED_NEEDS_OCR);
  throw new Error(
    `This PDF could not be read on this device (${message(localError)}). ` +
    'If it is damaged or password-protected, save an unprotected copy and add that.',
  );
}

/** The readers the app uses: pdf.js on the device, and Mistral OCR when a key is saved. */
export function appPdfReaders(mistralKey: string | undefined): PdfReaders {
  return {
    local: async (bytes, onPage) => {
      const { loadPdfjs, extractPdfText } = await import('../integrations/parsers/local-pdf');
      return extractPdfText(await loadPdfjs(), bytes, onPage);
    },
    ocr: mistralKey
      ? async (file) => {
          const { parsePdfWithMistralOCR } = await import('../integrations/parsers/mistral-ocr');
          return parsePdfWithMistralOCR(file, mistralKey);
        }
      : undefined,
  };
}

/** The one-line notice a caller shows when pages were left unread. Null when nothing was. */
export function unreadPagesNotice(r: PdfReadResult): string | null {
  if (r.unreadPages <= 0) return null;
  return `${r.unreadPages} of ${r.pages} pages have no text layer (they look scanned) and were not read. ` +
    'Reading them needs OCR: add a Mistral key in Settings → Integrations.';
}
