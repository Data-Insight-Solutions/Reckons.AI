import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { test, expect } from '@playwright/test';

/** The picture book maker (F294.11): plan and light are proved in book.test.ts; this proves that a person can make one and find it again. */
test('answers become a book that can be changed, found again and saved as a file', async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/book'); await expect(page.locator('.picture[data-drawn=true]').first()).toBeVisible({ timeout: 60_000 });
  await page.getByRole('link', { name: 'Start', exact: true }).click();
  await page.getByRole('button', { name: /A brave night/ }).click({ timeout: 40_000 });
  await page.getByLabel('Name').fill('Mo'); await page.getByRole('button', { name: /^Next/ }).click();
  await page.getByLabel('Who made it?').fill('Ana and Bo'); await page.getByRole('button', { name: 'Make my book' }).click();
  await page.waitForURL(/\/book\?kb=/, { timeout: 60_000 });
  await expect(page.getByRole('heading', { name: 'Mo and the little light' })).toBeVisible(); await expect(page.getByText('by Ana and Bo')).toBeVisible();
  await page.getByLabel('Next page').click(); await expect(page.getByText('1 of 8')).toBeVisible();
  await page.getByRole('button', { name: 'Change this page' }).click();
  await page.getByLabel('What does page 1 say?').fill('Mo had a plan.'); await page.getByRole('button', { name: 'Windy hill' }).click(); await page.getByRole('button', { name: 'Jumps' }).click();
  await expect(page.getByRole('img', { name: 'Mo. Jumps. Windy hill' })).toBeVisible(); await expect(page.getByText('Saved in this browser')).toBeVisible({ timeout: 20_000 });
  await page.reload(); await page.getByLabel('Next page').click({ timeout: 40_000 });
  await expect(page.locator('.text')).toHaveText('Mo had a plan.'); await expect(page.getByRole('img', { name: 'Mo. Jumps. Windy hill' })).toBeVisible();
  await page.getByRole('button', { name: 'Tell Shelly what to change' }).click(); const tell = page.getByLabel('What should change?');
  await tell.fill('page 2 at the lake, sleeping'); await tell.press('Enter'); await expect(page.getByRole('img', { name: 'Mo. Sleeps. Moonlit lake' })).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click(); await expect(page.locator('.text')).toHaveText('Mo had a plan.'); await tell.fill('call him Otto'); await tell.press('Enter'); await expect(page.locator('.text')).toHaveText('Otto had a plan.');
  await page.getByRole('button', { name: 'Send it' }).click(); const link = page.getByRole('button', { name: 'Copy the link' }); await expect(link).toBeEnabled({ timeout: 40_000 });
  const file = page.waitForEvent('download'); await page.getByRole('button', { name: 'Save the file' }).click({ timeout: 60_000 }); const got = await file; expect(got.suggestedFilename()).toMatch(/\.html$/); const path = await got.path();
  await page.getByRole('link', { name: 'All books' }).click(); await expect(page.getByRole('link', { name: /Otto and the little light/ })).toBeVisible({ timeout: 40_000 });
  // The other person: opens the file, sees the book, and keeps it as one of their own.
  await page.locator('input[type=file]').setInputFiles({ name: 'book.html', mimeType: 'text/html', buffer: readFileSync(path) }); await expect(page.getByRole('heading', { name: 'Otto and the little light' })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: /Keep it here/ }).click(); await page.waitForURL(/\/book\?kb=/, { timeout: 40_000 }); await expect(page.getByRole('button', { name: 'Change the cover' })).toBeVisible({ timeout: 40_000 });
  expect(errors).toEqual([]);
});

test('the example can be read without making anything', async ({ page }) => {
  test.slow(); await page.goto('/book?read=puddles'); await expect(page.getByRole('heading', { name: 'Bramble and the biggest puddle' })).toBeVisible({ timeout: 60_000 });
  await page.keyboard.press('ArrowRight'); await expect(page.getByText('1 of 8')).toBeVisible(); await page.keyboard.press('ArrowLeft'); await expect(page.getByText('Cover')).toBeVisible();
});

test('a book and a game open from a link', async ({ page }) => {
  test.slow(); const pack = (v: unknown) => deflateRawSync(JSON.stringify(v)).toString('base64url');
  await page.goto(`/book#book=${pack({ title: 'From afar', by: 'Bo', hero: 'Pip', pages: [{ text: 'Hello.', place: 'lake', pose: 'jump', flip: false, own: '' }] })}`); await expect(page.getByRole('heading', { name: 'From afar' })).toBeVisible({ timeout: 60_000 });
  await page.getByRole('link', { name: 'All books' }).click(); await expect(page.getByRole('heading', { name: 'Make a picture book together' })).toBeVisible();
  await page.goto(`/interact#game=${pack({ kind: 'claw', look: 'sea', name: 'Pearl run', story: '', view: '', things: [], win: { name: 'pearl', picture: '' }, players: 'easy' })}`); await expect(page.getByRole('heading', { name: 'Pearl run' })).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Play it' }).click(); await page.waitForURL(/\/claw\?kb=/, { timeout: 60_000 });
});

test('one sentence becomes a book, with a runner that answers from here', async ({ page }) => {
  test.slow(); await page.goto('/book'); await expect(page.getByText('nobody has tried it yet')).toBeVisible({ timeout: 60_000 });
  const sheet = Buffer.from((await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 1536; c.height = 1024; const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, 1536, 1024); g.fillStyle = '#3a8f4a'; for (let i = 0; i < 6; i++) { g.beginPath(); g.arc(256 + (i % 3) * 512, 256 + Math.floor(i / 3) * 512, 170, 0, 7); g.fill(); } return c.toDataURL('image/png'); })).split(',')[1], 'base64');
  const story = { title: 'Pip and the kite', hero: 'Pip', looks: 'a tiny green dragon', wears: 'a red scarf', places: [{ id: 'a', name: 'Kite hill', looks: 'a hill', light: 'sunny' }], pages: Array.from({ length: 8 }, (_, i) => ({ text: `Sentence ${i + 1}.`, place: 'a', pose: 'run' })) }, asked: { kind: string; like?: string }[] = [];
  await page.route('http://localhost:8717/**', async (r) => { const q = r.request(), u = new URL(q.url()).pathname, h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, DELETE' }; if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: h }); expect(q.headers().authorization).toBe(`Bearer ${'c'.repeat(32)}`); if (u === '/') return r.fulfill({ headers: h, json: { runner: 1, system: 'test', graphics: [], plugins: [{ id: 'p', name: 'P', jobs: ['picture', 'story'], publisher: 'x', tried: null }] } }); if (u === '/jobs') { asked.push(q.postDataJSON()); return r.fulfill({ status: 201, headers: h, json: { id: String(asked.length).padStart(16, '0'), state: 'queued', ahead: 0, seconds: 0 } }); } if (u.endsWith('/result')) return u.includes('1/') ? r.fulfill({ headers: h, json: story }) : r.fulfill({ headers: h, contentType: 'image/png', body: sheet }); return r.fulfill({ headers: h, json: { id: u.slice(6), state: 'done', ahead: 0, seconds: 1 } }); });
  await page.goto(`/book#runner=8717.${'c'.repeat(32)}`); await page.getByLabel('What is it about?').fill('A dragon and a kite', { timeout: 40_000 }); expect(page.url()).not.toContain('runner'); await page.getByRole('button', { name: 'Make the book' }).click();
  await page.waitForURL(/\/book\?kb=/, { timeout: 60_000 }); await expect(page.getByRole('heading', { name: 'Pip and the kite' })).toBeVisible({ timeout: 40_000 }); await page.getByLabel('Next page').click(); await expect(page.getByRole('img', { name: 'Pip. Runs. Kite hill' })).toBeVisible();
  expect(asked.map((a) => a.kind)).toEqual(['story', 'picture', 'picture', 'picture']); expect(asked[2].like).toBe('2'.padStart(16, '0'));
});
