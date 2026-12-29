<script lang="ts">
  import type { Statement } from '$lib/rdf/types';
  import { isIRI, isLit, termKey } from '$lib/rdf/types';
  import { sources } from '$lib/stores/kb.svelte';
  import { MODEL_PREDICATE, isModelUrl } from '$lib/3d/model';
  import ModelPreview from './ModelPreview.svelte';
  import { svgImageSrc } from '$lib/svg/svg-object';

  let {
    statement,
    compact = false,
    showGraph = true,
    onclick = undefined,
    onclicksubject = undefined,
    onclickpredicate = undefined,
    onclickobject = undefined,
    onhoverterm = undefined
  } = $props<{
    statement: Statement;
    compact?: boolean;
    showGraph?: boolean;
    onclick?: (e: MouseEvent) => void;
    onclicksubject?: (key: string) => void;
    onclickpredicate?: (key: string) => void;
    onclickobject?: (key: string) => void;
    onhoverterm?: (key: string | null) => void;
  }>();

  function short(value: string): string {
    return value.split('/').pop() || value;
  }

  function termLabel(t: Statement['s']): string {
    if (isIRI(t)) return short(t.value);
    // The bytes of a picture are not something to read; the picture itself is shown below.
    if (isLit(t) && /^data:(image|video|model)\//.test(t.value)) return `(${t.value.slice(5, t.value.indexOf('/'))} file)`;
    if (isLit(t)) return `"${t.value}"`;
    return `_:${t.value}`;
  }

  // When the object value carries an SVG (e.g. a pending kpred:icon2d proposal from
  // the local generator — F58.11), show it. Rendered via <img>, so the browser
  // isolates it: no script, no external fetch — safe for an untrusted queue row.
  let svgPreviewSrc = $derived(svgImageSrc(statement.o?.value));
  const picture = $derived(!svgPreviewSrc && /^data:image\//.test(statement.o?.value ?? '') ? statement.o.value : null);
  const model = $derived(statement.p.value === MODEL_PREDICATE && isLit(statement.o) && isModelUrl(statement.o.value) ? statement.o.value : null);
  let svgBroken = $state(false);
  $effect(() => {
    // reset the broken flag when the object value changes
    svgPreviewSrc;
    svgBroken = false;
  });
</script>

{#snippet contents()}
  {#if statement.gloss && !compact}
    <div class="gloss">{statement.gloss}</div>
  {:else if compact && statement.needsObject && statement.question}
    <!-- A partial fact renders its object as a bare "?" — which in compact mode, with the gloss
         suppressed, is the entire content of the card: a row that shows a blank without ever
         saying what the blank is asking. The question is the only part worth reading. -->
    <div class="gloss compact-question">❓ {statement.question}</div>
  {/if}
  {#if statement.excerpt && !compact}
    <blockquote class="excerpt">{statement.excerpt}</blockquote>
  {/if}
  <div class="triple mono">
    {#if onclicksubject}
      <button class="term term-action subj"
        onclick={(e) => { e.stopPropagation(); onclicksubject(termKey(statement.s)); }}
        onpointerenter={() => onhoverterm?.(termKey(statement.s))}
        onpointerleave={() => onhoverterm?.(null)}>
        {termLabel(statement.s)}
      </button>
    {:else}
      <span class="term subj">{termLabel(statement.s)}</span>
    {/if}
    {#if onclickpredicate}
      <button class="term term-action pred"
        onclick={(e) => { e.stopPropagation(); onclickpredicate(termKey(statement.p)); }}
        onpointerenter={() => onhoverterm?.(termKey(statement.p))}
        onpointerleave={() => onhoverterm?.(null)}>
        {short(statement.p.value)}
      </button>
    {:else}
      <span class="term pred">{short(statement.p.value)}</span>
    {/if}
    {#if onclickobject}
      <button class="term term-action obj"
        onclick={(e) => { e.stopPropagation(); onclickobject(termKey(statement.o)); }}
        onpointerenter={() => onhoverterm?.(termKey(statement.o))}
        onpointerleave={() => onhoverterm?.(null)}>
        {termLabel(statement.o)}
      </button>
    {:else}
      <span class="term obj">{termLabel(statement.o)}</span>
    {/if}
  </div>
  {#if svgPreviewSrc && !svgBroken}
    <div class="svg-preview" class:compact>
      <img src={svgPreviewSrc} alt="proposed vector asset" loading="lazy" onerror={() => (svgBroken = true)} />
    </div>
  {/if}
  {#if picture}<img class="picture-preview" src={picture} alt="The proposed one" loading="lazy" />{/if}
  {#if model}<ModelPreview url={model} />{/if}
  <div class="meta">
    {#if showGraph}
      <!-- The source's NAME: its graph IRI ends in an internal id ("d5bcd700-…"), which told a reviewer nothing. -->
      <span class="meta-item mono" title={statement.g.value}>⊳ {sources().find((s) => s.id === statement.sourceId)?.title ?? short(statement.g.value)}</span>
    {/if}
    <span class="meta-item mono">c={statement.confidence.toFixed(2)}</span>
    <span class="meta-item tag {statement.status}">{statement.status}</span>
  </div>
{/snippet}

{#if onclick}
  <div
    class="row interactive"
    class:compact
    role="button"
    tabindex="0"
    {onclick}
    onkeydown={(e) => {
      if (e.key === 'Enter' || e.key === ' ') onclick(e as unknown as MouseEvent);
    }}
  >
    {@render contents()}
  </div>
{:else}
  <div class="row" class:compact>
    {@render contents()}
  </div>
{/if}

<style>
  .row {
    display: block;
    width: 100%;
    text-align: left;
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: var(--rad);
    padding: 1rem 1.1rem;
    margin: 0;
    cursor: default;
    transition: border-color 0.15s, transform 0.15s, background 0.15s;
  }
  .row.interactive { cursor: pointer; }
  .row.interactive:hover {
    border-color: var(--muted-2);
    background: var(--surface-2);
  }
  .row.compact { padding: 0.6rem 0.85rem; }
  .gloss {
    font-family: var(--font-display);
    font-size: 1.1rem;
    line-height: 1.3;
    margin-bottom: 0.55rem;
    color: var(--ink);
  }
  /* Sized for a dense list rather than a card headline — this appears where the full gloss is
     deliberately suppressed, so it has to inform without dominating the row. */
  .gloss.compact-question {
    font-family: var(--font-body);
    font-size: 0.78rem;
    line-height: 1.35;
    margin-bottom: 0.35rem;
    color: var(--ink-muted, var(--ink));
  }
  .excerpt {
    font-size: 0.82rem;
    font-style: italic;
    color: var(--muted);
    border-left: 2px solid var(--line);
    padding: 0.25rem 0.6rem;
    margin: 0 0 0.5rem 0;
    line-height: 1.35;
  }
  .triple {
    display: flex;
    flex-wrap: wrap;
    gap: 0.45rem;
    align-items: baseline;
    color: var(--ink-2);
    font-size: 0.86rem;
  }
  .term {
    background: none;
    border: none;
    padding: 0.1rem 0.25rem;
    border-radius: var(--rad-sm);
    font-family: inherit;
    font-size: inherit;
    font-style: inherit;
    transition: background 0.1s;
  }
  .term-action { cursor: pointer; }
  .term-action:hover {
    background: var(--surface-3);
  }
  .term.subj {
    color: var(--accent);
  }
  .term-action.subj:hover {
    background: var(--accent-soft);
  }
  .term.pred {
    color: var(--ink-2);
    font-style: italic;
  }
  .term.obj {
    color: var(--data);
  }
  .term-action.obj:hover {
    background: var(--data-soft);
  }
  .picture-preview { display: block; max-width: 100%; max-height: 14rem; margin: 0.5rem 0; border-radius: var(--rad-sm); }
  .svg-preview {
    margin-top: 0.6rem;
    display: inline-flex;
    padding: 0.4rem;
    border: 1px solid var(--line);
    border-radius: var(--rad-sm);
    background: var(--surface-2);
    /* A faint checker so a transparent SVG reads as a transparent asset, not a blank box. */
    background-image:
      linear-gradient(45deg, var(--line) 25%, transparent 25%),
      linear-gradient(-45deg, var(--line) 25%, transparent 25%),
      linear-gradient(45deg, transparent 75%, var(--line) 75%),
      linear-gradient(-45deg, transparent 75%, var(--line) 75%);
    background-size: 10px 10px;
    background-position: 0 0, 0 5px, 5px -5px, -5px 0;
  }
  .svg-preview img {
    width: 72px;
    height: 72px;
    object-fit: contain;
    display: block;
  }
  .svg-preview.compact img {
    width: 48px;
    height: 48px;
  }
  .meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
    margin-top: 0.7rem;
    color: var(--muted);
    font-size: 0.72rem;
  }
  .meta-item.tag { font-size: 0.65rem; }
</style>
