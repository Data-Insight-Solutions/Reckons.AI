/**
 * Turn a file from the person's computer into text to keep, on this device (F332, F334.3). PDFs are
 * read by pdf.js; anything else must already be text. OCR is not offered: it would leave the device.
 */
import type { RetainInput } from './source-corpus';
import { appPdfReaders, readPdfText, unreadPagesNotice } from './pdf-text';

export const FILE_ACCEPT = '.txt,.md,.markdown,.csv,.json,.pdf,text/*,application/pdf';

export type ReadFile = { text: string; original: NonNullable<RetainInput['original']>; notice: string | null };

/** Bytes that are not text: a NUL never occurs in UTF-8 text, and is in the first block of nearly every image, archive and program. */
const looksBinary = (bytes: Uint8Array) => bytes.subarray(0, 8192).includes(0);

export async function readFileForSource(file: File, progress: (message: string) => void = () => {}): Promise<ReadFile> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const original = { bytes, filename: file.name, mediaType: file.type || undefined };
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    const read = await readPdfText(file, appPdfReaders(undefined), progress);
    return { text: read.text, original, notice: unreadPagesNotice(read) };
  }
  if (looksBinary(bytes)) throw new Error(`${file.name} is not a text or PDF file, so there is no text in it to keep.`);
  const text = new TextDecoder().decode(bytes);
  if (!text.trim()) throw new Error(`${file.name} is empty.`);
  return { text, original, notice: null };
}
