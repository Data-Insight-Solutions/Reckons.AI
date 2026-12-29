<script lang="ts">
  import { keepSource } from '$lib/ingest/keep-source';
  import { appPdfReaders, readPdfText, unreadPagesNotice } from '$lib/ingest/pdf-text';
  import type { RetainInput } from '$lib/ingest/source-corpus';
  import type { Source } from '$lib/rdf/types';

  // F332: add a source in the Sources view. Nothing is sent anywhere and no model runs; a PDF is
  // read by pdf.js on this device, and OCR is not offered here because it would leave the device.
  let { onadded } = $props<{ onadded: (source: Source) => void }>();

  let title = $state('');
  let text = $state('');
  let link = $state('');
  let file = $state<{ name: string; original: RetainInput['original'] } | null>(null);
  let notice = $state('');
  let error = $state('');
  let busy = $state(false);

  async function onFile(e: Event) {
    const picked = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!picked) return;
    error = ''; notice = ''; busy = true;
    try {
      const isPdf = picked.type === 'application/pdf' || /\.pdf$/i.test(picked.name);
      if (isPdf) {
        const read = await readPdfText(picked, appPdfReaders(undefined), (p) => (notice = p));
        text = read.text;
        notice = unreadPagesNotice(read) ?? '';
      } else {
        text = await picked.text();
      }
      file = { name: picked.name, original: { bytes: new Uint8Array(await picked.arrayBuffer()), filename: picked.name, mediaType: picked.type || undefined } };
      if (!title.trim()) title = picked.name.replace(/\.[^.]+$/, '');
    } catch (err) {
      notice = '';
      error = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
    }
  }

  const ready = $derived(!busy && title.trim() !== '' && (text.trim() !== '' || link.trim() !== ''));

  async function add() {
    if (!ready) return;
    busy = true; error = '';
    try {
      const kept = await keepSource({
        title, text, kind: file ? 'document' : link.trim() ? 'url' : 'note',
        uri: link.trim() || (file ? `file://${file.name}` : undefined), original: file?.original,
      });
      if (kept.text === 'failed' || kept.text === 'blocked') {
        // The record is saved, so leaving the form filled in would invite adding it twice.
        const why = kept.text === 'blocked' ? 'the content rules do not allow storing it' : 'this browser could not store it';
        const { pushNotification } = await import('$lib/stores/notifications.svelte');
        pushNotification({ id: `text-not-kept-${kept.source.id}`, type: 'warn', title: 'Source added, text not kept', body: `The source is in your space, but not its text: ${why}.`, important: true });
      }
      onadded(kept.source);
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      busy = false;
    }
  }
</script>

<form class="add-source-form" aria-label="Add a source" onsubmit={(e) => { e.preventDefault(); void add(); }}>
  <label>Title<input type="text" bind:value={title} placeholder="Harbor memo" /></label>
  <label>File<input type="file" accept=".txt,.md,.markdown,.csv,.json,.pdf,text/*,application/pdf" onchange={onFile} /></label>
  <label>Text<textarea bind:value={text} rows="5" placeholder="Paste or write the text here."></textarea></label>
  <label>Link (optional)<input type="url" bind:value={link} placeholder="https://…" /></label>
  <p>Saved as it is, on this device. No AI reads it, and the link is not opened.</p>
  {#if notice}<p role="status">{notice}</p>{/if}
  {#if error}<p role="alert">{error}</p>{/if}
  <button type="submit" disabled={!ready}>{busy ? 'Working…' : 'Add source'}</button>
  <a href="/ingest?mode=document">Have a model read it instead</a>
</form>

<style>
  .add-source-form { display: grid; gap: 0.55rem; padding: 0.6rem; margin-bottom: 0.8rem; border: 1px solid var(--line); border-radius: var(--rad); }
  .add-source-form label { display: grid; gap: 0.2rem; font-size: 0.78rem; }
  .add-source-form input, .add-source-form textarea { width: 100%; min-width: 0; }
  .add-source-form p { margin: 0; font-size: 0.75rem; color: var(--muted); }
  .add-source-form button { min-height: 44px; }
  .add-source-form a { font-size: 0.75rem; }
</style>
