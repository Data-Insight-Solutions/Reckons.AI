<script lang="ts">
  import { PAGE_TEXT, STONE_ORDER, signFor, type PageId } from './island';
  import { MARK_LINES } from './island-scene';

  let { id }: { id: PageId } = $props();
  const words = $derived(PAGE_TEXT[id].split(' '));
  /** What is drawn, for someone who cannot see it: the drawing, never what to do about it. */
  const SAID: Record<PageId, string> = {
    shadow: 'A drawing: a low sun on the left, a tall stone, its long shadow, and a small fox sitting at the end of the shadow with its eyes closed.',
    stones: 'A drawing: a dotted path from the shore up to a mountain. Along it, in this order, stand the marks of water, a leaf, the sun and a peak.',
    round: 'A drawing: a white tree seen from above, with paw prints going round it in a circle, three times.',
    call: 'A drawing: a fox on a point of land with its head up and its mouth open, facing the sun as it comes out of the sea. Three curved lines go out from its mouth, and three come back.',
  };
</script>

<svg viewBox="0 0 200 260" role="img" aria-label={SAID[id]}>
  <g class="ink">
    {#if id === 'shadow'}
      <circle cx="34" cy="42" r="13" /><path d="M34 18v-8M34 74v-8M10 42H2M66 42h-8M17 25l-6-6M51 25l6-6M17 59l-6 6M51 59l6 6" />
      <path d="M8 150q50 -10 92 -3t92 -5" />
      <path class="shade" d="M84 146l86-24 6 6-78 21z" /><path class="stone" d="M80 148l5-74 13-8 9 10 3 72z" />
      <g transform="translate(166 96)"><path d="M0 28q-4-16 6-20l-1-9 6 5 6-5 0 10q8 6 5 19zM22 27q14-2 10-14q-4 8-12 7M7 10l3 1M13 11l3-1" /></g>
    {:else if id === 'stones'}
      <path class="dots" d="M18 160q30 -6 38 -30t36 -28t38 -26t44 -38" /><path d="M150 40l24-32 20 34" />
      <path d="M4 168q8-6 16 0t16 0" />
      {#each STONE_ORDER as mark, i (mark)}
        <g transform="translate({[36, 72, 112, 150][i]} {[140, 104, 86, 62][i]})"><circle class="stone" r="19" />
          {#each MARK_LINES[mark] as [a, b, c, d]}<path d="M{a * 12} {b * 12}L{c * 12} {d * 12}" />{/each}</g>
      {/each}
    {:else if id === 'call'}
      <path d="M4 128h40q30 0 46 14t46 14h60M112 168q9-6 18 0t18 0t18 0t18 0" /><path d="M150 156a24 24 0 0 1 48 0M174 122v-9M148 132l-7-6M199 131l-2 2" />
      <path class="stone" d="M30 126q-4-26 16-32l6-14-10-18 12 6 18-8-8 14 4 6q-10 24-6 46zM30 124q-16 4-18-14q10 6 18 0z" />
      {#each [0, 1, 2] as i}<path d="M{84 + i * 13} {46 - i * 5}q{8 + i * 2} {12 + i * 4} 0 {26 + i * 9}" /><path class="dots" d="M{186 - i * 13} {28 + i * 5}q-{8 + i * 2} {12 + i * 3} 0 {24 + i * 8}" />{/each}
    {:else}
      {#each [26, 44, 62] as r}<circle class="dots" cx="100" cy="86" {r} />{/each}
      <path class="stone" d="M100 70l12 6 5 11-7 11-13 3-12-8-1-13z" /><path d="M100 86v-9M100 86l8 6M100 86l-8 6" />
      {#each [[100, 24], [162, 86], [100, 148], [38, 86]] as [x, y], i}<g transform="translate({x} {y}) rotate({i * 90 + 90})"><circle r="3.4" class="full" /><circle cx="-4" cy="-6" r="1.6" class="full" /><circle cx="0" cy="-7.4" r="1.6" class="full" /><circle cx="4" cy="-6" r="1.6" class="full" /></g>{/each}
    {/if}
  </g>
  <g class="script">
    {#each words as word, w}
      {@const row = Math.floor(w / 3)}
      <g transform="translate({16 + (w % 3) * 60} {182 + row * 27})">
        {#each word as letter, i}{#each signFor(letter) as [a, b, c, d]}<path d="M{(i * 11 + a) * 0.86} {b}L{(i * 11 + c) * 0.86} {d}" />{/each}{/each}
      </g>
    {/each}
  </g>
</svg>

<style>
  svg { display: block; width: 100%; height: auto; background: #f6e8c3; border-radius: 3px; box-shadow: inset 0 0 40px rgba(150, 104, 40, 0.35); }
  path, circle { fill: none; stroke: #4a3423; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
  .shade { fill: rgba(74, 52, 35, 0.28); stroke: none; }
  .stone { fill: #e2cf9f; }
  .full { fill: #4a3423; stroke: none; }
  .dots { stroke-dasharray: 1 6; }
  .script path { stroke: #a2452a; stroke-width: 1.5; }
</style>
