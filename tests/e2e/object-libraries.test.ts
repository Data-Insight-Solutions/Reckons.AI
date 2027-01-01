import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';

/** Ready-made 3D objects from free and paid libraries (F307.1). The libraries are stand-ins: no test calls them. */
const PINE = readFileSync('static/assets/models/spell-pine.glb');
/** The pine as Poly Haven gives an object: the words and the shape in two files. */
function parts() { const n = PINE.readUInt32LE(12), g = JSON.parse(PINE.subarray(20, 20 + n).toString()); g.buffers[0].uri = 'pine.bin'; return { gltf: JSON.stringify(g), bin: PINE.subarray(28 + n) }; }
async function libraries(page: Page) {
  const p = parts(), asked: string[] = [], cors = { 'access-control-allow-origin': '*' };
  await page.route(/polyhaven\.(com|org)|sketchfab\.com/, (r) => { const u = r.request().url(); asked.push(u);
    if (u.includes('/assets?')) return r.fulfill({ headers: cors, json: { pine_tree_01: { name: 'Pine Tree 01', tags: ['forest'], authors: { 'Ann Example': 'All' }, polycount: 420 }, chair: { name: 'Chair', tags: [], authors: {}, polycount: 9 } } });
    if (u.includes('/files/')) return r.fulfill({ headers: cors, json: { gltf: { '1k': { gltf: { url: 'https://dl.polyhaven.org/p.gltf', size: 1, include: { 'pine.bin': { url: 'https://dl.polyhaven.org/p.bin', size: 1 } } } } } } });
    if (u.endsWith('.gltf')) return r.fulfill({ headers: cors, body: p.gltf }); if (u.endsWith('.bin')) return r.fulfill({ headers: cors, body: p.bin });
    if (u.includes('/v3/search')) return r.fulfill({ headers: cors, json: { results: [{ uid: 'x', name: 'Small lantern', viewerUrl: 'https://sketchfab.com/3d-models/x', isDownloadable: true, faceCount: 900, license: { label: 'CC Attribution' }, user: { displayName: 'Bo Example' }, thumbnails: { images: [] } }] } });
    return r.abort(); });
  return asked;
}
async function start(page: Page, to: string) { await page.goto('/about?example=make-a-meme'); await page.waitForURL(/\/\?/, { timeout: 60_000 }); await page.goto(to); }

test('a free object is connected, found, put on the selected thing, and still there after a reload', async ({ page }) => {
  test.setTimeout(150_000); const asked = await libraries(page), errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message)); await start(page, '/?make=model&sel=i:urn:kbase:concept/coffee-machine');
  const maker = page.locator('[data-output=model]'); await maker.getByRole('button', { name: 'Connect Poly Haven objects' }).click({ timeout: 40_000 }); expect(asked).toEqual([]);
  await maker.getByLabel('What are you looking for?').fill('pine'); await maker.getByRole('button', { name: 'Search Poly Haven' }).click(); await expect(maker.getByText('1 found')).toBeVisible(); await maker.getByRole('button', { name: /Pine Tree 01/ }).click();
  expect(asked.join()).not.toContain('pine&'); await expect(maker.getByText('By Ann Example.')).toBeVisible(); await expect(maker.locator('canvas')).toBeVisible({ timeout: 20_000 }); await maker.getByRole('button', { name: 'Put it on the selected thing' }).click(); await expect(maker.getByText('It is on the selected thing.')).toBeVisible({ timeout: 20_000 });
  await page.reload(); await expect(maker.getByText('On it now: Pine Tree 01 by Ann Example, CC0.')).toBeVisible({ timeout: 40_000 }); expect(errors).toEqual([]);
});

test('a Sketchfab object is searched here and brought as a file, with its maker and license filled in', async ({ page }) => {
  test.setTimeout(150_000); await libraries(page); await start(page, '/?make=model&sel=i:urn:kbase:concept/coffee-machine'); const maker = page.locator('[data-output=model]'); await maker.getByRole('button', { name: 'Connect Sketchfab objects' }).click({ timeout: 40_000 });
  await maker.getByLabel('What are you looking for?').fill('lantern'); await maker.getByRole('button', { name: 'Search Sketchfab' }).click(); await maker.getByRole('button', { name: /Small lantern/ }).click(); await expect(maker.getByText('so name the maker wherever you show it')).toBeVisible(); await expect(maker.getByRole('link', { name: /Open it on Sketchfab/ })).toHaveAttribute('href', 'https://sketchfab.com/3d-models/x');
  const file = maker.locator('input[type=file]'); await file.setInputFiles({ name: 'a.zip', mimeType: 'application/zip', buffer: Buffer.from('PK this is a zip and not a model') }); await expect(maker.getByRole('alert')).toContainText('not a GLB file');
  await file.setInputFiles({ name: 'l.glb', mimeType: 'model/gltf-binary', buffer: PINE }); await maker.getByRole('button', { name: 'Put it on the selected thing' }).click({ timeout: 20_000 }); await expect(maker.getByText('On it now: Small lantern by Bo Example, CC BY 4.0.')).toBeVisible({ timeout: 20_000 }); await maker.getByRole('button', { name: 'Take it off again' }).click(); await expect(maker.getByText('On it now')).toHaveCount(0);
});

test('the plugin library lists free and paid libraries, and a bought file needs its license named', async ({ page }) => {
  test.setTimeout(150_000); await libraries(page); await start(page, '/settings/plugins?q=paid&makes=model'); await expect(page.locator('article.plugin')).toHaveCount(2, { timeout: 30_000 }); const shops = page.getByTestId('plugin-3d-shops'); await expect(shops).toContainText('Paid, per object'); await shops.getByRole('button', { name: 'Add', exact: true }).click(); await shops.getByRole('link', { name: 'Find an object' }).click();
  const maker = page.locator('[data-output=model]'); await maker.locator('input[type=file]').setInputFiles({ name: 'red_car.glb', mimeType: 'model/gltf-binary', buffer: PINE }, { timeout: 40_000 }); await expect(maker.getByLabel('What is it called?')).toHaveValue('red car', { timeout: 20_000 }); const add = maker.getByRole('button', { name: 'Add it as a new thing' }); await expect(add).toBeDisabled();
  await maker.getByLabel('Where is it from?').selectOption('CGTrader'); await maker.getByLabel('Its license').selectOption('The license of the shop'); await expect(maker.getByText('Most shops do not let you pass')).toBeVisible(); await add.click(); await expect(maker.getByText('It is a new thing here.')).toBeVisible({ timeout: 20_000 });
});
