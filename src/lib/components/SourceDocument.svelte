<script lang="ts">
  import { isIRI, type Source, type Statement } from '$lib/rdf/types';
  import { readSourceBaseline } from '$lib/stores/workspace.svelte';
  import { readRetainedSourceText } from '$lib/stores/source-corpus';
  import {
    deriveSourceDocument, groupByStatus, statusSummary, sourceDocumentNotice,
    locatePassageJump, UNPLACED_REASON, EMPTY_PASSAGE_NOTE, JUMP_NOT_FOUND, type PassageJump,
  } from '$lib/ingest/source-document';
  import { tick } from 'svelte';
  import StatementCard from './StatementCard.svelte';
  import PassageStatementForm from './PassageStatementForm.svelte';
  import ReadingChoice from './ReadingChoice.svelte';
  import { aiOn } from '$lib/stores/settings.svelte';
  import { officialKbActive } from '$lib/stores/official-kb.svelte';

  // Thin renderer: the derivation is in $lib/ingest/source-document (pure, tested). Text is read
  // the same way StatementEvidence reads it, so both views cut the same passages.
  let { sourceId, source, sourceHash, statements, onterm, jump = null } = $props<{
    /** The recorded source. Without one there is nothing to attribute a new statement to. */
    source?: Source;
    sourceId: string;
    sourceHash?: string;
    statements: Statement[];
    /** Open an entity (a statement's subject or object) in the source view. */
    onterm: (key: string) => void;
    /** "Open in source" (F122.1.4): open the passage holding this fact's quote and mark it. */
    jump?: { statementId: string; nonce: number } | null;
  }>();

  let sourceText = $state<string | null>(null);
  let loaded = $state(false);
  let openPassage = $state<number | null>(null);
  let showUnplaced = $state(false);

  // Derived, so the text is read again only when the document changes. The parent rebuilds its index
  // on every new statement, and reading the prop directly reloaded (and closed) everything here.
  const docId = $derived(sourceId);
  const docHash = $derived(sourceHash);
  $effect(() => {
    const id = docId;
    const hash = docHash;
    loaded = false;
    sourceText = null;
    openPassage = null;
    let live = true;
    readRetainedSourceText(hash)
      .then((t) => t ?? readSourceBaseline(id).then((b) => b?.text ?? null))
      .then((t) => { if (live) sourceText = t; })
      .catch(() => {})
      .finally(() => { if (live) loaded = true; });
    return () => { live = false; };
  });

  const doc = $derived(loaded ? deriveSourceDocument(sourceText, statements) : null);
  const notice = $derived(doc ? sourceDocumentNotice(doc) : null);

  /** F332: the passage a statement is being written from, and the words chosen in it. */
  let writing = $state<{ index: number; excerpt: string } | null>(null);
  $effect(() => { void docId; writing = null; });
  const canWrite = $derived(!!source && !officialKbActive());
  /** Unread and unwritten: a document. No counts of statements that nobody has made (F333.1). */
  const plain = $derived(!!source && !source.extractionBackend && !statements.length);
  /** Writing tools wait for the person to say they are writing, on a document that has none yet. */
  const writes = $derived(canWrite && (!plain || !aiOn('read') || !!writing));
  function chosenWords(index: number): string {
    const sel = document.getSelection();
    if (!sel || sel.isCollapsed) return '';
    const text = document.querySelector(`[data-passage-index="${index}"] .source-document-text`);
    return text && text.contains(sel.anchorNode) && text.contains(sel.focusNode) ? sel.toString().trim() : '';
  }
  function takeWords(index: number) {
    const excerpt = chosenWords(index);
    // A bare click must not throw away words already chosen.
    if (excerpt && canWrite) writing = { index, excerpt };
  }

  let marked = $state<(PassageJump & { statementId: string }) | null>(null);
  let jumpMissing = $state(false);
  let handledNonce = -1;
  $effect(() => {
    if (!jump || !loaded || jump.nonce === handledNonce) return;
    handledNonce = jump.nonce;
    const target = statements.find((st: Statement) => st.id === jump.statementId);
    // A stored span would be passed as the third argument once facts carry one (F122.1.1).
    const found = target ? locatePassageJump(sourceText, target) : null;
    jumpMissing = !found;
    marked = found && target ? { ...found, statementId: target.id } : null;
    if (!found) return;
    openPassage = found.chunkIndex;
    tick().then(() => {
      document.querySelector(`[data-passage-index="${found.chunkIndex}"] .source-document-mark`)
        ?.scrollIntoView({ block: 'center', behavior: 'auto' });
    });
  });
</script>

{#if doc}
  <section class="source-document-section" aria-label="Source document">
    {#if doc.kind === 'no-text'}
      <h4>Document</h4>
      <p class="source-document-note">{notice}</p>
    {:else}
      {#if source && canWrite && sourceText && !source.extractionBackend}
        {#key docId}<ReadingChoice {source} text={sourceText} started={statements.length > 0} onhand={() => writing = { index: doc.passages[0]?.index ?? 0, excerpt: '' }} />{/key}
      {/if}
      <h4>Document{#if !plain}{' '}· {doc.passages.length} passage{doc.passages.length === 1 ? '' : 's'}{/if}</h4>
      {#if jumpMissing}<p class="source-document-note source-document-missing" role="status">{JUMP_NOT_FOUND}</p>{/if}
      {#if !plain || writes}<p class="source-document-note">{#if !plain}Choose a passage to see the statements that came from it.{' '}{/if}{#if writes}Select some words to write a statement from them.{/if}</p>{/if}
      <ol class="source-document-passages">
        {#each doc.passages as passage (passage.index)}
          {@const summary = statusSummary(passage.counts)}
          <!-- svelte-ignore a11y_no_noninteractive_element_interactions (selecting text is a shortcut; the button below does the same by keyboard) -->
          <li onpointerup={() => takeWords(passage.index)} class="source-document-passage" class:plain data-passage-index={passage.index} class:open={openPassage === passage.index} data-passage={passage.number}>
            {#if !plain}<button class="source-document-boundary" aria-expanded={openPassage === passage.index}
              onclick={() => (openPassage = openPassage === passage.index ? null : passage.index)}>
              <span class="mono">Passage {passage.number}</span>
              <span class="source-document-counts">{summary ?? 'no statements'}</span>
            </button>{/if}
            {#if marked && marked.chunkIndex === passage.index}
              <p class="source-document-text">{marked.before}<mark class="source-document-mark" data-statement-id={marked.statementId}>{marked.highlight}</mark>{marked.after}</p>
            {:else}
              <p class="source-document-text">{passage.text}</p>
            {/if}
            {#if source && writes}
              {#if writing?.index === passage.index}
                <PassageStatementForm {source} sourceText={sourceText ?? ''} excerpt={writing.excerpt} onsaved={() => { if (writing) writing = { ...writing, excerpt: '' }; }} onclose={() => writing = null} />
              {:else}
                <button class="source-document-write" onclick={() => writing = { index: passage.index, excerpt: chosenWords(passage.index) }}>+ Write a statement</button>
              {/if}
            {/if}
            {#if openPassage === passage.index}
              <div class="source-document-statements" role="region" aria-label={`Statements from passage ${passage.number}`}>
                {#each groupByStatus(passage.statements) as group (group.status)}
                  <h5>{group.status.replace('-', ' ')} ({group.statements.length})</h5>
                  {#each group.statements as st (st.id)}
                    <StatementCard statement={st} compact={true} showGraph={false} onclicksubject={onterm} onclickobject={isIRI(st.o) ? onterm : undefined} />
                  {/each}
                {:else}
                  <p class="source-document-note">{EMPTY_PASSAGE_NOTE}</p>
                {/each}
              </div>
            {/if}
          </li>
        {/each}
      </ol>
      {#if doc.unplaced.length}
        <button class="source-document-unplaced-toggle" aria-expanded={showUnplaced} onclick={() => (showUnplaced = !showUnplaced)}>
          {doc.unplaced.length} statement{doc.unplaced.length === 1 ? '' : 's'} not placed in a passage
        </button>
        {#if showUnplaced}
          <ul class="source-document-unplaced">
            {#each doc.unplaced as item (item.statement.id)}
              <li>
                <StatementCard statement={item.statement} compact={true} showGraph={false} onclicksubject={onterm} onclickobject={isIRI(item.statement.o) ? onterm : undefined} />
                <small>Not placed: {UNPLACED_REASON[item.reason]}.</small>
              </li>
            {/each}
          </ul>
        {/if}
      {/if}
    {/if}
  </section>
{/if}

<style>
  .source-document-section { margin-top: 0.6rem; }
  .source-document-note { margin: 0.2rem 0 0.4rem; font-size: 0.75rem; color: var(--muted); }
  .source-document-passages { list-style: none; margin: 0; padding: 0; max-height: 26rem; overflow: auto; border: 1px solid var(--line); border-radius: var(--rad); background: var(--surface); }
  .source-document-passage { border-top: 1px dashed var(--line); }
  .source-document-passage:first-child, .source-document-passage.plain { border-top: none; }
  .source-document-passage.plain { padding-top: 0.5rem; }
  .source-document-passage.open { background: var(--surface-2); }
  .source-document-boundary { display: flex; justify-content: space-between; gap: 0.5rem; width: 100%; min-height: 44px; padding: 0.35rem 0.6rem; border: none; background: none; color: var(--ink-2); cursor: pointer; text-align: left; font-size: 0.75rem; }
  .source-document-boundary:hover { color: var(--accent); }
  .source-document-counts { color: var(--muted); text-align: right; }
  .source-document-mark { background: color-mix(in srgb, var(--accent) 30%, transparent); color: inherit; border-radius: 2px; }
  .source-document-missing { color: var(--ink-2); }
  .source-document-text { margin: 0; padding: 0 0.6rem 0.5rem; font-size: 0.8rem; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
  .source-document-write { margin: 0 0.6rem 0.6rem; min-height: 36px; font-size: 0.75rem; background: none; border: 1px solid var(--line); border-radius: var(--rad); color: var(--ink-2); cursor: pointer; }
  .source-document-write:hover { color: var(--accent); }
  @media (pointer: coarse) { .source-document-write { min-height: 44px; } }
  .source-document-statements { padding: 0 0.6rem 0.6rem; display: grid; gap: 0.3rem; }
  .source-document-statements h5 { margin: 0.3rem 0 0; font-family: var(--font-mono); font-size: 0.7rem; color: var(--accent); text-transform: uppercase; }
  .source-document-unplaced-toggle { margin-top: 0.4rem; min-height: 44px; background: none; border: 1px solid var(--line); border-radius: var(--rad); color: var(--ink-2); cursor: pointer; font-size: 0.75rem; padding: 0.3rem 0.6rem; }
  .source-document-unplaced { list-style: none; margin: 0.3rem 0 0; padding: 0; display: grid; gap: 0.4rem; }
  .source-document-unplaced small { font-size: 0.72rem; color: var(--muted); }
</style>
