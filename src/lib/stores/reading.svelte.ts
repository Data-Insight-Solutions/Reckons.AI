/**
 * The one source AI is reading now (F333). Kept outside the card that starts it, so closing the
 * source or moving to another page neither stops the reading nor lets it be started twice.
 */
import type { Source } from '../rdf/types';

const state = $state({ id: null as string | null, startedAt: 0, failedId: null as string | null, error: '' });
let controller: AbortController | null = null;

export const reading = () => state;
export const stopReading = () => controller?.abort();

/** True when statements were made and wait in Review. False when stopped, failed or nothing read it. */
export async function readWithAI(source: Source, text: string): Promise<boolean> {
  if (state.id) return false;
  controller = new AbortController();
  Object.assign(state, { id: source.id, startedAt: Date.now(), failedId: null, error: '' });
  try {
    const { ingest } = await import('./ingest.svelte');
    const result = await ingest({ kind: 'kept', source, text }, undefined, { signal: controller.signal });
    return result.phase === 'done' && !result.unread;
  } catch (e) {
    if (!(e instanceof Error && e.name === 'AbortError')) {
      Object.assign(state, { failedId: source.id, error: e instanceof Error ? e.message : String(e) });
    }
    return false;
  } finally {
    state.id = null;
    controller = null;
  }
}
