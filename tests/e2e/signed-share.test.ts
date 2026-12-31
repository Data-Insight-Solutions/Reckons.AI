import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { unzipSync, zipSync, strToU8 } from 'fflate';
import { clearStorage, waitForApp } from './helpers';

/**
 * F217.1 — a signed share package, end to end in the real app.
 *
 * Export a space as a signed package on /kb, open that same file through + add → graph, and see
 * "signed and intact" with this device's key. Add one fact to the space inside it and open it
 * again: "signed but altered", naming the file. Settings shows the same key and saves a backup.
 * No server is involved; the signature is made and checked in the browser (WebCrypto Ed25519).
 */

async function exportSignedPackage(page: Page): Promise<Buffer> {
  await page.goto('/kb');
  return makeSignedPackage(page);
}

async function makeSignedPackage(page: Page): Promise<Buffer> {
  const button = page.getByTestId('make-signed-package');
  await expect(button).toBeVisible({ timeout: 20_000 });
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
  await expect(page.getByTestId('signed-package-note')).toContainText(/signed with key [0-9a-f]{4} [0-9a-f]{4} [0-9a-f]{4} [0-9a-f]{4}/);
  return readFileSync((await download.path())!);
}

async function openInIngest(page: Page, name: string, bytes: Buffer | Uint8Array) {
  await page.goto('/ingest');
  // Scoped to the mode tabs: the NavBar also has a "graph" control (see review.test.ts).
  await page.locator('.tabs button', { hasText: 'graph' }).click();
  await page.setInputFiles('input[type="file"]', { name, mimeType: 'application/zip', buffer: Buffer.from(bytes) });
  const sig = page.getByTestId('package-signature');
  await expect(sig).toBeVisible({ timeout: 20_000 });
  return sig;
}

test.beforeEach(async ({ page }) => {
  await clearStorage(page);
  await waitForApp(page);
});

test('a signed package opens as intact with your key; a changed space file makes it altered and names the file', async ({ page }) => {
  test.setTimeout(90_000);
  const zip = await exportSignedPackage(page);
  const files = unzipSync(new Uint8Array(zip));
  expect(Object.keys(files)).toEqual(expect.arrayContaining(['kb-snapshot.ttl', 'manifest.ttl']));
  expect(new TextDecoder().decode(files['manifest.ttl'])).toContain('kpred:signature');

  const intact = await openInIngest(page, 'space.zip', zip);
  await expect(intact).toHaveAttribute('data-state', 'intact');
  await expect(intact).toContainText(/signed and intact · key [0-9a-f ]{19} \(your key\)/);

  const snapshot = new TextDecoder().decode(files['kb-snapshot.ttl']);
  const tampered = zipSync({ ...files, 'kb-snapshot.ttl': strToU8(snapshot + '\n<urn:x/added> <urn:x/p> "added after signing" .\n') });
  const altered = await openInIngest(page, 'space.zip', tampered);
  await expect(altered).toHaveAttribute('data-state', 'altered');
  await expect(altered).toContainText('signed but altered');
  await expect(altered).toContainText('kb-snapshot.ttl is not the file that was signed');
  // Evidence, not a gate: the altered package can still be imported for review.
  await expect(page.getByRole('button', { name: /^import →$/ })).toBeEnabled();

  const { ['manifest.ttl']: _m, ...unsignedFiles } = files;
  const unsigned = await openInIngest(page, 'space.zip', zipSync(unsignedFiles));
  await expect(unsigned).toHaveAttribute('data-state', 'unsigned');
});

test('for a public registry the sharer gives a name and attests to the content policy, and both are signed', async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto('/kb');
  await page.getByText('For a public registry: say who you are').click();
  const tick = page.getByRole('checkbox', { name: /I have read the content policy/ });
  await expect(tick).toBeDisabled();
  await page.getByLabel('Your first and last name').fill('Sharer');
  await expect(tick).toBeDisabled();
  await page.getByLabel('Your first and last name').fill('P. Sharer');
  await tick.check();
  const files = unzipSync(new Uint8Array(await makeSignedPackage(page)));
  await expect(page.getByTestId('signed-package-note')).toContainText('by P. Sharer, ready for a registry to review');
  const manifest = new TextDecoder().decode(files['manifest.ttl']);
  expect(manifest).toContain('P. Sharer');
  expect(manifest).toContain('I have the right to publish it.');
  // Taking the name away takes the promise away with it.
  await page.getByLabel('Your first and last name').fill('');
  await expect(tick).not.toBeChecked();
});

test('settings shows the key that signed, and saves it as a passphrase-protected backup', async ({ page }) => {
  test.setTimeout(90_000);
  await exportSignedPackage(page);
  const note = await page.getByTestId('signed-package-note').textContent();
  const short = note!.match(/key ([0-9a-f]{4} [0-9a-f]{4} [0-9a-f]{4} [0-9a-f]{4})/)![1];

  await page.goto('/settings#s-signing');
  const card = page.getByTestId('signing-key-card');
  await expect(card.getByTestId('signing-key-fingerprint')).toHaveText(`key ${short}`, { timeout: 20_000 });

  await card.getByLabel('backup passphrase', { exact: true }).fill('a synthetic passphrase');
  await card.getByLabel('backup passphrase again').fill('a synthetic passphrase');
  const [download] = await Promise.all([page.waitForEvent('download'), card.getByRole('button', { name: 'save backup file' }).click()]);
  expect(download.suggestedFilename()).toMatch(/^reckons-signing-key-[0-9a-f]{8}\.json$/);
  const backup = JSON.parse(readFileSync((await download.path())!, 'utf8'));
  expect(backup.format).toBe('reckons-signing-key');
  expect(JSON.stringify(backup)).not.toContain('"d"'); // the private key is only inside the ciphertext
});
