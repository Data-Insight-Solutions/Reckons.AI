/**
 * Local PDF text: pdf.js reads a PDF's own text layer on the device (F221.1).
 *
 * The offline sibling of Mistral OCR (mistral-ocr.ts). A born-digital PDF, written by a word
 * processor, a browser or a typesetter, already carries its text. Reading it needs no network,
 * no key and no model, and the file never leaves the device. A SCANNED PDF is pictures of pages
 * with no text layer: pdf.js finds nothing there, and reading it needs OCR (Mistral today; local
 * OCR of rasterized pages is F221 phase 4, not built).
 *
 * SECURITY. pdf.js parses untrusted files, so:
 * - isEvalSupported is off. That closes the CVE-2024-4367 class, where font code was compiled with eval.
 * - Fonts are never loaded into the page (disableFontFace), and system fonts are not consulted.
 * - Nothing is rendered: only getTextContent() is called.
 *
 * TESTABILITY. extractPdfText takes the pdf.js module as an argument. The browser passes the main
 * build with its bundled worker (loadPdfjs below); the unit tests pass the legacy build, which
 * runs outside a browser.
 */

/** The part of a pdf.js module this file uses, so the browser build and the legacy build both fit. */
export type PdfjsLike = {
  getDocument(src: {
    data: Uint8Array;
    isEvalSupported: boolean;
    disableFontFace: boolean;
    useSystemFonts: boolean;
    verbosity: number;
  }): { promise: Promise<PdfDocLike>; destroy(): Promise<unknown> };
};

type PdfDocLike = {
  numPages: number;
  getPage(n: number): Promise<{ getTextContent(): Promise<{ items: readonly unknown[] }>; cleanup(): unknown }>;
};

export type LocalPdfText = {
  /** The text of every page that had any, pages separated by a blank line. */
  text: string;
  pages: number;
  /** Pages whose text layer held at least MIN_PAGE_CHARS visible characters. */
  pagesWithText: number;
};

/**
 * Fewer visible characters than this and a page counts as having no text layer. A scanned page
 * often carries a stamped page number or a few stray glyphs; eight is more than that and less
 * than any real line of text.
 */
export const MIN_PAGE_CHARS = 8;

/**
 * One page's text items joined into lines. pdf.js marks the end of a line with hasEOL. Marked
 * content entries have no `str` and are skipped. Trailing blanks and runs of empty lines are trimmed.
 */
export function pageText(items: readonly unknown[]): string {
  let out = '';
  for (const it of items) {
    if (!it || typeof it !== 'object' || typeof (it as { str?: unknown }).str !== 'string') continue;
    const { str, hasEOL } = it as { str: string; hasEOL?: boolean };
    out += str;
    if (hasEOL) out += '\n';
  }
  return out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** A PDF in which no page has a text layer: there is nothing here for pdf.js to read. */
export function looksScanned(r: LocalPdfText): boolean {
  return r.pages > 0 && r.pagesWithText === 0;
}

/**
 * Read every page's text layer. The bytes are copied first, because pdf.js transfers the buffer
 * it is given to its worker and leaves the caller's copy empty.
 */
export async function extractPdfText(
  pdfjs: PdfjsLike,
  data: Uint8Array,
  onPage?: (page: number, of: number) => void,
): Promise<LocalPdfText> {
  // The LOADING TASK owns the worker and the document; destroying it frees both (pdf.js 6 has no
  // destroy on the document itself).
  const task = pdfjs.getDocument({
    data: data.slice(),
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
  });
  try {
    const doc = await task.promise;
    const parts: string[] = [];
    let withText = 0;
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const t = pageText((await page.getTextContent()).items);
      page.cleanup();
      if (t.replace(/\s+/g, '').length >= MIN_PAGE_CHARS) withText++;
      if (t) parts.push(t);
      onPage?.(n, doc.numPages);
    }
    return { text: parts.join('\n\n'), pages: doc.numPages, pagesWithText: withText };
  } finally {
    await task.destroy();
  }
}

let loading: Promise<PdfjsLike> | null = null;

/**
 * The browser build with its worker, loaded once and only when a PDF arrives. The worker file is
 * served from this app's own origin, which the CSP's worker-src 'self' already allows. A failed
 * load is not cached, so the next PDF tries again.
 */
export function loadPdfjs(): Promise<PdfjsLike> {
  loading ??= (async () => {
    const [pdfjs, worker] = await Promise.all([
      import('pdfjs-dist'),
      import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
    ]);
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    return pdfjs as unknown as PdfjsLike;
  })().catch((err) => {
    loading = null;
    throw err;
  });
  return loading;
}
