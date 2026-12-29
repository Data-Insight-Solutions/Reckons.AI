/**
 * Keep a source without reading it (F332). No model, no network, no statements: the source record
 * and its text are saved, and a person writes the statements from it in the Sources view.
 *
 * Reading a source with a model is one optional step on top of this, never a condition for having
 * the source at all. Everything here is deterministic.
 */
import { v4 as uuid } from 'uuid';
import type { Source } from '../rdf/types';
import { addSource, saveSpaceSoon } from '../stores/kb.svelte';
import { officialKbActive } from '../stores/official-kb.svelte';
import { retainSourceCorpus } from '../stores/source-corpus';
import type { RetainInput } from './source-corpus';
import { hashSourceText } from './source-hash';

export type KeptText = 'kept' | 'none' | 'blocked' | 'failed';

export type KeepSourceInput = {
  title: string;
  text: string;
  kind: Source['kind'];
  /** Where it came from. Recorded, never fetched. */
  uri?: string;
  original?: RetainInput['original'];
  /** Folder to file it under (F334.3). */
  folder?: string;
};

/** Save a prepared source record and its text. A text that could not be kept is reported, not hidden. */
export async function saveUnreadSource(source: Source, text: string, original?: RetainInput['original']): Promise<KeptText> {
  // addSource returns silently while the read-only documentation space is open; saying "added" then would be false.
  if (officialKbActive()) throw new Error('This space is read-only. Switch to one of your own spaces to add a source.');
  await addSource(source);
  // A source alone is a change to the space. Without this it reached the saved file only with the next statement.
  if (!text.trim()) { saveSpaceSoon(); return 'none'; }
  const kept = await retainSourceCorpus({
    sourceId: source.id, title: source.title, hash: source.hash ?? '', text, ...(original ? { original } : {}),
  }).catch((e: unknown) => ({ status: 'failed' as const, error: String(e) }));
  saveSpaceSoon();
  if (kept.status === 'failed' || kept.status === 'blocked') {
    console.warn(`[keep-source] text not kept for "${source.title}": ${kept.status}`);
    return kept.status;
  }
  return 'kept';
}

export async function keepSource(input: KeepSourceInput): Promise<{ source: Source; text: KeptText }> {
  const id = uuid();
  const source: Source = {
    id,
    title: input.title.trim(),
    uri: input.uri?.trim() || `${input.kind}://${id}`,
    ingestedAt: Date.now(),
    kind: input.kind,
    hash: await hashSourceText(input.text),
    ...(input.folder ? { folder: input.folder } : {}),
  };
  return { source, text: await saveUnreadSource(source, input.text, input.original) };
}
