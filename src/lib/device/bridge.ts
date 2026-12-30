/** Asks the program that runs Reckons.AI on this computer. Null on the website, on a phone, and in a built copy: they have no such program. */
export async function askBridge<T>(path: string): Promise<T | null> {
  if (!['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) return null;
  try { const r = await fetch(`/__reckons/device${path}`, { cache: 'no-store', signal: AbortSignal.timeout(6000) }); return r.ok && r.headers.get('content-type')?.includes('json') ? ((await r.json()) as T) : null; } catch { return null; }
}
