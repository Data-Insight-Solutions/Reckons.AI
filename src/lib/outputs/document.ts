/** What is known, as a document to print or save as a PDF (F58.14). It starts as plain lines that the person changes. No AI. */
import { isMetaPredicate, type Source, type Statement } from '$lib/rdf/types';
import { plain } from '$lib/book/file';
const LABEL = 'http://www.w3.org/2000/01/rdf-schema#label', TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type', WORDS = /(description|summary|comment|definition)$/i;
/** More than this is a book, not a document, and nobody reads it here first. */
export const MOST = 40;
const known = (s: Statement) => s.status === 'confirmed' || s.status === 'refined';
const last = (iri: string) => { const t = iri.split(/[/#:]/).filter(Boolean).pop() ?? iri; try { return decodeURIComponent(t).replace(/[-_]+/g, ' '); } catch { return t; } };
const first = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
export interface Draft { title: string; body: string; /** Titles of where these statements came from. */ sources: string[]; /** Things that did not fit. */ left: number }
export function draftOf(all: readonly Statement[], sources: readonly Source[], about: string, name: string): Draft {
  const names = new Map<string, string>(), of = new Map<string, Statement[]>();
  for (const s of all) { if (!known(s)) continue; if (s.p.value === LABEL) names.set(s.s.value, s.o.value); else if (s.p.value !== TYPE && !isMetaPredicate(s.p.value) && !/^(data|blob):/.test(s.o.value) && !/^(icon|photo|splat|video|audio)/i.test(last(s.p.value))) of.set(s.s.value, [...(of.get(s.s.value) ?? []), s]); }
  const call = (iri: string) => names.get(iri) ?? last(iri), used = new Set<string>();
  const lines = (rows: Statement[]) => { rows.forEach((s) => used.add(s.sourceId)); const words = rows.filter((s) => s.o.kind === 'literal' && WORDS.test(s.p.value)), rest = rows.filter((s) => !words.includes(s)); return [...words.map((s) => `${s.o.value.trim()}\n`), ...rest.map((s) => `- ${first(last(s.p.value))}: ${s.o.kind === 'literal' ? s.o.value.trim().replace(/\s*\n\s*/g, ' ') : call(s.o.value)}`)].join('\n').trim(); };
  let body: string, left = 0;
  if (about) body = lines(of.get(about) ?? []);
  else { const things = [...of].filter(([iri]) => names.has(iri)).sort((a, b) => b[1].length - a[1].length); left = Math.max(0, things.length - MOST); body = things.slice(0, MOST).map(([iri, rows]) => `# ${call(iri)}\n${lines(rows)}`).join('\n\n'); }
  return { title: about ? call(about) : name, body, sources: sources.filter((s) => used.has(s.id)).map((s) => s.title), left };
}
/** '# ' starts a heading and '- ' a point. Everything else is a paragraph. */
export function documentFile(title: string, body: string, sources: readonly string[]): string {
  const html: string[] = []; let points: string[] = [], para: string[] = [];
  const end = () => { if (points.length) html.push(`<ul>${points.map((p) => `<li>${plain(p)}</li>`).join('')}</ul>`); if (para.length) html.push(`<p>${para.map(plain).join('<br>')}</p>`); points = []; para = []; };
  for (const raw of body.split(/\r?\n/)) { const l = raw.trim(); if (!l) end(); else if (/^#+\s/.test(l)) { end(); html.push(`<h2>${plain(l.replace(/^#+\s+/, ''))}</h2>`); } else if (/^[-*]\s/.test(l)) { if (para.length) end(); points.push(l.slice(2)); } else { if (points.length) end(); para.push(l); } }
  end();
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${plain(title)}</title><style>
*{box-sizing:border-box}body{max-width:42rem;margin:0 auto;padding:2rem 1.2rem;color:#1c1c1c;background:#fff;font:12pt/1.55 Georgia,serif;overflow-wrap:anywhere}h1{margin:0 0 1.2rem;font-size:24pt;line-height:1.15}h2{margin:1.6rem 0 .4rem;font-size:14pt;break-after:avoid}p,ul{margin:0 0 .8rem}ul{padding-left:1.2rem}li{margin-bottom:.25rem;break-inside:avoid}footer{margin-top:2rem;padding-top:.6rem;border-top:1px solid #bbb;font-size:9.5pt;color:#444}
@page{margin:18mm}@media print{body{max-width:none;padding:0}}
</style></head><body><h1>${plain(title)}</h1>${html.join('')}${sources.length ? `<footer><b>Where this comes from</b><ul>${sources.map((s) => `<li>${plain(s)}</li>`).join('')}</ul></footer>` : ''}</body></html>`;
}
