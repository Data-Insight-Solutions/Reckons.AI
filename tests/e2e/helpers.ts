import { type Page, type BrowserContext, expect } from '@playwright/test';

// ── IndexedDB helpers ─────────────────────────────────────────────────────────

/**
 * Delete all Reckons.AI IndexedDB databases.
 * MUST be called after the page has navigated to the app's origin
 * (IndexedDB is origin-scoped and unavailable on about:blank).
 *
 * Navigates to "/" first if needed, then wipes storage and reloads.
 */
export async function clearStorage(page: Page): Promise<void> {
  // Navigate to the app origin so we have IndexedDB access
  if (!page.url().startsWith('http://localhost')) {
    for (let attempt = 0; ; attempt++) {
      try {
        await page.goto('/', { waitUntil: 'domcontentloaded' });
        break;
      } catch (error) {
        if (attempt >= 2) throw error;
        await page.waitForTimeout(400);
      }
    }
  }
  await page.evaluate(async () => {
    // Delete by known name (plus any versioned variants)
    const toDelete = ['kbase'];
    try {
      const dbs = await indexedDB.databases();
      for (const db of dbs) {
        if (db.name && (db.name.startsWith('kbase') || db.name.startsWith('reckons'))) {
          toDelete.push(db.name);
        }
      }
    } catch { /* indexedDB.databases() may not exist on all browsers */ }

    await Promise.all([...new Set(toDelete)].map(name =>
      new Promise<void>((res) => {
        const r = indexedDB.deleteDatabase(name);
        r.onsuccess = () => res();
        r.onerror = () => res();
      })
    ));
    try { localStorage.clear(); } catch { /* ignore */ }
    try { sessionStorage.clear(); } catch { /* ignore */ }
  });
}

// ── App readiness ─────────────────────────────────────────────────────────────

/**
 * Navigate to the app and wait until the NavBar is visible.
 * Re-navigates to "/" only if not already there, then waits for store-backed
 * route content rather than treating the server-rendered navigation as proof
 * that client hydration has finished.
 *
 * Also installs a handler to auto-dismiss the download consent dialog
 * (embedding model / WASM model) that would otherwise block ingest flow.
 */
export async function waitForApp(page: Page): Promise<void> {
  const alreadyAtRoot = (() => {
    try { return new URL(page.url()).pathname === '/'; }
    catch { return false; }
  })();
  if (!alreadyAtRoot) {
    // In dev, HMR or the service worker can abort an in-flight navigation. Retry that one intended
    // navigation, but never reload a root page that clearStorage() has already opened and begun
    // hydrating — doing so aborts Vite's pending module imports in Firefox.
    for (let i = 0; ; i++) {
      try { await page.goto('/', { waitUntil: 'domcontentloaded' }); break; }
      catch (e) {
        if (i >= 2) throw e;
        await page.waitForTimeout(400);
      }
    }
  }
  await page.locator('nav').waitFor({ timeout: 15_000 });
  await expect(page.getByText('loading…', { exact: true })).not.toBeVisible({ timeout: 15_000 });

  // Auto-dismiss download consent dialogs (embedding / WASM models).
  // These block the ingest pipeline in E2E since no model cache exists.
  // Clicking "Not now" lets semanticEnrichDiff fall back to structural diff.
  startConsentDismisser(page);
}

/**
 * Poll for the download consent dialog and dismiss it automatically.
 * The dialog blocks the ingest JS pipeline (an awaited Promise), so
 * Playwright's `addLocatorHandler` doesn't fire (it only triggers during
 * actionability checks on elements, not during `waitForURL`).
 * We use a recursive setTimeout approach that won't stack up.
 */
const consentDismissals = new WeakMap<Page, number>();

/**
 * How many times the auto-dismisser had to click "Not now" on this page. Tests that claim a page
 * must NOT raise a model prompt (e.g. Review, which works without a model) assert this is 0 —
 * otherwise the dismisser would quietly hide exactly the regression they guard.
 */
export function modelPromptsDismissed(page: Page): number {
  return consentDismissals.get(page) ?? 0;
}

function startConsentDismisser(page: Page): void {
  let stopped = false;
  page.on('close', () => { stopped = true; });
  setTimeout(() => { stopped = true; }, 120_000);

  const tick = async () => {
    if (stopped) return;
    try {
      // Only the download dialog. The question about showing facts to a model also says "Not now", and answering it is up to the test.
      const btn = page.locator('.consent-dialog').getByRole('button', { name: /not now/i });
      const visible = await btn.isVisible().catch(() => false);
      if (visible) {
        consentDismissals.set(page, (consentDismissals.get(page) ?? 0) + 1);
        await btn.click().catch(() => {});
      }
    } catch { /* page navigated or closed */ }
    if (!stopped) setTimeout(tick, 400);
  };
  setTimeout(tick, 300);
}

// ── Navigation helpers ────────────────────────────────────────────────────────

export async function goToIngest(page: Page): Promise<void> {
  await page.goto('/ingest');
  await page.locator('h1, h2, .kicker').first().waitFor({ timeout: 10_000 });
}

export async function goToReview(page: Page): Promise<void> {
  await page.goto('/review');
  await page.locator('h1, h2, .kicker').first().waitFor({ timeout: 10_000 });
}

export async function goToSettings(page: Page): Promise<void> {
  await page.goto('/settings');
  await page.locator('h1').first().waitFor({ timeout: 10_000 });
}

// ── Ingest helpers ────────────────────────────────────────────────────────────

/**
 * Submit a note through the ingest form using the mock backend.
 * Returns after the "done" phase is detected (review link or statement count visible).
 */
export async function ingestNote(
  page: Page,
  title: string,
  body: string
): Promise<void> {
  await goToIngest(page);

  // Click the "note" tab
  await page.getByRole('button', { name: /note/i }).click();

  // Fill title and body fields
  await page.getByPlaceholder(/title/i).fill(title);
  await page.getByPlaceholder(/note/i).fill(body);

  // Submit
  await page.getByRole('button', { name: /extract|submit|ingest/i }).click();

  // Wait for extraction to complete (phase transitions: extracting → diffing → done)
  await page.locator('[data-phase="done"], .ingest-done, text=statements extracted, text=review').waitFor({
    timeout: 30_000,
  });
}

// ── Wait utilities ────────────────────────────────────────────────────────────

/** Wait for a notification with the given text to appear. */
export async function waitForNotification(
  page: Page,
  text: string | RegExp,
  timeout = 8_000
): Promise<void> {
  await page.getByText(text).waitFor({ timeout });
}

/** Assert no JS errors were logged (use in afterEach). */
export function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', err => errors.push(err.message));
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  return errors;
}

/** Adds plugins the way the Add button on Discover does (F334.5). The next page load picks them up. */
export async function addPlugins(page: Page, ...ids: string[]): Promise<void> {
  await page.evaluate((list) => localStorage.setItem('reckons:plugins-added', JSON.stringify(list)), ids);
}
