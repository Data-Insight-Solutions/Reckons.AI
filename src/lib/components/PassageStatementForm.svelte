<script lang="ts">
  import { untrack } from 'svelte';
  import { addStatements, entityChoices, statements } from '$lib/stores/kb.svelte';
  import { canWritePassageStatement, passageStatements } from '$lib/ingest/passage-statement';
  import { labelFromIRI } from '$lib/rdf/semantic-diff';
  import { RDFS_LABEL } from '$lib/rdf/entity-types';
  import { PREDICATE_PREFIX, type Source } from '$lib/rdf/types';

  // F332: a person writes one statement from a passage. No model is involved at any step.
  let { source, sourceText, excerpt, onsaved, onclose } = $props<{
    source: Source; sourceText: string; excerpt: string;
    /** Saved. The caller drops the quote: words chosen for one statement are not evidence for the next. */
    onsaved: () => void; onclose: () => void;
  }>();
  const uid = $props.id();

  let subject = $state('');
  let relation = $state('');
  let object = $state('');
  let objectIsValue = $state(false);
  let saving = $state(false);
  let error = $state('');
  let saved = $state('');
  let first = $state<HTMLInputElement>();
  // Focus moves only when the button opened this. After a text selection it would clear the selection.
  $effect(() => { untrack(() => { if (!excerpt) first?.focus(); }); });

  const names = $derived.by(() => {
    const labels = new Map<string, string>();
    for (const st of statements()) {
      if (st.p.value === RDFS_LABEL && st.s.kind === 'iri' && st.status !== 'rejected' && st.status !== 'superseded') labels.set(st.s.value, st.o.value);
    }
    return entityChoices().map((e) => ({ iri: e.iri, label: labels.get(e.iri) ?? e.label }));
  });
  const relations = $derived([...new Set(statements().map((st) => st.p.value))]
    .filter((p) => p.startsWith(PREDICATE_PREFIX)).map((p) => ({ iri: p, label: labelFromIRI(p) })));
  const input = $derived({ subject, relation, object, objectIsValue, excerpt });
  const ready = $derived(canWritePassageStatement(input));

  async function save() {
    if (!ready || saving) return;
    saving = true; error = ''; saved = '';
    try {
      const made = passageStatements(input, source, sourceText, { entities: names, relations });
      await addStatements(made, source.id, { origin: 'manual' });
      saved = `Added: ${subject.trim()} ${relation.trim()} ${object.trim()}`;
      // The subject stays: the next statement is usually about the same thing.
      relation = ''; object = '';
      onsaved();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      saving = false;
    }
  }
</script>

<form class="passage-form" aria-label="Write a statement" onsubmit={(e) => { e.preventDefault(); void save(); }}
  onpointerup={(e) => e.stopPropagation()}>
  {#if excerpt}<blockquote>{excerpt}</blockquote>
  {:else}<p class="passage-form-note">No words selected, so this statement will not quote the source. Select some in the passage to add a quote.</p>{/if}
  <label>Thing<input type="text" bind:this={first} bind:value={subject} list={`${uid}-names`} placeholder="Harbor ferry" autocomplete="off" /></label>
  <label>Relation<input type="text" bind:value={relation} list={`${uid}-relations`} placeholder="leaves from" autocomplete="off" /></label>
  <label>{objectIsValue ? 'Value' : 'Other thing'}<input type="text" bind:value={object} list={objectIsValue ? undefined : `${uid}-names`} placeholder={objectIsValue ? '40 people' : 'Pier Nine'} autocomplete="off" /></label>
  <label class="passage-form-check"><input type="checkbox" bind:checked={objectIsValue} /> This is a value, such as a date, number or phrase</label>
  <datalist id={`${uid}-names`}>{#each names as n (n.iri)}<option value={n.label}></option>{/each}</datalist>
  <datalist id={`${uid}-relations`}>{#each relations as r (r.iri)}<option value={r.label}></option>{/each}</datalist>
  <div class="passage-form-actions">
    <button type="submit" disabled={!ready || saving}>{saving ? 'Adding…' : 'Add statement'}</button>
    <button type="button" onclick={onclose}>Done</button>
  </div>
  {#if relation.trim() && !/[a-z0-9]/i.test(relation)}<p class="passage-form-note">Relations need Latin letters or digits for now.</p>{/if}
  <p class="passage-form-note" role="status">{saved}</p>
  {#if error}<p class="passage-form-error" role="alert">{error}</p>{/if}
</form>

<style>
  .passage-form { display: grid; gap: 0.5rem; margin: 0 0.6rem 0.6rem; padding: 0.6rem; border: 1px solid var(--accent); border-radius: var(--rad); background: var(--surface); }
  .passage-form label { display: grid; gap: 0.2rem; font-size: 0.75rem; color: var(--ink-2); }
  .passage-form input:not([type='checkbox']) { width: 100%; min-width: 0; min-height: 36px; }
  .passage-form .passage-form-check { display: flex; align-items: center; gap: 0.4rem; }
  .passage-form blockquote { margin: 0; padding-left: 0.6rem; border-left: 2px solid var(--accent); font-size: 0.78rem; max-height: 6rem; overflow: auto; overflow-wrap: anywhere; }
  .passage-form-actions { display: flex; gap: 0.5rem; }
  .passage-form-actions button { min-height: 36px; font-size: 0.78rem; }
  .passage-form-note { margin: 0; font-size: 0.75rem; color: var(--muted); }
  .passage-form-note:empty { display: none; }
  .passage-form-error { margin: 0; font-size: 0.75rem; color: var(--danger, var(--ink)); }
  @media (pointer: coarse) { .passage-form-actions button, .passage-form input:not([type='checkbox']) { min-height: 44px; } }
</style>
