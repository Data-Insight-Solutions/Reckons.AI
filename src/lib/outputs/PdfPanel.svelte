<script lang="ts">
  /** A document from what is known about the selected thing, or about everything here (F58.14). The browser makes the PDF. */
  import { onMount } from 'svelte';
  import { sources, statements } from '$lib/stores/kb.svelte';
  import { getCurrentKbName } from '$lib/storage/kb-registry';
  import { MOST, documentFile, draftOf } from './document';
  import type { EditorProps } from './kinds';
  let { about }: EditorProps = $props();
  let title = $state(''), body = $state(''), withSources = $state(true), said = $state(''), from = $state(''), start = $state({ title: '', body: '' });
  const draft = $derived(draftOf(statements(), sources(), about, getCurrentKbName()));
  const changed = $derived(title !== start.title || body !== start.body);
  function fill() { ({ title, body } = draft); start = { title, body }; from = about; said = ''; }
  onMount(fill);
  // Another thing is selected: its facts come in by themselves only when nothing was written here.
  $effect(() => { if (about !== from && !changed) fill(); });
  function print() {
    const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0'; f.title = 'The document, for printing';
    f.onload = () => { const w = f.contentWindow; if (!w || w.location.href === 'about:blank') return; w.onafterprint = () => f.remove(); w.focus(); w.print(); };
    f.srcdoc = documentFile(title.trim() || 'Untitled', body, withSources ? draft.sources : []); document.body.append(f); said = 'In the window that opens, choose “Save as PDF” as the printer.';
  }
</script>

<div class="doc">
  {#if about !== from}<p class="note">You selected something else. <button type="button" class="plain" onclick={fill}>Start again from it</button> Your changes here are then gone.</p>{/if}
  <label>Title <input bind:value={title} maxlength="200" /></label>
  <label>What it says <textarea rows="14" bind:value={body} placeholder="Write here, or select something that has facts."></textarea></label>
  <p class="note">These are the facts you have accepted. Change them for this document as you like: what you keep in Reckons.AI stays as it is. A line that starts with # is a heading, one with - is a point.{#if draft.left && !about}{' '}The {MOST} things with the most facts are here; {draft.left} more are not.{/if}</p>
  {#if draft.sources.length}<label class="check"><input type="checkbox" bind:checked={withSources} /> List where it came from ({draft.sources.length})</label>{/if}
  <div class="do"><button type="button" class="go" onclick={print} disabled={!body.trim()}>Save as PDF or print</button>{#if changed && about === from}<button type="button" onclick={fill}>Undo my changes</button>{/if}</div>
  {#if said}<p class="note" role="status">{said}</p>{/if}
</div>

<style>
  .doc { display: grid; gap: 0.8rem; min-width: 0; color: var(--ink); } .note { margin: 0; color: var(--ink-2); font-size: 0.9rem; line-height: 1.45; }
  label { display: grid; gap: 0.3rem; font-weight: 600; } .check { display: flex; align-items: center; min-height: 44px; font-weight: 400; } .check input { width: 1.1rem; height: 1.1rem; accent-color: var(--accent); }
  textarea, input:not([type]) { width: 100%; min-width: 0; min-height: 44px; padding: 0.6rem 0.8rem; font: 1rem/1.45 var(--font-body); color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: 10px; resize: vertical; }
  .do { display: flex; flex-wrap: wrap; gap: 0.5rem; } .do button { min-height: 44px; padding: 0 1rem; font: 600 0.95rem var(--font-body); color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: 22px; cursor: pointer; } .do .go { background: #12776d; color: #fff; border-color: transparent; } button:disabled { opacity: 0.55; cursor: default; }
  .plain { padding: 0.3rem 0; font: inherit; color: var(--accent); background: none; border: 0; text-decoration: underline; cursor: pointer; } :is(button, textarea, input):focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
</style>
