import { test, expect, type Page } from '@playwright/test';
import { clearStorage, waitForApp } from './helpers';

/**
 * F328 (kb:auto-rotation-off; Matt, 2026-12-27: "stop the automatic and relentless rotation of the
 * gaussian splats"): nothing in a 3D view turns by itself; `?spin=<rate>` is the only way to ask for it.
 * Reads each splat's rotation from the live scene, so camera drift or a slow frame cannot decide it.
 */
async function rotations(page: Page): Promise<number[]> {
  return page.evaluate(() => {
    const c = document.querySelector('main canvas[data-splats]') as any;
    const { scene } = c.__rk;
    // SplatLayer adds each splat's group straight to the scene, at the same place as its depth proxy.
    const proxies: any[] = Object.values(scene.userData.splatOccluders ?? {});
    return proxies.map((p) => scene.children.find((o: any) => o !== p && o.isGroup && o.position.distanceTo(p.position) < 1e-3)?.rotation.y as number);
  });
}

async function turned(page: Page): Promise<number[]> {
  await expect(page.locator('main canvas[data-splats]').first()).toHaveAttribute('data-splats', '2/0', { timeout: 60_000 });
  await expect.poll(async () => { const r = await rotations(page); return r.length >= 2 && r.every((y) => Number.isFinite(y)); }, { timeout: 30_000 }).toBe(true);
  const before = await rotations(page);
  await page.waitForTimeout(3_000);
  const after = await rotations(page);
  return after.map((r, i) => Math.abs(r - before[i]));
}

test('splats hold still, and turn only when the URL asks', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await clearStorage(page);
  await waitForApp(page);
  await page.goto('/about');
  await page.locator('.starter-card', { hasText: /generated assets/i }).click();
  await page.waitForURL((url) => url.pathname === '/', { timeout: 15_000 });
  expect(Math.max(...await turned(page))).toBe(0);

  const url = new URL(page.url());
  url.searchParams.set('spin', '0.35');
  await page.goto(url.toString());
  expect(Math.max(...await turned(page))).toBeGreaterThan(0.05);
});
