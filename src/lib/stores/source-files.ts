/** What a person does to files and notes in Sources (F334.3). No model takes part in any of it. */
import type { Source } from '../rdf/types';
import { hashSourceText } from '../ingest/source-hash';
import { keepSource, type KeptText } from '../ingest/keep-source';
import { readFileForSource } from '../ingest/read-file';
import { cleanFolder, copyName, titleFromText } from '../ingest/source-files';
import { sources, updateSources } from './kb.svelte';
import { readRetainedSourceOriginal, readRetainedSourceText, retainSourceCorpus } from './source-corpus';

export type NoteDraft = { id: string | null; title: string; folder: string; text: string };

/**
 * Save a note, new or changed. Text is kept per version, so a changed note is stored beside its old
 * text and the record points at the new one. Statements written from the old words are left alone.
 */
export async function saveNote(draft: NoteDraft): Promise<{ source: Source; text: KeptText }> {
  const title = draft.title.trim() || titleFromText(draft.text);
  if (!title) throw new Error('Write something first.');
  const folder = cleanFolder(draft.folder);
  const current = draft.id ? sources().find((s) => s.id === draft.id) : undefined;
  if (draft.id && !current) throw new Error('This note is no longer in the space. Copy your text before you leave this page.');
  if (!current) return keepSource({ title, text: draft.text, kind: 'note', folder });

  const hash = await hashSourceText(draft.text);
  if (hash !== current.hash && draft.text.trim()) {
    // Text first: the record must never point at text that was not kept.
    const kept = await retainSourceCorpus({ sourceId: current.id, title, hash, text: draft.text });
    if (kept.status === 'blocked') throw new Error('The content rules do not allow storing this text. The note was not changed.');
    if (kept.status !== 'retained') throw new Error('This browser could not store the new text. The note was not changed.');
  }
  const { folder: _old, ...rest } = current;
  const source: Source = { ...rest, title, hash, ...(folder ? { folder } : {}) };
  await updateSources([source]);
  return { source, text: draft.text.trim() ? 'kept' : 'none' };
}

export type AddReport = { added: Source[]; already: string[]; failed: Array<{ name: string; why: string }>; notices: string[] };

/** Add many files, one after another. One that cannot be read is named and does not stop the rest. */
export async function addFiles(files: Array<{ file: File; folder: string }>, progress: (done: number, total: number, name: string) => void): Promise<AddReport> {
  const report: AddReport = { added: [], already: [], failed: [], notices: [] };
  const known = new Set(sources().map((s) => s.hash).filter(Boolean));
  for (const [i, { file, folder }] of files.entries()) {
    progress(i, files.length, file.name);
    try {
      const read = await readFileForSource(file);
      if (known.has(await hashSourceText(read.text))) { report.already.push(file.name); continue; }
      const kept = await keepSource({
        title: file.name.replace(/\.[^.]+$/, '') || file.name, text: read.text, kind: 'document',
        uri: `file://${file.name}`, original: read.original, folder: cleanFolder(folder),
      });
      known.add(kept.source.hash);
      report.added.push(kept.source);
      if (read.notice) report.notices.push(`${file.name}: ${read.notice}`);
      if (kept.text === 'blocked') report.notices.push(`${file.name}: listed, but the content rules do not allow storing its text.`);
      if (kept.text === 'failed') report.notices.push(`${file.name}: listed, but this browser could not store its text.`);
    } catch (e) {
      report.failed.push({ name: file.name, why: e instanceof Error ? e.message : String(e) });
    }
  }
  return report;
}

/** A copy to save outside the app: the file as it was added, or the note's text. Null when no text was kept. */
export async function copyOf(source: Source): Promise<{ name: string; bytes: BlobPart } | null> {
  const original = await readRetainedSourceOriginal(source.hash);
  if (original) return { name: copyName(source, original.name), bytes: original.bytes as Uint8Array<ArrayBuffer> };
  const text = await readRetainedSourceText(source.hash);
  return text === null ? null : { name: copyName(source), bytes: text };
}
