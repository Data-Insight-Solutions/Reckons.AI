/**
 * Tag scanner for view-params-check (F309.1) — pure function, no fs, no Svelte.
 *
 * The check's UI → registry direction needs to answer one question about a .svelte file:
 * "does this opening tag's onclick=/onchange= handler change a view parameter, and if so does
 * the same tag carry a data-view-param attribute naming it?" Parsing opening tags simply is
 * enough for that: from '<' to the matching '>' at brace depth 0 — a tag spanning several
 * lines is one tag. Event-handler values are extracted so the SETTERS patterns are matched
 * against the handler, not against the whole tag (a class:active={layout === …} expression
 * must not count as a setter).
 *
 * SETTERS patterns are matched with RegExp.test, so they must NOT carry the /g flag (a /g
 * pattern remembers lastIndex between calls and would silently skip matches).
 */

export interface ScannedTag {
  /** 1-based line the opening tag starts on. */
  line: number;
  /** The opening tag's source text, from '<' through its '>'. */
  text: string;
  /** SETTERS keys whose patterns matched one of the tag's event-handler values. */
  params: string[];
  /** data-view-param attribute values the tag carries (empty when unattributed). */
  attributed: string[];
}

/** Extract the value of every onclick= or onchange= attribute in one opening tag's text. */
function handlerValues(tagText: string): string[] {
  const out: string[] = [];
  const re = /on(?:click|change)\s*=\s*/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(tagText)) !== null) {
    let j = m.index + m[0].length;
    while (j < tagText.length && /\s/.test(tagText[j])) j++;
    if (tagText[j] === '{') {
      // Brace-match the expression; a '}' inside a nested string is the scanner's known limit.
      let depth = 0;
      const start = j;
      for (; j < tagText.length; j++) {
        if (tagText[j] === '{') depth++;
        else if (tagText[j] === '}') { depth--; if (depth === 0) { j++; break; } }
      }
      out.push(tagText.slice(start, j));
    } else if (tagText[j] === '"' || tagText[j] === "'") {
      const q = tagText[j];
      const start = ++j;
      while (j < tagText.length && tagText[j] !== q) j++;
      out.push(tagText.slice(start, j));
    } else {
      // Bare (unquoted, unbraced) attribute value.
      const start = j;
      while (j < tagText.length && !/[\s>]/.test(tagText[j])) j++;
      out.push(tagText.slice(start, j));
    }
    re.lastIndex = j;
  }
  return out;
}

/**
 * Every opening tag in `source` that carries an onclick= or onchange= handler, with the view
 * parameters its handler changes (per `setters`) and the data-view-param values it attributes.
 * Tags whose handlers match no setter are returned with an empty `params` — the caller ignores
 * them; they are kept in the result so a test can assert they were seen and skipped.
 */
export function scanControlTags(rawSource: string, setters: Record<string, RegExp[]>): ScannedTag[] {
  // Markup only (council review, 2026-12-09): a <script> or <style> block is code, where a generic
  // ($state<GraphLayout>) or a comparison (j<n) looks like an opening tag and would swallow text up
  // to the next '>' — possibly real markup, hiding an unattributed control. Blank those blocks out,
  // keeping every newline so line numbers stay true.
  const source = rawSource.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/g, (block) => block.replace(/[^\n]/g, ' '));
  const tags: ScannedTag[] = [];
  const setterKeys = Object.keys(setters);
  const n = source.length;
  let line = 1;
  let i = 0;
  while (i < n) {
    const c = source[i];
    if (c === '\n') { line++; i++; continue; }
    if (c !== '<' || i + 1 >= n || !/[A-Za-z/]/.test(source[i + 1])) { i++; continue; }
    // An opening tag: '<' through the first '>' at brace depth 0 (multi-line tags included).
    const startLine = line;
    const start = i;
    let depth = 0;
    let end = -1;
    for (let j = i; j < n; j++) {
      const ch = source[j];
      if (ch === '\n') line++;
      else if (ch === '{') depth++;
      else if (ch === '}') depth--;
      else if (ch === '>' && depth === 0) { end = j; break; }
    }
    if (end === -1) break; // unterminated '<' — nothing else can be a tag after it
    const text = source.slice(start, end + 1);
    i = end + 1;
    const handlers = handlerValues(text);
    if (handlers.length === 0) continue;
    const params = setterKeys.filter((key) => setters[key].some((re) => handlers.some((h) => re.test(h))));
    const attributed: string[] = [];
    for (const m of text.matchAll(/data-view-param\s*=\s*["']([^"']+)["']/g)) attributed.push(m[1]);
    tags.push({ line: startLine, text, params, attributed });
  }
  return tags;
}