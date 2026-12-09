/**
 * drive-pull — bring a Google Drive folder to this machine through YOUR n8n
 * (static/n8n/drive-pull.workflow.json, webhook /webhook/reckons-drive-pull).
 *
 * WHY n8n AND NOT A DRIVE CLIENT. Google ships no Drive client for Linux; GNOME's Google account
 * mount answered "Permission denied" here (2026-12-09); rclone's shared sign-in was refused with
 * Google's rate_limit_exceeded the same day. n8n already holds a Google Drive sign-in, so the
 * machine running Reckons.AI needs no Google login of its own, and a person can trigger a pull
 * from a phone without sitting at it. Optional and per-user, like every n8n integration.
 *
 * usage:  npx tsx scripts/drive-pull.ts <folderId | folder URL> <destDir> [--dry-run] [--force]
 * env (.env): N8N_API_URL, N8N_CAPTURE_HEADER_NAME, N8N_CAPTURE_HEADER_VALUE
 *
 * Read-only: the workflow never writes to Drive. A file already present in destDir under the same
 * name is skipped unless --force. Nested folders are not followed (the workflow lists files only).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

function loadEnv(path = '.env'): void {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m || process.env[m[1]] !== undefined) continue;
    process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}

/** A folder id from a bare id or a drive.google.com/drive/folders/<id> link. */
export function folderIdFrom(arg: string): string | null {
  const m = arg.match(/\/folders\/([A-Za-z0-9_-]{10,})/) ?? arg.match(/^([A-Za-z0-9_-]{10,})$/);
  return m ? m[1] : null;
}

/** A Drive file name made safe to write: no directories, no leading dots, never empty. */
export function safeName(name: string, id: string): string {
  const cleaned = basename(name.replace(/[\\/]/g, '_')).replace(/^\.+/, '').trim();
  return cleaned || id;
}

interface DriveFile { id: string; name: string; mimeType?: string }

async function main(): Promise<void> {
  loadEnv();
  const args = process.argv.slice(2);
  const flags = new Set(args.filter((a) => a.startsWith('--')));
  const [target, dest] = args.filter((a) => !a.startsWith('--'));
  const folderId = target ? folderIdFrom(target) : null;
  if (!folderId || !dest) {
    console.error('usage: npx tsx scripts/drive-pull.ts <folderId | folder URL> <destDir> [--dry-run] [--force]');
    process.exit(2);
  }
  const base = process.env.N8N_API_URL?.replace(/\/+$/, '');
  const header = process.env.N8N_CAPTURE_HEADER_NAME;
  const value = process.env.N8N_CAPTURE_HEADER_VALUE;
  if (!base || !header || !value) {
    console.error('Set N8N_API_URL, N8N_CAPTURE_HEADER_NAME and N8N_CAPTURE_HEADER_VALUE in .env');
    process.exit(2);
  }
  const url = `${base}/webhook/reckons-drive-pull`;
  const post = (body: object) => fetch(url, {
    method: 'POST',
    headers: { [header]: value, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const listRes = await post({ folderId });
  if (!listRes.ok) {
    console.error(`listing failed: HTTP ${listRes.status} ${(await listRes.text()).slice(0, 200)}`);
    process.exit(1);
  }
  const raw = await listRes.json() as unknown;
  const files = (Array.isArray(raw) ? raw : []).filter((f): f is DriveFile => !!f && typeof (f as DriveFile).id === 'string');
  console.log(`${files.length} file(s) in folder ${folderId}`);
  if (flags.has('--dry-run')) { for (const f of files) console.log(`  ${f.name}  (${f.mimeType ?? '?'})`); return; }

  const out = resolve(dest);
  mkdirSync(out, { recursive: true });
  let got = 0, skipped = 0, failed = 0;
  for (const f of files) {
    const path = join(out, safeName(f.name, f.id));
    if (existsSync(path) && !flags.has('--force')) { skipped++; continue; }
    const res = await post({ fileId: f.id });
    if (!res.ok) { failed++; console.error(`  FAILED ${f.name}: HTTP ${res.status}`); continue; }
    const bytes = Buffer.from(await res.arrayBuffer());
    writeFileSync(path, bytes, { mode: 0o600 });
    got++;
    console.log(`  ${f.name}  ${bytes.length} bytes`);
  }
  console.log(`done: ${got} downloaded, ${skipped} already here, ${failed} failed → ${out}`);
  if (failed) process.exit(1);
}

if (process.argv[1] && resolve(process.argv[1]).endsWith('drive-pull.ts')) main();
