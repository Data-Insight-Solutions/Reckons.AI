import { test, expect, type Page } from '@playwright/test';
import { clearStorage, waitForApp } from './helpers';

/**
 * F115 camera space (kb:camera-wall): a camera is an entity in a space that names its stream in the
 * user's own go2rtc. Its node shows a still frame; opening it starts the one live session; a camera
 * that answers nothing says so. go2rtc is stubbed with page.route, so CI needs no camera and no
 * restreamer: a synthetic 32x18 JPEG stands in for the still, and the live WebSocket answers with
 * go2rtc's error message. Live pixels need a camera and a browser with H.264 (Playwright's own
 * Chromium has none), so they were verified by hand on two real cameras (2026-12-09).
 */
const S = 'urn:test:cams/';
const GO2RTC = 'http://localhost:1984';
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAgAAAQABAAD//gAQTGF2YzYwLjMxLjEwMgD/2wBDAAgEBAQEBAUFBQUFBQYGBgYGBgYGBgYGBgYHBwcICAgHBwcGBgcHCAgICAkJCQgICAgJCQoKCgwMCwsODg4RERT/xABMAAEBAAAAAAAAAAAAAAAAAAAABQEBAQAAAAAAAAAAAAAAAAAAAAUQAQAAAAAAAAAAAAAAAAAAAAARAQAAAAAAAAAAAAAAAAAAAAD/wAARCAASACADASIAAhEAAxEA/9oADAMBAAIRAxEAPwCEAnIYAAAAAD//2Q==', 'base64');

async function seed(page: Page) {
  await page.evaluate(async ({ S }) => {
    const path = '/src/lib/stores/kb.svelte.ts';
    const kb = await import(/* @vite-ignore */ path);
    const at = Date.now();
    let n = 0;
    const iri = (value: string) => ({ kind: 'iri' as const, value });
    const lit = (value: string) => ({ kind: 'literal' as const, value });
    const st = (s: string, p: string, o: ReturnType<typeof iri> | ReturnType<typeof lit>) => ({
      id: 'cam-' + n++, s: iri(s), p: iri(p), o, g: iri('urn:kbase:source/cams'), sourceId: 'cams', confidence: 1, status: 'confirmed' as const, createdAt: at, updatedAt: at,
    });
    const LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';
    const TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
    const STREAM = 'urn:kbase:predicate/live-stream';
    await kb.addStatements([
      st(S + 'yard-cam', LABEL, lit('Yard camera')), st(S + 'yard-cam', TYPE, iri('urn:kbase:type/Camera')), st(S + 'yard-cam', STREAM, lit('yard')),
      st(S + 'gate-cam', LABEL, lit('Gate camera')), st(S + 'gate-cam', TYPE, iri('urn:kbase:type/Camera')), st(S + 'gate-cam', STREAM, lit('gate')),
      st(S + 'hub', LABEL, lit('Camera hub')), st(S + 'hub', TYPE, iri('urn:kbase:type/Device')),
      st(S + 'yard-cam', 'urn:kbase:predicate/connected-via', iri(S + 'hub')),
      st(S + 'gate-cam', 'urn:kbase:predicate/connected-via', iri(S + 'hub')),
    ] as never, 'cams');
  }, { S });
}

/** Select the ENTITY by its IRI's last segment; searching by label also lists the label's own value node. */
async function select(page: Page, local: string) {
  const collapse = page.getByRole('button', { name: 'Collapse notifications', exact: true });
  if (await collapse.isVisible()) await collapse.click();
  // On a phone or tablet the last entity's details sheet is modal; close it as a person would.
  const sheet = page.locator('[role="dialog"][data-state="open"]');
  if (await sheet.count()) { await page.keyboard.press('Escape'); await expect(sheet).toHaveCount(0); }
  await page.getByPlaceholder('search nodes or facts…').fill(local);
  await page.locator('.sb-node-row').filter({ has: page.locator('.sb-node-iri') }).filter({ hasText: local }).first().click();
}

test('camera entities show a still, go live only when opened, and say when a camera fails', async ({ page }) => {
  test.setTimeout(180_000);
  const sockets: string[] = [];
  const cors = { 'access-control-allow-origin': '*' };
  await page.route(GO2RTC + '/api/frame.jpeg?**', (route) => {
    const src = new URL(route.request().url()).searchParams.get('src');
    return src === 'yard'
      ? route.fulfill({ status: 200, headers: cors, contentType: 'image/jpeg', body: JPEG })
      : route.fulfill({ status: 500, headers: cors, contentType: 'text/plain', body: 'stream not found' });
  });
  await page.routeWebSocket(/^ws:\/\/localhost:1984\/api\/ws\?/, (ws) => {
    sockets.push(new URL(ws.url()).searchParams.get('src') ?? '');
    ws.onMessage(() => ws.send(JSON.stringify({ type: 'error', value: 'no camera in this test' })));
  });

  await clearStorage(page); await waitForApp(page); await seed(page);
  await page.goto('/');
  await expect(page.locator('main canvas').first()).toBeVisible({ timeout: 60_000 });

  await select(page, 'yard-cam');
  const yard = page.getByTestId('asset-open-yard-cam');
  await expect(yard.getByTestId('camera-still').locator('img')).toHaveAttribute('src', /^blob:/, { timeout: 30_000 });
  expect(sockets).toEqual([]); // a still costs no live session

  // The details panel's way in, which is the only one on a phone, where its sheet covers the node.
  await page.getByRole('button', { name: 'Watch live', exact: true }).click();
  const player = page.getByTestId('asset-camera').getByTestId('camera-player');
  await expect(player).toHaveAttribute('data-status', 'error', { timeout: 30_000 });
  // go2rtc's own error; or, in a browser without H.264/AAC or without Media Source Extensions (a
  // phone's WebKit), the refusal: either way the tile says why instead of sitting black.
  await expect(player).toContainText(/go2rtc: no camera in this test|can play none of the codecs|no MSE support/);
  await expect(player.getByRole('button', { name: 'Retry' })).toBeVisible();
  expect(sockets.every((src) => src === 'yard')).toBe(true); // only the opened camera, never the other
  const fullscreenClose = page.locator('.asset-fs-close');
  if (await fullscreenClose.isVisible()) await fullscreenClose.click();
  else await page.getByTestId('asset-large-close').click();
  await expect(page.getByTestId('asset-camera')).toHaveCount(0);

  await select(page, 'gate-cam');
  await expect(page.getByTestId('asset-open-gate-cam').getByTestId('camera-still')).toContainText('camera offline', { timeout: 30_000 });
  expect(sockets.every((src) => src === 'yard')).toBe(true);
});
