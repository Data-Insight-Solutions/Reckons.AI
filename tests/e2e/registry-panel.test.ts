import { expect, test } from '@playwright/test';

// F217.4 in a real browser: the content security policy refuses an outside registry, which unit tests cannot see.
const entry = { packageDigest: 'ab'.repeat(32), state: 'listed', source: 'demo.zip', publisherFingerprint: 'x', publisherShort: 'key 1a2b' };
const index = JSON.stringify({
  generatedBy: 'test', registry: { id: 'demo', ownerKey: 'k', ownerFingerprint: 'f', head: 'h'.repeat(40) },
  counts: { listed: 2 }, publications: [{ ...entry, people: [
    { role: 'sharer', name: 'P. Sharer', fingerprint: '1a2b'.repeat(16), policy: 'draft' },
    { role: 'reviewer', name: 'A. Reviewer', fingerprint: '3c4d'.repeat(16), policy: 'draft', verdict: 'listed' },
  ] }, { ...entry }], publishers: [],
});

test('the registry panel opens a file, survives repeated names, and explains a refused address', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/publish');
  await expect(async () => {
    await page.getByTestId('registry-root').fill('https://registry.example');
    await expect(page.getByTestId('registry-load')).toBeEnabled({ timeout: 500 });
  }).toPass();
  await page.getByTestId('registry-load').click();
  await expect(page.getByTestId('registry-error')).toContainText('only load a registry from its own web address');

  await page.getByTestId('registry-file').setInputFiles({ name: 'index.json', mimeType: 'application/json', buffer: Buffer.from(index) });
  await expect(page.getByTestId('registry-publications').locator('li')).toHaveCount(2);
  await expect(page.getByTestId('registry-publications').locator('li').first()).toContainText(/shared by P\. Sharer \(key .*reviewed by A\. Reviewer \(key /);
  await expect(page.getByTestId('registry-error')).toHaveCount(0);
  await page.locator('section.registry').screenshot({ path: test.info().outputPath('registry.png') });
  expect(errors).toEqual([]);
});
