/**
 * How much of the model work ran on this machine (F74.3): pure parsing and sums, no I/O.
 *
 * LOCAL comes from the Ollama service log, which records the tokens of every request whoever sent it:
 * the deputy, a benchmark, the app. CLOUD comes from Claude Code's transcripts. The two counters mean
 * the same three things, so they can sit in one table: tokens read for the first time, tokens written,
 * and (cloud only) tokens read again from a cache, which are cheap and are left out of the share.
 */
export type Tokens = { read: number; written: number; seconds: number; requests: number };
export const none = (): Tokens => ({ read: 0, written: 0, seconds: 0, requests: 0 });

const LINE = /(prompt )?eval time =\s*([\d.]+) ms \/\s*(\d+) (?:tokens|runs)/;

/** Add one Ollama log line. Lines that are not a timing change nothing. */
export function addOllamaLine(into: Tokens, line: string): Tokens {
  const m = LINE.exec(line);
  if (!m) return into;
  into.seconds += Number(m[2]) / 1000;
  if (m[1]) into.read += Number(m[3]);
  else { into.written += Number(m[3]); into.requests += 1; }
  return into;
}

export type CloudTurn = { day: string; key?: string; read: number; written: number; cached: number };

/** One transcript line with a usage block, or null. `localDay` turns a timestamp into this machine's date. */
export function cloudTurn(o: any, localDay: (ts: string) => string): CloudTurn | null {
  const u = o?.message?.usage;
  if (!u || !o.timestamp || o.message.model === '<synthetic>') return null;
  // A transcript of the local deputy names its local model; those tokens are already in the Ollama log.
  if (!/claude|opus|sonnet|haiku|fable/i.test(o.message.model ?? '')) return null;
  return {
    day: localDay(o.timestamp),
    key: o.requestId || o.message.id ? `${o.requestId ?? ''}|${o.message.id ?? ''}` : undefined,
    read: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0),
    written: u.output_tokens ?? 0,
    cached: u.cache_read_input_tokens ?? 0,
  };
}

export type Share = { read: number | null; written: number | null };
const part = (a: number, b: number) => (a + b > 0 ? a / (a + b) : null);
/** The local part, 0 to 1. Null when neither side did anything. */
export const localShare = (local: Pick<Tokens, 'read' | 'written'>, cloud: Pick<Tokens, 'read' | 'written'>): Share => ({
  read: part(local.read, cloud.read), written: part(local.written, cloud.written),
});
