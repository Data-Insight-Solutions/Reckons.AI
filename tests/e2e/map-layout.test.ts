import { test, expect, type Page } from '@playwright/test';

/** F175.1 — the map: things stand where they are, north up, over a map picture, also when the person's view is 3D. */
const PLACES = [['North gate', 38.66, -90.20], ['South gate', 38.60, -90.20], ['West gate', 38.63, -90.28], ['East gate', 38.63, -90.18]] as const;

async function seed(page: Page) {
  await page.goto('/');
  await page.locator('nav').waitFor();
  await page.evaluate(async (places) => {
    const load = (path: string) => import(/* @vite-ignore */ path);
    const { db } = await load('/src/lib/storage/db.ts'), { iri, lit } = await load('/src/lib/rdf/types.ts');
    const P = 'urn:kbase:predicate/', at = Date.UTC(2026, 11, 1);
    const st = (s: string, p: string, o: unknown) => ({ id: `${s}-${p}`, sourceId: 'gates', s: iri(`urn:test/${s}`), p: iri(p), o, g: iri('urn:kbase:source/gates'), confidence: 1, status: 'confirmed', createdAt: at, updatedAt: at });
    const LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';
    await db.sources.put({ id: 'gates', title: 'Gates', kind: 'note', uri: 'note://gates', ingestedAt: at });
    await db.statements.bulkPut([
      ...places.flatMap(([name, lat, lon]: readonly [string, number, number]) => [st(name, LABEL, lit(name)), st(name, `${P}latitude`, lit(String(lat))), st(name, `${P}longitude`, lit(String(lon)))]),
      st('North gate', `${P}location-accuracy-m`, lit('900')), st('Rule book', LABEL, lit('Rule book')), st('Rule book', `${P}covers`, iri('urn:test/North gate')),
    ]);
    const { updateSettings } = await load('/src/lib/stores/settings.svelte.ts');
    await updateSettings({ prefer2D: false });
  }, PLACES);
}

const where = async (page: Page, name: string) => { const b = await page.locator('.node-label', { hasText: name }).first().boundingBox(); if (!b) throw new Error(`${name} is not on the screen`); return { x: b.x + b.width / 2, y: b.y }; };

test('things stand where they are, over the picture the person asked for', async ({ page }) => {
  const asked: string[] = [];
  await page.route(/nationalmap\.gov|earthdata\.nasa\.gov/, async (route) => {
    asked.push(route.request().url());
    await route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#cde3c0"/></svg>' });
  });
  await seed(page);
  await page.goto('/?layout=map');
  await expect(page.locator('[data-graph-renderer="2d"]')).toBeVisible({ timeout: 20_000 });
  const panel = page.getByRole('region', { name: 'Map' });
  await expect(panel.getByTestId('map-coverage')).toHaveText('4 on the map. North is up.');
  await expect(page.locator('.node-label', { hasText: 'North gate' }).first()).toBeVisible();
  await page.waitForTimeout(800);
  const [n, s, w, e] = await Promise.all(['North gate', 'South gate', 'West gate', 'East gate'].map((g) => where(page, g)));
  expect(n.y).toBeLessThan(w.y - 20); expect(w.y).toBeLessThan(s.y - 20);
  expect(w.x).toBeLessThan(n.x - 20); expect(n.x).toBeLessThan(e.x - 10);
  expect(Math.abs(n.x - s.x)).toBeLessThan(2); expect(Math.abs(w.y - e.y)).toBeLessThan(2);

  // No server learns where the person is looking until they ask for a picture.
  expect(asked).toEqual([]);
  await panel.getByRole('button', { name: 'Map', exact: true }).click();
  await expect.poll(async () => Number(await page.locator('canvas.graph2d').getAttribute('data-map-tiles'))).toBeGreaterThan(3);
  expect(asked.some((u) => u.includes('USGSTopo'))).toBe(true);

  // What has no place is named, not drawn somewhere.
  await expect(panel.getByText('1 without a place')).toBeVisible();
  await expect(page.locator('.node-label', { hasText: 'Rule book' })).toHaveCount(0);

  const before = await panel.getByTestId('map-scale').innerText();
  for (let i = 0; i < 3; i++) await panel.getByRole('button', { name: 'Closer' }).click();
  await expect(panel.getByTestId('map-scale')).not.toHaveText(before);
});

test('a link to the map in a space with no places draws the free layout, not a blank screen', async ({ page }) => {
  await seed(page);
  await page.evaluate(async () => {
    const { db } = await import(/* @vite-ignore */ '/src/lib/storage/db.ts' as string);
    await db.statements.filter((s: { p: { value: string } }) => /l(at|ong)itude$/.test(s.p.value)).delete();
  });
  await page.goto('/?layout=map');
  await expect(page.locator('.node-label', { hasText: 'Rule book' }).first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('region', { name: 'Map' })).toHaveCount(0);
});
