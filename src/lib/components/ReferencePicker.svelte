<script lang="ts">
  /**
   * "Be like something real" (F336.1): the real examples a target is measured against, each with the
   * ways it should be followed, how much it counts and what is not wanted from it. No AI is needed.
   */
  import { REFERENCE_LIMITS, addReference, referenceProblem, shares, type TargetReference } from '$lib/rdf/reckoning-references';
  let { references = $bindable(), known, entity = $bindable(), entities }: {
    references: TargetReference[];
    /** What this space already holds that could show a reference: name -> IRI. */
    known: Map<string, string>;
    /** What is being made or changed, chosen from the situation. */
    entity: string | null;
    entities: { iri: string; label: string }[];
  } = $props();

  const total = $derived(references.reduce((n, r) => n + (r.weight || 0), 0));
  const share = $derived(shares(references));
  const change = (key: string, more: Partial<TargetReference>) => { references = references.map((r) => (r.key === key ? { ...r, ...more } : r)); };
  const names = $derived([...known.keys()].slice(0, 500));
</script>

<div class="refs" data-testid="references">
  {#if entities.length}
    <label class="field">What are you making or changing?
      <select value={entity ?? ''} onchange={(e) => (entity = e.currentTarget.value || null)} data-testid="target-entity">
        <option value="">not said</option>
        {#each entities as x (x.iri)}<option value={x.iri}>{x.label}</option>{/each}
      </select>
    </label>
  {/if}
  <datalist id="known-names">{#each names as n (n)}<option value={n}></option>{/each}</datalist>
  {#each references as r, i (r.key)}
    {@const problem = referenceProblem(r)}
    <fieldset data-testid="reference">
      <legend>Example {i + 1}</legend>
      <div class="top">
        <label class="field grow">Like what?
          <input type="text" list="known-names" maxlength={REFERENCE_LIMITS.text} placeholder="A game, a website, a photo, a building…" value={r.name}
            oninput={(e) => change(r.key, { name: e.currentTarget.value, shownBy: known.get(e.currentTarget.value.trim()) ?? null })} />
        </label>
        <label class="field">Counts for
          <span class="percent"><input type="number" min="1" max="100" step="1" value={r.weight} oninput={(e) => change(r.key, { weight: Math.min(100, Math.max(1, Math.round(e.currentTarget.valueAsNumber) || 1)) })} />%</span>
        </label>
      </div>
      {#if r.shownBy}<p class="hint">✓ Linked to “{r.name.trim()}” in this space.</p>{/if}
      <label class="field">In which ways? One on each line.
        <textarea rows="3" placeholder={'You always see where to go next\nLight comes from behind the trees'} value={r.aspects.join('\n')} oninput={(e) => change(r.key, { aspects: e.currentTarget.value.split('\n') })}></textarea>
      </label>
      <label class="field">What do you not want from it? <input type="text" maxlength={REFERENCE_LIMITS.text} placeholder="optional" value={r.notWanted} oninput={(e) => change(r.key, { notWanted: e.currentTarget.value })} /></label>
      <label class="field">Where can it be seen? <input type="text" inputmode="url" maxlength={REFERENCE_LIMITS.text} placeholder="An address, optional" value={r.address} oninput={(e) => change(r.key, { address: e.currentTarget.value })} /></label>
      <div class="foot">
        <span class="hint" class:warn={!!problem}>{problem ?? ''}</span>
        <button type="button" onclick={() => (references = references.filter((x) => x.key !== r.key))}>Remove</button>
      </div>
    </fieldset>
  {/each}
  {#if references.length < REFERENCE_LIMITS.references}
    <button type="button" class="add" data-testid="add-reference" onclick={() => (references = addReference(references))}>{references.length ? 'Add another example' : 'Add an example'}</button>
  {/if}
  {#if references.length > 1}
    <p class="hint" data-testid="shares">
      {#if total !== 100}Together that is {total}%, so they count as {share.map((s) => `${s}%`).join(' and ')}.{/if}
      The percentages say what to work on first, and which one wins where they disagree. They are not a score: every way you listed still has to be met.
    </p>
  {/if}
</div>

<style>
  .refs { display: grid; gap: 0.8rem; margin-bottom: 0.8rem; }
  fieldset { display: grid; gap: 0.6rem; min-width: 0; margin: 0; padding: 0.7rem 0.9rem 0.9rem; border: 1px solid var(--line); border-radius: var(--rad-sm); }
  legend { padding: 0 0.4rem; font-size: 0.8rem; color: var(--accent); }
  .top { display: flex; flex-wrap: wrap; gap: 0.6rem 1rem; }
  .field { display: grid; gap: 0.25rem; min-width: 0; font-size: 0.82rem; color: var(--ink-2); }
  .grow { flex: 1 1 16rem; }
  input, textarea, select { width: 100%; min-height: 36px; box-sizing: border-box; padding: 0.45rem 0.6rem; font: inherit; font-size: 0.9rem; color: var(--ink); background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--rad-sm); }
  textarea { line-height: 1.5; resize: vertical; }
  .percent { display: flex; align-items: center; gap: 0.3rem; }
  .percent input { width: 5rem; }
  .hint { margin: 0; font-size: 0.8rem; line-height: 1.5; color: var(--muted); }
  .hint.warn { color: var(--warn, var(--ink)); }
  .foot { display: flex; align-items: center; justify-content: space-between; gap: 1rem; }
  button { min-height: 34px; padding: 0.35rem 0.85rem; font-size: 0.84rem; color: var(--ink-2); background: none; border: 1px solid var(--line); border-radius: var(--rad-sm); cursor: pointer; }
  .add { justify-self: start; color: var(--accent); background: var(--accent-soft); border-color: var(--accent); }
  @media (pointer: coarse) { button, input, select { min-height: 44px; } }
</style>
