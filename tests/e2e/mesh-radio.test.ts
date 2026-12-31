import { connect, type Socket } from 'node:net';
import { test, expect, type Page } from '@playwright/test';
import { clearStorage } from './helpers';
import { askForConfig, EVERYONE, frame, readFromRadio, textMessage, Unframer, type RadioEvent } from '../../src/lib/mesh/meshtastic';

/**
 * F335 — the mesh radio plugin, whole. `npm run test:mesh` starts two radios running Meshtastic's
 * real firmware. The page uses one through the browser's own USB radio interface (its bytes are
 * carried to the firmware unchanged); this test is the person holding the other.
 */
const hosts = (process.env.MESH_RADIOS ?? '').split(',').filter(Boolean);

/** Give the page a USB port whose cable leads to the radio at `host`. Returns the hand that pulls the plug. */
async function plugIn(page: Page, host: string) {
  let socket: Socket | undefined;
  await page.exposeFunction('__radioOpen', () => new Promise<void>((ok, no) => {
    socket = connect(4403, host, () => ok());
    socket.once('error', no);
    socket.on('data', (d) => void page.evaluate((b) => (window as any).__radioSays(b), [...d]).catch(() => {}));
    socket.on('close', () => void page.evaluate(() => (window as any).__radioGone()).catch(() => {}));
  }));
  await page.exposeFunction('__radioHears', (bytes: number[]) => { socket?.write(Buffer.from(bytes)); });
  await page.exposeFunction('__radioClose', () => { socket?.destroy(); });
  await page.addInitScript(() => {
    const w = window as any;
    const port = {
      readable: null as unknown, writable: null as unknown,
      async open(o: { baudRate: number }) {
        if (o.baudRate !== 115200) throw new Error('wrong speed');
        port.readable = new ReadableStream({ start(c) { w.__radioSays = (b: number[]) => c.enqueue(new Uint8Array(b)); w.__radioGone = () => { try { c.error(new Error('gone')); } catch { /* closed */ } }; } });
        port.writable = new WritableStream({ write: (b: Uint8Array) => w.__radioHears([...b]) });
        await w.__radioOpen();
      },
      async close() { await w.__radioClose(); },
    };
    Object.defineProperty(navigator, 'serial', { configurable: true, value: { requestPort: async () => port } });
  });
  return () => socket?.destroy();
}

test('a browser that cannot reach a radio says so, and offers nothing that cannot work', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'serial', { configurable: true, value: undefined }));
  await page.addInitScript(() => Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: location.search.includes('air') ? {} : undefined }));
  await page.goto('/settings/plugins');
  const card = page.getByTestId('plugin-mesh-radio');
  await expect(card).toContainText('Needs a Meshtastic radio');
  await expect(card).toContainText('to whoever has the same channel and is in range');
  await card.getByRole('button', { name: 'Add', exact: true }).click();
  await card.getByRole('link', { name: 'Its settings' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'This browser cannot reach a radio' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('button', { name: /^Connect/ })).toHaveCount(0);
  // With Bluetooth and no USB, only the way that works is offered.
  await page.goto('/mesh?air');
  await expect(page.getByRole('button', { name: 'Connect by Bluetooth' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('button', { name: 'Connect by cable' })).toHaveCount(0);
});

test('choosing no radio says what to try, instead of nothing at all', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'serial', { configurable: true, value: { requestPort: async () => { throw new DOMException('No port selected by the user.', 'NotFoundError'); } } }));
  await page.goto('/mesh');
  await page.getByRole('button', { name: 'Connect by cable' }).click();
  await expect(page.getByRole('status')).toContainText('try another USB cable');
  await expect(page.getByRole('button', { name: 'Connect by cable' })).toBeEnabled();
});

test('two radios: connect, receive, send to everyone and to one, save as a note, lose the cable', async ({ page }, info) => {
  test.skip(hosts.length !== 2, 'needs the two test radios: npm run test:mesh');
  test.setTimeout(100_000);
  await page.goto('/');
  await clearStorage(page);
  const pull = await plugIn(page, hosts[0]);
  await page.goto('/mesh');
  await page.getByRole('button', { name: 'Connect by cable' }).click();
  await expect(page.getByText(/Connected as Test Radio A/)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/will not transmit/)).toBeHidden(); // its region is set

  const other = await pickUp(hosts[1]);
  const messages = page.getByRole('region', { name: 'Messages' });
  const send = page.getByRole('form', { name: 'Send a message' });

  // In, from the other radio, over the mesh.
  other.say('The north gate is open. 🐐');
  await expect(messages.getByText('The north gate is open. 🐐')).toBeVisible({ timeout: 20_000 });

  // Out, to everyone.
  await send.getByLabel('Message').fill('Closing it now, <b>thanks</b>');
  await send.getByRole('button', { name: 'Send' }).click();
  await expect.poll(() => other.heard().map((t) => t.text), { timeout: 20_000 }).toContain('Closing it now, <b>thanks</b>');
  await expect(messages.getByText('Closing it now, <b>thanks</b>')).toBeVisible(); // shown as typed, not run

  // Too long is stopped here, not cut off by the radio.
  await send.getByLabel('Message').fill('é'.repeat(101));
  await expect(send.getByRole('button', { name: 'Send' })).toBeDisabled();
  await expect(messages.getByText(/202 of 200 bytes/)).toBeVisible();

  // Out, to one person: only the radio it was for can say "delivered".
  const people = page.getByRole('region', { name: 'Radios' });
  await expect(people.getByText('Test Radio B')).toBeVisible({ timeout: 30_000 });
  await send.getByLabel('To').selectOption({ label: 'Test Radio B' });
  await send.getByLabel('Message').fill('Can you hear me?');
  await send.getByRole('button', { name: 'Send' }).click();
  await expect(messages.getByRole('listitem').filter({ hasText: 'Can you hear me?' }).getByText('delivered', { exact: true })).toBeVisible({ timeout: 30_000 });
  expect(other.heard().at(-1)).toEqual({ text: 'Can you hear me?', to: other.me });
  await page.screenshot({ path: info.outputPath('mesh.png') });

  // Keep it, with no AI.
  await messages.getByRole('button', { name: 'Save to Sources' }).click();
  await expect(messages.getByText(/Saved as “Mesh messages/)).toBeVisible();
  await expect(messages.getByText('All saved.')).toBeVisible();

  // The cable is pulled: it says so, and what arrived stays.
  pull();
  await expect(page.getByText(/unplugged or stopped answering/)).toBeVisible();
  await expect(messages.getByText('The north gate is open. 🐐')).toBeVisible();
  other.putDown();

  await messages.getByRole('button', { name: 'Open Sources' }).click();
  const modes = page.getByRole('group', { name: 'Source presentation' });
  await modes.getByRole('button', { name: 'Files', exact: true }).click({ timeout: 20_000 });
  const files = page.getByRole('region', { name: 'Files' });
  await files.getByRole('button', { name: /Mesh radio/ }).click();
  await files.getByRole('button', { name: /^Mesh messages/ }).click();
  await expect(page.getByRole('region', { name: 'Source details' }).getByText(/Test Radio B \(Main channel\): The north gate is open/)).toBeVisible();
});

/** The other person: the second radio, on a plain connection. */
async function pickUp(host: string) {
  const socket = connect(4403, host);
  const un = new Unframer();
  const events: RadioEvent[] = [];
  socket.on('data', (d) => { for (const m of un.push(new Uint8Array(d as Buffer))) { const e = readFromRadio(m); if (e) events.push(e); } });
  await new Promise<void>((ok, no) => { socket.once('connect', () => ok()); socket.once('error', no); });
  socket.write(frame(askForConfig(9)));
  await expect.poll(() => events.some((e) => e.type === 'ready'), { timeout: 15_000 }).toBe(true);
  return {
    me: events.flatMap((e) => (e.type === 'me' ? [e.num] : []))[0],
    heard: () => events.flatMap((e) => (e.type === 'text' ? [{ text: e.text, to: e.to }] : [])),
    say: (text: string) => { socket.write(frame(textMessage({ id: Math.ceil(Math.random() * 2 ** 31), to: EVERYONE, channel: 0, text }))); },
    putDown: () => socket.destroy(),
  };
}
