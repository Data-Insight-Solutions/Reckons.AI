/**
 * F309.1 — the view-params-check's tag scanner (scripts/offline/lib/view-params-scan.ts),
 * exercised on SYNTHETIC svelte snippets. The scanner is the UI → registry direction of the
 * check: it finds opening tags whose onclick=/onchange= handler changes a registered view
 * parameter and reports which data-view-param values the same tag carries, so the check can
 * fail an unattributed control. Keeping the scanner a pure function (council, this round) is
 * what makes these tests possible without running the whole check or Svelte.
 */
import { describe, expect, it } from 'vitest';
import { scanControlTags } from '../lib/view-params-scan.js';

/** A miniature of the check's SETTERS, in the shape the check uses (no /g patterns). */
const SETTERS: Record<string, RegExp[]> = {
  f: [/toggleFilter\(/],
  src: [/toggleSource\(/, /selectedSources = new Set\(\)/],
  layout: [/\blayout = /],
};

describe('scanControlTags', () => {
  it('an attributed button passes: the handler names f and the tag carries data-view-param="f"', () => {
    const tags = scanControlTags(
      `<button class="chip" onclick={() => toggleFilter('hubs')} data-view-param="f">hubs</button>`,
      SETTERS,
    );
    expect(tags).toHaveLength(1);
    expect(tags[0].params).toEqual(['f']);
    expect(tags[0].attributed).toEqual(['f']);
    expect(tags[0].line).toBe(1);
  });

  it('an unattributed button calling toggleFilter( is found with no attribute — the check fails it', () => {
    const tags = scanControlTags(
      `<button class="chip" onclick={() => toggleFilter('islands')}>islands</button>`,
      SETTERS,
    );
    expect(tags).toHaveLength(1);
    expect(tags[0].params).toEqual(['f']);
    expect(tags[0].attributed).toEqual([]);
  });

  it('a multi-line tag is one tag: the handler on line 3 and the attribute on line 4 belong together', () => {
    const markup = [
      '<button',
      '  class="chip small"',
      '  onclick={() => { layout = l.value; showLayoutMenu = false; }}',
      '  data-view-param="layout"',
      '>free</button>',
    ].join('\n');
    const tags = scanControlTags(markup, SETTERS);
    expect(tags).toHaveLength(1);
    expect(tags[0].params).toEqual(['layout']);
    expect(tags[0].attributed).toEqual(['layout']);
    expect(tags[0].line).toBe(1);
  });

  it('a button whose handler matches nothing is seen but ignored (empty params)', () => {
    const tags = scanControlTags(
      `<button onclick={() => { timelineCenter = null; timelineZoom = 1; }}>reset</button>`,
      SETTERS,
    );
    expect(tags).toHaveLength(1);
    expect(tags[0].params).toEqual([]);
    expect(tags[0].attributed).toEqual([]);
  });

  it('a clear-all chip that empties a list counts as a control of that parameter', () => {
    const tags = scanControlTags(
      `<button class="chip-clear" onclick={() => { selectedSources = new Set(); }}>clear</button>`,
      SETTERS,
    );
    expect(tags).toHaveLength(1);
    expect(tags[0].params).toEqual(['src']);
    expect(tags[0].attributed).toEqual([]);
  });

  it('onchange handlers are scanned like onclick ones, and single-quoted attributes work', () => {
    const tags = scanControlTags(
      `<select onchange={(e) => (compareA = e.currentTarget.value)} data-view-param='a'>…</select>`,
      { a: [/compareA = /] },
    );
    expect(tags).toHaveLength(1);
    expect(tags[0].params).toEqual(['a']);
    expect(tags[0].attributed).toEqual(['a']);
  });

  it('a pattern that matches only inside a {…} expression is not fooled by the tag text around it', () => {
    // The handler matches; a class:active expression mentioning 'layout' in ANOTHER tag's text
    // must not attribute it.
    const tags = scanControlTags(
      [
        `<button class="chip" class:active={layout === 'force'} onclick={() => toggleFilter('hubs')} data-view-param="f">hubs</button>`,
        `<button class="chip" class:active={layout === 'force'}>free</button>`,
      ].join('\n'),
      { f: [/toggleFilter\(/], layout: [/\blayout = /] },
    );
    // The first tag: handler changes f; the class expression is not a handler, so 'layout' is
    // not a matched param there. The second tag has no handler at all and is not returned.
    expect(tags).toHaveLength(1);
    expect(tags[0].params).toEqual(['f']);
  });

  it('a <script> block is code, not markup: a generic or a comparison there cannot hide a control below it', () => {
    const source = [
      '<script lang="ts">',
      "  let layout = $state<GraphLayout>('force');",
      '  function count(n: number) {',
      '    let c = 0;',
      '    for (let j = 0; j<n; j++) c++;',
      '    return c;',
      '  }',
      '</script>',
      `<button onclick={() => toggleFilter('hubs')}>hubs</button>`,
    ].join('\n');
    const tags = scanControlTags(source, SETTERS);
    expect(tags).toHaveLength(1);
    expect(tags[0].params).toEqual(['f']);
    expect(tags[0].attributed).toEqual([]);
    // Line numbers survive the blanking of the script block.
    expect(tags[0].line).toBe(9);
  });
});
