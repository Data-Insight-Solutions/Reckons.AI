#!/usr/bin/env npx tsx
/**
 * What share of the model work ran on this machine (Matt, 2026-12-29: "Lets check how much we are
 * leveraging my local compute. We should measure sessions local agent usage %.").
 *
 *   npm run local:share                 the last 14 days
 *   npm run local:share -- --days=30    longer (a day is read from the service log once, then kept)
 *
 * It measures TOKENS, not effort: a cloud token comes from a much larger model whose size is not
 * published, so no honest number exists for "share of all computation". Hours of model time are given
 * for this machine only. Not counted: other tools' cloud use, Claude used on other computers, image,
 * 3D and voice generation, and the scripts that need no model at all.
 *
 * Sums only, kept in private state; nothing here prints a prompt, a path or a project name.
 */
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { addOllamaLine, cloudTurn, localShare, none, type CloudTurn, type Tokens } from './lib/local-share';

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d;
const DAYS = Math.max(1, Math.min(60, Number(arg('days', '14')) || 14));
const cacheFile = path.join(process.env.XDG_STATE_HOME || path.join(homedir(), '.local', 'state'), 'reckons', 'local-share.json');
const pad = (n: number) => String(n).padStart(2, '0');
const dayOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = dayOf(new Date());
const days = Array.from({ length: DAYS }, (_, i) => { const d = new Date(); d.setHours(12); d.setDate(d.getDate() - (DAYS - 1 - i)); return d; });

/** One day of the Ollama service log. Null when it could not be read. */
function readOllamaDay(day: Date): Promise<Tokens | null> {
  const next = new Date(day); next.setDate(next.getDate() + 1);
  return new Promise((done) => {
    const p = spawn('journalctl', ['-u', 'ollama', '--no-pager', '-q', '-o', 'cat', `--since=${dayOf(day)} 00:00:00`, `--until=${dayOf(next)} 00:00:00`], { stdio: ['ignore', 'pipe', 'ignore'] });
    const sum = none();
    createInterface({ input: p.stdout }).on('line', (l) => { if (l.includes('eval time')) addOllamaLine(sum, l); });
    p.on('error', () => done(null));
    p.on('close', (code) => done(code === 0 ? sum : null));
  });
}

function transcripts(dir: string, since: number, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) transcripts(p, since, out);
    else if (e.name.endsWith('.jsonl') && statSync(p).mtimeMs >= since) out.push(p);
  }
  return out;
}

async function readCloud(): Promise<Map<string, Tokens & { cached: number }>> {
  const root = path.join(homedir(), '.claude', 'projects');
  const start = new Date(days[0]); start.setHours(0, 0, 0, 0);
  const seen = new Map<string, CloudTurn>();
  let loose = 0;
  if (existsSync(root)) for (const file of transcripts(root, start.getTime())) {
    for await (const line of createInterface({ input: createReadStream(file) })) {
      if (!line.includes('"usage"')) continue;
      try {
        const t = cloudTurn(JSON.parse(line), (ts) => dayOf(new Date(ts)));
        if (t) seen.set(t.key ?? `loose-${loose++}`, t); // one reply is written once per block, with the same count
      } catch { /* a half-written last line */ }
    }
  }
  const byDay = new Map<string, Tokens & { cached: number }>();
  for (const t of seen.values()) {
    const d = byDay.get(t.day) ?? { ...none(), cached: 0 };
    d.read += t.read; d.written += t.written; d.cached += t.cached; d.requests += 1;
    byDay.set(t.day, d);
  }
  return byDay;
}

const k = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n));
const pct = (n: number | null) => (n === null ? '-' : n > 0 && n < 0.005 ? '<1%' : `${Math.round(n * 100)}%`);

async function main() {
  const cache: Record<string, Tokens> = existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, 'utf8')) : {};
  const missing = days.filter((d) => dayOf(d) === today || !cache[dayOf(d)]);
  const unread: string[] = [];
  let next = 0;
  const cloudP = readCloud();
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (next < missing.length) {
      const d = missing[next++];
      const got = await readOllamaDay(d);
      if (got) cache[dayOf(d)] = got; else unread.push(dayOf(d));
    }
  }));
  const cloud = await cloudP;
  mkdirSync(path.dirname(cacheFile), { recursive: true, mode: 0o700 });
  writeFileSync(cacheFile, JSON.stringify(Object.fromEntries(Object.entries(cache).filter(([d]) => d !== today))), { mode: 0o600 });

  const L = none(), C = { ...none(), cached: 0 };
  console.log('| day | local read | local written | model hours | cloud read | cloud written | local share, read | local share, written |\n|---|---|---|---|---|---|---|---|');
  for (const d of days.map(dayOf)) {
    const l = cache[d] ?? none(), c = cloud.get(d) ?? { ...none(), cached: 0 };
    for (const f of ['read', 'written', 'seconds', 'requests'] as const) { L[f] += l[f]; C[f] += c[f]; }
    C.cached += c.cached;
    const s = localShare(l, c);
    console.log(`| ${d} | ${k(l.read)} | ${k(l.written)} | ${(l.seconds / 3600).toFixed(1)} | ${k(c.read)} | ${k(c.written)} | ${pct(s.read)} | ${pct(s.written)} |`);
  }
  const s = localShare(L, C);
  console.log(`| **${DAYS} days** | ${k(L.read)} | ${k(L.written)} | ${(L.seconds / 3600).toFixed(1)} | ${k(C.read)} | ${k(C.written)} | **${pct(s.read)}** | **${pct(s.written)}** |`);
  console.log(`\nLocal: ${L.requests} requests; the models were working ${pct(L.seconds / (DAYS * 86400))} of the time. Cloud: ${C.requests} replies, which also re-read ${k(C.cached)} cached tokens (not in the share).`);
  if (unread.length) console.log(`NOT READ (counted as 0): ${unread.sort().join(', ')}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
