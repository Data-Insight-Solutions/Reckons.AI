/**
 * F285.0 — free layout: a person places the nodes, and the positions are kept.
 *
 * Done-test (static/reckons-roadmap.ttl, kb:free-layout-positions): a node dragged in the free
 * layout is where it was left after a reload; switching to another layout and back writes no
 * position; one end-to-end test at desktop width.
 *
 * The camera refits on reload, so screen coordinates before and after are not comparable. What a
 * refit cannot change is direction: it scales and moves the view but never rotates it. So two
 * nodes are placed, and after the reload the on-screen direction from one to the other must match
 * the direction between the two stored positions.
 */
import { test, expect, type Page } from '@playwright/test';

const NS = 'urn:free-fixture/';
const NAV_X = 'urn:reckons:nav/x';
const NAV_Y = 'urn:reckons:nav/y';

async function seed(page: Page) {
  await page.goto('/');
  await page.locator('nav').waitFor();
  await page.evaluate(async (ns: string) => {
    const runtimeImport = (path: string) => import(/* @vite-ignore */ path);
    const { db } = await runtimeImport('/src/lib/storage/db.ts') as typeof import('../../src/lib/storage/db');
    const { iri, lit } = await runtimeImport('/src/lib/rdf/types.ts') as typeof import('../../src/lib/rdf/types');
    const at = Date.UTC(2026, 11, 1);
    await db.sources.bulkPut([{ id: 'free-src', title: 'Free layout fixture', kind: 'note' as const, uri: 'https://example.test/free', ingestedAt: at }]);
    const names = ['alpha', 'bravo', 'charlie', 'delta', 'echo'];
    const rows = names.flatMap((n, i) => [
      { s: iri(ns + n), p: iri('http://www.w3.org/2000/01/rdf-schema#label'), o: lit(n) },
      ...(i > 0 ? [{ s: iri(ns + names[0]), p: iri('urn:kbase:predicate/relates-to'), o: iri(ns + n) }] : []),
    ]);
    await db.statements.bulkPut(rows.map((r, i) => ({
      id: `free-${i}`, sourceId: 'free-src', ...r, g: iri('urn:kbase:source/free-src'),
      confidence: 0.9, status: 'confirmed' as const, createdAt: at, updatedAt: at,
    })));
    const { updateSettings } = await runtimeImport('/src/lib/stores/settings.svelte.ts') as typeof import('../../src/lib/stores/settings.svelte');
    await updateSettings({ prefer2D: true });
  }, NS);
  await page.reload();
  await settled(page);
}

async function settled(page: Page) {
  await expect(page.locator('[data-graph-renderer="2d"]')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-graph-settled="true"]')).toBeVisible({ timeout: 20_000 });
}

/** A node's centre on screen, from its label (labels carry the node's screen point). */
async function nodeAt(page: Page, name: string): Promise<{ x: number; y: number }> {
  const label = page.locator(`[data-node-key="i:${NS}${name}"]`).first();
  await expect(label).toHaveCount(1);
  const style = (await label.getAttribute('style')) ?? '';
  const x = Number(/--lx:\s*([-\d.]+)px/.exec(style)?.[1]);
  const y = Number(/--ly:\s*([-\d.]+)px/.exec(style)?.[1]);
  expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
  return { x, y };
}

async function drag(page: Page, from: { x: number; y: number }, dx: number, dy: number) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 10 });
  await page.mouse.up();
}

/** The stored placements, by local name. */
async function stored(page: Page): Promise<Record<string, { x?: number; y?: number }>> {
  return page.evaluate(async ({ ns, nx, ny }) => {
    const runtimeImport = (path: string) => import(/* @vite-ignore */ path);
    const { db } = await runtimeImport('/src/lib/storage/db.ts') as typeof import('../../src/lib/storage/db');
    const out: Record<string, { x?: number; y?: number }> = {};
    for (const st of await db.statements.toArray()) {
      if (st.p.value !== nx && st.p.value !== ny) continue;
      if (st.status === 'rejected' || st.status === 'superseded') continue;
      const name = st.s.value.replace(ns, '');
      out[name] ??= {};
      out[name][st.p.value === nx ? 'x' : 'y'] = Number(st.o.value);
    }
    return out;
  }, { ns: NS, nx: NAV_X, ny: NAV_Y });
}

const angle = (dx: number, dy: number) => Math.atan2(dy, dx);
const angleGap = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

test('a node dragged in the free layout stays where it was put after a reload', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seed(page);

  // Place two leaves on opposite sides of the hub, well away from where the simulation put them.
  await drag(page, await nodeAt(page, 'bravo'), -220, -140);
  await expect.poll(async () => (await stored(page)).bravo?.x, { timeout: 10_000 }).toBeDefined();
  await settled(page);
  await drag(page, await nodeAt(page, 'charlie'), 240, 160);
  await expect.poll(async () => (await stored(page)).charlie?.y, { timeout: 10_000 }).toBeDefined();

  const kept = await stored(page);
  expect(Object.keys(kept).sort()).toEqual(['bravo', 'charlie']); // only what was dragged
  const worldAngle = angle(kept.charlie.x! - kept.bravo.x!, kept.charlie.y! - kept.bravo.y!);

  await page.reload();
  await settled(page);
  const b = await nodeAt(page, 'bravo');
  const c = await nodeAt(page, 'charlie');
  // Same direction on screen as in the stored positions: within 3 degrees.
  expect(angleGap(angle(c.x - b.x, c.y - b.y), worldAngle)).toBeLessThan((3 * Math.PI) / 180);
  // And they hold still: a placed node is not moved by the simulation.
  await page.waitForTimeout(800);
  const b2 = await nodeAt(page, 'bravo');
  expect(Math.hypot(b2.x - b.x, b2.y - b.y)).toBeLessThan(2);

  // Another layout and back writes no position.
  await page.goto('/?layout=hub');
  await settled(page);
  await page.goto('/');
  await settled(page);
  expect(await stored(page)).toEqual(kept);
});

test('a press without a drag still selects the node and places nothing', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seed(page);
  const d = await nodeAt(page, 'delta');
  await page.mouse.click(d.x, d.y);
  await expect(page.locator(`[data-node-key="i:${NS}delta"] .selected-node`)).toHaveCount(1);
  expect(await stored(page)).toEqual({});
});
