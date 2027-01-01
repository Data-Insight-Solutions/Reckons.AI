<script lang="ts" module>
  import type { Behavior as B } from '$lib/rdf/physics-behavior';
  export interface FieldItem { key: string; label: string; x: number; y: number; behavior: B; from: string | null }
</script>

<script lang="ts">
  /**
   * F285.4 — interactive mode with physics on: each preview is a solid card that can be picked up,
   * thrown, piled and hung. It lies over the graph and starts from where the graph drew things, and
   * the graph under it never moves, so turning physics off puts everything back. The cards are moved
   * by writing their transforms directly, once a frame, and not through Svelte state.
   */
  import { onMount, tick, type Snippet } from 'svelte';
  import type { Field } from '$lib/sim/field';
  import { BEHAVIORS, BEHAVIOR_WORDS, isBehavior, type Behavior } from '$lib/rdf/physics-behavior';

  let { items, gutters = { left: 0, right: 0 }, face, action, onopen, onbehavior }: {
    items: FieldItem[];
    gutters?: { left: number; right: number };
    /** The picture on a card. */
    face: Snippet<[FieldItem]>;
    /** What a click on it does, in words. */
    action: (item: FieldItem) => string;
    onopen: (key: string) => void;
    onbehavior: (key: string, behavior: Behavior) => void;
  } = $props();

  let field: Field | null = null;
  let ready = $state(false);
  let failed = $state('');
  let left = $state(0);
  /** The one touched last: the bar says how it moves. */
  let chosen = $state<string | null>(null);
  const chosenItem = $derived(items.find((i) => i.key === chosen) ?? null);

  const cards = new Map<string, HTMLElement>();
  const lines = new Map<string, SVGLineElement>();
  const card = (el: HTMLElement, key: string) => { cards.set(key, el); return { destroy: () => { cards.delete(key); } }; };
  const line = (el: SVGLineElement, key: string) => { lines.set(key, el); return { destroy: () => { lines.delete(key); } }; };

  let root: HTMLElement;
  let bar = $state<HTMLElement>();
  let raf = 0, last = 0;
  /** Under the search bar, above the navigation, between the open panels. */
  function room() {
    const wide = window.innerWidth - gutters.left - gutters.right >= 260;
    return { left: wide ? gutters.left + 8 : 8, right: window.innerWidth - (wide ? gutters.right + 8 : 8), top: 84, bottom: (bar?.getBoundingClientRect().top ?? window.innerHeight - 150) - 4 }; // the bar is the floor
  }
  function draw() {
    if (!field) return;
    for (const [key, el] of cards) { const p = field.pose(key); if (p) el.style.transform = `translate3d(${p.x.toFixed(2)}px, ${p.y.toFixed(2)}px, 0) translate(-50%, -50%) rotate(${p.angle.toFixed(4)}rad)`; }
    for (const r of field.ropes()) { const l = lines.get(r.key); if (l) { l.setAttribute('x1', String(r.from.x)); l.setAttribute('y1', String(r.from.y)); l.setAttribute('x2', String(r.to.x)); l.setAttribute('y2', String(r.to.y)); } }
  }
  function frame(now: number) {
    const busy = field?.step((now - last) / 1000) ?? false; last = now;
    draw();
    root.dataset.moving = String(busy);
    raf = busy ? requestAnimationFrame(frame) : 0; // at rest it costs nothing
  }
  function wake() { if (!raf && field) { last = performance.now(); raf = requestAnimationFrame(frame); } }

  let made = 0;
  async function begin() {
    const turn = ++made;
    try {
      const [{ Field, MAX_THINGS }, { loadRapier }] = await Promise.all([import('$lib/sim/field'), import('$lib/sim/world')]);
      const R = await loadRapier();
      await tick();
      if (turn !== made || !root) return;
      field?.free();
      field = new Field(R, items.slice(0, MAX_THINGS).map((i) => { const el = cards.get(i.key); return { key: i.key, x: i.x, y: i.y, w: Math.max(28, el?.offsetWidth ?? 96), h: Math.max(28, el?.offsetHeight ?? 96), behavior: i.behavior, hangsFrom: i.from }; }), room());
      left = Math.max(0, items.length - MAX_THINGS);
      ready = true; draw(); wake();
    } catch (e) { failed = `Physics could not start in this browser: ${e instanceof Error ? e.message : String(e)}`; }
  }
  onMount(() => {
    void begin();
    const fit = () => { field?.setBox(room()); wake(); };
    window.addEventListener('resize', fit);
    return () => { made++; cancelAnimationFrame(raf); window.removeEventListener('resize', fit); field?.free(); field = null; };
  });
  $effect(() => { void gutters.left; void gutters.right; field?.setBox(room()); wake(); });
  $effect(() => { for (const i of items) field?.setBehavior(i.key, i.behavior); wake(); });

  let press: { id: number; key: string; x: number; y: number; moved: boolean } | null = null;
  function down(e: PointerEvent, key: string) {
    if (e.button !== 0 || press) return;
    chosen = key;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    press = { id: e.pointerId, key, x: e.clientX, y: e.clientY, moved: false };
  }
  function move(e: PointerEvent) {
    if (!press || e.pointerId !== press.id) return;
    if (!press.moved) {
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < 6) return;
      press.moved = true;
      field?.grab(press.key, press.x, press.y);
    }
    field?.drag(e.clientX, e.clientY); wake();
  }
  function up(e: PointerEvent, open: boolean) {
    if (!press || e.pointerId !== press.id) return;
    const { key, moved } = press; press = null;
    if (moved) { field?.release(); wake(); } else if (open) onopen(key);
  }
  const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  function keydown(e: KeyboardEvent, key: string) {
    const a = ARROWS[e.key]; if (!a) return;
    e.preventDefault(); chosen = key; field?.push(key, a[0], a[1]); wake();
  }
</script>

<div class="field" class:ready bind:this={root} data-testid="physics-field">
  <svg class="ropes" aria-hidden="true">{#each items as i (i.key)}{#if i.behavior === 'swing'}<line use:line={i.key} />{/if}{/each}</svg>
  {#each items as i (i.key)}
    <button type="button" class="card" class:chosen={chosen === i.key} class:still={i.behavior === 'still'} use:card={i.key}
      data-testid={`physics-${i.key.split(/[/#:]/).pop()}`} aria-label={action(i)}
      onpointerdown={(e) => down(e, i.key)} onpointermove={move} onpointerup={(e) => up(e, true)} onpointercancel={(e) => up(e, false)}
      onclick={(e) => { if (e.detail === 0) onopen(i.key); }} onkeydown={(e) => keydown(e, i.key)} onfocus={() => (chosen = i.key)}>
      {@render face(i)}
      <span class="name">{i.label}</span>
    </button>
  {/each}
  <div class="bar" role="group" aria-label="Physics" bind:this={bar}>
    {#if failed}<span role="alert">{failed}</span>
    {:else}
      <button type="button" onclick={() => { field?.shake(); wake(); }}>Shake</button>
      <button type="button" onclick={() => void begin()}>Start again</button>
      {#if chosenItem}
        <label><span class="which">{chosenItem.label}</span>
          <select value={chosenItem.behavior} data-testid="physics-behavior" onchange={(e) => { const v = e.currentTarget.value; if (chosen && isBehavior(v)) onbehavior(chosen, v); }}>
            {#each BEHAVIORS as b (b)}<option value={b}>{BEHAVIOR_WORDS[b]}</option>{/each}
          </select>
        </label>
      {:else}<span class="hint">Drag to throw</span>{/if}
      {#if left}<span class="hint">{left} more not shown</span>{/if}
    {/if}
  </div>
</div>

<style>
  .field { position: fixed; inset: 0; z-index: 10; pointer-events: none; }
  .ropes { position: absolute; inset: 0; width: 100%; height: 100%; }
  .ropes line { stroke: var(--ink-3, #8a94a3); stroke-width: 2; stroke-linecap: round; }
  .field:not(.ready) .ropes { visibility: hidden; }
  .card {
    position: absolute; left: 0; top: 0; visibility: hidden; pointer-events: auto; touch-action: none; user-select: none;
    padding: 4px; border: 1px solid var(--line); border-radius: 10px; background: var(--surface); color: var(--ink);
    box-shadow: 0 3px 10px rgba(0, 0, 0, 0.4); cursor: grab; will-change: transform; display: flex; flex-direction: column; align-items: center; max-width: 220px;
  }
  .ready .card { visibility: visible; }
  .card:active { cursor: grabbing; }
  .card.still { border-style: dashed; cursor: pointer; }
  .card.chosen, .card:focus-visible { border-color: var(--accent); outline: none; }
  .card:focus-visible { box-shadow: 0 0 0 2px var(--accent); }
  .name { font-family: var(--font-mono); font-size: 0.72rem; line-height: 1.2; padding: 3px 2px 1px; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .bar {
    position: absolute; left: 50%; bottom: calc(6.4rem + env(safe-area-inset-bottom)); transform: translateX(-50%); pointer-events: auto; z-index: 1;
    display: flex; gap: 0.5rem; align-items: center; max-width: calc(100vw - 1rem); padding: 0.35rem 0.6rem;
    background: var(--surface); border: 1px solid var(--line); border-radius: 999px; font-size: 0.85rem; color: var(--ink);
  }
  .bar button, .bar select { min-height: 32px; padding: 0 0.7rem; border: 1px solid var(--line); border-radius: 999px; background: transparent; color: inherit; font: inherit; cursor: pointer; white-space: nowrap; }
  .bar option { background: var(--surface); color: var(--ink); }
  .bar button:hover { border-color: var(--accent); }
  .bar label { display: flex; gap: 0.4rem; align-items: center; min-width: 0; }
  .which { max-width: 9rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .hint { color: var(--ink-2); white-space: nowrap; }
  @media (max-width: 640px) { .bar { bottom: calc(9.6rem + env(safe-area-inset-bottom)); } .bar button, .bar select { min-height: 44px; } .which { max-width: 5.5rem; } }
</style>
