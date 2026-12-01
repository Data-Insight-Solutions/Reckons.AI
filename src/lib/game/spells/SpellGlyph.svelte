<script lang="ts">
  let { glyph, size = 22 }: { glyph: string; size?: number } = $props();
  const paths: Record<string, string> = {
    levitate: 'M12 20V4m-6 6 6-6 6 6M4 20h16',
    summon: 'M20 4 6 18m0-8v8h8M14 3h7v7',
    fling: 'M3 17 20 5M12 4l9 1-3 9M3 9l5-3',
    blast: 'm12 2 2 6 7-2-4 6 5 4-8-1-2 7-2-7-8 1 5-4-4-6 7 2z',
    repel: 'M12 9V2m-3 3 3-3 3 3M12 15v7m-3-3 3 3 3-3M9 12H2m3-3-3 3 3 3M15 12h7m-3-3 3 3-3 3',
    freeze: 'M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7M8 4l4 3 4-3M8 20l4-3 4 3',
    unlock: 'M8 11V7a4 4 0 0 1 8 0M6 11h12v10H6zM12 15v3',
    disintegrate: 'M8 8h8v8H8zM4 4l2 2m12 12 2 2M20 4l-2 2M4 20l2-2M12 1v3m0 16v3',
    shield: 'M12 2 3 6v6c0 5 9 10 9 10s9-5 9-10V6zM8 12l3 3 5-6',
    spirit: 'M5 20c-3-8 1-16 7-16s10 8 7 16l-4-3-3 3-3-3zM9 10v2m6-2v2',
    sink: 'M12 3v14m-5-5 5 5 5-5M3 21h18',
    light: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2',
    'freeze-all': 'm12 2 9 5v10l-9 5-9-5V7zM12 5v14M6 8l12 8M6 16l12-8',
    reset: 'M3 10a9 9 0 1 1 1 8M3 3v7h7',
    'transfigure:rabbit': 'M8 12C0-3 10-3 10 12m4 0C14-3 24-3 16 12M8 12c-7 8 15 14 8 0M9 16h.1M15 16h.1M11 19h2',
    'transfigure:bird': 'M12 16C1 15 0 6 2 5c5 1 7 4 10 6 3-2 5-5 10-6 2 1 1 10-10 11m0-5V6l4 2-4 3m-3 9 3-4 3 4',
    'transfigure:star': 'm12 2 3 7 7 1-5 5 1 7-6-4-6 4 1-7-5-5 7-1z',
    'transfigure:bubble': 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M6 11a6 6 0 0 1 5-5',
    release: 'M8 4H4v6m12 10h4v-6M4 10l6-6m4 16 6-6M7 17l10-10',
    ascend: 'm4 10 4-5 4 5m-4-5v15m4-10 4-5 4 5m-4-5v15',
    bombard: 'M11 9a6 6 0 1 0 0 12 6 6 0 0 0 0-12M12 9l2-4 3 1 2-4M19 1l1 3 3 1',
    lower: 'M6 3v15m-4-4 4 5 4-5M18 3v15m-4-4 4 5 4-5M3 22h18',
    inflate: 'M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14M3 8V3h5M16 3h5v5M3 16v5h5m8 0h5v-5',
    nudge: 'M12 20V7m-4 4 4-4 4 4M5 3h14',
  };
</script>
<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={paths[glyph] ?? paths.light} /></svg>
