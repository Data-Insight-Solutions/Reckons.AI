import { describe, expect, it, vi } from 'vitest';

// SvelteKit 3's replaceState is async: it lands after a delay. The mock does the same, so the test
// reproduces the race the story walk hit (CI run 48483797687, 2026-12-10).
const writes: string[] = [];
vi.mock('$app/navigation', () => ({
  replaceState: vi.fn(async (url: string) => {
    await new Promise((r) => setTimeout(r, 20));
    window.history.replaceState({}, '', url);
    writes.push(url);
  })
}));

import { updateQuery, queryWritesSettled } from '$lib/view-state/url-writer';

describe('updateQuery', () => {
  it('runs writes one after another, so a later writer keeps an earlier one’s parameters', async () => {
    window.history.replaceState({}, '', '/?a=1');
    // The story player and the view-parameter writer, in the same tick, as on the main page.
    void updateQuery((p) => { p.set('step', '2'); }, () => ({}));
    void updateQuery((p) => { p.set('layout', 'tree'); }, () => ({}));
    await queryWritesSettled();
    const params = new URLSearchParams(window.location.search);
    expect(params.get('a')).toBe('1');
    expect(params.get('step')).toBe('2');
    expect(params.get('layout')).toBe('tree');
    expect(writes).toHaveLength(2);
  });

  it('accepts replacement parameters and keeps the path', async () => {
    window.history.replaceState({}, '', '/kb?x=1&y=2');
    await updateQuery(() => new URLSearchParams('z=3'), () => ({}));
    expect(window.location.pathname).toBe('/kb');
    expect(window.location.search).toBe('?z=3');
  });

  it('a failed write does not block the next one', async () => {
    const nav = await import('$app/navigation');
    vi.mocked(nav.replaceState).mockRejectedValueOnce(new Error('router not started'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    window.history.replaceState({}, '', '/?q=1');
    void updateQuery((p) => { p.set('first', '1'); }, () => ({}));
    await updateQuery((p) => { p.set('second', '1'); }, () => ({}));
    expect(new URLSearchParams(window.location.search).get('second')).toBe('1');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
