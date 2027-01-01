import { test, expect } from '@playwright/test';
import { clearStorage, waitForApp } from './helpers';

/** F343: pick the space that defines listeners and actions, and see what it says. Made-up names only. */
test('settings lists the listeners and actions of the chosen space, and only the confirmed ones', async ({ page }) => {
  await clearStorage(page); await waitForApp(page);
  await page.evaluate(async () => {
    const id: string = JSON.parse(localStorage.getItem('kbRegistry')!)[0].id;
    const P = 'urn:kbase:predicate/', C = 'urn:kbase:concept/', TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type', LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';
    const rows: [string, string, string, string?][] = [
      ['ears', TYPE, 'urn:kbase:type/Listener'], ['ears', LABEL, 'Yard radio'], ['ears', P + 'listens-to', 'mesh-radio'], ['ears', P + 'at-address', '/dev/ttyUSB0'],
      ['ears', P + 'is-on', 'yes'], ['ears', P + 'hears', 'message'], ['ears', P + 'on-channel', 'Family'], ['ears', P + 'hands-to', C + 'ask'],
      ['ask', TYPE, 'urn:kbase:type/Action'], ['ask', LABEL, 'Tell the family'], ['ask', P + 'runs-in', 'n8n'], ['ask', P + 'webhook-path', '/webhook/family'],
      ['ask', P + 'is-on', 'yes', 'pending'],
    ];
    const db = await new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open(id); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    const tx = db.transaction('statements', 'readwrite');
    rows.forEach(([s, p, o, status], i) => tx.objectStore('statements').put({
      id: `t${i}`, s: { kind: 'iri', value: C + s }, p: { kind: 'iri', value: p }, o: { kind: o.startsWith('urn:') ? 'iri' : 'literal', value: o },
      g: { kind: 'iri', value: 'urn:kbase:source/t' }, sourceId: 't', confidence: 1, status: status ?? 'confirmed', createdAt: 1, updatedAt: 1,
    }));
    await new Promise<void>((ok, no) => { tx.oncomplete = () => ok(); tx.onerror = () => no(tx.error); });
    db.close();
  });
  await page.goto('/settings#s-n8n', { waitUntil: 'domcontentloaded' });
  const panel = page.getByTestId('automation-space');
  await expect(panel).toBeVisible({ timeout: 30_000 });
  await panel.getByLabel('Space that defines them').selectOption({ index: 1 });
  await expect(panel.getByRole('listitem').filter({ hasText: 'Yard radio' })).toContainText('Hears messages on Family. Hands to Tell the family.');
  // Nobody confirmed switching the action on, so it is off.
  await expect(panel.getByRole('listitem').filter({ hasText: '/webhook/family' })).toContainText('off');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(panel.getByRole('listitem').filter({ hasText: 'Yard radio' })).toBeVisible({ timeout: 30_000 });
  await panel.screenshot({ path: test.info().outputPath('panel.png') });
});
