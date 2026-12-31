/**
 * F285.1 — the interactive-mode toggle: from a free layout, edges off, previews on, and only what
 * has a preview remains (static/reckons-roadmap.ttl, kb:interactive-mode-toggle).
 *
 * Matt, 2026-11-07: "Interactive mode should only show nodes preview not lines between them, and
 * only show nodes with previews or certain interactable actions" and "a single toggle off/on for
 * now should work." The constraint: it enters from the free layout and stays in it, so toggling
 * changes what is shown, never where anything is.
 */
import { test, expect, type Page } from '@playwright/test';

const NS = 'urn:interactive-fixture/';
// A 1x1 PNG: enough for the app to treat the entity as having a preview, without a network fetch.
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function seed(page: Page, withPreviews: boolean, doorLeaps = false) {
  await page.goto('/');
  await page.locator('nav').waitFor();
  await page.evaluate(async ({ ns, png, withPreviews, doorLeaps }) => {
    const runtimeImport = (path: string) => import(/* @vite-ignore */ path);
    const { db } = await runtimeImport('/src/lib/storage/db.ts') as typeof import('../../src/lib/storage/db');
    const { iri, lit } = await runtimeImport('/src/lib/rdf/types.ts') as typeof import('../../src/lib/rdf/types');
    const at = Date.UTC(2026, 11, 1);
    await db.sources.bulkPut([{ id: 'int-src', title: 'Interactive fixture', kind: 'note' as const, uri: 'https://example.test/int', ingestedAt: at }]);
    const names = ['hall', 'lamp', 'chair', 'rug', 'door'];
    const rows = names.flatMap((n, i) => [
      { s: iri(ns + n), p: iri('http://www.w3.org/2000/01/rdf-schema#label'), o: lit(n) },
      ...(i > 0 ? [{ s: iri(ns + names[0]), p: iri('urn:kbase:predicate/contains'), o: iri(ns + n) }] : []),
    ]);
    if (withPreviews) for (const n of ['lamp', 'rug']) rows.push({ s: iri(ns + n), p: iri('urn:kbase:predicate/photo'), o: lit(png) });
    // F285.2: the door has no picture, but it declares a leap to a page in the app.
    if (doorLeaps) {
      rows.push({ s: iri(ns + 'door'), p: iri('urn:kbase:predicate/interaction'), o: lit('leap') });
      rows.push({ s: iri(ns + 'door'), p: iri('urn:reckons:leap'), o: lit('/about') });
    }
    await db.statements.bulkPut(rows.map((r, i) => ({
      id: `int-${i}`, sourceId: 'int-src', ...r, g: iri('urn:kbase:source/int-src'),
      confidence: 0.9, status: 'confirmed' as const, createdAt: at, updatedAt: at,
    })));
    const { updateSettings } = await runtimeImport('/src/lib/stores/settings.svelte.ts') as typeof import('../../src/lib/stores/settings.svelte');
    await updateSettings({ prefer2D: true });
  }, { ns: NS, png: PNG, withPreviews, doorLeaps });
  await page.reload();
  await settled(page);
}

async function settled(page: Page) {
  await expect(page.locator('[data-graph-renderer="2d"]')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-graph-settled="true"]')).toBeVisible({ timeout: 20_000 });
}

const labelKeys = (page: Page) =>
  page.locator(`[data-node-key^="i:${NS}"]`).evaluateAll((els) => els.map((e) => e.getAttribute('data-node-key')!.split('/').pop()!).sort());

async function screenAt(page: Page, name: string) {
  const style = (await page.locator(`[data-node-key="i:${NS}${name}"]`).first().getAttribute('style')) ?? '';
  return { x: Number(/--lx:\s*([-\d.]+)px/.exec(style)?.[1]), y: Number(/--ly:\s*([-\d.]+)px/.exec(style)?.[1]) };
}

test('interactive mode keeps only what has a preview, as previews, and moves nothing', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seed(page, true);
  expect(await labelKeys(page)).toEqual(['chair', 'door', 'hall', 'lamp', 'rug']);
  const lampBefore = await screenAt(page, 'lamp');

  const toggle = page.getByTestId('interactive-toggle');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => labelKeys(page)).toEqual(['lamp', 'rug']);
  // Each one that remains shows its preview, without being selected first.
  await expect(page.getByTestId('asset-open-lamp')).toBeVisible();
  await expect(page.getByTestId('asset-open-rug')).toBeVisible();
  await expect(page).toHaveURL(/[?&]interactive=1\b/);
  // Toggling changed what is shown, not where: the lamp is where it was.
  const lampOn = await screenAt(page, 'lamp');
  expect(Math.hypot(lampOn.x - lampBefore.x, lampOn.y - lampBefore.y)).toBeLessThan(3);

  // The mode is part of the view, so a reload keeps it.
  await page.reload();
  await settled(page);
  await expect(page.getByTestId('interactive-toggle')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => labelKeys(page)).toEqual(['lamp', 'rug']);

  // Off again: everything is back, and the address no longer says interactive.
  await page.getByTestId('interactive-toggle').click();
  await expect.poll(() => labelKeys(page)).toEqual(['chair', 'door', 'hall', 'lamp', 'rug']);
  await expect(page).not.toHaveURL(/[?&]interactive=1\b/);
});

test('with nothing to preview, interactive mode says so instead of showing an empty view', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seed(page, false);
  await page.getByTestId('interactive-toggle').click();
  await expect(page.getByTestId('interactive-empty')).toBeVisible();
  await expect.poll(() => labelKeys(page)).toEqual([]);
});

test('the switch is offered only in the free layout', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seed(page, true);
  await expect(page.getByTestId('interactive-toggle')).toBeVisible();
  await page.goto('/?layout=hub');
  await settled(page);
  await expect(page.getByTestId('interactive-toggle')).toHaveCount(0);
});

test('a click runs what the entity declares: the lamp opens, the door leaps (F285.2)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seed(page, true, true);
  await page.getByTestId('interactive-toggle').click();
  // The door has no preview but declares an action, so the mode keeps it.
  await expect.poll(() => labelKeys(page)).toEqual(['door', 'lamp', 'rug']);

  // No declared action: a click opens the preview large.
  const lampThumb = page.getByTestId('asset-open-lamp');
  await expect(lampThumb).toHaveAttribute('aria-label', 'Open lamp');
  await lampThumb.click();
  await expect(page.getByTestId('asset-large')).toBeVisible();

  // Declared leap: a click on the door goes where it links.
  const door = await screenAt(page, 'door');
  await page.mouse.click(door.x, door.y);
  await expect(page).toHaveURL(/\/about\b/);
});

test('outside interactive mode a click still only selects', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seed(page, true, true);
  const door = await screenAt(page, 'door');
  await page.mouse.click(door.x, door.y);
  await expect(page.locator(`[data-node-key="i:${NS}door"] .selected-node`)).toHaveCount(1);
  await expect(page).not.toHaveURL(/\/about\b/);
});
