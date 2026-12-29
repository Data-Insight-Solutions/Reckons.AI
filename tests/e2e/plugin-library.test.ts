import { test, expect, type Page } from '@playwright/test';
import { addPlugins, clearStorage, waitForApp } from './helpers';

/**
 * Discover plugins (F334.5, on F296). Matt, 2026-12-29: "the registry would be like a Discover new
 * plugins, so we would want Settings to just list currently installed plugins ... Alternative
 * services should be presented and warnings about device compatibility clear and accurate after
 * allowing device scan". Each test changes something here and looks at the screen it should change.
 */
test.beforeEach(async ({ page }) => {
  await clearStorage(page);
  await waitForApp(page);
});

const card = (page: Page, id: string) => page.getByTestId(`plugin-${id}`);

/** A made-up device: what its browser would answer. Set before the page loads. */
async function device(page: Page, d: { ua: string; platform: string; gpu: string; memory?: number; serial?: boolean; folder?: boolean }) {
  await page.route('http://localhost:11434/**', (r) => r.abort());
  await page.route('**/__reckons/device/host', (r) => r.fulfill({ status: 404, body: '' }));
  await page.addInitScript((x) => {
    const set = (o: object, k: string, value: unknown) => Object.defineProperty(o, k, { configurable: true, get: () => value });
    set(navigator, 'userAgent', x.ua);
    set(navigator, 'platform', x.platform);
    set(navigator, 'userAgentData', undefined);
    set(navigator, 'deviceMemory', x.memory);
    set(navigator, 'maxTouchPoints', 0);
    if (!x.serial) delete (Object.getPrototypeOf(navigator) as { serial?: unknown }).serial;
    if (!x.folder) delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker;
    for (const C of [WebGLRenderingContext, WebGL2RenderingContext]) {
      const real = C.prototype.getParameter;
      C.prototype.getParameter = function (p: number) { return p === 0x9246 || p === 0x1f01 ? x.gpu : real.call(this, p); };
    }
  }, d);
}
const MAC = { ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36', platform: 'MacIntel', gpu: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)', memory: 8, serial: true, folder: true };
const LINUX = { ua: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36', platform: 'Linux x86_64', gpu: 'ANGLE (Intel, Mesa Intel(R) Test Graphics, OpenGL 4.6)', memory: 8, serial: true, folder: true };

test('nothing is looked at before the person allows it, and it can be forgotten', async ({ page }) => {
  await device(page, MAC);
  const asked: string[] = [];
  page.on('request', (r) => { if (/11434|device\/host/.test(r.url())) asked.push(r.url()); });
  await page.goto('/settings/plugins');
  const check = page.getByTestId('device-check');
  await expect(check).toContainText('If you allow it, this page looks at');
  await expect(card(page, 'make-splats').getByTestId('fit')).toHaveAttribute('data-answer', 'unchecked');
  await expect(page.getByTestId('fits')).toHaveCount(0);
  expect(asked).toEqual([]);

  await check.getByRole('button', { name: 'Check this device' }).click();
  await expect(page.getByTestId('device-facts')).toContainText('Mac, about 8 GB of memory. Graphics: Apple M2. Ollama does not answer.');
  expect(asked.length).toBeGreaterThan(0);
  await page.reload();
  await expect(page.getByTestId('device-facts')).toBeVisible(); // kept in this browser

  await check.getByRole('button', { name: 'Forget it' }).click();
  await expect(check.getByRole('button', { name: 'Check this device' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('reckons:device-scan'))).toBeNull();
});

test('a Mac is told that CUDA cannot work there, and what to use instead', async ({ page }) => {
  await device(page, MAC);
  await page.goto('/settings/plugins');
  await page.getByRole('button', { name: 'Check this device' }).click();
  const splats = card(page, 'make-splats');
  await expect(splats.getByTestId('fit')).toHaveAttribute('data-answer', 'no');
  await expect(splats).toContainText('CUDA does not run on a Mac');
  await expect(splats.getByRole('button', { name: 'Add anyway' })).toBeVisible();
  await splats.getByTestId('instead').getByRole('link', { name: 'Meshy 3D models' }).click();
  await expect(card(page, 'meshy')).toBeInViewport();
  // Prepared for and never tried is not the same as impossible.
  await expect(card(page, 'make-pictures').getByTestId('fit')).toHaveAttribute('data-answer', 'unknown');
  await expect(card(page, 'mesh-radio').getByTestId('fit')).toHaveAttribute('data-answer', 'yes');

  await page.getByTestId('fits').check();
  await expect(splats).toHaveCount(0);
  await expect(card(page, 'make-pictures')).toBeVisible();
});

test('what a browser cannot see is asked for, not guessed', async ({ page }) => {
  await device(page, LINUX);
  await page.goto('/settings/plugins');
  await page.getByRole('button', { name: 'Check this device' }).click();
  const fit = card(page, 'make-splats').getByTestId('fit');
  await expect(fit).toHaveAttribute('data-answer', 'unknown');
  await expect(fit).toContainText('A second card would not show');
  await page.getByLabel('Made by').selectOption('nvidia');
  await page.getByLabel('Its memory').selectOption('24');
  await expect(fit).toHaveAttribute('data-answer', 'yes');
  await page.getByLabel('Its memory').selectOption('4');
  await expect(fit).toHaveAttribute('data-answer', 'no');
  await page.getByLabel('Its memory').selectOption('24');
  await page.getByLabel('Made by').selectOption('amd');
  await expect(fit).toHaveAttribute('data-answer', 'no');
});

test('adding one puts it in settings, and removing it deletes its key', async ({ page }) => {
  await page.goto('/settings?q=github');
  await expect(page.locator('[data-setting="s-github"]')).toHaveCount(0);
  await page.getByTestId('elsewhere').getByRole('link', { name: /GitHub/ }).click();
  const github = card(page, 'github');
  await expect(github).toBeInViewport();
  await github.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(github).toContainText('✓ Added');

  await github.getByRole('link', { name: 'Its settings' }).click();
  await expect(page).toHaveURL(/settings#s-github/);
  const field = page.locator('#s-github input');
  await field.fill('test-token');
  await field.blur();
  await expect(page.locator('#s-github')).toContainText('key saved');
  await page.goto('/ingest');
  await expect(page.getByRole('button', { name: 'repo', exact: true })).toBeVisible();

  await page.goto('/settings/plugins#github');
  await github.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(github.getByRole('alert')).toContainText('The key saved in this space is deleted.');
  await github.getByRole('button', { name: 'Keep it' }).click();
  await expect(github).toContainText('✓ Added');
  await github.getByRole('button', { name: 'Remove', exact: true }).click();
  await github.getByRole('button', { name: 'Remove it' }).click();
  await expect(github.getByRole('button', { name: 'Add', exact: true })).toBeVisible();

  await page.goto('/ingest');
  await expect(page.getByRole('link', { name: 'more ways…' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'repo', exact: true })).toHaveCount(0);
  await page.goto('/settings#s-github'); // a link still opens it, and the key is gone
  await expect(field).toHaveValue('');
});

test('an AI that still has work is not removed from under it', async ({ page }) => {
  await addPlugins(page, 'model-openai');
  await page.goto('/settings#s-choice');
  await page.getByRole('combobox', { name: 'Use one AI for everything' }).selectOption('openai');
  await page.goto('/settings/plugins#model-openai');
  await expect(card(page, 'model-openai')).toContainText('Give that to another AI first.');
  await expect(card(page, 'model-openai').getByRole('button', { name: 'Remove' })).toHaveCount(0);
});

test('No AI stops every job, takes AI out of the other screens, and comes back', async ({ page }) => {
  await page.goto('/settings#ai-mode');
  await page.getByTestId('ai-mode-off').check();
  await page.goto('/settings/plugins?kind=job');
  const jobs = page.locator('main article');
  await expect(jobs).toHaveCount(7);
  for (const job of await jobs.all()) {
    await expect(job).toContainText('Nothing runs while this space uses no AI');
    await expect(job).toContainText('Without it:'); // it still says how to do the job yourself
  }

  await page.goto('/ingest?mode=note');
  await expect(page.getByText('AI is off in this space.')).toBeVisible();
  await expect(page.getByTestId('ingest-submit')).toHaveCount(0);
  await page.goto('/settings#s-ollama');
  await expect(page.getByText('Not in use: AI is off in this space.')).toBeVisible();

  await page.goto('/settings#ai-mode');
  await expect(page.getByTestId('ai-mode-off')).toBeChecked(); // kept over a reload
  await page.getByTestId('ai-mode-on').check();
  await expect(page.locator('#job-read .state')).not.toHaveText('off');
  await page.goto('/ingest?mode=note');
  await expect(page.getByTestId('ingest-submit')).toBeVisible();
});

test('one job can be removed while the rest stay, and its own screen offers the way back', async ({ page }) => {
  await page.goto('/settings/plugins?kind=job');
  await card(page, 'job-read').getByRole('button', { name: 'Remove' }).click();
  await expect(card(page, 'job-read').getByRole('button', { name: 'Add', exact: true })).toBeVisible();
  await expect(card(page, 'job-chat')).toContainText('✓ Added');

  await page.goto('/ingest?mode=note');
  await expect(page.getByText('“Simplify sources” is turned off in this space.')).toBeVisible();
  await expect(page.getByTestId('ingest-submit')).toHaveCount(0);
  await expect(page.getByTestId('ingest-keep')).toBeVisible(); // keeping a source never needed it
  await page.getByRole('button', { name: 'Turn it on' }).click();
  await expect(page.getByTestId('ingest-submit')).toBeVisible();
});

test('it filters by provider, by use and by kind, and warns about what each part needs', async ({ page }) => {
  await page.goto('/settings/plugins');
  const cards = page.locator('main article');
  const compare = card(page, 'two-source-compare');
  await expect(compare).toBeVisible();
  const everything = await cards.count();
  expect(everything).toBeGreaterThan(30);

  await page.getByTestId('facet-text').fill('two-document');
  await expect(cards).toHaveCount(1);
  await expect(compare).toBeVisible();
  await page.getByTestId('facet-text').fill('');

  // One provider: its AI, the jobs it could do, and its other plugins.
  await page.getByTestId('facet-from').selectOption('google');
  for (const id of ['model-gemini', 'job-read', 'google']) await expect(card(page, id)).toBeVisible();
  await expect(compare).toHaveCount(0);
  await page.getByTestId('facet-for').selectOption('backup');
  await expect(cards).toHaveCount(1);
  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(cards).toHaveCount(everything);

  await page.getByTestId('gallery-kind').selectOption('model');
  await expect(cards).toHaveCount(8);
  await page.getByTestId('gallery-kind').selectOption('make');
  await expect(card(page, 'meshy')).toContainText('Needs a paid Meshy account and a key.');
  await expect(card(page, 'meshy')).toContainText('Sends: The description, to Meshy.');

  const voice = card(page, 'voice');
  await expect(voice).toContainText('download of about 88 MB');
  await voice.getByText('Adds 2 packages').click();
  await expect(voice).toContainText('378 MB if you install the code yourself');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test('the two-document compare opens its form in place once it is added', async ({ page }) => {
  await page.goto('/settings/plugins');
  await expect(page.getByTestId('plugin-open-two-source-compare')).toHaveCount(0);
  await card(page, 'two-source-compare').getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByTestId('plugin-open-two-source-compare').click();
  await expect(page.locator('[data-testid="cmp-name"]')).toBeVisible();
  await expect(page.locator('[data-testid="cmp-start"]')).toBeVisible();
  // the canvas link only appears after a run — nothing has run yet
  await expect(page.locator('[data-testid="cmp-link"]')).toHaveCount(0);
});
