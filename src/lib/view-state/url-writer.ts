/**
 * One queue for every change to the address's query string.
 *
 * WHY: in SvelteKit 3 `replaceState` is ASYNCHRONOUS (it awaits route resolution before touching
 * history). The main page's view-parameter writer and the story player both build their new address
 * from `window.location` and then call it. In SvelteKit 2 the call was synchronous, so whichever ran
 * second saw the first one's change; in SvelteKit 3 both read the address before either write has
 * landed, and the later write silently drops the earlier one's parameters. Measured 2026-12-10 on
 * the SvelteKit 3 refresh: the story walk's `step=` vanished after Next (story-walk e2e, CI run
 * 48483797687), the same test that failed on kit 2.70.4 on 2026-11-17.
 *
 * Here each change runs only after the previous write has resolved, and reads the address as it is
 * at that moment, so no writer can drop another's parameters. A failed write is logged and does not
 * block the ones after it.
 */
import { replaceState } from '$app/navigation';

let chain: Promise<void> = Promise.resolve();

/**
 * Change the query string. `change` receives the CURRENT parameters (read when this change's turn
 * comes) and either mutates them or returns a replacement. `state` is evaluated at the same moment,
 * so it reflects the page state after earlier writes. Resolves when this write has landed.
 */
export function updateQuery(
  change: (params: URLSearchParams) => URLSearchParams | void,
  state: () => App.PageState
): Promise<void> {
  chain = chain.then(async () => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    const next = change(url.searchParams) ?? url.searchParams;
    const qs = next.toString();
    // Always written, even when the query is unchanged: the page state (the perspective) may differ.
    const target = `${url.pathname}${qs ? `?${qs}` : ''}${url.hash}`;
    try {
      await replaceState(target, state());
    } catch (err) {
      // Before the router starts, or during teardown, a write can fail; the next change still runs.
      console.warn('url-writer: address not updated', err);
    }
  });
  return chain;
}

/** Test seam: wait for every queued change. */
export function queryWritesSettled(): Promise<void> {
  return chain;
}
