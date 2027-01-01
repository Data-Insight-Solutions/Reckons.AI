/**
 * F309.1 — one test per registered view parameter, named after the parameter itself.
 * scripts/offline/view-params-check.ts fails when a registered parameter has no test named after
 * it, so a new entry in VIEW_PARAMS cannot ship without a row here.
 */
import { describe, expect, it } from 'vitest';
import { VIEW_PARAMS, parseViewParams, writeViewParams, type ViewParamSpec } from '../view-params';

/** A value that survives the write→parse round trip for any spec kind. */
function sampleFor(spec: ViewParamSpec): string | string[] | boolean {
  switch (spec.kind) {
    case 'flag': return true;
    case 'list': return ['v1', 'v2'];
    case 'enum': {
      const v = spec.values?.find((x) => x !== spec.default);
      if (v === undefined) throw new Error(`${spec.name}: enum spec has no sample value`);
      return v;
    }
    case 'string': return 'sample';
  }
}

const q = (s: string) => new URLSearchParams(s);

describe('view-params registry', () => {
  it('registers each parameter exactly once', () => {
    const names = VIEW_PARAMS.map((s) => s.name);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe('view parameters (one test per registered parameter)', () => {
  it('perspective', () => {
    expect(parseViewParams(q('perspective=sources')).perspective).toBe('sources');
    expect(parseViewParams(q('perspective=statements')).perspective).toBe('statements');
    // The legacy alias 'provenance' (+page.svelte:465 accepted it by hand) is a spec alias:
    // it maps to the canonical value before validation.
    expect(parseViewParams(q('perspective=provenance')).perspective).toBe('sources');
    expect(parseViewParams(q('perspective=nope')).perspective).toBeUndefined();
    // Writer: only the canonical value reaches the URL; the default is deleted, never kept — and an alias
    // never reaches it either (writeViewParams emits values, never aliases).
    expect(writeViewParams({ perspective: 'sources' }).get('perspective')).toBe('sources');
    expect(writeViewParams({ perspective: 'provenance' }).get('perspective')).toBeNull();
    expect(writeViewParams({ perspective: 'statements' }).get('perspective')).toBeNull();
    expect(writeViewParams({ perspective: undefined }, q('perspective=sources')).get('perspective')).toBeNull();
  });

  it('layout', () => {
    for (const v of ['force', 'focus', 'source', 'type', 'hub', 'timeline', 'order', 'hierarchy', 'compare', 'map']) {
      expect(parseViewParams(q(`layout=${v}`)).layout, v).toBe(v);
    }
    // 'map' is offered by LAYOUTS (+page.svelte:717) and the old hand-maintained page whitelist
    // dropped it on load; the council ruled that a bug and the registry now accepts all ten.
    expect(parseViewParams(q('layout=map')).layout).toBe('map');
    expect(parseViewParams(q('layout=nope')).layout).toBeUndefined();
    expect(writeViewParams({ layout: 'focus' }).get('layout')).toBe('focus');
    expect(writeViewParams({ layout: 'force' }).get('layout')).toBeNull(); // default
    expect(writeViewParams({ layout: 'map' }).get('layout')).toBe('map'); // a real value, so it writes
  });

  it('physics', () => {
    expect(parseViewParams(q('interactive=1&physics=1')).physics).toBe(true);
    expect(parseViewParams(q('')).physics).toBe(false); // absent collapses to false
    expect(writeViewParams({ physics: true }).get('physics')).toBe('1');
    expect(writeViewParams({ physics: false }, q('physics=1')).get('physics')).toBeNull();
  });
  it('interactive', () => {
    expect(parseViewParams(q('interactive=1')).interactive).toBe(true);
    expect(parseViewParams(q('interactive=0')).interactive).toBe(false);
    expect(parseViewParams(q('interactive=true')).interactive).toBe(false); // only '1' is true
    expect(parseViewParams(q('')).interactive).toBe(false); // absent collapses to false
    expect(writeViewParams({ interactive: true }).get('interactive')).toBe('1');
    expect(writeViewParams({ interactive: false }).get('interactive')).toBeNull();
    expect(writeViewParams({}, q('interactive=1')).get('interactive')).toBeNull();
  });

  it('a', () => {
    expect(parseViewParams(q('a=doc-1')).a).toBe('doc-1');
    expect(parseViewParams(q('')).a).toBeUndefined();
    expect(writeViewParams({ a: 'doc-1' }).get('a')).toBe('doc-1');
    expect(writeViewParams({ a: '' }).get('a')).toBeNull();
    expect(writeViewParams({ a: undefined }).get('a')).toBeNull();
  });

  it('b', () => {
    expect(parseViewParams(q('b=doc-2')).b).toBe('doc-2');
    expect(parseViewParams(q('')).b).toBeUndefined();
    // Both compare pickers travel together in one URL.
    const both = parseViewParams(q('a=doc-1&b=doc-2'));
    expect(both.a).toBe('doc-1');
    expect(both.b).toBe('doc-2');
    expect(writeViewParams({ b: 'doc-2' }).get('b')).toBe('doc-2');
    expect(writeViewParams({ b: '' }).get('b')).toBeNull();
  });

  it('shelly', () => {
    expect(parseViewParams(q('shelly=learn')).shelly).toBe('learn');
    expect(parseViewParams(q('shelly=chat')).shelly).toBe('chat');
    expect(parseViewParams(q('shelly=explore')).shelly).toBe('explore');
    // 'tutorial' is the name in code, not a URL value (shelly-bridge.svelte.ts:39-41).
    expect(parseViewParams(q('shelly=tutorial')).shelly).toBeUndefined();
    // written:false — the writer never writes shelly=, and never deletes one already in the base
    // (the page's writer does not touch it today; roadmap F309.1 records this as read-only).
    expect(writeViewParams({ shelly: 'learn' }).get('shelly')).toBeNull();
    expect(writeViewParams({}, q('shelly=learn')).get('shelly')).toBe('learn');
  });

  it('sel', () => {
    expect(parseViewParams(q('sel=i:abc')).sel).toBe('i:abc');
    // An empty value means "selection cleared" (+page.svelte:474-476); the parser keeps '' as a
    // string, the page maps it to null.
    expect(parseViewParams(q('sel=')).sel).toBe('');
    expect(parseViewParams(q('')).sel).toBeUndefined();
    expect(writeViewParams({ sel: 'i:abc' }).get('sel')).toBe('i:abc');
    expect(writeViewParams({ sel: '' }).get('sel')).toBeNull(); // falsy on the page → no sel=
  });

  it('f', () => {
    expect(parseViewParams(q('f=hubs,islands')).f).toEqual(['hubs', 'islands']);
    // Empty items are dropped; items are NOT validated against values (the page casts without checking).
    expect(parseViewParams(q('f=hubs,,islands')).f).toEqual(['hubs', 'islands']);
    expect(parseViewParams(q('f=nope')).f).toEqual(['nope']);
    expect(parseViewParams(q('f=')).f).toEqual([]);
    expect(parseViewParams(q('')).f).toBeUndefined();
    expect(writeViewParams({ f: ['hubs', 'islands'] }).get('f')).toBe('hubs,islands');
    expect(writeViewParams({ f: [] }).get('f')).toBeNull();
    expect(writeViewParams({ f: undefined }).get('f')).toBeNull();
  });

  it('focus', () => {
    expect(parseViewParams(q('focus=option-3')).focus).toBe('option-3');
    expect(parseViewParams(q('')).focus).toBeUndefined();
    expect(writeViewParams({ focus: 'option-3' }).get('focus')).toBe('option-3');
    expect(writeViewParams({ focus: '' }).get('focus')).toBeNull();
  });

  it('cite', () => {
    expect(parseViewParams(q('cite=1,2')).cite).toEqual(['1', '2']);
    expect(parseViewParams(q('')).cite).toBeUndefined();
    expect(writeViewParams({ cite: ['1', '2'] }).get('cite')).toBe('1,2');
    expect(writeViewParams({ cite: [] }).get('cite')).toBeNull();
  });

  it('src', () => {
    expect(parseViewParams(q('src=a,b')).src).toEqual(['a', 'b']);
    expect(parseViewParams(q('')).src).toBeUndefined();
    expect(writeViewParams({ src: ['a', 'b'] }).get('src')).toBe('a,b');
    expect(writeViewParams({ src: [] }).get('src')).toBeNull();
  });

  it('types', () => {
    expect(parseViewParams(q('types=x,y')).types).toEqual(['x', 'y']);
    expect(parseViewParams(q('')).types).toBeUndefined();
    expect(writeViewParams({ types: ['x', 'y'] }).get('types')).toBe('x,y');
    expect(writeViewParams({ types: [] }).get('types')).toBeNull();
  });

  it('detail', () => {
    for (const v of ['all', 'detailed', 'evidence', 'judgments', 'decisions', 'hubs']) {
      expect(parseViewParams(q(`detail=${v}`)).detail, v).toBe(v);
    }
    expect(parseViewParams(q('detail=nope')).detail).toBeUndefined();
    expect(writeViewParams({ detail: 'hubs' }).get('detail')).toBe('hubs');
    expect(writeViewParams({ detail: 'detailed' }).get('detail')).toBeNull(); // default
  });

  it('cam', () => {
    expect(parseViewParams(q('cam=iso')).cam).toBe('iso');
    expect(parseViewParams(q('cam=35,25,20')).cam).toBe('35,25,20');
    expect(parseViewParams(q('')).cam).toBeUndefined();
    // written:false — the page's writer never writes cam=, so a camera aimed by a visual test
    // never leaks into a shared URL.
    expect(writeViewParams({ cam: 'iso' }).get('cam')).toBeNull();
    expect(writeViewParams({}, q('cam=iso')).get('cam')).toBe('iso');
  });

  it('lit', () => {
    expect(parseViewParams(q('lit=i:a,i:b')).lit).toEqual(['i:a', 'i:b']);
    expect(parseViewParams(q('')).lit).toBeUndefined();
    expect(writeViewParams({ lit: ['i:a', 'i:b'] }).get('lit')).toBe('i:a,i:b');
    expect(writeViewParams({ lit: [] }).get('lit')).toBeNull();
  });

  it('sels', () => {
    const parsed = parseViewParams(q('sels=i:a,i:b&sel=i:c'));
    expect(parsed.sels).toEqual(['i:a', 'i:b']);
    // sels and sel are distinct parameters — one URL carries both.
    expect(parsed.sel).toBe('i:c');
    expect(writeViewParams({ sels: ['i:a', 'i:b'] }).get('sels')).toBe('i:a,i:b');
    expect(writeViewParams({ sels: [] }).get('sels')).toBeNull();
  });

  it('make', () => {
    expect(parseViewParams(new URLSearchParams('make=meme')).make).toBe('meme');
    expect(parseViewParams(new URLSearchParams('make=nope')).make).toBeUndefined();
    expect(writeViewParams({ make: 'book' }).get('make')).toBe('book');
    expect(writeViewParams({}, new URLSearchParams('make=book')).has('make')).toBe(false);
  });

  it('view', () => {
    expect(parseViewParams(q('view=my-view')).view).toBe('my-view');
    expect(parseViewParams(q('')).view).toBeUndefined();
    expect(writeViewParams({ view: 'my-view' }).get('view')).toBe('my-view');
    // The Saved view select deletes view= when its empty-value option is chosen (+page.svelte:2854).
    expect(writeViewParams({ view: '' }).get('view')).toBeNull();
  });
});

describe('parseViewParams', () => {
  it('ignores unknown enum values (layout=nope, detail=nope)', () => {
    const parsed = parseViewParams(q('layout=nope&detail=nope'));
    expect(parsed.layout).toBeUndefined();
    expect(parsed.detail).toBeUndefined();
  });

  it('parses a whole view URL in one pass', () => {
    const parsed = parseViewParams(q('perspective=sources&layout=focus&interactive=1&f=hubs,islands&sel=i:x&lit=i:a,i:b&detail=hubs&types=x,y'));
    expect(parsed).toMatchObject({
      perspective: 'sources', layout: 'focus', interactive: true,
      f: ['hubs', 'islands'], sel: 'i:x', lit: ['i:a', 'i:b'],
      detail: 'hubs', types: ['x', 'y'],
    });
  });
});

describe('writeViewParams', () => {
  it('round-trips every written parameter through parse(write(...))', () => {
    for (const spec of VIEW_PARAMS) {
      if (!spec.written) continue;
      const sample = sampleFor(spec);
      const parsed = parseViewParams(writeViewParams({ [spec.name]: sample }));
      expect(parsed[spec.name], spec.name).toEqual(sample);
    }
  });

  it('deletes values equal to the spec default', () => {
    const out = writeViewParams({ perspective: 'statements', layout: 'force', detail: 'detailed' });
    expect(out.get('perspective')).toBeNull();
    expect(out.get('layout')).toBeNull();
    expect(out.get('detail')).toBeNull();
  });

  it('deletes empty lists from a base that carried them', () => {
    const out = writeViewParams({ f: [] }, q('f=hubs,islands&lit=i:x'));
    expect(out.get('f')).toBeNull();
    // values describes the WHOLE view state of written parameters: every written parameter not
    // given is deleted, so a left-behind filter cannot reapply on the next load (this mirrors
    // the page's writer, which rebuilds the whole URL on every state change).
    expect(out.get('lit')).toBeNull();
  });

  it('keeps unrelated base parameters and does not mutate the base', () => {
    const base = q('kb=x&step=2&f=hubs');
    const out = writeViewParams({ f: [] }, base);
    expect(out.get('kb')).toBe('x');
    expect(out.get('step')).toBe('2');
    expect(out.get('f')).toBeNull();
    // The base itself is untouched — the writer works on a copy.
    expect(base.toString()).toBe('kb=x&step=2&f=hubs');
  });

  it('never writes a parameter marked written:false', () => {
    for (const spec of VIEW_PARAMS.filter((s) => !s.written)) {
      const out = writeViewParams({ [spec.name]: sampleFor(spec) });
      expect(out.get(spec.name), spec.name).toBeNull();
    }
  });
});