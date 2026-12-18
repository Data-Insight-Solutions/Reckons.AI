<script lang="ts">
  import '$lib/styles/global.css';
  import { onMount } from 'svelte';
  import { CLUES, CLEARINGS, moveFox, sniffFox, startFox, type ClearingId, type Dir, type FoxState } from '$lib/game/fox/world';

  const COLS = 13, ROWS = 9, CELL = 36;
  const TOP_W = COLS * CELL, TOP_H = ROWS * CELL;
  const SIDE_H = 150;

  let topCanvas: HTMLCanvasElement;
  let sideCanvas: HTMLCanvasElement;
  let fox = $state<FoxState>(startFox());

  const TILE_FILL: Record<string, string> = {
    T: '#12291f', '.': '#16222c', B: '#1c3a2a', W: '#12303f', '~': '#3a3226', H: '#33241c',
  };

  function drawTop(ctx: CanvasRenderingContext2D, state: FoxState) {
    ctx.fillStyle = '#0a0f14';
    ctx.fillRect(0, 0, TOP_W, TOP_H);
    // The raised top-down view draws terrain and the fox only. Content clues are withheld here by design.
    for (let y = 0; y < ROWS; y++) {
      const row = CLEARINGS[state.clearing].grid[y];
      for (let x = 0; x < COLS; x++) {
        const ch = row[x];
        ctx.fillStyle = TILE_FILL[ch] ?? '#16222c';
        ctx.fillRect(x * CELL, y * CELL, CELL - 1, CELL - 1);
        if (ch === 'T') { // angular tree: two stacked triangles, like the logo's geometry
          ctx.fillStyle = '#1f4a33';
          ctx.beginPath();
          ctx.moveTo(x * CELL + CELL / 2, y * CELL + 4);
          ctx.lineTo(x * CELL + CELL - 6, y * CELL + CELL - 6);
          ctx.lineTo(x * CELL + 6, y * CELL + CELL - 6);
          ctx.closePath();
          ctx.fill();
        }
      }
    }
    drawFox(ctx, state.x * CELL + CELL / 2, state.y * CELL + CELL / 2, 13);
  }

  function drawFox(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
    // Angular fox, same straight-edge language as the Reckons.AI mark.
    ctx.fillStyle = '#d97a3d';
    ctx.beginPath();
    ctx.moveTo(cx, cy - r);            // nose up
    ctx.lineTo(cx + r * 0.8, cy + r * 0.6);
    ctx.lineTo(cx + r * 0.35, cy + r * 0.2); // ear notch
    ctx.lineTo(cx, cy + r * 0.8);
    ctx.lineTo(cx - r * 0.35, cy + r * 0.2);
    ctx.lineTo(cx - r * 0.8, cy + r * 0.6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#0a0f14';
    ctx.fillRect(cx - 1.5, cy - r * 0.1, 3, 3); // eye
  }

  function drawSide(ctx: CanvasRenderingContext2D, state: FoxState) {
    const w = TOP_W;
    ctx.fillStyle = '#0d1420'; // night sky over the side view
    ctx.fillRect(0, 0, w, SIDE_H);
    const groundY = SIDE_H - 34;
    ctx.fillStyle = '#131a24';
    ctx.fillRect(0, groundY, w, SIDE_H - groundY);
    // Elevation per column: trees rise, bushes mound, water sinks, sand flattens, the den humps.
    for (let x = 0; x < COLS; x++) {
      // Prefer the most distinctive tile in the column for the silhouette.
      const col = CLEARINGS[state.clearing].grid.map(row => row[x]).join('');
      const c = col.includes('T') ? 'T' : col.includes('W') ? 'W' : col.includes('B') ? 'B' : col.includes('~') ? '~' : col.includes('H') ? 'H' : '.';
      const px = x * CELL;
      if (c === 'T') {
        ctx.fillStyle = '#1f4a33';
        ctx.beginPath();
        ctx.moveTo(px + CELL / 2, groundY - 64);
        ctx.lineTo(px + CELL - 4, groundY);
        ctx.lineTo(px + 4, groundY);
        ctx.closePath();
        ctx.fill();
      } else if (c === 'B') {
        ctx.fillStyle = '#1c3a2a';
        ctx.beginPath();
        ctx.arc(px + CELL / 2, groundY, CELL / 2 - 2, Math.PI, 0);
        ctx.fill();
      } else if (c === 'W') {
        ctx.fillStyle = '#12303f';
        ctx.fillRect(px, groundY + 6, CELL, 16);
        ctx.strokeStyle = '#2a5a70';
        ctx.beginPath();
        ctx.moveTo(px, groundY + 6);
        ctx.lineTo(px + CELL, groundY + 6);
        ctx.stroke();
      } else if (c === '~') {
        ctx.fillStyle = '#3a3226';
        ctx.fillRect(px, groundY - 4, CELL, 8);
      } else if (c === 'H') {
        ctx.fillStyle = '#33241c';
        ctx.beginPath();
        ctx.moveTo(px, groundY);
        ctx.quadraticCurveTo(px + CELL / 2, groundY - 30, px + CELL, groundY);
        ctx.closePath();
        ctx.fill();
      }
    }
    // Clue markers live ONLY in the side view — that is the hybrid's contract.
    for (const clue of CLUES) {
      if (clue.clearing !== state.clearing || state.found.includes(clue.id)) continue;
      const px = clue.x * CELL + CELL / 2;
      ctx.fillStyle = '#e8c86a';
      ctx.beginPath();
      ctx.moveTo(px, groundY - 78);
      ctx.lineTo(px + 5, groundY - 72);
      ctx.lineTo(px, groundY - 66);
      ctx.lineTo(px - 5, groundY - 72);
      ctx.closePath();
      ctx.fill();
    }
    drawFox(ctx, state.x * CELL + CELL / 2, groundY - 8, 9);
  }

  $effect(() => {
    // Re-draw whenever the fox state changes; the reads inside drawTop/drawSide are the dependencies.
    const a = topCanvas?.getContext('2d'), b = sideCanvas?.getContext('2d');
    if (a) drawTop(a, fox);
    if (b) drawSide(b, fox);
  });

  function go(dir: Dir) { fox = moveFox(fox, dir); }
  function sniff() { fox = sniffFox(fox); }
  function reset() { fox = startFox(); }

  function onKey(e: KeyboardEvent) {
    const map: Record<string, Dir> = {
      ArrowUp: 'north', ArrowDown: 'south', ArrowLeft: 'west', ArrowRight: 'east',
      w: 'north', s: 'south', a: 'west', d: 'east', W: 'north', S: 'south', A: 'west', D: 'east',
    };
    const dir = map[e.key];
    if (dir) { e.preventDefault(); go(dir); return; }
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); sniff(); }
  }

  onMount(() => {
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const foundLabels = $derived(CLUES.map(clue => ({ ...clue, got: fox.found.includes(clue.id) })));
  const clearingName = $derived(CLEARINGS[fox.clearing].name);
</script>

<svelte:head>
  <title>Fox clearing · Reckons.AI</title>
</svelte:head>

<main class="fox-page">
  <header>
    <h1>Fox clearing</h1>
    <p class="sub">Raised eyes for the path; the side view keeps the clues.</p>
  </header>

  <div class="board">
    <canvas bind:this={topCanvas} width={TOP_W} height={TOP_H} aria-label="Top-down map of {clearingName}"></canvas>
    <canvas bind:this={sideCanvas} width={TOP_W} height={SIDE_H} aria-label="Side view of {clearingName}"></canvas>
  </div>

  <p class="message" role="status">{fox.message}</p>

  <div class="found" aria-label="Discoveries">
    {#each foundLabels as clue}
      <span class:got={clue.got} title={clue.sideNote}>{clue.got ? '◆' : '◇'} {clue.label}</span>
    {/each}
  </div>

  {#if fox.ended}
    <div class="ending">
      <p>{fox.ending === 'home' ? 'Home ending — the den knows the way.' : 'Early ending — the missing clues stay missing.'}</p>
      <button type="button" onclick={reset}>Walk again</button>
    </div>
  {:else}
    <div class="controls">
      <div class="dpad" role="group" aria-label="Movement">
        <span></span>
        <button type="button" onclick={() => go('north')} aria-label="North">↑</button>
        <span></span>
        <button type="button" onclick={() => go('west')} aria-label="West">←</button>
        <button type="button" onclick={() => go('south')} aria-label="South">↓</button>
        <button type="button" onclick={() => go('east')} aria-label="East">→</button>
      </div>
      <button type="button" class="sniff" onclick={sniff}>Sniff</button>
    </div>
  {/if}
</main>

<style>
  .fox-page {
    min-height: 100dvh;
    background: var(--bg);
    color: var(--ink);
    font-family: var(--font-body);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.75rem;
    padding: 1rem;
  }
  header { text-align: center; }
  h1 { font-family: var(--font-display); font-size: 1.4rem; margin: 0; letter-spacing: 0.04em; }
  .sub { color: var(--muted); font-size: 0.85rem; margin: 0.25rem 0 0; }
  .board { display: flex; flex-direction: column; gap: 4px; }
  canvas {
    background: var(--bg);
    border: 1px solid var(--line);
    border-radius: var(--rad-sm);
    max-width: min(92vw, 468px);
    height: auto;
    image-rendering: pixelated;
  }
  .message { color: var(--ink-2); font-size: 0.9rem; min-height: 2.4em; max-width: 468px; text-align: center; margin: 0; }
  .found { display: flex; gap: 0.75rem; font-size: 0.8rem; color: var(--muted); }
  .found .got { color: var(--accent); }
  .controls { display: flex; align-items: center; gap: 1rem; }
  .dpad {
    display: grid;
    grid-template-columns: repeat(3, 44px);
    grid-template-rows: repeat(2, 44px);
    gap: 6px;
  }
  button {
    min-width: 44px;
    min-height: 44px;
    background: var(--surface-2);
    color: var(--ink);
    border: 1px solid var(--line);
    border-radius: var(--rad-sm);
    font-size: 1.1rem;
    cursor: pointer;
  }
  button:active { background: var(--surface-3); }
  .sniff { padding: 0 1.25rem; font-size: 0.95rem; letter-spacing: 0.06em; text-transform: uppercase; }
  .ending { text-align: center; display: flex; flex-direction: column; gap: 0.5rem; align-items: center; }
  .ending p { color: var(--ink-2); margin: 0; }
  .ending button { padding: 0 1.25rem; }
</style>