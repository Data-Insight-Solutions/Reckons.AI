<script module lang="ts">
  import type { NoteDraft } from '$lib/stores/source-files';
  // A half-written note outlives a change of view: it is kept until it is saved or thrown away.
  let draft = $state<(NoteDraft & { before: string; space: string }) | null>(null);
</script>

<script lang="ts">
  import { onMount, tick } from 'svelte';
  import type { Source, Statement } from '$lib/rdf/types';
  import { allFolders, copyName, deletionNotice, folderView, moveTo, renameFolder, type FileSort } from '$lib/ingest/source-files';
  import { FILE_ACCEPT } from '$lib/ingest/read-file';
  import { addFiles, copyOf, saveNote, type AddReport } from '$lib/stores/source-files';
  import { deleteSources, restoreSources, updateSources, type RemovedSources } from '$lib/stores/kb.svelte';
  import { readRetainedSourceText } from '$lib/stores/source-corpus';
  import { officialKbActive } from '$lib/stores/official-kb.svelte';
  import { getCurrentKbId } from '$lib/storage/kb-registry';

  let { sources, statements, onopen } = $props<{
    sources: Source[];
    statements: Statement[];
    onopen: (source: Source) => void;
  }>();

  const KIND: Record<Source['kind'], string> = {
    note: 'Note', document: 'File', url: 'Web page', reminder: 'Reminder', semfile: 'Data file',
    analysis: 'AI run', calendar: 'Calendar', repository: 'Code', turtle: 'Space file',
  };
  const space = getCurrentKbId();
  const readOnly = $derived(officialKbActive());

  let at = $state('');
  let search = $state('');
  let sort = $state<FileSort>('newest');
  let picked = $state<string[]>([]);
  let asking = $state<null | 'rename' | 'move' | 'delete' | 'folder'>(null);
  let field = $state('');
  let error = $state('');
  let working = $state('');
  let report = $state<AddReport | null>(null);
  let removed = $state.raw<RemovedSources | null>(null);
  let dropping = $state(false);
  let discarding = $state(false);
  let limit = $state(200);

  const view = $derived(folderView(sources, at, search, sort));
  const folders = $derived(allFolders(sources));
  const crumbs = $derived(at ? at.split('/').map((name, i, all) => ({ name, path: all.slice(0, i + 1).join('/') })) : []);
  const chosen = $derived(sources.filter((s: Source) => picked.includes(s.id)));
  const counts = $derived.by(() => {
    const out = new Map<string, number>();
    for (const st of statements) out.set(st.sourceId, (out.get(st.sourceId) ?? 0) + 1);
    return out;
  });
  const chosenStatements = $derived(picked.reduce((n, id) => n + (counts.get(id) ?? 0), 0));
  const writing = $derived(draft && draft.space === space ? draft : null);
  const changed = $derived(!!writing && JSON.stringify([writing.title, writing.folder, writing.text]) !== writing.before);

  // A folder exists while something is in it, so emptying the open one leads back up.
  $effect(() => { if (at && !folders.includes(at)) at = at.split('/').slice(0, -1).join('/'); });

  function go(path: string) { at = path; search = ''; clear(); }
  function clear() { picked = []; asking = null; error = ''; }
  function toggle(id: string) {
    picked = picked.includes(id) ? picked.filter((p) => p !== id) : [...picked, id];
    asking = null; error = '';
  }
  async function ask(what: 'rename' | 'move' | 'delete' | 'folder') {
    asking = what; error = '';
    field = what === 'rename' ? chosen[0].title : at;
    await tick();
    document.querySelector<HTMLElement>('.source-files .ask input, .source-files .ask .danger')?.focus();
  }
  /** Run one change, say if it failed, and leave the form open when it did. */
  async function run(change: () => Promise<unknown>) {
    error = '';
    try { await change(); return true; } catch (e) { error = e instanceof Error ? e.message : String(e); return false; }
  }

  async function confirmAsk() {
    if (asking === 'rename') {
      const title = field.trim();
      if (!title) { error = 'A name is needed.'; return; }
      if (await run(() => updateSources([{ ...chosen[0], title }]))) clear();
    } else if (asking === 'move') {
      if (await run(() => updateSources(moveTo(chosen, field)))) clear();
    } else if (asking === 'folder') {
      if (!field.trim()) { error = 'A name is needed.'; return; }
      const from = at;
      const to = field;
      if (await run(() => updateSources(renameFolder(sources, from, to)))) { asking = null; at = to.split('/').map((p) => p.trim()).filter(Boolean).join('/'); }
    } else if (asking === 'delete') {
      if (await run(async () => { removed = await deleteSources([...picked]); })) clear();
    }
  }
  async function undo() {
    const back = removed;
    if (back && await run(() => restoreSources(back))) removed = null;
  }

  // ── Notes ──
  function open(d: NoteDraft) {
    draft = { ...d, before: JSON.stringify([d.title, d.folder, d.text]), space };
    discarding = false; error = '';
  }
  function newNote() { open({ id: null, title: '', folder: at, text: '' }); }
  async function edit(source: Source) {
    const text = await readRetainedSourceText(source.hash);
    if (text === null) { error = `The text of “${source.title}” is not on this device, so it cannot be edited here.`; return; }
    open({ id: source.id, title: source.title, folder: source.folder ?? '', text });
  }
  async function save() {
    if (!writing) return;
    const d = $state.snapshot(writing);
    working = 'Saving…';
    const ok = await run(async () => {
      const saved = await saveNote(d);
      if (saved.text === 'blocked' || saved.text === 'failed') throw new Error('The note is listed, but its text could not be stored in this browser. Copy your text before you leave this page.');
      at = saved.source.folder ?? '';
    });
    working = '';
    if (ok) { draft = null; search = ''; }
  }
  function leave() { if (changed && !discarding) discarding = true; else { draft = null; discarding = false; error = ''; } }

  // ── Adding ──
  async function add(files: Array<{ file: File; folder: string }>) {
    if (!files.length || working) return;
    report = null; error = '';
    working = 'Adding…';
    try {
      report = await addFiles(files.map((f) => ({ ...f, folder: [at, f.folder].filter(Boolean).join('/') })),
        (done, total, name) => { working = `Adding ${done + 1} of ${total}: ${name}`; });
    } finally { working = ''; }
  }
  function onPick(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    void add([...(input.files ?? [])].filter((f) => !f.name.startsWith('.')).map((file) => ({ file, folder: file.webkitRelativePath.split('/').slice(0, -1).join('/') })));
    input.value = '';
  }
  async function walk(entry: FileSystemEntry, folder: string): Promise<Array<{ file: File; folder: string }>> {
    if (entry.name.startsWith('.')) return [];
    if (entry.isFile) return [{ file: await new Promise<File>((ok, no) => (entry as FileSystemFileEntry).file(ok, no)), folder }];
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    const out: Array<{ file: File; folder: string }> = [];
    // A directory answers in batches; an empty one is the end.
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((ok, no) => reader.readEntries(ok, no));
      if (!batch.length) return out;
      for (const e of batch) out.push(...await walk(e, [folder, entry.name].filter(Boolean).join('/')));
    }
  }
  async function onDrop(e: DragEvent) {
    e.preventDefault(); dropping = false;
    if (readOnly || !e.dataTransfer) return;
    // Both lists must be read before the first await: the browser empties them after the event.
    const entries = [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry?.()).filter((x): x is FileSystemEntry => !!x);
    const plain = [...e.dataTransfer.files].map((file) => ({ file, folder: '' }));
    await run(async () => add(entries.length ? (await Promise.all(entries.map((x) => walk(x, '')))).flat() : plain));
  }
  async function saveCopy() {
    const source = chosen[0];
    const copy = await copyOf(source);
    if (!copy) { error = `The text of “${source.title}” is not on this device, so there is nothing to save a copy of.`; return; }
    const url = URL.createObjectURL(new Blob([copy.bytes]));
    const a = Object.assign(document.createElement('a'), { href: url, download: copy.name || copyName(source) });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  let folderInput = $state<HTMLInputElement>();
  let canPickFolder = $state(false);
  onMount(() => {
    // Phones offer the attribute and then show a plain file picker, so only a mouse gets the button.
    canPickFolder = 'webkitdirectory' in HTMLInputElement.prototype && matchMedia('(pointer: fine)').matches;
    const warn = (e: BeforeUnloadEvent) => { if (changed) e.preventDefault(); };
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  });
  $effect(() => { if (folderInput) folderInput.webkitdirectory = true; });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions (dropping is a shortcut; the Add files button does the same by keyboard) -->
<div class="source-files" class:dropping
  ondragover={(e) => { if (!readOnly && !writing && e.dataTransfer?.types.includes('Files')) { e.preventDefault(); dropping = true; } }}
  ondragleave={(e) => { if (!(e.currentTarget as Node).contains(e.relatedTarget as Node)) dropping = false; }}
  ondrop={onDrop}>
  {#if writing}
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions (Ctrl+S saves; the button does the same) -->
    <form class="note" aria-label={writing.id ? 'Edit note' : 'New note'} onsubmit={(e) => { e.preventDefault(); void save(); }}
      onkeydown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); void save(); } }}>
      <div class="row">
        <label class="grow">Title<input type="text" bind:value={writing.title} placeholder="The first line, if you leave this empty" /></label>
        <label>Folder<input type="text" bind:value={writing.folder} list="source-folders" placeholder="None" /></label>
      </div>
      <!-- svelte-ignore a11y_autofocus (the person just asked to write) -->
      <label class="body">Text<textarea bind:value={writing.text} autofocus={!writing.id}></textarea></label>
      {#if writing.id && counts.get(writing.id)}
        <p class="quiet">{counts.get(writing.id) === 1 ? '1 statement was' : `${counts.get(writing.id)} statements were`} written from this note. Changing the words here does not change {counts.get(writing.id) === 1 ? 'it' : 'them'}, and a quote you remove can no longer be shown in place.</p>
      {/if}
      {#if error}<p role="alert">{error}</p>{/if}
      <div class="actions">
        <button type="submit" class="primary" disabled={!!working || !(writing.title.trim() || writing.text.trim())}>{working || 'Save note'}</button>
        <button type="button" onclick={leave}>{discarding ? 'Discard what you wrote' : changed ? 'Cancel' : 'Close'}</button>
        {#if discarding}<button type="button" onclick={() => discarding = false}>Keep writing</button>{/if}
      </div>
    </form>
  {:else}
    <div class="actions top">
      <button class="primary" onclick={newNote} disabled={readOnly}>New note</button>
      <label class="button" class:off={readOnly || !!working}>Add files<input type="file" multiple accept={FILE_ACCEPT} onchange={onPick} disabled={readOnly || !!working} /></label>
      {#if canPickFolder}<label class="button" class:off={readOnly || !!working}>Add a folder<input type="file" bind:this={folderInput} onchange={onPick} disabled={readOnly || !!working} /></label>{/if}
      <label class="find"><span class="sr">Find a file or note</span><input type="search" bind:value={search} placeholder="Find by name" /></label>
      <label class="sort">Sort<select bind:value={sort}><option value="newest">Newest</option><option value="name">Name</option><option value="kind">Kind</option></select></label>
    </div>
    {#if readOnly}<p class="quiet">This space is read-only. Switch to one of your own to add or change files.</p>{/if}

    <nav aria-label="Folder" class="crumbs">
      <button aria-current={at === '' ? 'page' : undefined} onclick={() => go('')}>All files</button>
      {#each crumbs as crumb}<span aria-hidden="true">/</span><button aria-current={at === crumb.path ? 'page' : undefined} onclick={() => go(crumb.path)}>{crumb.name}</button>{/each}
      {#if at && !readOnly}<button class="link" onclick={() => ask('folder')}>Rename folder</button>{/if}
    </nav>

    {#if picked.length}
      <div class="actions bar" role="toolbar" aria-label="Selected files">
        <strong>{picked.length} selected</strong>
        {#if chosen.length === 1}
          <button onclick={() => onopen(chosen[0])}>Open</button>
          <button onclick={saveCopy}>Save a copy</button>
          {#if !readOnly}<button onclick={() => ask('rename')}>Rename</button>{/if}
        {/if}
        {#if !readOnly}<button onclick={() => ask('move')}>Move</button><button onclick={() => ask('delete')}>Delete</button>{/if}
        <button onclick={clear}>Clear</button>
      </div>
    {/if}
    {#if asking}
      <form class="ask" aria-label={asking === 'delete' ? 'Confirm deletion' : asking === 'move' ? 'Move files' : asking === 'folder' ? 'Rename folder' : 'Rename file'}
        onsubmit={(e) => { e.preventDefault(); void confirmAsk(); }}>
        {#if asking === 'delete'}
          <p>{deletionNotice(picked.length, chosenStatements)}</p>
          <button type="submit" class="danger">Delete</button>
        {:else}
          <label class="grow">{asking === 'move' ? 'Move to folder' : asking === 'folder' ? 'Folder' : 'Name'}
            <input type="text" bind:value={field} list={asking === 'move' ? 'source-folders' : undefined} placeholder={asking === 'move' ? 'Leave empty for no folder' : ''} /></label>
          <button type="submit" class="primary">{asking === 'move' ? 'Move' : 'Rename'}</button>
        {/if}
        <button type="button" onclick={() => { asking = null; error = ''; }}>Cancel</button>
        {#if asking === 'move'}<p class="quiet">Type a new name to make a folder. Use / for a folder inside another.</p>{/if}
      </form>
    {/if}

    {#if working}<p role="status">{working}</p>{/if}
    {#if error}<p role="alert">{error}</p>{/if}
    {#if removed}
      <p role="status" class="said">Deleted {removed.sources.length === 1 ? `“${removed.sources[0].title}”` : `${removed.sources.length} files`}{removed.statements.length ? ` and ${removed.statements.length} statement${removed.statements.length === 1 ? '' : 's'}` : ''}.
        <button onclick={undo}>Undo</button><button aria-label="Dismiss" onclick={() => removed = null}>✕</button></p>
    {/if}
    {#if report}
      <div role="status" class="said">
        <div>
          {report.added.length === 1 ? '1 file added.' : `${report.added.length} files added.`}
          {#if report.already.length} Already here, not added again: {report.already.join(', ')}.{/if}
          {#each report.notices as line}<p>{line}</p>{/each}
          {#if report.failed.length}<p>Not added:</p><ul>{#each report.failed as f}<li>{f.why}</li>{/each}</ul>{/if}
        </div>
        <button aria-label="Dismiss" onclick={() => report = null}>✕</button>
      </div>
    {/if}

    <ul class="files" aria-label="Files and notes">
      {#each view.folders as folder (folder.path)}
        <li class="file"><button class="name" onclick={() => go(folder.path)}><span aria-hidden="true">🗀</span> {folder.name}<small>{folder.count === 1 ? '1 file' : `${folder.count} files`}</small></button></li>
      {/each}
      {#each view.files.slice(0, limit) as file (file.id)}
        {@const n = counts.get(file.id) ?? 0}
        <li class="file" class:on={picked.includes(file.id)}>
          <label class="tick"><input type="checkbox" checked={picked.includes(file.id)} onchange={() => toggle(file.id)} aria-label={`Select ${file.title}`} /></label>
          <button class="name" onclick={() => onopen(file)}>{file.title}
            <small>{KIND[file.kind as Source['kind']] ?? file.kind} · {new Date(file.ingestedAt).toLocaleDateString()}{n ? ` · ${n} statement${n === 1 ? '' : 's'}` : ''}{search && file.folder ? ` · in ${file.folder}` : ''}</small></button>
          {#if file.kind === 'note' && !readOnly}<button class="edit" aria-label={`Edit ${file.title}`} onclick={() => edit(file)}>Edit</button>{/if}
        </li>
      {/each}
    </ul>
    {#if view.files.length > limit}<button onclick={() => limit += 200}>Show more ({view.files.length - limit} left)</button>{/if}
    {#if !view.files.length && !view.folders.length}
      <p class="empty">{search ? `Nothing here is called “${search}”.` : 'Nothing here yet. Write a note, or drop files and folders on this page.'}</p>
    {/if}
    {#if !readOnly}<p class="quiet foot">Text and PDF files. They stay on this device, and no AI reads them unless you ask.</p>{/if}
  {/if}
  <datalist id="source-folders">{#each folders as f}<option value={f}></option>{/each}</datalist>
</div>

<style>
  .source-files { display: flex; flex-direction: column; gap: 0.6rem; min-height: 100%; box-sizing: border-box; padding: 0.9rem; }
  .dropping { outline: 2px dashed var(--accent); outline-offset: -6px; }
  .actions, .row, .ask, .crumbs { display: flex; flex-wrap: wrap; gap: 0.45rem; align-items: center; }
  .row, .ask { align-items: end; }
  button, .button { min-height: 36px; cursor: pointer; }
  button:disabled, .off { opacity: 0.45; cursor: default; }
  .button { position: relative; display: inline-flex; align-items: center; padding: 0 0.8rem; border: 1px solid var(--line); border-radius: var(--rad-sm); background: var(--surface); font-size: 0.85rem; overflow: hidden; }
  .button input { position: absolute; inset: 0; opacity: 0; cursor: inherit; font-size: 0; }
  .button:focus-within { outline: 2px solid var(--accent); outline-offset: 2px; }
  .danger { color: var(--danger, #e5484d); border-color: currentColor; }
  .find { flex: 1 1 150px; } .find input { width: 100%; min-height: 36px; box-sizing: border-box; }
  .sort { display: flex; gap: 0.35rem; align-items: center; font-size: 0.8rem; color: var(--muted); }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .crumbs { font-size: 0.85rem; }
  .crumbs button { background: transparent; border: none; padding: 0 0.3rem; color: var(--accent); overflow-wrap: anywhere; }
  .crumbs [aria-current] { color: inherit; font-weight: 700; }
  .crumbs .link { margin-left: auto; font-size: 0.78rem; }
  .bar, .ask, .said { padding: 0.5rem 0.6rem; border: 1px solid var(--line); border-radius: var(--rad-sm); background: var(--surface); }
  .bar { position: sticky; top: 0; z-index: 1; font-size: 0.85rem; }
  .ask label, .note label { display: grid; gap: 0.25rem; font-size: 0.8rem; }
  .ask input, .note input, textarea { box-sizing: border-box; width: 100%; min-height: 36px; min-width: 0; }
  .ask p { margin: 0; flex: 1 1 100%; }
  .grow { flex: 1 1 220px; }
  .said { display: flex; gap: 0.6rem; align-items: center; justify-content: space-between; margin: 0; font-size: 0.85rem; }
  .said p, .said ul { margin: 0.25rem 0 0; } .said > button { flex-shrink: 0; }
  p { font-size: 0.85rem; line-height: 1.5; margin: 0; overflow-wrap: anywhere; }
  .quiet { color: var(--muted); font-size: 0.78rem; } .foot { margin-top: auto; }
  .empty { padding: 2rem 0; text-align: center; color: var(--muted); }
  .files { list-style: none; margin: 0; padding: 0; }
  .file { display: flex; align-items: center; gap: 0.3rem; border-bottom: 1px solid var(--line); }
  .file.on { background: var(--accent-soft); }
  .tick { display: grid; place-items: center; width: 36px; min-height: 44px; flex-shrink: 0; cursor: pointer; }
  .tick input { width: 17px; height: 17px; }
  .name { flex: 1; min-width: 0; min-height: 48px; padding: 0.4rem; text-align: left; background: transparent; border: none; font-size: 0.9rem; overflow-wrap: anywhere; }
  .name:hover { color: var(--accent); }
  small { display: block; margin-top: 0.15rem; font-size: 0.74rem; color: var(--muted); }
  .edit { flex-shrink: 0; }
  .note { display: flex; flex-direction: column; gap: 0.6rem; flex: 1; }
  .note .body { flex: 1; grid-template-rows: auto 1fr; }
  textarea { min-height: 220px; height: 100%; resize: vertical; font: inherit; font-size: 0.92rem; line-height: 1.6; }
  @media (max-width: 850px) { button, .button, .find input, .ask input, .note input, select { min-height: 44px; } .source-files { padding: 0.6rem; } }
</style>
